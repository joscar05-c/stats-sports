import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  Bookmark,
  Check,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  Shield,
  Star,
  Trash2,
  User,
  X,
  XCircle,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  fetchFollowedPlayersLiveStatus,
  fetchFollowedTeamsLiveStatus,
  isBrowserNotificationSupported,
  refreshSavedWatchPicks,
  requestWatchlistAlertPermission,
  type FollowedPlayer,
  type FollowedTeam,
  type PlayerLiveSnapshot,
  type SavedWatchPick,
  type TeamLiveSnapshot,
  type WatchlistState,
} from '../services/watchlistService';
import { buildParlayLegKey } from '../services/parlayService';
import type { Game, Team } from '../types/database';
import type { PropRecommendation } from '../utils/betting';
import { ModalDialog } from './ModalDialog';
import { PlayerAvatar } from './PlayerAvatar';

interface WatchlistModalProps {
  watchlist: WatchlistState;
  alertsEnabled: boolean;
  isSignedIn: boolean;
  slipLegKeys: Set<string>;
  onToggleAlerts: (enabled: boolean) => void;
  onUpdatePicksStatus: (picks: SavedWatchPick[]) => void;
  onRemovePick: (pickKey: string) => void;
  onRemoveTeam: (teamId: number) => void;
  onRemovePlayer: (playerId: number) => void;
  onToggleSlipLeg: (
    game: Game,
    prop: PropRecommendation,
    sport: 'basketball' | 'football',
    leagueName?: string,
  ) => void;
  onSelectGame: (game: Game, sport: 'basketball' | 'football') => void;
  onSelectTeam: (team: Team, sport: 'basketball' | 'football') => void;
  onSelectPlayer: (playerId: number, sport: 'basketball' | 'football') => void;
  onClose: () => void;
}

type WatchTab = 'picks' | 'teams' | 'players';

function formatCompactDate(isoDate: string): string {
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

function pickStatusStyle(pick: SavedWatchPick): { text: string; cls: string } {
  switch (pick.status) {
    case 'won':
      return {
        text: pick.statusLabel || 'SALIÓ',
        cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      };
    case 'lost':
      return {
        text: pick.statusLabel || 'NO SALIÓ',
        cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
      };
    case 'live':
      return {
        text: pick.statusLabel || 'EN VIVO',
        cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      };
    case 'push':
    case 'dnp':
      return {
        text: pick.statusLabel || (pick.status === 'dnp' ? 'DNP' : 'EMPATE'),
        cls: 'bg-white/[0.08] text-slate-300 border-white/[0.14]',
      };
    default:
      return {
        text: 'Pendiente',
        cls: 'bg-white/[0.05] text-slate-400 border-white/[0.1]',
      };
  }
}

export function WatchlistModal({
  watchlist,
  alertsEnabled,
  isSignedIn,
  slipLegKeys,
  onToggleAlerts,
  onUpdatePicksStatus,
  onRemovePick,
  onRemoveTeam,
  onRemovePlayer,
  onToggleSlipLeg,
  onSelectGame,
  onSelectTeam,
  onSelectPlayer,
  onClose,
}: WatchlistModalProps) {
  const uid = useId();
  const picksTabId = `${uid}-tab-picks`;
  const teamsTabId = `${uid}-tab-teams`;
  const playersTabId = `${uid}-tab-players`;
  const picksTabRef = useRef<HTMLButtonElement>(null);
  const teamsTabRef = useRef<HTMLButtonElement>(null);
  const playersTabRef = useRef<HTMLButtonElement>(null);

  const defaultTab: WatchTab =
    watchlist.picks.length > 0
      ? 'picks'
      : watchlist.teams.length > 0
        ? 'teams'
        : watchlist.players.length > 0
          ? 'players'
          : 'picks';

  const [activeTab, setActiveTab] = useState<WatchTab>(defaultTab);
  const [refreshing, setRefreshing] = useState(false);
  const [gamesById, setGamesById] = useState<Map<number, Game>>(new Map());
  const [teamLiveMap, setTeamLiveMap] = useState<Map<number, TeamLiveSnapshot>>(new Map());
  const [playerLiveMap, setPlayerLiveMap] = useState<Map<number, PlayerLiveSnapshot>>(new Map());
  const [notice, setNotice] = useState<string | null>(null);

  const notificationsSupported = isBrowserNotificationSupported();

  const refreshAllLiveData = useCallback(async () => {
    setRefreshing(true);
    try {
      const [picksRes, teamsRes, playersRes] = await Promise.all([
        refreshSavedWatchPicks(watchlist.picks),
        fetchFollowedTeamsLiveStatus(watchlist.teams),
        fetchFollowedPlayersLiveStatus(watchlist.players),
      ]);
      setGamesById(picksRes.gamesById);
      setTeamLiveMap(teamsRes);
      setPlayerLiveMap(playersRes);
      if (picksRes.updatedCount > 0) {
        onUpdatePicksStatus(picksRes.picks);
      }
    } finally {
      setRefreshing(false);
    }
  }, [watchlist.picks, watchlist.teams, watchlist.players, onUpdatePicksStatus]);

  useEffect(() => {
    void refreshAllLiveData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const picksSummary = useMemo(() => {
    let won = 0;
    let lost = 0;
    let live = 0;
    for (const p of watchlist.picks) {
      if (p.status === 'won') won += 1;
      else if (p.status === 'lost') lost += 1;
      else if (p.status === 'live') live += 1;
    }
    const decided = won + lost;
    return {
      won,
      lost,
      live,
      decided,
      pct: decided > 0 ? Math.round((won / decided) * 100) : null,
    };
  }, [watchlist.picks]);

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const order: WatchTab[] = ['picks', 'teams', 'players'];
    const refs = { picks: picksTabRef, teams: teamsTabRef, players: playersTabRef };
    const idx = order.indexOf(activeTab);
    let next: WatchTab | null = null;
    if (e.key === 'ArrowRight') next = order[(idx + 1) % order.length];
    else if (e.key === 'ArrowLeft') next = order[(idx - 1 + order.length) % order.length];
    else if (e.key === 'Home') next = order[0];
    else if (e.key === 'End') next = order[order.length - 1];

    if (next) {
      e.preventDefault();
      setActiveTab(next);
      refs[next].current?.focus();
    }
  };

  const handleToggleAlertsClick = async () => {
    setNotice(null);
    if (alertsEnabled) {
      onToggleAlerts(false);
      setNotice('Alertas desactivadas.');
      return;
    }
    const perm = await requestWatchlistAlertPermission();
    if (perm === 'granted') {
      onToggleAlerts(true);
      setNotice('Alertas activadas: te avisaremos cuando se cumpla un pick guardado o inicie un partido seguido.');
    } else if (perm === 'unsupported') {
      setNotice('Tu navegador actual no soporta notificaciones nativas.');
    } else {
      setNotice('Permiso de notificaciones bloqueado en el navegador. Habilítalo en los ajustes del sitio.');
    }
  };

  const handleOpenTeam = async (ft: FollowedTeam) => {
    const snap = teamLiveMap.get(ft.teamId);
    if (snap?.teamObj) {
      onClose();
      onSelectTeam(snap.teamObj, ft.sport);
      return;
    }
    const { data } = await supabase
      .from('teams')
      .select('*')
      .eq('id', ft.teamId)
      .maybeSingle();
    if (data) {
      onClose();
      onSelectTeam(data as Team, ft.sport);
    }
  };

  const handleOpenPlayer = (fp: FollowedPlayer) => {
    onClose();
    onSelectPlayer(fp.playerId, fp.sport);
  };

  const handleOpenPickGame = async (pk: SavedWatchPick) => {
    const existing = gamesById.get(pk.gameId);
    if (existing) {
      onClose();
      onSelectGame(existing, pk.sport);
      return;
    }
    const { data } = await supabase
      .from('games')
      .select(`
        id, league_id, season_id, game_date, tipoff_at, status, status_detail,
        period, clock, home_team_id, away_team_id, home_score, away_score,
        home_linescores, away_linescores, venue, odds, sport_stats,
        home_team:teams!games_home_team_id_fkey(*),
        away_team:teams!games_away_team_id_fkey(*)
      `)
      .eq('id', pk.gameId)
      .maybeSingle();
    if (data) {
      onClose();
      onSelectGame(data as unknown as Game, pk.sport);
    }
  };

  return (
    <ModalDialog
      onClose={onClose}
      ariaLabelledBy="watchlist-modal-title"
      maxWidthCss="44rem"
      borderClass="border border-white/[0.12]"
    >
      {(requestClose) => (
        <div className="flex flex-col flex-1 min-h-0">
          {/* Header */}
          <div className="px-5 pt-4 pb-0 border-b border-white/[0.08] bg-[#12151c]">
            <div className="flex items-start justify-between gap-3 pb-3">
              <div className="min-w-0">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                  <Star className="w-3.5 h-3.5 fill-amber-300/30" aria-hidden="true" />
                  Mi Lista · Seguimiento {isSignedIn ? 'Sincronizado' : 'Local'}
                </div>
                <h1 id="watchlist-modal-title" className="text-lg sm:text-xl font-bold text-white mt-0.5 truncate">
                  Favoritos y Picks Guardados
                </h1>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {notificationsSupported && (
                  <button
                    type="button"
                    aria-pressed={alertsEnabled}
                    onClick={() => void handleToggleAlertsClick()}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      alertsEnabled
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                        : 'bg-white/[0.05] text-slate-300 border-white/[0.1] hover:text-white'
                    }`}
                    title="Activar o desactivar alertas cuando se cumpla un pick o empiece un partido seguido"
                  >
                    {alertsEnabled ? (
                      <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <BellOff className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span className="hidden sm:inline">
                      {alertsEnabled ? 'Alertas ON' : 'Alertas'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={refreshing}
                  onClick={() => void refreshAllLiveData()}
                  className="p-1.5 rounded-lg bg-white/[0.05] text-slate-300 hover:text-white border border-white/[0.1] disabled:opacity-50"
                  aria-label="Actualizar estado en vivo"
                  title="Actualizar marcadores y resultados"
                >
                  <RefreshCw
                    className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                </button>

                <button
                  type="button"
                  onClick={requestClose}
                  className="p-1.5 rounded-full bg-white/[0.05] text-slate-400 hover:text-white border border-white/[0.08]"
                  aria-label="Cerrar Mi Lista"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Accessible Tablist with bottom border underline (WCAG 1.4.1) */}
            <div
              role="tablist"
              aria-label="Categorías de Mi Lista"
              onKeyDown={handleTabKeyDown}
              className="flex items-center gap-5 overflow-x-auto no-scrollbar"
            >
              <button
                ref={picksTabRef}
                id={picksTabId}
                type="button"
                role="tab"
                aria-selected={activeTab === 'picks'}
                tabIndex={activeTab === 'picks' ? 0 : -1}
                onClick={() => setActiveTab('picks')}
                className={`pb-2.5 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors ${
                  activeTab === 'picks'
                    ? 'text-white border-b-2 border-amber-400'
                    : 'text-slate-400 hover:text-slate-200 border-b-2 border-transparent'
                }`}
              >
                <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Picks</span>
                <span className="px-1.5 py-0.5 rounded bg-white/[0.08] text-[10px] font-bold tabular-nums text-slate-100">
                  {watchlist.picks.length}
                </span>
              </button>

              <button
                ref={teamsTabRef}
                id={teamsTabId}
                type="button"
                role="tab"
                aria-selected={activeTab === 'teams'}
                tabIndex={activeTab === 'teams' ? 0 : -1}
                onClick={() => setActiveTab('teams')}
                className={`pb-2.5 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors ${
                  activeTab === 'teams'
                    ? 'text-white border-b-2 border-amber-400'
                    : 'text-slate-400 hover:text-slate-200 border-b-2 border-transparent'
                }`}
              >
                <Shield className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Equipos</span>
                <span className="px-1.5 py-0.5 rounded bg-white/[0.08] text-[10px] font-bold tabular-nums text-slate-100">
                  {watchlist.teams.length}
                </span>
              </button>

              <button
                ref={playersTabRef}
                id={playersTabId}
                type="button"
                role="tab"
                aria-selected={activeTab === 'players'}
                tabIndex={activeTab === 'players' ? 0 : -1}
                onClick={() => setActiveTab('players')}
                className={`pb-2.5 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors ${
                  activeTab === 'players'
                    ? 'text-white border-b-2 border-amber-400'
                    : 'text-slate-400 hover:text-slate-200 border-b-2 border-transparent'
                }`}
              >
                <User className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Jugadores</span>
                <span className="px-1.5 py-0.5 rounded bg-white/[0.08] text-[10px] font-bold tabular-nums text-slate-100">
                  {watchlist.players.length}
                </span>
              </button>
            </div>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-auto sb-scroller p-4 sm:p-5 space-y-4">
            {notice && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-lg bg-blue-500/10 border border-blue-500/30 px-3 py-2 text-xs text-blue-200 flex items-center justify-between gap-2"
              >
                <span>{notice}</span>
                <button
                  type="button"
                  onClick={() => setNotice(null)}
                  className="text-slate-300 hover:text-white shrink-0"
                  aria-label="Cerrar aviso"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            {/* TAB 1: SAVED PICKS */}
            <div role="tabpanel" aria-labelledby={picksTabId} hidden={activeTab !== 'picks'}>
              {activeTab === 'picks' && (
                <div className="space-y-3">
                  {watchlist.picks.length > 0 && picksSummary.decided > 0 && (
                    <div className="rounded-xl bg-[#0e1117] border border-white/[0.08] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                      <span className="text-slate-300 font-medium">
                        Efectividad de tus picks guardados:
                      </span>
                      <span className="inline-flex items-center gap-2">
                        <span className="text-emerald-300 font-bold">{picksSummary.won} salieron</span>
                        <span className="text-slate-600">·</span>
                        <span className="text-rose-300 font-bold">{picksSummary.lost} fallaron</span>
                        <span className="px-2 py-0.5 rounded bg-white/[0.08] text-white font-extrabold">
                          {picksSummary.pct}%
                        </span>
                      </span>
                    </div>
                  )}

                  {watchlist.picks.length === 0 ? (
                    <div className="rounded-xl bg-[#0e1117] border border-white/[0.08] p-8 text-center space-y-2">
                      <Bookmark className="w-6 h-6 text-slate-400 mx-auto" aria-hidden="true" />
                      <div className="text-sm font-bold text-white">Sin picks guardados aún</div>
                      <p className="text-xs text-slate-400 max-w-sm mx-auto">
                        Guarda cualquier prop desde el <strong>Radar</strong> o el <strong>Análisis de Prop</strong> para darle seguimiento en vivo y ver si se cumple.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {watchlist.picks.map((pk) => {
                        const st = pickStatusStyle(pk);
                        const gm = gamesById.get(pk.gameId);
                        const inSlip = slipLegKeys.has(buildParlayLegKey(pk.gameId, pk.prop.id));

                        return (
                          <div
                            key={pk.key}
                            className="rounded-xl bg-[#12151c] border border-white/[0.09] p-3 space-y-2"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-slate-400">
                                  <span className="font-semibold text-slate-200">{pk.matchupLabel}</span>
                                  {pk.leagueName && <span>· {pk.leagueName}</span>}
                                  <span>· {formatCompactDate(pk.gameDate)}</span>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                  {pk.status === 'won' ? (
                                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                                  ) : pk.status === 'lost' ? (
                                    <XCircle className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
                                  ) : null}
                                  <span className="text-sm font-bold text-white">
                                    {pk.prop.subjectName}
                                  </span>
                                  <span
                                    className={`text-[11px] font-bold px-2 py-0.5 rounded tabular-nums ${
                                      pk.prop.pick === 'OVER' || pk.prop.pick === 'DC'
                                        ? 'sb-neon-over'
                                        : pk.prop.pick === 'UNDER'
                                          ? 'sb-neon-under'
                                          : 'bg-white/[0.08] text-slate-100 border border-white/[0.14]'
                                    }`}
                                  >
                                    {pk.prop.pickLabel}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-400">
                                  {pk.prop.marketLabel} · Conf. {pk.prop.confidence}% · Cuota{' '}
                                  {pk.prop.estimatedMultiplier.toFixed(2)}x
                                </div>
                              </div>

                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded border uppercase tabular-nums shrink-0 ${st.cls}`}
                              >
                                {st.text}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                              <button
                                type="button"
                                onClick={() => void handleOpenPickGame(pk)}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-300 hover:text-blue-200"
                              >
                                <span>Ver partido</span>
                                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                              </button>

                              <div className="flex items-center gap-1.5">
                                {gm && (
                                  <button
                                    type="button"
                                    aria-pressed={inSlip}
                                    onClick={() =>
                                      onToggleSlipLeg(gm, pk.prop, pk.sport, pk.leagueName)
                                    }
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                                      inSlip
                                        ? 'bg-blue-500/20 text-blue-200 border-blue-400/50'
                                        : 'bg-white/[0.05] text-slate-200 border-white/[0.1] hover:bg-white/[0.12]'
                                    }`}
                                  >
                                    {inSlip ? (
                                      <>
                                        <Check className="w-3 h-3" aria-hidden="true" />
                                        <span>En boleto</span>
                                      </>
                                    ) : (
                                      <>
                                        <Plus className="w-3 h-3" aria-hidden="true" />
                                        <span>Boleto</span>
                                      </>
                                    )}
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => onRemovePick(pk.key)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-[11px] font-semibold text-rose-300"
                                  aria-label={`Quitar pick ${pk.prop.subjectName}`}
                                >
                                  <Trash2 className="w-3 h-3" aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* TAB 2: FOLLOWED TEAMS */}
            <div role="tabpanel" aria-labelledby={teamsTabId} hidden={activeTab !== 'teams'}>
              {activeTab === 'teams' && (
                <div className="space-y-2.5">
                  {watchlist.teams.length === 0 ? (
                    <div className="rounded-xl bg-[#0e1117] border border-white/[0.08] p-8 text-center space-y-2">
                      <Shield className="w-6 h-6 text-slate-400 mx-auto" aria-hidden="true" />
                      <div className="text-sm font-bold text-white">No sigues ningún equipo</div>
                      <p className="text-xs text-slate-400 max-w-sm mx-auto">
                        Abre la ficha de cualquier equipo o club y presiona <strong>Seguir</strong> para ver aquí su partido en vivo, próximo encuentro y último resultado.
                      </p>
                    </div>
                  ) : (
                    watchlist.teams.map((ft) => {
                      const snap = teamLiveMap.get(ft.teamId);
                      const nextGm = snap?.liveOrNextGame;
                      const lastGm = snap?.lastFinalGame;

                      return (
                        <div
                          key={ft.teamId}
                          className="rounded-xl bg-[#12151c] border border-white/[0.09] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <button
                            type="button"
                            onClick={() => void handleOpenTeam(ft)}
                            className="flex items-center gap-3 text-left min-w-0 flex-1 group"
                          >
                            <div className="w-11 h-11 rounded-xl bg-[#0b0d11] border border-white/[0.1] p-1.5 shrink-0 flex items-center justify-center">
                              {ft.logoUrl ? (
                                <img
                                  src={ft.logoUrl}
                                  alt={ft.abbreviation}
                                  className="w-full h-full object-contain"
                                />
                              ) : (
                                <Shield className="w-5 h-5 text-slate-400" aria-hidden="true" />
                              )}
                            </div>
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-bold text-white group-hover:text-blue-300 truncate">
                                  {ft.name}
                                </span>
                                <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-white/[0.06] text-slate-300 border border-white/[0.08] shrink-0">
                                  {ft.sport === 'football' ? 'Fútbol' : 'NBA'}
                                </span>
                              </div>
                              {refreshing && !snap ? (
                                <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                                  <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                                  Consultando calendario...
                                </span>
                              ) : nextGm ? (
                                <div className="text-[11px] text-slate-300 tabular-nums truncate">
                                  {nextGm.status === 'live' ? (
                                    <span className="text-red-300 font-bold">
                                      EN VIVO: {nextGm.away_team.abbreviation} {nextGm.away_score}-
                                      {nextGm.home_score} {nextGm.home_team.abbreviation}
                                    </span>
                                  ) : (
                                    <span>
                                      Próximo: <strong>{nextGm.away_team.abbreviation} @ {nextGm.home_team.abbreviation}</strong> ·{' '}
                                      {formatCompactDate(nextGm.game_date)}
                                    </span>
                                  )}
                                </div>
                              ) : lastGm ? (
                                <div className="text-[11px] text-slate-400 tabular-nums truncate">
                                  Último: {lastGm.away_team.abbreviation} {lastGm.away_score}-
                                  {lastGm.home_score} {lastGm.home_team.abbreviation} ({formatCompactDate(lastGm.game_date)})
                                </div>
                              ) : (
                                <div className="text-[11px] text-slate-400">
                                  Toca para ver estadísticas y partidos
                                </div>
                              )}
                            </div>
                          </button>

                          <div className="flex items-center gap-2 shrink-0 justify-end">
                            {nextGm && (
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onSelectGame(nextGm, ft.sport);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[11px] font-semibold text-slate-200"
                              >
                                {nextGm.status === 'live' ? 'Ver en vivo' : 'Ver cruce'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onRemoveTeam(ft.teamId)}
                              className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-300"
                              aria-label={`Dejar de seguir a ${ft.name}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {/* TAB 3: FOLLOWED PLAYERS */}
            <div role="tabpanel" aria-labelledby={playersTabId} hidden={activeTab !== 'players'}>
              {activeTab === 'players' && (
                <div className="space-y-2.5">
                  {watchlist.players.length === 0 ? (
                    <div className="rounded-xl bg-[#0e1117] border border-white/[0.08] p-8 text-center space-y-2">
                      <User className="w-6 h-6 text-slate-400 mx-auto" aria-hidden="true" />
                      <div className="text-sm font-bold text-white">No sigues ningún jugador</div>
                      <p className="text-xs text-slate-400 max-w-sm mx-auto">
                        Abre la ficha de cualquier jugador de NBA o Fútbol y toca <strong>Seguir</strong> para monitorear su última actuación aquí.
                      </p>
                    </div>
                  ) : (
                    watchlist.players.map((fp) => {
                      const snap = playerLiveMap.get(fp.playerId);
                      return (
                        <div
                          key={fp.playerId}
                          className="rounded-xl bg-[#12151c] border border-white/[0.09] p-3 flex items-center justify-between gap-3"
                        >
                          <button
                            type="button"
                            onClick={() => handleOpenPlayer(fp)}
                            className="flex items-center gap-3 text-left min-w-0 flex-1 group"
                          >
                            <PlayerAvatar
                              src={fp.headshotUrl}
                              name={fp.fullName}
                              fallbackText={fp.teamAbbr}
                              className="w-11 h-11 rounded-xl bg-[#0b0d11] border border-white/[0.1] overflow-hidden shrink-0 flex items-center justify-center"
                            />
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-bold text-white group-hover:text-blue-300 truncate">
                                  {fp.fullName}
                                </span>
                                <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-white/[0.06] text-slate-300 border border-white/[0.08] shrink-0">
                                  {fp.teamAbbr}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-300 tabular-nums truncate">
                                {snap ? (
                                  <>
                                    <span className="text-slate-400">Último partido: </span>
                                    <strong className="text-slate-100">{snap.lastLineSummary}</strong>
                                    {snap.lastGameDate && (
                                      <span className="text-slate-400">
                                        {' '}
                                        · {formatCompactDate(snap.lastGameDate)}
                                      </span>
                                    )}
                                  </>
                                ) : (
                                  <span className="text-slate-400">
                                    {fp.position ?? 'Jugador'} · {fp.sport === 'football' ? 'Fútbol' : 'NBA'}
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => onRemovePlayer(fp.playerId)}
                            className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-300 shrink-0"
                            aria-label={`Dejar de seguir a ${fp.fullName}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </ModalDialog>
  );
}
