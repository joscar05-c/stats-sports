import { Activity, Flame, Gauge, Zap } from 'lucide-react';
import type { Game } from '../types/database';

interface NbaTotalsLite {
  efgPct: number;
  reb: number;
  tov: number;
  ast: number;
}

interface MatchMomentumCardProps {
  game: Game;
  sport: 'basketball' | 'football';
  awayNbaTotals?: NbaTotalsLite;
  homeNbaTotals?: NbaTotalsLite;
}

function parseFootballMinute(raw: string): number {
  const m = raw.match(/\d+/);
  if (!m) return 45;
  const base = Number.parseInt(m[0], 10);
  const extraMatch = raw.match(/\+(\d+)/);
  const extra = extraMatch ? Number.parseInt(extraMatch[1], 10) : 0;
  return Math.max(0, Math.min(96, base + Math.min(6, extra)));
}

function estimateNbaElapsedMinutes(game: Game): number {
  const period = Math.max(1, game.period || 1);
  if (game.status === 'final') {
    return period > 4 ? 48 + (period - 4) * 5 : 48;
  }
  const periodLen = period <= 4 ? 12 : 5;
  const priorMins = period <= 4 ? (period - 1) * 12 : 48 + (period - 5) * 5;
  const clock = (game.clock ?? '').trim();
  const match = clock.match(/^(\d+):(\d+(?:\.\d+)?)$/);
  if (!match) {
    return priorMins + periodLen * 0.5;
  }
  const remMin = Number.parseFloat(match[1]) + Number.parseFloat(match[2]) / 60;
  const elapsedInPeriod = Math.max(0, Math.min(periodLen, periodLen - remMin));
  return Math.max(1, priorMins + elapsedInPeriod);
}

export function MatchMomentumCard({
  game,
  sport,
  awayNbaTotals,
  homeNbaTotals,
}: MatchMomentumCardProps) {
  if (game.status === 'scheduled') return null;

  if (sport === 'football') {
    const hs = game.sport_stats?.home;
    const as_ = game.sport_stats?.away;
    const events = game.sport_stats?.events ?? [];

    const awayPressure =
      Number(as_?.shots_on_target ?? 0) * 3.5 +
      Number(as_?.shots ?? 0) * 1.2 +
      Number(as_?.corners ?? 0) * 1.5 +
      Number(as_?.possession_pct ?? 50) * 0.35 +
      game.away_score * 5;
    const homePressure =
      Number(hs?.shots_on_target ?? 0) * 3.5 +
      Number(hs?.shots ?? 0) * 1.2 +
      Number(hs?.corners ?? 0) * 1.5 +
      Number(hs?.possession_pct ?? 50) * 0.35 +
      game.home_score * 5;

    const totalPressure = Math.max(1, awayPressure + homePressure);
    const awayDomPct = Math.round((awayPressure / totalPressure) * 100);
    const homeDomPct = 100 - awayDomPct;
    const hasStats = Boolean(hs || as_);

    if (!hasStats && events.length === 0) return null;

    const dominantLabel =
      Math.abs(homeDomPct - awayDomPct) < 8
        ? 'Dominio equilibrado'
        : homeDomPct > awayDomPct
          ? `Mayor presión: ${game.home_team.short_name}`
          : `Mayor presión: ${game.away_team.short_name}`;

    const awayEvents = events.filter(
      (ev) => ev.team_abbr.toUpperCase() === game.away_team.abbreviation.toUpperCase(),
    );
    const homeEvents = events.filter(
      (ev) => ev.team_abbr.toUpperCase() !== game.away_team.abbreviation.toUpperCase(),
    );

    return (
      <section
        aria-label="Momentum y línea de tiempo del partido"
        className="rounded-xl bg-[#0e1117] border border-white/[0.1] p-4 space-y-4 tabular-nums"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-200">
            <Activity className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            Centro de Momentum {game.status === 'live' ? '· En Vivo' : '· Resumen'}
          </div>
          {hasStats && (
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-white/[0.06] text-slate-200 border border-white/[0.1]">
              {dominantLabel}
            </span>
          )}
        </div>

        {/* Attack Pressure & Dominance Meter */}
        {hasStats && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-blue-300">
                {game.away_team.abbreviation} · {awayDomPct}%
              </span>
              <span className="text-[11px] text-slate-400 font-medium">
                Índice de Dominio Ofensivo
              </span>
              <span className="font-bold text-slate-100">
                {homeDomPct}% · {game.home_team.abbreviation}
              </span>
            </div>
            <div className="h-2.5 rounded-full bg-white/[0.06] overflow-hidden flex">
              <div
                className="bg-blue-500 transition-all duration-300"
                style={{ width: `${awayDomPct}%` }}
              />
              <div
                className="bg-emerald-400 transition-all duration-300"
                style={{ width: `${homeDomPct}%` }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
              <span>
                Remates arco: {as_?.shots_on_target ?? 0}–{hs?.shots_on_target ?? 0}
              </span>
              <span>
                Córners: {as_?.corners ?? 0}–{hs?.corners ?? 0}
              </span>
              {as_?.possession_pct != null && hs?.possession_pct != null && (
                <span>
                  Posesión: {as_.possession_pct}%–{hs.possession_pct}%
                </span>
              )}
            </div>
          </div>
        )}

        {/* Visual 90-Minute Match Event Timeline */}
        {events.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-white/[0.08]">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="font-semibold text-slate-300">Línea de tiempo (0&apos; – 90&apos;)</span>
              <span>
                Arriba: <strong className="text-emerald-300">{game.home_team.abbreviation}</strong> · Abajo:{' '}
                <strong className="text-blue-300">{game.away_team.abbreviation}</strong>
              </span>
            </div>

            <div className="relative py-7 px-2">
              {/* Main pitch timeline rail */}
              <div className="relative h-1.5 rounded-full bg-white/[0.1]">
                <div className="absolute left-1/2 -top-1.5 h-4 w-px bg-white/[0.25]" />
              </div>

              {/* Minute ticks */}
              <div className="flex items-center justify-between text-[10px] text-slate-500 mt-1.5">
                <span>0&apos;</span>
                <span>45&apos; HT</span>
                <span>90&apos;</span>
              </div>

              {/* Home events (above rail) */}
              {homeEvents.map((ev, i) => {
                const min = parseFootballMinute(ev.minute);
                const leftPct = Math.max(3, Math.min(97, (min / 95) * 100));
                const isGoal = ev.kind === 'goal' || ev.kind === 'penalty' || ev.kind === 'own_goal';
                const icon = isGoal ? '⚽' : ev.kind === 'red' ? '🟥' : '🟨';
                return (
                  <span
                    key={`h_${ev.minute}_${i}`}
                    style={{ left: `${leftPct}%` }}
                    title={`${ev.minute} · ${ev.player} (${ev.label})`}
                    className="absolute top-0.5 -translate-x-1/2 text-xs leading-none select-none cursor-default"
                  >
                    {icon}
                  </span>
                );
              })}

              {/* Away events (below rail) */}
              {awayEvents.map((ev, i) => {
                const min = parseFootballMinute(ev.minute);
                const leftPct = Math.max(3, Math.min(97, (min / 95) * 100));
                const isGoal = ev.kind === 'goal' || ev.kind === 'penalty' || ev.kind === 'own_goal';
                const icon = isGoal ? '⚽' : ev.kind === 'red' ? '🟥' : '🟨';
                return (
                  <span
                    key={`a_${ev.minute}_${i}`}
                    style={{ left: `${leftPct}%` }}
                    title={`${ev.minute} · ${ev.player} (${ev.label})`}
                    className="absolute bottom-5 -translate-x-1/2 text-xs leading-none select-none cursor-default"
                  >
                    {icon}
                  </span>
                );
              })}
            </div>
          </div>
        )}
      </section>
    );
  }

  // BASKETBALL (NBA) MOMENTUM & QUARTER FLOW
  const awayQ = Array.isArray(game.away_linescores) ? game.away_linescores : [];
  const homeQ = Array.isArray(game.home_linescores) ? game.home_linescores : [];
  const qCount = Math.max(awayQ.length, homeQ.length);

  if (qCount === 0 && !awayNbaTotals && !homeNbaTotals) return null;

  const maxQVal = Math.max(25, ...awayQ, ...homeQ);
  const elapsedMins = estimateNbaElapsedMinutes(game);
  const currentTotal = game.away_score + game.home_score;
  const projectedFinalTotal =
    game.status === 'live' && elapsedMins >= 3
      ? Math.round((currentTotal / elapsedMins) * 48)
      : null;
  const ouLine = game.odds?.over_under ?? null;
  const paceDelta =
    projectedFinalTotal != null && ouLine != null
      ? Number((projectedFinalTotal - ouLine).toFixed(1))
      : null;

  const lastIdx = qCount - 1;
  const lastDiff = lastIdx >= 0 ? (homeQ[lastIdx] ?? 0) - (awayQ[lastIdx] ?? 0) : 0;
  const lastPeriodLabel = lastIdx >= 4 ? `OT${lastIdx - 3}` : `Q${lastIdx + 1}`;
  const momentumBanner =
    lastIdx < 0
      ? null
      : lastDiff === 0
        ? `${lastPeriodLabel} igualado`
        : lastDiff > 0
          ? `Racha ${lastPeriodLabel}: ${game.home_team.abbreviation} +${lastDiff}`
          : `Racha ${lastPeriodLabel}: ${game.away_team.abbreviation} +${Math.abs(lastDiff)}`;

  return (
    <section
      aria-label="Flujo por cuartos y ritmo en vivo"
      className="rounded-xl bg-[#0e1117] border border-white/[0.1] p-4 space-y-4 tabular-nums"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-200">
          <Zap className="w-3.5 h-3.5 text-blue-400" aria-hidden="true" />
          Flujo y Momentum por Cuarto
        </div>
        {momentumBanner && (
          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded bg-blue-500/15 text-blue-200 border border-blue-400/35">
            <Flame className="w-3 h-3" aria-hidden="true" />
            {momentumBanner}
          </span>
        )}
      </div>

      {/* Live Pace Projection vs O/U Line */}
      {projectedFinalTotal != null && (
        <div className="rounded-lg bg-[#12151c] border border-white/[0.08] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="inline-flex items-center gap-2">
            <Gauge className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span className="text-slate-300">
              Ritmo proyectado (48m):{' '}
              <strong className="text-white text-sm">{projectedFinalTotal} PTS</strong>
            </span>
          </div>
          {ouLine != null && paceDelta != null && (
            <span
              className={`text-[11px] font-bold px-2 py-0.5 rounded border ${
                paceDelta >= 0
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
              }`}
            >
              vs O/U {ouLine}: {paceDelta >= 0 ? `OVER +${paceDelta}` : `UNDER ${paceDelta}`}
            </span>
          )}
        </div>
      )}

      {/* Quarter-by-Quarter Grouped Bar Chart */}
      {qCount > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-blue-500 inline-block" />
                <strong className="text-slate-200">{game.away_team.abbreviation}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-400 inline-block" />
                <strong className="text-slate-200">{game.home_team.abbreviation}</strong>
              </span>
            </div>
            <span>Parciales por periodo</span>
          </div>

          <div
            className="grid gap-2"
            style={{ gridTemplateColumns: `repeat(${qCount}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: qCount }).map((_, idx) => {
              const av = awayQ[idx] ?? 0;
              const hv = homeQ[idx] ?? 0;
              const diff = hv - av;
              const label = idx >= 4 ? `OT${idx - 3}` : `Q${idx + 1}`;
              const aH = Math.max(8, Math.round((av / maxQVal) * 72));
              const hH = Math.max(8, Math.round((hv / maxQVal) * 72));

              return (
                <div
                  key={label}
                  className="rounded-lg bg-[#12151c] border border-white/[0.07] p-2 flex flex-col items-center gap-1.5"
                >
                  <div className="h-[78px] w-full flex items-end justify-center gap-1.5 pt-2">
                    <div className="flex flex-col items-center gap-0.5 flex-1 max-w-[26px]">
                      <span className="text-[10px] font-bold text-blue-300">{av}</span>
                      <div
                        className="w-full rounded-t bg-blue-500/85 transition-all"
                        style={{ height: `${aH}px` }}
                      />
                    </div>
                    <div className="flex flex-col items-center gap-0.5 flex-1 max-w-[26px]">
                      <span className="text-[10px] font-bold text-emerald-300">{hv}</span>
                      <div
                        className="w-full rounded-t bg-emerald-400/85 transition-all"
                        style={{ height: `${hH}px` }}
                      />
                    </div>
                  </div>
                  <div className="text-[11px] font-bold text-slate-200">{label}</div>
                  <span
                    className={`text-[10px] font-bold px-1.5 py-0.2 rounded ${
                      diff === 0
                        ? 'text-slate-400 bg-white/[0.05]'
                        : diff > 0
                          ? 'text-emerald-300 bg-emerald-500/12'
                          : 'text-blue-300 bg-blue-500/12'
                    }`}
                  >
                    {diff === 0
                      ? 'EMP'
                      : diff > 0
                        ? `${game.home_team.abbreviation} +${diff}`
                        : `${game.away_team.abbreviation} +${Math.abs(diff)}`}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Four Factors Quick Edge Chips */}
      {awayNbaTotals && homeNbaTotals && (
        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/[0.08] text-center text-[11px]">
          <div className="rounded-lg bg-[#12151c] border border-white/[0.07] p-2">
            <div className="text-slate-400 text-[10px]">Eficiencia eFG%</div>
            <div className="font-bold text-white mt-0.5">
              {awayNbaTotals.efgPct.toFixed(1)}% vs {homeNbaTotals.efgPct.toFixed(1)}%
            </div>
          </div>
          <div className="rounded-lg bg-[#12151c] border border-white/[0.07] p-2">
            <div className="text-slate-400 text-[10px]">Batalla Rebotes</div>
            <div className="font-bold text-white mt-0.5">
              {awayNbaTotals.reb} – {homeNbaTotals.reb}
            </div>
          </div>
          <div className="rounded-lg bg-[#12151c] border border-white/[0.07] p-2">
            <div className="text-slate-400 text-[10px]">Pérdidas (menos mejor)</div>
            <div className="font-bold text-white mt-0.5">
              {awayNbaTotals.tov} – {homeNbaTotals.tov}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
