import { useEffect, useMemo, useState } from 'react';
import { RotateCcw, SlidersHorizontal, TrendingUp, Trophy } from 'lucide-react';
import { fetchStandings } from '../services/basketballApi';
import type { Game, Team, TeamStanding } from '../types/database';
import {
  buildSimulatedStandings,
  fetchSeasonStandingsContext,
  type SeasonStandingsContext,
  type SimOutcome,
} from '../utils/standingsProjection';

interface StandingsViewProps {
  seasonId: number;
  sport?: 'basketball' | 'football';
  leagueSlug?: string;
  onSelectTeam: (team: Team, standing?: TeamStanding) => void;
  onSelectGame?: (game: Game) => void;
}

function formatMiniDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((dt.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Mañana';
  return dt.toLocaleDateString('es-PE', { day: '2-digit', month: 'short' }).replace('.', '');
}

const EURO_LEAGUE_SLUGS = new Set([
  'premier-league',
  'laliga',
  'serie-a',
  'bundesliga',
  'ligue-1',
]);

function formatGroupLabel(raw: string): string {
  return raw
    .replace(/^Eastern Conference$/i, 'Conferencia Este')
    .replace(/^Western Conference$/i, 'Conferencia Oeste')
    .replace(/^Semifinals\s*-\s*Group\s+/i, 'Cuadrangular ')
    .replace(/^Group\s+/i, 'Grupo ');
}

export function StandingsView({
  seasonId,
  sport = 'basketball',
  leagueSlug,
  onSelectTeam,
  onSelectGame,
}: StandingsViewProps) {
  const [standings, setStandings] = useState<TeamStanding[]>([]);
  const [seasonCtx, setSeasonCtx] = useState<SeasonStandingsContext | null>(null);
  const [conference, setConference] = useState<'East' | 'West'>('East');
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const [simPicks, setSimPicks] = useState<Record<number, SimOutcome>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setSelectedGroup(null);
    setSimPicks({});
    Promise.all([fetchStandings(seasonId), fetchSeasonStandingsContext(seasonId)])
      .then(([res, ctx]) => {
        if (!active) return;
        setStandings(res.data);
        setSeasonCtx(ctx);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [seasonId]);

  const footballGroups =
    sport === 'football'
      ? Array.from(
          new Set(
            standings
              .map((s) => s.conference)
              .filter((g): g is string => Boolean(g)),
          ),
        ).sort((a, b) => a.localeCompare(b))
      : [];
  const hasMultiGroups = sport === 'football' && footballGroups.length > 1;
  const activeGroup = hasMultiGroups
    ? selectedGroup && footballGroups.includes(selectedGroup)
      ? selectedGroup
      : footballGroups[0]
    : null;

  const baseRows = useMemo(
    () =>
      standings
        .filter((s) => {
          if (sport !== 'football') {
            return !s.conference || s.conference === conference;
          }
          if (hasMultiGroups && activeGroup) {
            return s.conference === activeGroup;
          }
          return true;
        })
        .sort((a, b) => (a.playoff_seed ?? 99) - (b.playoff_seed ?? 99)),
    [standings, sport, conference, hasMultiGroups, activeGroup],
  );

  const simRows = useMemo(
    () =>
      buildSimulatedStandings({
        rows: baseRows,
        sport,
        leagueSlug,
        context: seasonCtx,
        simPicks,
      }),
    [baseRows, sport, leagueSlug, seasonCtx, simPicks],
  );

  const tableTeamIds = useMemo(
    () => new Set(baseRows.map((r) => r.team_id)),
    [baseRows],
  );

  const simFixtures = useMemo(() => {
    const list = seasonCtx?.upcomingGames ?? [];
    return list
      .filter((g) => tableTeamIds.has(g.home_team_id) || tableTeamIds.has(g.away_team_id))
      .slice(0, 8);
  }, [seasonCtx, tableTeamIds]);

  const simCount = Object.keys(simPicks).length;

  const toggleSimPick = (gameId: number, outcome: SimOutcome) => {
    setSimPicks((prev) => {
      if (prev[gameId] === outcome) {
        const next = { ...prev };
        delete next[gameId];
        return next;
      }
      return { ...prev, [gameId]: outcome };
    });
  };

  const isUcl =
    leagueSlug === 'champions-league' ||
    leagueSlug === 'europa-league' ||
    leagueSlug === 'conference-league';
  const isLibertadores = leagueSlug === 'libertadores';
  const isSudamericana = leagueSlug === 'sudamericana';
  const isMls = leagueSlug === 'mls';
  const isLigaMx = leagueSlug === 'liga-mx';
  const isEuroLeague = Boolean(leagueSlug && EURO_LEAGUE_SLUGS.has(leagueSlug));
  const totalRows = simRows.length;
  const relegationStart = Math.max(2, totalRows - (totalRows >= 18 ? 2 : 1));
  const expectedSeasonGames = simRows[0]?.expectedSeasonGames ?? (sport === 'football' ? 38 : 82);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <h2
          id="standings-heading"
          className="inline-flex items-center gap-2 text-xs font-bold text-slate-200 uppercase tracking-wider"
        >
          <Trophy className="w-4 h-4 text-slate-400" aria-hidden="true" />
          Tabla de Posiciones
          {simCount > 0 && (
            <span className="px-2 py-0.5 rounded bg-blue-500/20 text-blue-200 border border-blue-400/45 text-[10px] font-bold">
              Simulada ({simCount})
            </span>
          )}
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          {simRows.length > 0 && (
            <button
              type="button"
              aria-pressed={simulatorOpen}
              onClick={() => setSimulatorOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                simulatorOpen || simCount > 0
                  ? 'bg-blue-500/18 text-blue-200 border-blue-400/45 hover:bg-blue-500/28'
                  : 'bg-[#12151c] text-slate-300 border-white/[0.08] hover:text-white hover:border-white/[0.16]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Simulador &amp; Proyección</span>
            </button>
          )}

          {sport !== 'football' && (
            <div className="inline-flex rounded-lg bg-[#12151c] border border-white/[0.08] p-1">
              {(
                [
                  { key: 'East', label: 'Este' },
                  { key: 'West', label: 'Oeste' },
                ] as const
              ).map((c) => (
                <button
                  key={c.key}
                  type="button"
                  aria-pressed={conference === c.key}
                  onClick={() => setConference(c.key)}
                  className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    conference === c.key
                      ? 'cv-tab-active'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Interactive Table Simulator + Playoff/Qualification Race Preview */}
      {simulatorOpen && !loading && simRows.length > 0 && (
        <section
          aria-label="Simulador de próxima jornada y proyección"
          className="sb-card rounded-xl p-4 space-y-4 border border-blue-400/30"
        >
          {/* Playoff / Race Snapshot */}
          {sport !== 'football' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs tabular-nums">
              <div className="rounded-lg bg-[#0e1117] border border-emerald-500/25 p-3 space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
                  Playoffs Directos (1–6 · {conference === 'East' ? 'Este' : 'Oeste'})
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {simRows.slice(0, 6).map((r) => (
                    <div
                      key={r.standing.team_id}
                      className="flex items-center justify-between gap-1 rounded bg-[#12151c] px-2 py-1 border border-white/[0.06]"
                    >
                      <span className="truncate text-slate-200 font-semibold">
                        #{r.simRank} {r.standing.team.abbreviation}
                      </span>
                      <span className="text-emerald-300 font-bold">~{r.projectedFinal}G</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-lg bg-[#0e1117] border border-blue-500/25 p-3 space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-blue-300">
                  Cruces Proyectados Play-In (7–10)
                </div>
                {simRows.length >= 10 ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between rounded bg-[#12151c] px-2.5 py-1.5 border border-white/[0.07]">
                      <span className="text-slate-400 text-[11px]">Llave 7° vs 8°</span>
                      <span className="font-bold text-white">
                        {simRows[6].standing.team.abbreviation} vs {simRows[7].standing.team.abbreviation}
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded bg-[#12151c] px-2.5 py-1.5 border border-white/[0.07]">
                      <span className="text-slate-400 text-[11px]">Llave 9° vs 10°</span>
                      <span className="font-bold text-white">
                        {simRows[8].standing.team.abbreviation} vs {simRows[9].standing.team.abbreviation}
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="text-slate-400">Faltan equipos para proyectar el Play-In.</p>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs tabular-nums">
              <div className="rounded-lg bg-[#0e1117] border border-emerald-500/25 p-3">
                <div className="text-[10px] font-bold uppercase text-emerald-300">
                  Líder &amp; Proyección ({expectedSeasonGames} PJ)
                </div>
                <div className="text-sm font-extrabold text-white mt-1 truncate">
                  {simRows[0].standing.team.short_name} · {simRows[0].standing.points ?? 0} PTS
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Proyección final: <strong className="text-emerald-300">~{simRows[0].projectedFinal} PTS</strong>
                  {simRows[1] && (
                    <> · +{Number(simRows[0].standing.points ?? 0) - Number(simRows[1].standing.points ?? 0)} sobre 2°</>
                  )}
                </div>
              </div>

              <div className="rounded-lg bg-[#0e1117] border border-blue-500/25 p-3">
                <div className="text-[10px] font-bold uppercase text-blue-300">
                  Corte Zona Clasificación
                </div>
                {(() => {
                  const cutIdx = Math.min(simRows.length - 1, isUcl ? 7 : isLigaMx ? 5 : 3);
                  const cutRow = simRows[cutIdx];
                  return (
                    <>
                      <div className="text-sm font-extrabold text-white mt-1 truncate">
                        #{cutRow.simRank} {cutRow.standing.team.short_name} ({cutRow.standing.points ?? 0} PTS)
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Ritmo de corte: <strong className="text-blue-300">~{cutRow.projectedFinal} PTS</strong>
                      </div>
                    </>
                  );
                })()}
              </div>

              <div className="rounded-lg bg-[#0e1117] border border-rose-500/25 p-3">
                <div className="text-[10px] font-bold uppercase text-rose-300">
                  Zona Baja / Descenso
                </div>
                {(() => {
                  const relIdx = Math.max(0, Math.min(simRows.length - 1, relegationStart - 1));
                  const relRow = simRows[relIdx];
                  return (
                    <>
                      <div className="text-sm font-extrabold text-white mt-1 truncate">
                        #{relRow.simRank} {relRow.standing.team.short_name} ({relRow.standing.points ?? 0} PTS)
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Proy. zona baja: <strong className="text-rose-300">~{relRow.projectedFinal} PTS</strong>
                      </div>
                    </>
                  );
                })()}
              </div>
            </div>
          )}

          {/* Upcoming Fixtures Interactive Outcome Picker */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-200">
                Simula la próxima jornada para ver cómo cambia la tabla en vivo
              </div>
              {simCount > 0 && (
                <button
                  type="button"
                  onClick={() => setSimPicks({})}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-300 hover:text-rose-200"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  Reiniciar ({simCount})
                </button>
              )}
            </div>

            {simFixtures.length === 0 ? (
              <p className="text-xs text-slate-400">
                No hay partidos próximos cargados en esta temporada para simular.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {simFixtures.map((g) => {
                  const chosen = simPicks[g.id];
                  return (
                    <div
                      key={g.id}
                      className="rounded-lg bg-[#0e1117] border border-white/[0.08] p-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">
                          {sport === 'football'
                            ? `${g.home_team.abbreviation} vs ${g.away_team.abbreviation}`
                            : `${g.away_team.abbreviation} @ ${g.home_team.abbreviation}`}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {formatMiniDate(g.game_date)}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-pressed={chosen === 'home'}
                          onClick={() => toggleSimPick(g.id, 'home')}
                          className={`px-2 py-1 rounded text-[11px] font-bold border transition-colors ${
                            chosen === 'home'
                              ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                              : 'bg-[#12151c] text-slate-300 border-white/[0.1] hover:text-white'
                          }`}
                        >
                          {g.home_team.abbreviation}
                        </button>
                        {sport === 'football' && (
                          <button
                            type="button"
                            aria-pressed={chosen === 'draw'}
                            onClick={() => toggleSimPick(g.id, 'draw')}
                            className={`px-2 py-1 rounded text-[11px] font-bold border transition-colors ${
                              chosen === 'draw'
                                ? 'bg-slate-200 text-slate-950 border-white'
                                : 'bg-[#12151c] text-slate-300 border-white/[0.1] hover:text-white'
                            }`}
                          >
                            E
                          </button>
                        )}
                        <button
                          type="button"
                          aria-pressed={chosen === 'away'}
                          onClick={() => toggleSimPick(g.id, 'away')}
                          className={`px-2 py-1 rounded text-[11px] font-bold border transition-colors ${
                            chosen === 'away'
                              ? 'bg-blue-400 text-slate-950 border-blue-300'
                              : 'bg-[#12151c] text-slate-300 border-white/[0.1] hover:text-white'
                          }`}
                        >
                          {g.away_team.abbreviation}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {hasMultiGroups && (
        <div
          role="tablist"
          aria-label="Grupos o zonas de competición"
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sb-scroll-fade-x pb-0.5"
        >
          {footballGroups.map((grp) => {
            const isActive = activeGroup === grp;
            return (
              <button
                key={grp}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={(e) => {
                  setSelectedGroup(grp);
                  e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                }}
                className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  isActive
                    ? 'cv-tab-active border-transparent'
                    : 'bg-[#12151c] text-slate-400 border-white/[0.08] hover:text-white hover:border-white/[0.16]'
                }`}
              >
                {formatGroupLabel(grp)}
              </button>
            );
          })}
        </div>
      )}

      {loading ? (
        <div className="h-80 rounded-xl sb-card animate-pulse" />
      ) : simRows.length === 0 ? (
        <div className="sb-card rounded-xl p-8 text-center space-y-1.5">
          <Trophy className="w-6 h-6 text-slate-500 mx-auto" aria-hidden="true" />
          <div className="text-sm font-semibold text-slate-200">
            Torneo sin tabla de posiciones general
          </div>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Esta competición se disputa por eliminación directa o aún no tiene fase de tabla activa. Consulta los cruces, resultados y estadísticas en la pestaña Partidos.
          </p>
        </div>
      ) : (
        <div className="sb-card rounded-xl overflow-hidden">
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="standings-heading"
            className="overflow-x-auto sb-scroller"
          >
            <table className="w-full text-xs tabular-nums whitespace-nowrap border-separate border-spacing-0">
              <caption className="visually-hidden">
                {sport === 'football'
                  ? 'Tabla general de posiciones'
                  : `Tabla de posiciones Conferencia ${conference === 'East' ? 'Este' : 'Oeste'}`}
              </caption>
              <thead className="bg-[#0e1117] text-slate-400 border-b border-white/[0.08]">
                {sport === 'football' ? (
                  <tr>
                    <th scope="col" className="text-left py-2.5 px-2.5 sm:px-3 sticky left-0 bg-[#0e1117] z-10">
                      # CLUB
                    </th>
                    <th scope="col" className="text-right py-2.5 px-1.5 sm:px-2.5">PJ</th>
                    <th scope="col" className="text-right py-2.5 px-1.5 sm:px-2.5">G</th>
                    <th scope="col" className="text-right py-2.5 px-1.5 sm:px-2.5">E</th>
                    <th scope="col" className="text-right py-2.5 px-1.5 sm:px-2.5">P</th>
                    <th scope="col" className="text-right py-2.5 px-1.5 sm:px-2.5">GF</th>
                    <th scope="col" className="text-right py-2.5 px-1.5 sm:px-2.5">GC</th>
                    <th scope="col" className="text-right py-2.5 px-1.5 sm:px-2.5">DG</th>
                    <th scope="col" className="text-right py-2.5 px-2 sm:px-2.5">PTS</th>
                    <th scope="col" className="text-right py-2.5 px-2 sm:px-2.5" title={`Proyección final en ${expectedSeasonGames} partidos`}>
                      PROY.
                    </th>
                    <th scope="col" className="text-center py-2.5 px-2">ÚLT. 5</th>
                    <th scope="col" className="text-right py-2.5 px-2.5 sm:px-3">PRÓXIMO</th>
                  </tr>
                ) : (
                  <tr>
                    <th scope="col" className="text-left py-2.5 px-2.5 sm:px-3 sticky left-0 bg-[#0e1117] z-10">
                      # EQUIPO
                    </th>
                    <th scope="col" className="text-right py-2.5 px-1.5 sm:px-2.5">G</th>
                    <th scope="col" className="text-right py-2.5 px-1.5 sm:px-2.5">P</th>
                    <th scope="col" className="text-right py-2.5 px-1.5 sm:px-2.5">PCT</th>
                    <th scope="col" className="text-right py-2.5 px-1.5 sm:px-2.5">JD</th>
                    <th scope="col" className="text-right py-2.5 px-1.5 sm:px-2.5">PROY.</th>
                    <th scope="col" className="text-center py-2.5 px-2">ÚLT. 5</th>
                    <th scope="col" className="text-right py-2.5 px-1.5 sm:px-2.5">LOCAL</th>
                    <th scope="col" className="text-right py-2.5 px-1.5 sm:px-2.5">VISITA</th>
                    <th scope="col" className="text-right py-2.5 px-1.5 sm:px-2.5">PPG</th>
                    <th scope="col" className="text-right py-2.5 px-1.5 sm:px-2.5">OPPG</th>
                    <th scope="col" className="text-right py-2.5 px-1.5 sm:px-2.5">DIFF</th>
                    <th scope="col" className="text-right py-2.5 px-2">RACHA</th>
                    <th scope="col" className="text-right py-2.5 px-2.5 sm:px-3">PRÓXIMO</th>
                  </tr>
                )}
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {simRows.map((row) => {
                  const s = row.standing;
                  const seed = row.simRank;
                  const nextGm = row.nextGame;
                  const nextOpp = nextGm
                    ? nextGm.home_team_id === s.team_id
                      ? { prefix: 'vs', abbr: nextGm.away_team.abbreviation }
                      : { prefix: '@', abbr: nextGm.home_team.abbreviation }
                    : null;
                  const seedZone = (() => {
                    if (sport !== 'football') {
                      return seed <= 6
                        ? 'bg-emerald-400/75'
                        : seed <= 10
                          ? 'bg-blue-400/75'
                          : 'bg-slate-700';
                    }
                    if (isUcl) {
                      return seed <= 8
                        ? 'bg-emerald-400/75'
                        : seed <= 24
                          ? 'bg-blue-400/75'
                          : 'bg-rose-400/75';
                    }
                    if (isLibertadores) {
                      return seed <= 2
                        ? 'bg-emerald-400/75'
                        : seed === 3
                          ? 'bg-blue-400/75'
                          : 'bg-rose-400/75';
                    }
                    if (isSudamericana) {
                      return seed === 1
                        ? 'bg-emerald-400/75'
                        : seed === 2
                          ? 'bg-blue-400/75'
                          : 'bg-rose-400/75';
                    }
                    if (isMls) {
                      return seed <= 7
                        ? 'bg-emerald-400/75'
                        : seed <= 9
                          ? 'bg-blue-400/75'
                          : 'bg-slate-700';
                    }
                    if (isLigaMx) {
                      return seed <= 6
                        ? 'bg-emerald-400/75'
                        : seed <= 10
                          ? 'bg-blue-400/75'
                          : 'bg-slate-700';
                    }
                    if (hasMultiGroups) {
                      const advanceCut = totalRows >= 12 ? 4 : 2;
                      return seed <= advanceCut ? 'bg-emerald-400/75' : 'bg-slate-700';
                    }
                    if (isEuroLeague) {
                      const is18Team = leagueSlug === 'bundesliga' || leagueSlug === 'ligue-1';
                      return seed <= 4
                        ? 'bg-emerald-400/75'
                        : seed === 5
                          ? 'bg-blue-400/75'
                          : seed >= (is18Team ? 16 : 18)
                            ? 'bg-rose-400/75'
                            : 'bg-slate-700';
                    }
                    // South American domestic leagues (single table)
                    return seed <= 4
                      ? 'bg-emerald-400/75'
                      : seed <= 6
                        ? 'bg-blue-400/75'
                        : totalRows >= 10 && seed >= relegationStart
                          ? 'bg-rose-400/75'
                          : 'bg-slate-700';
                  })();

                  return (
                    <tr
                      key={s.id}
                      onClick={() => onSelectTeam(s.team, s)}
                      className="cursor-pointer hover:bg-white/[0.04] transition-colors"
                    >
                      <th scope="row" className="text-left font-normal py-2.5 px-2.5 sm:px-3 sticky left-0 bg-[#12151c] max-w-[164px] sm:max-w-none">
                        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                          <span className={`w-1 h-5 rounded-full shrink-0 ${seedZone}`} />
                          <span className="w-4 text-slate-400 font-semibold shrink-0">{seed}</span>
                          {row.rankDelta !== 0 && (
                            <span
                              className={`text-[10px] font-extrabold shrink-0 ${
                                row.rankDelta > 0 ? 'text-emerald-300' : 'text-rose-300'
                              }`}
                            >
                              {row.rankDelta > 0 ? `▲${row.rankDelta}` : `▼${Math.abs(row.rankDelta)}`}
                            </span>
                          )}
                          {s.team.logo_url && (
                            <img
                              src={s.team.logo_url}
                              alt={s.team.abbreviation}
                              className="w-5 h-5 object-contain shrink-0"
                            />
                          )}
                          <span className="font-semibold text-slate-100 truncate">{s.team.short_name}</span>
                          <span className="text-[11px] text-slate-400 hidden sm:inline shrink-0">
                            {s.team.abbreviation}
                          </span>
                        </div>
                      </th>
                      {sport === 'football' ? (
                        <>
                          <td className="text-right py-2.5 px-1.5 sm:px-2.5 text-slate-300">{s.played ?? 0}</td>
                          <td className="text-right py-2.5 px-1.5 sm:px-2.5 text-slate-200 font-semibold">{s.wins}</td>
                          <td className="text-right py-2.5 px-1.5 sm:px-2.5 text-slate-300">{s.draws ?? 0}</td>
                          <td className="text-right py-2.5 px-1.5 sm:px-2.5 text-slate-400">{s.losses}</td>
                          <td className="text-right py-2.5 px-1.5 sm:px-2.5 text-slate-300">{s.goals_for ?? 0}</td>
                          <td className="text-right py-2.5 px-1.5 sm:px-2.5 text-slate-300">{s.goals_against ?? 0}</td>
                          <td
                            className={`text-right py-2.5 px-1.5 sm:px-2.5 font-semibold ${
                              (s.goal_diff ?? 0) > 0
                                ? 'text-emerald-300'
                                : (s.goal_diff ?? 0) < 0
                                  ? 'text-rose-300'
                                  : 'text-slate-400'
                            }`}
                          >
                            {s.goal_diff != null
                              ? s.goal_diff > 0
                                ? `+${s.goal_diff}`
                                : s.goal_diff
                              : '-'}
                          </td>
                          <td className="text-right py-2.5 px-2 sm:px-2.5 font-bold text-white">
                            {s.points ?? 0}
                          </td>
                          <td className="text-right py-2.5 px-2 sm:px-2.5 font-bold text-blue-300">
                            ~{row.projectedFinal}
                          </td>
                          <td className="py-2.5 px-2">
                            <div className="flex items-center justify-center gap-0.5">
                              {row.formL5.length === 0 ? (
                                <span className="text-slate-500">—</span>
                              ) : (
                                row.formL5.map((r, i) => (
                                  <span
                                    key={`${s.team_id}_f_${i}`}
                                    className={`w-4 h-4 rounded text-[9px] font-extrabold inline-flex items-center justify-center ${
                                      r === 'W'
                                        ? 'bg-emerald-500/20 text-emerald-300'
                                        : r === 'L'
                                          ? 'bg-rose-500/20 text-rose-300'
                                          : 'bg-white/[0.1] text-slate-300'
                                    }`}
                                  >
                                    {r === 'W' ? 'G' : r === 'L' ? 'P' : 'E'}
                                  </span>
                                ))
                              )}
                            </div>
                          </td>
                          <td className="text-right py-2.5 px-2.5 sm:px-3">
                            {nextGm && nextOpp ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSelectGame?.(nextGm);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.09] text-[10px] font-semibold text-slate-200 transition-colors"
                                title={`Ver partido: ${nextOpp.prefix} ${nextOpp.abbr} (${formatMiniDate(nextGm.game_date)})`}
                              >
                                <span className="text-slate-400">{nextOpp.prefix}</span>
                                <span className="font-bold text-white">{nextOpp.abbr}</span>
                                <span className="text-slate-400 hidden sm:inline">
                                  · {formatMiniDate(nextGm.game_date)}
                                </span>
                              </button>
                            ) : (
                              <span className="text-slate-500">—</span>
                            )}
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="text-right py-2.5 px-2 font-bold text-white">{s.wins}</td>
                          <td className="text-right py-2.5 px-2 text-slate-300">{s.losses}</td>
                          <td className="text-right py-2.5 px-2 text-slate-300">
                            {Number(s.win_pct).toFixed(3).replace(/^0/, '')}
                          </td>
                          <td className="text-right py-2.5 px-2 text-slate-400">
                            {s.games_behind ?? '-'}
                          </td>
                          <td className="text-right py-2.5 px-2 font-bold text-blue-300">
                            ~{row.projectedFinal}G
                          </td>
                          <td className="py-2.5 px-2">
                            <div className="flex items-center justify-center gap-0.5">
                              {row.formL5.length === 0 ? (
                                <span className="text-slate-500">—</span>
                              ) : (
                                row.formL5.map((r, i) => (
                                  <span
                                    key={`${s.team_id}_n_${i}`}
                                    className={`w-4 h-4 rounded text-[9px] font-extrabold inline-flex items-center justify-center ${
                                      r === 'W'
                                        ? 'bg-emerald-500/20 text-emerald-300'
                                        : 'bg-rose-500/20 text-rose-300'
                                    }`}
                                  >
                                    {r === 'W' ? 'G' : 'P'}
                                  </span>
                                ))
                              )}
                            </div>
                          </td>
                          <td className="text-right py-2.5 px-2 text-slate-300">
                            {s.home_record ?? '-'}
                          </td>
                          <td className="text-right py-2.5 px-2 text-slate-300">
                            {s.away_record ?? '-'}
                          </td>
                          <td className="text-right py-2.5 px-2 font-semibold text-slate-200">
                            {s.ppg != null ? Number(s.ppg).toFixed(1) : '-'}
                          </td>
                          <td className="text-right py-2.5 px-2 text-slate-300">
                            {s.oppg != null ? Number(s.oppg).toFixed(1) : '-'}
                          </td>
                          <td
                            className={`text-right py-2.5 px-2 font-semibold ${
                              (s.diff ?? 0) > 0
                                ? 'text-emerald-300'
                                : (s.diff ?? 0) < 0
                                  ? 'text-rose-300'
                                  : 'text-slate-400'
                            }`}
                          >
                            {s.diff != null ? (s.diff > 0 ? `+${s.diff}` : s.diff) : '-'}
                          </td>
                          <td className="text-right py-2.5 px-2">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[11px] font-semibold ${
                                s.streak?.startsWith('W')
                                  ? 'bg-emerald-500/12 text-emerald-300'
                                  : 'bg-rose-500/12 text-rose-300'
                              }`}
                            >
                              {s.streak ?? '-'}
                            </span>
                          </td>
                          <td className="text-right py-2.5 px-2.5 sm:px-3">
                            {nextGm && nextOpp ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSelectGame?.(nextGm);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.09] text-[10px] font-semibold text-slate-200 transition-colors"
                              >
                                <span className="text-slate-400">{nextOpp.prefix}</span>
                                <span className="font-bold text-white">{nextOpp.abbr}</span>
                                <span className="text-slate-400 hidden sm:inline">
                                  · {formatMiniDate(nextGm.game_date)}
                                </span>
                              </button>
                            ) : (
                              <span className="text-slate-500">—</span>
                            )}
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-2.5 bg-[#0e1117] border-t border-white/[0.06] flex flex-wrap items-center gap-4 text-[11px] text-slate-400">
            {sport === 'football' ? (
              isUcl ? (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400/75" />
                    1-8 Octavos de Final directos
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-blue-400/75" />
                    9-24 Play-offs eliminatorios
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-rose-400/75" />
                    25-36 Eliminados
                  </span>
                </>
              ) : isLibertadores ? (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400/75" />
                    1-2 Octavos de Final
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-blue-400/75" />
                    3 Play-off Sudamericana
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-rose-400/75" />
                    4 Eliminado
                  </span>
                </>
              ) : isSudamericana ? (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400/75" />
                    1 Octavos de Final directos
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-blue-400/75" />
                    2 Play-off de Octavos
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-rose-400/75" />
                    3-4 Eliminados
                  </span>
                </>
              ) : isMls ? (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400/75" />
                    1-7 Playoffs MLS Cup directos
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-blue-400/75" />
                    8-9 Wild Card (Play-In)
                  </span>
                </>
              ) : isLigaMx ? (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400/75" />
                    1-6 Liguilla directa (Cuartos)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-blue-400/75" />
                    7-10 Play-In
                  </span>
                </>
              ) : hasMultiGroups ? (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400/75" />
                  {totalRows >= 12 ? '1-4 Clasifican a fase final' : '1-2 Clasifican / Finalistas'}
                </span>
              ) : isEuroLeague ? (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400/75" />
                    1-4 UEFA Champions League
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-blue-400/75" />
                    5 UEFA Europa League
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-rose-400/75" />
                    {leagueSlug === 'bundesliga' || leagueSlug === 'ligue-1'
                      ? '16-18 Descenso / Promoción'
                      : '18-20 Descenso'}
                  </span>
                </>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400/75" />
                    1-4 Copa Libertadores
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-blue-400/75" />
                    5-6 Copa Sudamericana
                  </span>
                  {totalRows >= 10 && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-rose-400/75" />
                      {relegationStart}-{totalRows} Zona baja / Descenso
                    </span>
                  )}
                </>
              )
            ) : (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400/75" />
                  1-6 Playoffs directos
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-blue-400/75" />
                  7-10 Torneo Play-In
                </span>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
