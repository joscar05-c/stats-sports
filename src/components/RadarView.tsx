import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Bookmark,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  Flame,
  Lock,
  Plus,
  Radar,
  RefreshCw,
  Shield,
  Sparkles,
  TrendingUp,
  User,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  clearRadarCaches,
  fetchCrossLeagueTopPicks,
  fetchHotStreaks,
  fetchModelEffectivenessAudit,
  type AccuracyBucket,
  type HotStreakItem,
  type ModelEffectivenessAudit,
  type RadarPickItem,
  type RadarSportFilter,
} from '../services/radarService';
import { buildParlayLegKey } from '../services/parlayService';
import { downloadPickShareCard, downloadStreakShareCard } from '../utils/shareCard';
import { isHighProbabilityProp, PRO_CONFIDENCE_THRESHOLD, type PropRecommendation } from '../utils/betting';
import type { Game, League, Team } from '../types/database';
import type { SelectedPropPayload } from './PropsSidebar';
import { PlayerAvatar } from './PlayerAvatar';

interface RadarViewProps {
  leagues: League[];
  isPro: boolean;
  slipLegKeys: Set<string>;
  savedPickKeys?: Set<string>;
  onToggleSlipLeg: (game: Game, prop: PropRecommendation, sport: 'basketball' | 'football', leagueName?: string) => void;
  onToggleSavePick?: (game: Game, prop: PropRecommendation, sport: 'basketball' | 'football', leagueName?: string) => void;
  onOpenPropAnalysis: (payload: SelectedPropPayload, sport: 'basketball' | 'football') => void;
  onSelectGame: (game: Game, sport: 'basketball' | 'football') => void;
  onSelectPlayer: (playerId: number, sport: 'basketball' | 'football') => void;
  onSelectTeam: (team: Team, sport: 'basketball' | 'football') => void;
  onOpenProModal: () => void;
}

type RadarSubTab = 'picks' | 'streaks' | 'audit';

function fillColorForPct(pct: number | null): string {
  if (pct == null) return '#94a3b8';
  if (pct >= 68) return '#34d399';
  if (pct >= 55) return '#38bdf8';
  if (pct >= 45) return '#fbbf24';
  return '#fb7185';
}

function toneTextForPct(pct: number | null): string {
  if (pct == null) return 'text-slate-300';
  if (pct >= 68) return 'text-emerald-300';
  if (pct >= 55) return 'text-blue-300';
  if (pct >= 45) return 'text-amber-300';
  return 'text-rose-300';
}

function formatShortDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((dt.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
  const dm = dt.toLocaleDateString('es-PE', { day: '2-digit', month: 'short' }).replace('.', '');
  if (diff === 0) return `Hoy · ${dm}`;
  if (diff === 1) return `Mañana · ${dm}`;
  if (diff === -1) return `Ayer · ${dm}`;
  return dm;
}

function AccuracyBucketRow({ bucket }: { bucket: AccuracyBucket }) {
  const pct = bucket.pct ?? 0;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
        <span className="font-semibold text-slate-200 truncate">{bucket.label}</span>
        <span className="shrink-0 flex items-center gap-2">
          <span className="text-[11px] text-slate-400">
            {bucket.won}/{bucket.evaluated}
          </span>
          <span className={`font-extrabold ${toneTextForPct(bucket.pct)}`}>
            {bucket.pct != null ? `${bucket.pct}%` : '—'}
          </span>
        </span>
      </div>
      <progress
        className="cv-eff-progress"
        max={Math.max(1, bucket.evaluated)}
        value={bucket.won}
        aria-label={`${bucket.label}: ${pct}% (${bucket.won} de ${bucket.evaluated})`}
        style={{ '--cv-eff-fill': fillColorForPct(bucket.pct) } as React.CSSProperties}
      />
    </div>
  );
}

export function RadarView({
  leagues,
  isPro,
  slipLegKeys,
  savedPickKeys,
  onToggleSlipLeg,
  onToggleSavePick,
  onOpenPropAnalysis,
  onSelectGame,
  onSelectPlayer,
  onSelectTeam,
  onOpenProModal,
}: RadarViewProps) {
  const uid = useId();
  const picksTabId = `${uid}-tab-picks`;
  const streaksTabId = `${uid}-tab-streaks`;
  const auditTabId = `${uid}-tab-audit`;
  const picksTabRef = useRef<HTMLButtonElement>(null);
  const streaksTabRef = useRef<HTMLButtonElement>(null);
  const auditTabRef = useRef<HTMLButtonElement>(null);

  const [subTab, setSubTab] = useState<RadarSubTab>('picks');
  const [sportFilter, setSportFilter] = useState<RadarSportFilter>('all');

  // Top Picks state
  const [picks, setPicks] = useState<RadarPickItem[]>([]);
  const [loadingPicks, setLoadingPicks] = useState(true);
  const [scopeFilter, setScopeFilter] = useState<'all' | 'team' | 'player'>('all');
  const [strategyFilter, setStrategyFilter] = useState<'all' | 'safe' | 'value'>('safe');
  const [minConf, setMinConf] = useState<number>(65);

  // Hot Streaks state
  const [streaks, setStreaks] = useState<HotStreakItem[]>([]);
  const [loadingStreaks, setLoadingStreaks] = useState(false);
  const [streaksLoaded, setStreaksLoaded] = useState(false);
  const [streakScope, setStreakScope] = useState<'all' | 'player' | 'team'>('all');

  // Effectiveness Audit state
  const [auditDays, setAuditDays] = useState<7 | 14 | 30>(14);
  const [audit, setAudit] = useState<ModelEffectivenessAudit | null>(null);
  const [loadingAudit, setLoadingAudit] = useState(false);

  const [refreshing, setRefreshing] = useState(false);

  const loadPicks = useCallback(
    async (force = false) => {
      if (leagues.length === 0) return;
      setLoadingPicks(true);
      try {
        const res = await fetchCrossLeagueTopPicks(leagues, sportFilter, force);
        setPicks(res);
      } finally {
        setLoadingPicks(false);
      }
    },
    [leagues, sportFilter],
  );

  const loadStreaks = useCallback(
    async (force = false) => {
      if (leagues.length === 0) return;
      setLoadingStreaks(true);
      try {
        const res = await fetchHotStreaks(leagues, sportFilter, force);
        setStreaks(res);
        setStreaksLoaded(true);
      } finally {
        setLoadingStreaks(false);
      }
    },
    [leagues, sportFilter],
  );

  const loadAudit = useCallback(
    async (force = false) => {
      if (leagues.length === 0) return;
      setLoadingAudit(true);
      try {
        const res = await fetchModelEffectivenessAudit(leagues, auditDays, force);
        setAudit(res);
      } finally {
        setLoadingAudit(false);
      }
    },
    [leagues, auditDays],
  );

  useEffect(() => {
    void loadPicks(false);
  }, [loadPicks]);

  useEffect(() => {
    if (subTab === 'streaks') {
      void loadStreaks(false);
    }
  }, [subTab, loadStreaks]);

  useEffect(() => {
    if (subTab === 'audit') {
      void loadAudit(false);
    }
  }, [subTab, loadAudit]);

  const handleRefreshActive = async () => {
    setRefreshing(true);
    clearRadarCaches();
    try {
      if (subTab === 'picks') await loadPicks(true);
      else if (subTab === 'streaks') await loadStreaks(true);
      else await loadAudit(true);
    } finally {
      setRefreshing(false);
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const order: RadarSubTab[] = ['picks', 'streaks', 'audit'];
    const refs = { picks: picksTabRef, streaks: streaksTabRef, audit: auditTabRef };
    const idx = order.indexOf(subTab);
    let next: RadarSubTab | null = null;
    if (e.key === 'ArrowRight') next = order[(idx + 1) % order.length];
    else if (e.key === 'ArrowLeft') next = order[(idx - 1 + order.length) % order.length];
    else if (e.key === 'Home') next = order[0];
    else if (e.key === 'End') next = order[order.length - 1];

    if (next) {
      e.preventDefault();
      setSubTab(next);
      refs[next].current?.focus();
    }
  };

  const filteredPicks = useMemo(() => {
    return picks.filter((item) => {
      if (scopeFilter !== 'all' && item.prop.scope !== scopeFilter) return false;
      if (strategyFilter !== 'all') {
        const st = item.prop.strategy ?? 'value';
        if (st !== strategyFilter) return false;
      }
      if (item.prop.confidence < minConf) return false;
      return true;
    });
  }, [picks, scopeFilter, strategyFilter, minConf]);

  const filteredStreaks = useMemo(() => {
    return streaks.filter((s) => streakScope === 'all' || s.scope === streakScope);
  }, [streaks, streakScope]);

  const handleOpenTeamStreak = async (s: HotStreakItem) => {
    if (s.teamObj) {
      onSelectTeam(s.teamObj, s.sport);
      return;
    }
    const { data } = await supabase
      .from('teams')
      .select('*')
      .eq('id', s.entityId)
      .maybeSingle();
    if (data) {
      onSelectTeam(data as Team, s.sport);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Hero Header */}
      <section className="sb-card rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-blue-300">
              <Radar className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Radar Multi-Liga · NBA + Fútbol
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-white mt-0.5">
              Top Picks del Día, Rachas Calientes y Efectividad
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Las mejores oportunidades estadísticas de todas las ligas en un solo lugar, sin cambiar competición por competición.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {subTab !== 'audit' && (
              <div
                role="group"
                aria-label="Filtrar deporte en Radar"
                className="inline-flex items-center rounded-lg bg-[#0b0d11] border border-white/[0.1] p-0.5"
              >
                {(
                  [
                    { key: 'all', label: 'Todos' },
                    { key: 'basketball', label: 'NBA' },
                    { key: 'football', label: 'Fútbol' },
                  ] as const
                ).map((sp) => (
                  <button
                    key={sp.key}
                    type="button"
                    aria-pressed={sportFilter === sp.key}
                    onClick={() => setSportFilter(sp.key)}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                      sportFilter === sp.key
                        ? 'cv-tab-active'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {sp.label}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              disabled={refreshing || loadingPicks || loadingStreaks || loadingAudit}
              onClick={() => void handleRefreshActive()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-xs font-semibold text-slate-200 disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Recalcular</span>
            </button>
          </div>
        </div>

        {/* Accessible Tablist with bottom border underline (WCAG 1.4.1) */}
        <div
          role="tablist"
          aria-label="Secciones del Radar"
          onKeyDown={handleTabKeyDown}
          className="flex items-center gap-5 border-b border-white/[0.08] overflow-x-auto no-scrollbar"
        >
          <button
            ref={picksTabRef}
            id={picksTabId}
            type="button"
            role="tab"
            aria-selected={subTab === 'picks'}
            tabIndex={subTab === 'picks' ? 0 : -1}
            onClick={() => setSubTab('picks')}
            className={`pb-2.5 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors ${
              subTab === 'picks'
                ? 'text-white border-b-2 border-blue-400'
                : 'text-slate-400 hover:text-slate-200 border-b-2 border-transparent'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Top Picks Hoy</span>
            {!loadingPicks && (
              <span className="px-1.5 py-0.5 rounded bg-white/[0.08] text-[10px] font-bold tabular-nums text-slate-100">
                {filteredPicks.length}
              </span>
            )}
          </button>

          <button
            ref={streaksTabRef}
            id={streaksTabId}
            type="button"
            role="tab"
            aria-selected={subTab === 'streaks'}
            tabIndex={subTab === 'streaks' ? 0 : -1}
            onClick={() => setSubTab('streaks')}
            className={`pb-2.5 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors ${
              subTab === 'streaks'
                ? 'text-white border-b-2 border-blue-400'
                : 'text-slate-400 hover:text-slate-200 border-b-2 border-transparent'
            }`}
          >
            <Flame className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Rachas Calientes</span>
            {streaksLoaded && (
              <span className="px-1.5 py-0.5 rounded bg-white/[0.08] text-[10px] font-bold tabular-nums text-slate-100">
                {filteredStreaks.length}
              </span>
            )}
          </button>

          <button
            ref={auditTabRef}
            id={auditTabId}
            type="button"
            role="tab"
            aria-selected={subTab === 'audit'}
            tabIndex={subTab === 'audit' ? 0 : -1}
            onClick={() => setSubTab('audit')}
            className={`pb-2.5 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors ${
              subTab === 'audit'
                ? 'text-white border-b-2 border-blue-400'
                : 'text-slate-400 hover:text-slate-200 border-b-2 border-transparent'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Efectividad Verificada</span>
          </button>
        </div>
      </section>

      {/* PANEL 1: TOP PICKS HOY */}
      <div role="tabpanel" aria-labelledby={picksTabId} hidden={subTab !== 'picks'}>
        {subTab === 'picks' && (
          <div className="space-y-3">
            {/* Filters Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { key: 'safe', label: 'Líneas Seguras' },
                    { key: 'value', label: 'Cuota / Valor' },
                    { key: 'all', label: 'Todas' },
                  ] as const
                ).map((st) => (
                  <button
                    key={st.key}
                    type="button"
                    aria-pressed={strategyFilter === st.key}
                    onClick={() => setStrategyFilter(st.key)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      strategyFilter === st.key
                        ? 'cv-tab-active border-transparent'
                        : 'bg-[#12151c] text-slate-300 border-white/[0.08] hover:text-white'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}

                <span className="h-4 w-px bg-white/[0.1] mx-1 hidden sm:inline-block" aria-hidden="true" />

                {(
                  [
                    { key: 'all', label: 'Todo', icon: null },
                    { key: 'team', label: 'Equipos', icon: Shield },
                    { key: 'player', label: 'Jugadores', icon: User },
                  ] as const
                ).map((sc) => {
                  const Icon = sc.icon;
                  return (
                    <button
                      key={sc.key}
                      type="button"
                      aria-pressed={scopeFilter === sc.key}
                      onClick={() => setScopeFilter(sc.key)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                        scopeFilter === sc.key
                          ? 'cv-tab-active border-transparent'
                          : 'bg-[#12151c] text-slate-300 border-white/[0.08] hover:text-white'
                      }`}
                    >
                      {Icon && <Icon className="w-3 h-3" aria-hidden="true" />}
                      <span>{sc.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5 text-xs">
                <span className="text-slate-400 font-medium">Confianza mín:</span>
                {[55, 65, 72, 78].map((val) => (
                  <button
                    key={val}
                    type="button"
                    aria-pressed={minConf === val}
                    onClick={() => setMinConf(val)}
                    className={`px-2 py-1 rounded-md text-[11px] font-bold tabular-nums border ${
                      minConf === val
                        ? 'bg-blue-500/20 text-blue-200 border-blue-400/50'
                        : 'bg-[#12151c] text-slate-400 border-white/[0.08] hover:text-white'
                    }`}
                  >
                    {val}%+
                  </button>
                ))}
              </div>
            </div>

            {loadingPicks ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <div key={i} className="h-44 rounded-xl bg-white/[0.04] animate-pulse" />
                ))}
              </div>
            ) : filteredPicks.length === 0 ? (
              <div className="sb-card rounded-xl p-8 text-center space-y-2">
                <div className="text-sm font-bold text-white">
                  No se encontraron picks con este filtro
                </div>
                <p className="text-xs text-slate-400">
                  Prueba bajando la confianza mínima o cambiando entre Líneas Seguras y Todas.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setStrategyFilter('all');
                    setScopeFilter('all');
                    setMinConf(55);
                  }}
                  className="mt-2 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-white border border-white/[0.12]"
                >
                  Restablecer filtros
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredPicks.slice(0, 36).map((item) => {
                  const { game, prop, league, sport, context } = item;
                  const locked = !isPro && isHighProbabilityProp(prop.confidence);
                  const inSlip = slipLegKeys.has(buildParlayLegKey(game.id, prop.id));
                  const matchup =
                    sport === 'football'
                      ? `${game.home_team.abbreviation} vs ${game.away_team.abbreviation}`
                      : `${game.away_team.abbreviation} @ ${game.home_team.abbreviation}`;

                  return (
                    <article
                      key={item.id}
                      className={`sb-card rounded-xl p-3.5 space-y-2.5 border transition-colors ${
                        inSlip ? 'border-blue-400/50' : 'border-white/[0.08] hover:border-white/[0.16]'
                      }`}
                    >
                      {/* Top Match & League Strip */}
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {league.logo_url && (
                            <img
                              src={league.logo_url}
                              alt=""
                              aria-hidden="true"
                              className="w-4 h-4 object-contain shrink-0"
                            />
                          )}
                          <span className="font-semibold text-slate-300 truncate">
                            {league.short_name}
                          </span>
                          <span className="text-slate-600">·</span>
                          <span className="font-bold text-slate-100 shrink-0">{matchup}</span>
                        </div>
                        <span
                          className={`shrink-0 px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            game.status === 'live'
                              ? 'bg-red-500/15 text-red-300 border border-red-500/30'
                              : 'bg-white/[0.05] text-slate-400 border border-white/[0.08]'
                          }`}
                        >
                          {game.status === 'live'
                            ? `EN VIVO ${game.away_score}-${game.home_score}`
                            : formatShortDate(game.game_date)}
                        </span>
                      </div>

                      {/* Subject + Pick + Odds */}
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white/[0.05] text-slate-300 border border-white/[0.08]">
                              {prop.scope === 'team' ? 'Equipo' : 'Jugador'}
                            </span>
                            <h3 className="text-sm font-bold text-white truncate">
                              {prop.subjectName}
                            </h3>
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                            {prop.marketLabel}
                          </div>
                        </div>

                        <div className="text-right shrink-0 tabular-nums space-y-1">
                          {locked ? (
                            <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded sb-pro-pill">
                              <Lock className="w-3 h-3" aria-hidden="true" />
                              Plan Pro
                            </span>
                          ) : (
                            <span
                              className={`inline-block text-xs font-bold px-2.5 py-0.5 rounded ${
                                prop.pick === 'OVER' || prop.pick === 'DC'
                                  ? 'sb-neon-over'
                                  : prop.pick === 'UNDER'
                                    ? 'sb-neon-under'
                                    : 'bg-white/[0.08] text-slate-100 border border-white/[0.14]'
                              }`}
                            >
                              {prop.pickLabel}
                            </span>
                          )}
                          <div className="text-[11px] font-semibold text-slate-300">
                            Cuota <strong className="text-white">{prop.estimatedMultiplier.toFixed(2)}x</strong> ·{' '}
                            <strong className={toneTextForPct(prop.confidence)}>{prop.confidence}%</strong>
                          </div>
                        </div>
                      </div>

                      {/* Confidence Bar */}
                      <progress
                        className="cv-eff-progress"
                        max={100}
                        value={prop.confidence}
                        aria-label={`Confianza ${prop.confidence}%`}
                        style={{ '--cv-eff-fill': fillColorForPct(prop.confidence) } as React.CSSProperties}
                      />

                      {/* Rationale & Badges */}
                      {!locked ? (
                        <div className="space-y-1.5">
                          <p className="text-[11px] text-slate-300 leading-relaxed line-clamp-2">
                            {prop.statSummary}
                          </p>
                          {prop.contextBadges.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {prop.contextBadges.slice(0, 3).map((b, i) => (
                                <span
                                  key={`${b.label}_${i}`}
                                  className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-white/[0.04] text-slate-300 border border-white/[0.08] tabular-nums"
                                >
                                  {b.label}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      ) : (
                        <p className="text-[11px] text-slate-400">
                          Pick de alta probabilidad ({PRO_CONFIDENCE_THRESHOLD}%+). Incluido en Plan Pro.
                        </p>
                      )}

                      {/* Action Footer */}
                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/[0.06]">
                        <button
                          type="button"
                          onClick={() =>
                            locked
                              ? onOpenProModal()
                              : onOpenPropAnalysis({ game, prop, context }, sport)
                          }
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-300 hover:text-blue-200"
                        >
                          <span>{locked ? 'Ver Plan Pro' : 'Abrir análisis completo'}</span>
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </button>

                        {!locked && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                downloadPickShareCard({
                                  sport,
                                  leagueName: league.short_name,
                                  matchup,
                                  subjectName: prop.subjectName,
                                  marketLabel: prop.marketLabel,
                                  pickLabel: prop.pickLabel,
                                  confidence: prop.confidence,
                                  multiplier: prop.estimatedMultiplier,
                                  statSummary: prop.statSummary,
                                })
                              }
                              className="inline-flex items-center justify-center p-1.5 rounded-lg border bg-white/[0.05] text-slate-300 border-white/[0.1] hover:text-white hover:bg-white/[0.12] transition-colors"
                              aria-label={`Descargar PNG del pick ${prop.subjectName}`}
                              title="Descargar Pick en PNG"
                            >
                              <Download className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            {onToggleSavePick && (() => {
                              const saved = Boolean(savedPickKeys?.has(buildParlayLegKey(game.id, prop.id)));
                              return (
                                <button
                                  type="button"
                                  aria-pressed={saved}
                                  onClick={() => onToggleSavePick(game, prop, sport, league.short_name)}
                                  className={`inline-flex items-center justify-center p-1.5 rounded-lg border transition-colors ${
                                    saved
                                      ? 'bg-amber-500/18 text-amber-200 border-amber-400/45 hover:bg-amber-500/28'
                                      : 'bg-white/[0.05] text-slate-300 border-white/[0.1] hover:text-white hover:bg-white/[0.12]'
                                  }`}
                                  aria-label={saved ? 'Quitar pick de Mi Lista' : 'Guardar pick en Mi Lista'}
                                  title={saved ? 'Guardado en Mi Lista' : 'Guardar en Mi Lista'}
                                >
                                  <Bookmark
                                    className={`w-3.5 h-3.5 ${saved ? 'fill-amber-300 text-amber-300' : ''}`}
                                    aria-hidden="true"
                                  />
                                </button>
                              );
                            })()}
                            <button
                              type="button"
                              aria-pressed={inSlip}
                              onClick={() => onToggleSlipLeg(game, prop, sport, league.short_name)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors ${
                                inSlip
                                  ? 'bg-blue-500/20 text-blue-200 border-blue-400/50 hover:bg-blue-500/30'
                                  : 'bg-white/[0.06] text-slate-100 border-white/[0.12] hover:bg-white/[0.14]'
                              }`}
                            >
                              {inSlip ? (
                                <>
                                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>En boleto</span>
                                </>
                              ) : (
                                <>
                                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Boleto</span>
                                </>
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* PANEL 2: RACHAS CALIENTES */}
      <div role="tabpanel" aria-labelledby={streaksTabId} hidden={subTab !== 'streaks'}>
        {subTab === 'streaks' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { key: 'all', label: 'Todos' },
                    { key: 'player', label: 'Jugadores' },
                    { key: 'team', label: 'Equipos' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    aria-pressed={streakScope === f.key}
                    onClick={() => setStreakScope(f.key)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      streakScope === f.key
                        ? 'cv-tab-active border-transparent'
                        : 'bg-[#12151c] text-slate-300 border-white/[0.08] hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-slate-400">
                Rachas reales ≥75% en los últimos 4 a 7 partidos jugados
              </span>
            </div>

            {loadingStreaks ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <div key={i} className="h-36 rounded-xl bg-white/[0.04] animate-pulse" />
                ))}
              </div>
            ) : filteredStreaks.length === 0 ? (
              <div className="sb-card rounded-xl p-8 text-center text-xs text-slate-400">
                No se encontraron rachas activas para este filtro.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {filteredStreaks.map((s) => (
                  <div
                    key={s.streakId}
                    className="sb-card rounded-xl border border-white/[0.08] hover:border-white/[0.2] transition-colors flex flex-col justify-between overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        s.scope === 'player'
                          ? onSelectPlayer(s.entityId, s.sport)
                          : void handleOpenTeamStreak(s)
                      }
                      className="p-3.5 pb-2.5 text-left space-y-2.5 w-full"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {s.scope === 'player' ? (
                            <PlayerAvatar
                              src={s.avatarUrl}
                              name={s.entityName}
                              fallbackText={s.teamAbbr}
                              className="w-10 h-10 rounded-lg bg-[#0b0d11] border border-white/[0.1] shrink-0 flex items-center justify-center overflow-hidden"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-lg bg-[#0b0d11] border border-white/[0.1] p-1.5 shrink-0 flex items-center justify-center">
                              {s.avatarUrl ? (
                                <img
                                  src={s.avatarUrl}
                                  alt={s.entityName}
                                  className="w-full h-full object-contain"
                                />
                              ) : (
                                <Shield className="w-4 h-4 text-slate-400" aria-hidden="true" />
                              )}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-white truncate">
                              {s.entityName}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {s.teamAbbr} · {s.leagueName}
                            </div>
                          </div>
                        </div>

                        <div className="text-right shrink-0 tabular-nums">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-xs font-extrabold">
                            {s.hits}/{s.total}
                          </span>
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            {s.hitRatePct.toFixed(0)}% acierto
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-300">
                          <Flame className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          {s.metricLabel}
                        </span>
                        {s.consecutiveHits >= 3 && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-200 border border-amber-500/30 tabular-nums">
                            {s.consecutiveHits} seguidos
                          </span>
                        )}
                      </div>
                    </button>

                    {/* Last Games Numeric Strip + Share PNG */}
                    <div className="px-3.5 pb-3 pt-2 border-t border-white/[0.06] flex items-center justify-between gap-2 text-[11px] tabular-nums">
                      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                        {s.recentValues.slice(0, 6).map((v, idx) => (
                          <span
                            key={`${s.streakId}_${idx}`}
                            className="px-1.5 py-0.5 rounded bg-[#0b0d11] border border-white/[0.08] font-bold text-slate-200"
                          >
                            {Number.isInteger(v) ? v : v.toFixed(1)}
                          </span>
                        ))}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-slate-400">
                          Prom. <strong className="text-white">{s.avgValue.toFixed(1)}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            downloadStreakShareCard({
                              entityName: s.entityName,
                              teamAbbr: s.teamAbbr,
                              leagueName: s.leagueName,
                              metricLabel: s.metricLabel,
                              hits: s.hits,
                              total: s.total,
                              hitRatePct: s.hitRatePct,
                              consecutiveHits: s.consecutiveHits,
                              avgValue: s.avgValue,
                              recentValues: s.recentValues,
                            })
                          }
                          className="p-1 rounded-md bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.1] text-slate-300 hover:text-white"
                          aria-label={`Descargar PNG de racha de ${s.entityName}`}
                          title="Compartir racha en PNG"
                        >
                          <Download className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* PANEL 3: EFECTIVIDAD HISTORICA VERIFICADA */}
      <div role="tabpanel" aria-labelledby={auditTabId} hidden={subTab !== 'audit'}>
        {subTab === 'audit' && (
          <div className="space-y-4">
            {/* Period Selector */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {([7, 14, 30] as const).map((days) => (
                  <button
                    key={days}
                    type="button"
                    aria-pressed={auditDays === days}
                    onClick={() => setAuditDays(days)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      auditDays === days
                        ? 'cv-tab-active border-transparent'
                        : 'bg-[#12151c] text-slate-300 border-white/[0.08] hover:text-white'
                    }`}
                  >
                    Últimos {days} días
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-slate-400">
                Auditoría real contra box scores y marcadores oficiales finalizados
              </span>
            </div>

            {loadingAudit || !audit ? (
              <div className="space-y-3">
                <div className="h-28 rounded-xl bg-white/[0.04] animate-pulse" />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="h-48 rounded-xl bg-white/[0.04] animate-pulse" />
                  <div className="h-48 rounded-xl bg-white/[0.04] animate-pulse" />
                </div>
              </div>
            ) : audit.overall.evaluated === 0 ? (
              <div className="sb-card rounded-xl p-8 text-center text-xs text-slate-400">
                Aún no hay suficientes partidos finalizados en este rango para generar la auditoría.
              </div>
            ) : (
              <>
                {/* Top Overall Verified KPI Card */}
                <div className="sb-card rounded-xl p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-300">
                        <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                        Efectividad Global Verificada ({audit.daysBack} días)
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
                        {audit.overall.won} aciertos de {audit.overall.evaluated} props evaluados en{' '}
                        <strong className="text-slate-200">{audit.gamesAudited} partidos finalizados</strong>
                        {audit.overall.push + audit.overall.dnp > 0
                          ? ` (${audit.overall.push + audit.overall.dnp} empates/DNP excluidos)`
                          : ''}
                      </p>
                    </div>
                    <div className="text-right tabular-nums">
                      <div className={`text-3xl font-extrabold leading-none ${toneTextForPct(audit.overall.pct)}`}>
                        {audit.overall.pct != null ? `${audit.overall.pct}%` : '—'}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1">Tasa de acierto real</div>
                    </div>
                  </div>
                  <progress
                    className="cv-eff-progress"
                    max={Math.max(1, audit.overall.evaluated)}
                    value={audit.overall.won}
                    aria-label={`Efectividad global del modelo: ${audit.overall.pct ?? 0}%`}
                    style={{ '--cv-eff-fill': fillColorForPct(audit.overall.pct) } as React.CSSProperties}
                  />
                </div>

                {/* Breakdowns Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {/* Sport + Strategy + Confidence Calibration */}
                  <div className="sb-card rounded-xl p-4 space-y-4">
                    <div className="space-y-3">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                        <TrendingUp className="w-3.5 h-3.5 text-blue-400" aria-hidden="true" />
                        Por Deporte y Estrategia
                      </h3>
                      <div className="space-y-2.5">
                        {audit.bySport.map((b) => (
                          <AccuracyBucketRow key={b.key} bucket={b} />
                        ))}
                      </div>
                      <div className="pt-2 border-t border-white/[0.06] space-y-2.5">
                        {audit.byStrategy.map((b) => (
                          <AccuracyBucketRow key={b.key} bucket={b} />
                        ))}
                      </div>
                    </div>

                    <div className="pt-3 border-t border-white/[0.08] space-y-2.5">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                        Calibración por Nivel de Confianza
                      </h4>
                      {audit.byTier.map((b) => (
                        <AccuracyBucketRow key={b.key} bucket={b} />
                      ))}
                    </div>
                  </div>

                  {/* Market Category Breakdown */}
                  <div className="sb-card rounded-xl p-4 space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                      <BarChart3 className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                      Efectividad por Tipo de Mercado
                    </h3>
                    <div className="space-y-3">
                      {audit.byMarket.map((b) => (
                        <AccuracyBucketRow key={b.key} bucket={b} />
                      ))}
                    </div>
                  </div>
                </div>

                {/* Audited Matches Log */}
                <div className="sb-card rounded-xl p-4 space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                    Partidos auditados ({audit.auditedGames.length})
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {audit.auditedGames.map((row) => (
                      <button
                        key={row.game.id}
                        type="button"
                        onClick={() => onSelectGame(row.game, row.sport)}
                        className="rounded-lg bg-[#0e1117] hover:bg-[#141923] border border-white/[0.08] px-3 py-2 flex items-center justify-between gap-2 text-left transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white truncate">
                            {row.sport === 'football'
                              ? `${row.game.home_team.short_name} ${row.game.home_score}-${row.game.away_score} ${row.game.away_team.short_name}`
                              : `${row.game.away_team.abbreviation} ${row.game.away_score} @ ${row.game.home_team.abbreviation} ${row.game.home_score}`}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">
                            {row.league.short_name} · {formatShortDate(row.game.game_date)}
                          </div>
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                          <div className={`text-xs font-extrabold ${toneTextForPct(row.pct)}`}>
                            {row.pct != null ? `${row.pct}%` : '—'}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {row.won}/{row.evaluated}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
