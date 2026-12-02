import { supabase } from '../lib/supabase';
import type {
  FootballPlayerSeasonAverage,
  FootballTeamSeasonAverage,
  Game,
  PlayerGameStat,
  PlayerSeasonAverage,
  TeamSeasonAverage,
} from '../types/database';

export type PerformanceWindow = 'season' | 'l5' | 'l10' | 'home' | 'away';

export const PERFORMANCE_WINDOW_OPTIONS: Array<{
  key: PerformanceWindow;
  label: string;
  shortLabel: string;
}> = [
  { key: 'season', label: 'Temporada', shortLabel: 'Temp.' },
  { key: 'l5', label: 'Últimos 5', shortLabel: 'L5' },
  { key: 'l10', label: 'Últimos 10', shortLabel: 'L10' },
  { key: 'home', label: 'Solo Local', shortLabel: 'Local' },
  { key: 'away', label: 'Solo Visita', shortLabel: 'Visita' },
];

export function getWindowLabel(win: PerformanceWindow): string {
  return PERFORMANCE_WINDOW_OPTIONS.find((w) => w.key === win)?.label ?? 'Temporada';
}

export function filterPlayerLogsByWindow(
  logs: PlayerGameStat[],
  win: PerformanceWindow,
): PlayerGameStat[] {
  const active = logs.filter((r) => !r.did_not_play);
  if (win === 'season') return active;
  if (win === 'l5') return active.slice(0, 5);
  if (win === 'l10') return active.slice(0, 10);
  if (win === 'home') {
    return active.filter((r) => r.game && r.game.home_team_id === r.team_id);
  }
  return active.filter((r) => r.game && r.game.away_team_id === r.team_id);
}

export function computeNbaPlayerWindowAvg(
  base: PlayerSeasonAverage,
  logs: PlayerGameStat[],
  win: PerformanceWindow,
): PlayerSeasonAverage {
  if (win === 'season') return base;
  const scoped = filterPlayerLogsByWindow(logs, win);
  if (scoped.length === 0) {
    return {
      ...base,
      gp: 0,
      mpg: 0,
      ppg: 0,
      rpg: 0,
      apg: 0,
      spg: 0,
      bpg: 0,
      fg_pct: 0,
      tp_pct: 0,
      ft_pct: 0,
      ts_pct: 0,
      efg_pct: 0,
    };
  }

  const n = scoped.length;
  const sum = (fn: (r: PlayerGameStat) => number) =>
    scoped.reduce((acc, r) => acc + Number(fn(r) || 0), 0);

  const pts = sum((r) => r.pts);
  const reb = sum((r) => r.reb);
  const ast = sum((r) => r.ast);
  const stl = sum((r) => r.stl);
  const blk = sum((r) => r.blk);
  const mins = sum((r) => r.minutes);
  const fgm = sum((r) => r.fgm);
  const fga = sum((r) => r.fga);
  const tpm = sum((r) => r.tpm);
  const tpa = sum((r) => r.tpa);
  const ftm = sum((r) => r.ftm);
  const fta = sum((r) => r.fta);

  const fgPct = fga > 0 ? (fgm * 100) / fga : 0;
  const tpPct = tpa > 0 ? (tpm * 100) / tpa : 0;
  const ftPct = fta > 0 ? (ftm * 100) / fta : 0;
  const efgPct = fga > 0 ? ((fgm + 0.5 * tpm) * 100) / fga : 0;
  const tsDenom = 2 * (fga + 0.44 * fta);
  const tsPct = tsDenom > 0 ? (pts * 100) / tsDenom : 0;

  return {
    ...base,
    gp: n,
    mpg: Number((mins / n).toFixed(1)),
    ppg: Number((pts / n).toFixed(1)),
    rpg: Number((reb / n).toFixed(1)),
    apg: Number((ast / n).toFixed(1)),
    spg: Number((stl / n).toFixed(1)),
    bpg: Number((blk / n).toFixed(1)),
    fg_pct: Number(fgPct.toFixed(1)),
    tp_pct: Number(tpPct.toFixed(1)),
    ft_pct: Number(ftPct.toFixed(1)),
    efg_pct: Number(efgPct.toFixed(1)),
    ts_pct: Number(tsPct.toFixed(1)),
  };
}

export function computeFootballPlayerWindowAvg(
  base: FootballPlayerSeasonAverage,
  logs: PlayerGameStat[],
  win: PerformanceWindow,
): FootballPlayerSeasonAverage {
  if (win === 'season') return base;
  const scoped = filterPlayerLogsByWindow(logs, win);
  if (scoped.length === 0) {
    return {
      ...base,
      gp: 0,
      starts: 0,
      goals: 0,
      assists: 0,
      shots: 0,
      shots_on_target: 0,
      shots_pg: 0,
      sot_pg: 0,
      goals_pg: 0,
      assists_pg: 0,
      yellow_cards: 0,
      red_cards: 0,
      fouls_committed: 0,
      fouls_suffered: 0,
      saves: 0,
    };
  }

  const n = scoped.length;
  let starts = 0;
  let goals = 0;
  let assists = 0;
  let shots = 0;
  let sot = 0;
  let yc = 0;
  let rc = 0;
  let fc = 0;
  let fs = 0;
  let saves = 0;

  for (const r of scoped) {
    if (r.starter) starts += 1;
    const st = r.sport_stats;
    goals += Number(st?.goals ?? r.pts ?? 0);
    assists += Number(st?.assists ?? r.ast ?? 0);
    shots += Number(st?.shots ?? 0);
    sot += Number(st?.shots_on_target ?? 0);
    yc += Number(st?.yellow_cards ?? 0);
    rc += Number(st?.red_cards ?? 0);
    fc += Number(st?.fouls_committed ?? 0);
    fs += Number(st?.fouls_suffered ?? 0);
    saves += Number(st?.saves ?? 0);
  }

  return {
    ...base,
    gp: n,
    starts,
    goals,
    assists,
    shots,
    shots_on_target: sot,
    shots_pg: Number((shots / n).toFixed(2)),
    sot_pg: Number((sot / n).toFixed(2)),
    goals_pg: Number((goals / n).toFixed(2)),
    assists_pg: Number((assists / n).toFixed(2)),
    yellow_cards: yc,
    red_cards: rc,
    fouls_committed: fc,
    fouls_suffered: fs,
    saves,
  };
}

export function filterTeamGamesByWindow(
  teamId: number,
  games: Game[],
  win: PerformanceWindow,
): Game[] {
  const finals = games
    .filter((g) => g.status === 'final' && (g.home_team_id === teamId || g.away_team_id === teamId))
    .sort((a, b) => b.game_date.localeCompare(a.game_date) || b.id - a.id);

  if (win === 'season') return finals;
  if (win === 'l5') return finals.slice(0, 5);
  if (win === 'l10') return finals.slice(0, 10);
  if (win === 'home') return finals.filter((g) => g.home_team_id === teamId);
  return finals.filter((g) => g.away_team_id === teamId);
}

export function computeNbaTeamWindowAvg(
  base: TeamSeasonAverage,
  games: Game[],
  win: PerformanceWindow,
): TeamSeasonAverage {
  if (win === 'season') return base;
  const scoped = filterTeamGamesByWindow(base.team_id, games, win);
  if (scoped.length === 0) return { ...base, gp: 0, wins: 0, losses: 0, win_pct: 0, ppg: 0, oppg: 0, diff: 0 };

  let wins = 0;
  let pf = 0;
  let pa = 0;
  for (const g of scoped) {
    const isHome = g.home_team_id === base.team_id;
    const my = isHome ? g.home_score : g.away_score;
    const op = isHome ? g.away_score : g.home_score;
    pf += my;
    pa += op;
    if (my > op) wins += 1;
  }
  const n = scoped.length;
  const ppg = pf / n;
  const oppg = pa / n;
  return {
    ...base,
    gp: n,
    wins,
    losses: n - wins,
    win_pct: Number((wins / n).toFixed(3)),
    ppg: Number(ppg.toFixed(1)),
    oppg: Number(oppg.toFixed(1)),
    diff: Number((ppg - oppg).toFixed(1)),
  };
}

export function computeFootballTeamWindowAvg(
  base: FootballTeamSeasonAverage,
  games: Game[],
  win: PerformanceWindow,
): FootballTeamSeasonAverage {
  if (win === 'season') return base;
  const scoped = filterTeamGamesByWindow(base.team_id, games, win);
  if (scoped.length === 0) {
    return {
      ...base,
      played: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      points: 0,
      win_pct: 0,
      gf_pg: 0,
      ga_pg: 0,
      clean_sheets: 0,
      btts_pct: 0,
      over_25_pct: 0,
    };
  }

  let wins = 0;
  let draws = 0;
  let losses = 0;
  let gf = 0;
  let ga = 0;
  let cs = 0;
  let btts = 0;
  let o25 = 0;
  let posSum = 0;
  let posN = 0;
  let shSum = 0;
  let shN = 0;
  let sotSum = 0;
  let sotN = 0;
  let corSum = 0;
  let corN = 0;

  for (const g of scoped) {
    const isHome = g.home_team_id === base.team_id;
    const my = isHome ? g.home_score : g.away_score;
    const op = isHome ? g.away_score : g.home_score;
    gf += my;
    ga += op;
    if (my > op) wins += 1;
    else if (my < op) losses += 1;
    else draws += 1;
    if (op === 0) cs += 1;
    if (my > 0 && op > 0) btts += 1;
    if (my + op >= 3) o25 += 1;

    const st = isHome ? g.sport_stats?.home : g.sport_stats?.away;
    if (st?.possession_pct != null) {
      posSum += Number(st.possession_pct);
      posN += 1;
    }
    if (st?.shots != null) {
      shSum += Number(st.shots);
      shN += 1;
    }
    if (st?.shots_on_target != null) {
      sotSum += Number(st.shots_on_target);
      sotN += 1;
    }
    if (st?.corners != null) {
      corSum += Number(st.corners);
      corN += 1;
    }
  }

  const n = scoped.length;
  return {
    ...base,
    played: n,
    wins,
    draws,
    losses,
    points: wins * 3 + draws,
    win_pct: Number((wins / n).toFixed(3)),
    goals_for: gf,
    goals_against: ga,
    goal_diff: gf - ga,
    gf_pg: Number((gf / n).toFixed(2)),
    ga_pg: Number((ga / n).toFixed(2)),
    clean_sheets: cs,
    btts_pct: Number(((btts / n) * 100).toFixed(0)),
    over_25_pct: Number(((o25 / n) * 100).toFixed(0)),
    possession_avg: posN > 0 ? Number((posSum / posN).toFixed(1)) : base.possession_avg,
    shots_pg: shN > 0 ? Number((shSum / shN).toFixed(1)) : base.shots_pg,
    sot_pg: sotN > 0 ? Number((sotSum / sotN).toFixed(1)) : base.sot_pg,
    corners_pg: corN > 0 ? Number((corSum / corN).toFixed(1)) : base.corners_pg,
  };
}

export async function fetchComparePlayerLogs(
  playerIds: number[],
): Promise<Map<number, PlayerGameStat[]>> {
  const result = new Map<number, PlayerGameStat[]>();
  const validIds = Array.from(new Set(playerIds.filter((id) => Number.isFinite(id))));
  if (validIds.length === 0) return result;

  const { data } = await supabase
    .from('player_game_stats')
    .select(`
      *,
      game:games(id, game_date, status, home_team_id, away_team_id, home_score, away_score)
    `)
    .in('player_id', validIds)
    .eq('did_not_play', false)
    .order('game_id', { ascending: false })
    .limit(validIds.length * 24);

  for (const row of (data ?? []) as unknown as PlayerGameStat[]) {
    const arr = result.get(row.player_id) ?? [];
    arr.push(row);
    result.set(row.player_id, arr);
  }

  for (const arr of result.values()) {
    arr.sort((a, b) => (b.game?.game_date ?? '').localeCompare(a.game?.game_date ?? ''));
  }

  return result;
}

export async function fetchCompareTeamGames(teamIds: number[]): Promise<Game[]> {
  const validIds = Array.from(new Set(teamIds.filter((id) => Number.isFinite(id))));
  if (validIds.length === 0) return [];
  const csv = validIds.join(',');

  const { data } = await supabase
    .from('games')
    .select('id, league_id, season_id, game_date, tipoff_at, status, home_team_id, away_team_id, home_score, away_score, sport_stats')
    .eq('status', 'final')
    .or(`home_team_id.in.(${csv}),away_team_id.in.(${csv})`)
    .order('game_date', { ascending: false })
    .limit(60);

  return (data ?? []) as unknown as Game[];
}
