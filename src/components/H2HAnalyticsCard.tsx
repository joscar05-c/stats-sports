import { Clock, Home, Plane, Scale, Swords } from 'lucide-react';
import type { Game } from '../types/database';
import { extractMatchTotalStat } from '../utils/footballProps';

interface H2HAnalyticsCardProps {
  game: Game;
  sport: 'basketball' | 'football';
  h2hGames: Game[];
  awayRecentGames: Game[];
  homeRecentGames: Game[];
}

function diffDaysIso(laterIso: string, earlierIso: string): number | null {
  const a = Date.parse(`${laterIso}T12:00:00Z`);
  const b = Date.parse(`${earlierIso}T12:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const days = Math.round((a - b) / (24 * 60 * 60 * 1000)) - 1;
  return days >= 0 ? days : null;
}

function computeRestDays(targetDate: string, teamRecent: Game[]): number | null {
  const prev = teamRecent
    .filter((g) => g.status === 'final' && g.game_date < targetDate)
    .sort((a, b) => b.game_date.localeCompare(a.game_date))[0];
  if (!prev) return null;
  return diffDaysIso(targetDate, prev.game_date);
}

function computeFormPills(teamId: number, games: Game[]): Array<'W' | 'D' | 'L'> {
  return games
    .filter((g) => g.status === 'final')
    .sort((a, b) => b.game_date.localeCompare(a.game_date))
    .slice(0, 5)
    .map((g) => {
      const isHome = g.home_team_id === teamId;
      const my = isHome ? g.home_score : g.away_score;
      const op = isHome ? g.away_score : g.home_score;
      if (my > op) return 'W';
      if (my < op) return 'L';
      return 'D';
    });
}

function computeVenueSplit(teamId: number, games: Game[], isHomeVenue: boolean): {
  gp: number;
  wins: number;
  draws: number;
  losses: number;
  avgFor: number;
  avgAgainst: number;
} {
  const scoped = games.filter(
    (g) => g.status === 'final' && (isHomeVenue ? g.home_team_id === teamId : g.away_team_id === teamId),
  );
  if (scoped.length === 0) {
    return { gp: 0, wins: 0, draws: 0, losses: 0, avgFor: 0, avgAgainst: 0 };
  }
  let wins = 0;
  let draws = 0;
  let losses = 0;
  let gf = 0;
  let ga = 0;
  for (const g of scoped) {
    const my = isHomeVenue ? g.home_score : g.away_score;
    const op = isHomeVenue ? g.away_score : g.home_score;
    gf += my;
    ga += op;
    if (my > op) wins += 1;
    else if (my < op) losses += 1;
    else draws += 1;
  }
  return {
    gp: scoped.length,
    wins,
    draws,
    losses,
    avgFor: gf / scoped.length,
    avgAgainst: ga / scoped.length,
  };
}

function RestBadge({ days, sport }: { days: number | null; sport: 'basketball' | 'football' }) {
  if (days == null) {
    return (
      <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-white/[0.05] text-slate-400 border border-white/[0.08]">
        Descanso s/d
      </span>
    );
  }
  const isTired = sport === 'basketball' ? days === 0 : days <= 2;
  const isFresh = sport === 'basketball' ? days >= 2 : days >= 5;
  const cls = isTired
    ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
    : isFresh
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
      : 'bg-white/[0.06] text-slate-200 border-white/[0.1]';
  const label =
    sport === 'basketball' && days === 0
      ? 'Back-to-Back (0d)'
      : days === 1
        ? '1 día descanso'
        : `${days} días descanso`;

  return (
    <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded border ${cls}`}>
      <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
      {label}
    </span>
  );
}

export function H2HAnalyticsCard({
  game,
  sport,
  h2hGames,
  awayRecentGames,
  homeRecentGames,
}: H2HAnalyticsCardProps) {
  const finalsH2H = h2hGames.filter((g) => g.status === 'final');
  const n = finalsH2H.length;

  let awayWins = 0;
  let homeWins = 0;
  let draws = 0;
  let totalPointsSum = 0;
  let awayPtsSum = 0;
  let homePtsSum = 0;
  let overLineHits = 0;
  let bttsHits = 0;

  const cornersVals: number[] = [];
  const cardsVals: number[] = [];
  const shotsVals: number[] = [];

  const refOuLine =
    game.odds?.over_under != null
      ? game.odds.over_under
      : sport === 'football'
        ? 2.5
        : 220.5;

  for (const g of finalsH2H) {
    const awayWasHome = g.home_team_id === game.away_team_id;
    const awayScoreInPast = awayWasHome ? g.home_score : g.away_score;
    const homeScoreInPast = awayWasHome ? g.away_score : g.home_score;

    awayPtsSum += awayScoreInPast;
    homePtsSum += homeScoreInPast;
    const tot = awayScoreInPast + homeScoreInPast;
    totalPointsSum += tot;

    if (awayScoreInPast > homeScoreInPast) awayWins += 1;
    else if (homeScoreInPast > awayScoreInPast) homeWins += 1;
    else draws += 1;

    if (tot > refOuLine) overLineHits += 1;
    if (awayScoreInPast > 0 && homeScoreInPast > 0) bttsHits += 1;

    if (sport === 'football') {
      const c = extractMatchTotalStat(g, 'corners');
      if (c != null) cornersVals.push(c);
      const y = extractMatchTotalStat(g, 'yellow_cards');
      if (y != null) cardsVals.push(y);
      const sh = extractMatchTotalStat(g, 'shots');
      if (sh != null) shotsVals.push(sh);
    }
  }

  const awayPct = n > 0 ? Math.round((awayWins / n) * 100) : 0;
  const drawPct = n > 0 ? Math.round((draws / n) * 100) : 0;
  const homePct = n > 0 ? Math.max(0, 100 - awayPct - drawPct) : 0;

  const avgTotal = n > 0 ? totalPointsSum / n : 0;
  const avgAwayH2H = n > 0 ? awayPtsSum / n : 0;
  const avgHomeH2H = n > 0 ? homePtsSum / n : 0;
  const overPct = n > 0 ? Math.round((overLineHits / n) * 100) : 0;
  const bttsPct = n > 0 ? Math.round((bttsHits / n) * 100) : 0;

  const avgCorners =
    cornersVals.length > 0 ? cornersVals.reduce((a, b) => a + b, 0) / cornersVals.length : null;
  const avgCards =
    cardsVals.length > 0 ? cardsVals.reduce((a, b) => a + b, 0) / cardsVals.length : null;
  const avgShots =
    shotsVals.length > 0 ? shotsVals.reduce((a, b) => a + b, 0) / shotsVals.length : null;

  const awayRest = computeRestDays(game.game_date, awayRecentGames);
  const homeRest = computeRestDays(game.game_date, homeRecentGames);
  const awayForm = computeFormPills(game.away_team_id, awayRecentGames);
  const homeForm = computeFormPills(game.home_team_id, homeRecentGames);
  const awayRoadSplit = computeVenueSplit(game.away_team_id, awayRecentGames, false);
  const homeVenueSplit = computeVenueSplit(game.home_team_id, homeRecentGames, true);

  return (
    <div className="space-y-3 tabular-nums">
      {/* 1. Direct H2H Visual Summary */}
      <section
        aria-label="Resumen visual Cara a Cara H2H"
        className="rounded-xl bg-[#0e1117] border border-white/[0.1] p-4 space-y-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-200">
            <Swords className="w-3.5 h-3.5 text-blue-400" aria-hidden="true" />
            Cara a Cara (H2H) · {n > 0 ? `Últimos ${n} cruces` : 'Sin duelos previos recientes'}
          </div>
          {n > 0 && (
            <span className="text-[11px] font-semibold text-slate-400">
              Prom. cruce:{' '}
              <strong className="text-white">
                {avgTotal.toFixed(sport === 'football' ? 2 : 1)}{' '}
                {sport === 'football' ? 'goles' : 'pts'}
              </strong>
            </span>
          )}
        </div>

        {n > 0 ? (
          <>
            {/* 3-Segment Dominance Bar */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-blue-300">
                  {game.away_team.abbreviation}: {awayWins}G ({awayPct}%)
                </span>
                {sport === 'football' && (
                  <span className="font-semibold text-slate-400">
                    Empates: {draws} ({drawPct}%)
                  </span>
                )}
                <span className="font-bold text-emerald-300">
                  {game.home_team.abbreviation}: {homeWins}G ({homePct}%)
                </span>
              </div>

              <div className="h-2.5 rounded-full bg-white/[0.06] overflow-hidden flex">
                {awayPct > 0 && (
                  <div className="bg-blue-500 transition-all" style={{ width: `${awayPct}%` }} />
                )}
                {drawPct > 0 && (
                  <div className="bg-slate-500 transition-all" style={{ width: `${drawPct}%` }} />
                )}
                {homePct > 0 && (
                  <div className="bg-emerald-400 transition-all" style={{ width: `${homePct}%` }} />
                )}
              </div>
            </div>

            {/* H2H Market Tendencies Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="rounded-lg bg-[#12151c] border border-white/[0.08] p-2.5">
                <div className="text-[10px] font-semibold uppercase text-slate-400">
                  Tendencia Over {refOuLine}
                </div>
                <div className="text-base font-extrabold text-white mt-0.5">{overPct}%</div>
                <div className="text-[10px] text-slate-400">
                  {overLineHits} de {n} cruces
                </div>
              </div>

              <div className="rounded-lg bg-[#12151c] border border-white/[0.08] p-2.5">
                <div className="text-[10px] font-semibold uppercase text-slate-400">
                  Anotación H2H
                </div>
                <div className="text-base font-extrabold text-white mt-0.5">
                  {avgAwayH2H.toFixed(1)} – {avgHomeH2H.toFixed(1)}
                </div>
                <div className="text-[10px] text-slate-400">
                  {game.away_team.abbreviation} vs {game.home_team.abbreviation}
                </div>
              </div>

              {sport === 'football' ? (
                <>
                  <div className="rounded-lg bg-[#12151c] border border-white/[0.08] p-2.5">
                    <div className="text-[10px] font-semibold uppercase text-slate-400">
                      Ambos Anotan (BTTS)
                    </div>
                    <div className="text-base font-extrabold text-emerald-300 mt-0.5">
                      {bttsPct}%
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {bttsHits} de {n} cruces
                    </div>
                  </div>

                  <div className="rounded-lg bg-[#12151c] border border-white/[0.08] p-2.5">
                    <div className="text-[10px] font-semibold uppercase text-slate-400">
                      {avgCorners != null
                        ? 'Córners / Tarj. H2H'
                        : avgShots != null
                          ? 'Remates H2H'
                          : 'Goles Totales'}
                    </div>
                    <div className="text-base font-extrabold text-blue-300 mt-0.5">
                      {avgCorners != null
                        ? `${avgCorners.toFixed(1)} Cór.`
                        : avgShots != null
                          ? `${avgShots.toFixed(1)} REM`
                          : `${avgTotal.toFixed(2)} G`}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {avgCards != null
                        ? `Prom. ${avgCards.toFixed(1)} TA`
                        : avgShots != null && avgCorners != null
                          ? `${avgShots.toFixed(1)} remates/PJ`
                          : 'Media directa'}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="rounded-lg bg-[#12151c] border border-white/[0.08] p-2.5">
                    <div className="text-[10px] font-semibold uppercase text-slate-400">
                      Margen Promedio
                    </div>
                    <div className="text-base font-extrabold text-blue-300 mt-0.5">
                      {avgHomeH2H >= avgAwayH2H
                        ? `${game.home_team.abbreviation} +${(avgHomeH2H - avgAwayH2H).toFixed(1)}`
                        : `${game.away_team.abbreviation} +${(avgAwayH2H - avgHomeH2H).toFixed(1)}`}
                    </div>
                    <div className="text-[10px] text-slate-400">Diferencia media H2H</div>
                  </div>

                  <div className="rounded-lg bg-[#12151c] border border-white/[0.08] p-2.5">
                    <div className="text-[10px] font-semibold uppercase text-slate-400">
                      Total Combinado
                    </div>
                    <div className="text-base font-extrabold text-emerald-300 mt-0.5">
                      {avgTotal.toFixed(1)}
                    </div>
                    <div className="text-[10px] text-slate-400">vs O/U {refOuLine}</div>
                  </div>
                </>
              )}
            </div>
          </>
        ) : (
          <p className="text-xs text-slate-400">
            No hay enfrentamientos directos finalizados entre ambos en la temporada actual; revisa abajo las ventajas de forma reciente, localía y descanso.
          </p>
        )}
      </section>

      {/* 2. Contextual Advantages: Form L5, Rest Days (B2B) & Home/Away Splits */}
      <section
        aria-label="Ventajas de forma, localía y descanso"
        className="rounded-xl bg-[#0e1117] border border-white/[0.1] p-4 space-y-3"
      >
        <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-200">
          <Scale className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
          Ventajas del Cruce · Forma (L5), Localía y Descanso
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* Away Team Card */}
          <div className="rounded-lg bg-[#12151c] border border-white/[0.08] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-300 truncate">
                <Plane className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {game.away_team.short_name} (Visita)
              </span>
              <RestBadge days={awayRest} sport={sport} />
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-400">Últimos 5:</span>
              <div className="flex items-center gap-1">
                {awayForm.length === 0 ? (
                  <span className="text-slate-500">—</span>
                ) : (
                  awayForm.map((r, i) => (
                    <span
                      key={`af_${i}`}
                      className={`w-5 h-5 rounded text-[10px] font-extrabold inline-flex items-center justify-center ${
                        r === 'W'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                          : r === 'L'
                            ? 'bg-rose-500/20 text-rose-300 border border-rose-500/35'
                            : 'bg-white/[0.08] text-slate-300 border border-white/[0.14]'
                      }`}
                    >
                      {r === 'W' ? 'G' : r === 'L' ? 'P' : 'E'}
                    </span>
                  ))
                )}
              </div>
            </div>

            {awayRoadSplit.gp > 0 && (
              <div className="text-[11px] text-slate-400 pt-1 border-t border-white/[0.06] flex items-center justify-between">
                <span>De visita ({awayRoadSplit.gp} PJ):</span>
                <strong className="text-slate-200">
                  {awayRoadSplit.wins}G
                  {sport === 'football' ? `-${awayRoadSplit.draws}E` : ''}-{awayRoadSplit.losses}P ·{' '}
                  {awayRoadSplit.avgFor.toFixed(1)}/{awayRoadSplit.avgAgainst.toFixed(1)}
                </strong>
              </div>
            )}
          </div>

          {/* Home Team Card */}
          <div className="rounded-lg bg-[#12151c] border border-white/[0.08] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300 truncate">
                <Home className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {game.home_team.short_name} (Local)
              </span>
              <RestBadge days={homeRest} sport={sport} />
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-400">Últimos 5:</span>
              <div className="flex items-center gap-1">
                {homeForm.length === 0 ? (
                  <span className="text-slate-500">—</span>
                ) : (
                  homeForm.map((r, i) => (
                    <span
                      key={`hf_${i}`}
                      className={`w-5 h-5 rounded text-[10px] font-extrabold inline-flex items-center justify-center ${
                        r === 'W'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                          : r === 'L'
                            ? 'bg-rose-500/20 text-rose-300 border border-rose-500/35'
                            : 'bg-white/[0.08] text-slate-300 border border-white/[0.14]'
                      }`}
                    >
                      {r === 'W' ? 'G' : r === 'L' ? 'P' : 'E'}
                    </span>
                  ))
                )}
              </div>
            </div>

            {homeVenueSplit.gp > 0 && (
              <div className="text-[11px] text-slate-400 pt-1 border-t border-white/[0.06] flex items-center justify-between">
                <span>De local ({homeVenueSplit.gp} PJ):</span>
                <strong className="text-slate-200">
                  {homeVenueSplit.wins}G
                  {sport === 'football' ? `-${homeVenueSplit.draws}E` : ''}-{homeVenueSplit.losses}P ·{' '}
                  {homeVenueSplit.avgFor.toFixed(1)}/{homeVenueSplit.avgAgainst.toFixed(1)}
                </strong>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
