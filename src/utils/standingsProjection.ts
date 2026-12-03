import { supabase } from '../lib/supabase';
import type { Game, TeamStanding } from '../types/database';

export type SimOutcome = 'home' | 'draw' | 'away';

export interface TeamFormAndNext {
  teamId: number;
  formL5: Array<'W' | 'D' | 'L'>;
  recentWinRate: number | null;
  recentPointsPerGame: number | null;
  nextGame: Game | null;
}

export interface SeasonStandingsContext {
  byTeamId: Map<number, TeamFormAndNext>;
  upcomingGames: Game[];
}

export interface SimulatedStandingRow {
  standing: TeamStanding;
  baseRank: number;
  simRank: number;
  rankDelta: number; // positive = moved up, negative = moved down
  projectedFinal: number; // projected final points (football) or wins (NBA)
  expectedSeasonGames: number;
  formL5: Array<'W' | 'D' | 'L'>;
  nextGame: Game | null;
}

const GAME_SELECT_LIGHT = `
  id, league_id, season_id, game_date, tipoff_at, status, status_detail,
  period, clock, home_team_id, away_team_id, home_score, away_score,
  home_linescores, away_linescores, venue, odds, sport_stats,
  home_team:teams!games_home_team_id_fkey(id, league_id, external_id, name, short_name, abbreviation, city, conference, division, primary_color, alternate_color, logo_url),
  away_team:teams!games_away_team_id_fkey(id, league_id, external_id, name, short_name, abbreviation, city, conference, division, primary_color, alternate_color, logo_url)
`;

export async function fetchSeasonStandingsContext(
  seasonId: number,
): Promise<SeasonStandingsContext> {
  const byTeamId = new Map<number, TeamFormAndNext>();

  const [{ data: finalRows }, { data: upcomingRows }] = await Promise.all([
    supabase
      .from('games')
      .select('id, game_date, status, home_team_id, away_team_id, home_score, away_score')
      .eq('season_id', seasonId)
      .eq('status', 'final')
      .order('game_date', { ascending: false })
      .order('id', { ascending: false })
      .limit(260),
    supabase
      .from('games')
      .select(GAME_SELECT_LIGHT)
      .eq('season_id', seasonId)
      .in('status', ['live', 'scheduled'])
      .order('game_date', { ascending: true })
      .order('tipoff_at', { ascending: true })
      .limit(40),
  ]);

  type MinimalFinal = {
    id: number;
    game_date: string;
    home_team_id: number;
    away_team_id: number;
    home_score: number;
    away_score: number;
  };

  const resultsByTeam = new Map<number, Array<'W' | 'D' | 'L'>>();
  for (const g of (finalRows ?? []) as MinimalFinal[]) {
    const pushRes = (tid: number, my: number, op: number) => {
      const list = resultsByTeam.get(tid) ?? [];
      if (list.length < 5) {
        list.push(my > op ? 'W' : my < op ? 'L' : 'D');
        resultsByTeam.set(tid, list);
      }
    };
    pushRes(g.home_team_id, g.home_score, g.away_score);
    pushRes(g.away_team_id, g.away_score, g.home_score);
  }

  const upcomingGames = ((upcomingRows ?? []) as unknown as Game[]).filter(
    (g) => Boolean(g.home_team && g.away_team),
  );

  const nextGameByTeam = new Map<number, Game>();
  for (const g of upcomingGames) {
    if (!nextGameByTeam.has(g.home_team_id)) nextGameByTeam.set(g.home_team_id, g);
    if (!nextGameByTeam.has(g.away_team_id)) nextGameByTeam.set(g.away_team_id, g);
  }

  const allTeamIds = new Set<number>([...resultsByTeam.keys(), ...nextGameByTeam.keys()]);
  for (const tid of allTeamIds) {
    const formL5 = resultsByTeam.get(tid) ?? [];
    const n = formL5.length;
    const wins = formL5.filter((r) => r === 'W').length;
    const draws = formL5.filter((r) => r === 'D').length;
    byTeamId.set(tid, {
      teamId: tid,
      formL5,
      recentWinRate: n > 0 ? wins / n : null,
      recentPointsPerGame: n > 0 ? (wins * 3 + draws) / n : null,
      nextGame: nextGameByTeam.get(tid) ?? null,
    });
  }

  return { byTeamId, upcomingGames };
}

export function getExpectedSeasonGames(
  sport: 'basketball' | 'football',
  leagueSlug: string | undefined,
  totalRows: number,
  maxPlayed: number,
): number {
  if (sport !== 'football') return Math.max(82, maxPlayed);
  if (leagueSlug === 'champions-league' || leagueSlug === 'europa-league') return Math.max(8, maxPlayed);
  if (
    leagueSlug === 'conference-league' ||
    leagueSlug === 'womens-champions-league' ||
    leagueSlug === 'uefa-nations-league' ||
    leagueSlug === 'libertadores' ||
    leagueSlug === 'sudamericana'
  ) {
    return Math.max(6, maxPlayed);
  }
  if (leagueSlug === 'bundesliga' || leagueSlug === 'ligue-1' || leagueSlug === 'mls') {
    return Math.max(34, maxPlayed);
  }
  if (leagueSlug === 'liga-mx') return Math.max(17, maxPlayed);
  if (
    leagueSlug === 'premier-league' ||
    leagueSlug === 'laliga' ||
    leagueSlug === 'serie-a' ||
    leagueSlug === 'brasileirao'
  ) {
    return Math.max(38, maxPlayed);
  }
  if (totalRows >= 16) return Math.max((totalRows - 1) * 2, maxPlayed);
  if (totalRows >= 10) return Math.max(totalRows - 1, maxPlayed);
  return Math.max(Math.max(6, (totalRows - 1) * 2), maxPlayed);
}

export function buildSimulatedStandings(params: {
  rows: TeamStanding[];
  sport: 'basketball' | 'football';
  leagueSlug?: string;
  context: SeasonStandingsContext | null;
  simPicks: Record<number, SimOutcome>;
}): SimulatedStandingRow[] {
  const { rows, sport, leagueSlug, context, simPicks } = params;
  if (rows.length === 0) return [];

  const maxPlayed = rows.reduce((m, r) => {
    const p = sport === 'football' ? Number(r.played ?? r.wins + (r.draws ?? 0) + r.losses) : r.wins + r.losses;
    return Math.max(m, p);
  }, 0);

  const expectedSeasonGames = getExpectedSeasonGames(sport, leagueSlug, rows.length, maxPlayed);

  // Clone rows and apply simulated upcoming fixture outcomes
  const cloned = rows.map((s, idx) => ({
    baseRank: s.playoff_seed ?? idx + 1,
    standing: { ...s },
  }));

  const byTeam = new Map<number, (typeof cloned)[number]>();
  for (const item of cloned) byTeam.set(item.standing.team_id, item);

  const upcoming = context?.upcomingGames ?? [];
  for (const g of upcoming) {
    const pick = simPicks[g.id];
    if (!pick) continue;
    const homeEntry = byTeam.get(g.home_team_id);
    const awayEntry = byTeam.get(g.away_team_id);

    if (sport === 'football') {
      if (homeEntry) {
        const st = homeEntry.standing;
        st.played = Number(st.played ?? st.wins + (st.draws ?? 0) + st.losses) + 1;
        if (pick === 'home') {
          st.wins += 1;
          st.points = Number(st.points ?? 0) + 3;
          st.goals_for = Number(st.goals_for ?? 0) + 1;
          st.goal_diff = Number(st.goal_diff ?? 0) + 1;
        } else if (pick === 'draw') {
          st.draws = Number(st.draws ?? 0) + 1;
          st.points = Number(st.points ?? 0) + 1;
        } else {
          st.losses += 1;
          st.goals_against = Number(st.goals_against ?? 0) + 1;
          st.goal_diff = Number(st.goal_diff ?? 0) - 1;
        }
      }
      if (awayEntry) {
        const st = awayEntry.standing;
        st.played = Number(st.played ?? st.wins + (st.draws ?? 0) + st.losses) + 1;
        if (pick === 'away') {
          st.wins += 1;
          st.points = Number(st.points ?? 0) + 3;
          st.goals_for = Number(st.goals_for ?? 0) + 1;
          st.goal_diff = Number(st.goal_diff ?? 0) + 1;
        } else if (pick === 'draw') {
          st.draws = Number(st.draws ?? 0) + 1;
          st.points = Number(st.points ?? 0) + 1;
        } else {
          st.losses += 1;
          st.goals_against = Number(st.goals_against ?? 0) + 1;
          st.goal_diff = Number(st.goal_diff ?? 0) - 1;
        }
      }
    } else {
      if (homeEntry) {
        const st = homeEntry.standing;
        if (pick === 'home') st.wins += 1;
        else st.losses += 1;
        const tot = Math.max(1, st.wins + st.losses);
        st.win_pct = Number((st.wins / tot).toFixed(3));
      }
      if (awayEntry) {
        const st = awayEntry.standing;
        if (pick === 'away') st.wins += 1;
        else st.losses += 1;
        const tot = Math.max(1, st.wins + st.losses);
        st.win_pct = Number((st.wins / tot).toFixed(3));
      }
    }
  }

  const hasSimulations = Object.keys(simPicks).length > 0;
  if (hasSimulations) {
    cloned.sort((a, b) => {
      if (sport === 'football') {
        const pDiff = Number(b.standing.points ?? 0) - Number(a.standing.points ?? 0);
        if (pDiff !== 0) return pDiff;
        const gdDiff = Number(b.standing.goal_diff ?? 0) - Number(a.standing.goal_diff ?? 0);
        if (gdDiff !== 0) return gdDiff;
        return Number(b.standing.goals_for ?? 0) - Number(a.standing.goals_for ?? 0);
      }
      const pctDiff = Number(b.standing.win_pct ?? 0) - Number(a.standing.win_pct ?? 0);
      if (Math.abs(pctDiff) > 0.0001) return pctDiff;
      return b.standing.wins - a.standing.wins;
    });
  }

  return cloned.map((entry, idx) => {
    const simRank = hasSimulations ? idx + 1 : entry.baseRank;
    const rankDelta = entry.baseRank - simRank;
    const st = entry.standing;
    const ctx = context?.byTeamId.get(st.team_id);
    const formL5 = ctx?.formL5 ?? [];

    let projectedFinal = 0;
    if (sport === 'football') {
      const played = Number(st.played ?? st.wins + (st.draws ?? 0) + st.losses);
      const pts = Number(st.points ?? 0);
      const rem = Math.max(0, expectedSeasonGames - played);
      const seasonPpg = played > 0 ? pts / played : 1.2;
      const weightedPpg =
        ctx?.recentPointsPerGame != null
          ? seasonPpg * 0.72 + ctx.recentPointsPerGame * 0.28
          : seasonPpg;
      projectedFinal = Math.round(pts + rem * weightedPpg);
    } else {
      const played = st.wins + st.losses;
      const rem = Math.max(0, expectedSeasonGames - played);
      const seasonWp = played > 0 ? st.wins / played : 0.5;
      const weightedWp =
        ctx?.recentWinRate != null ? seasonWp * 0.72 + ctx.recentWinRate * 0.28 : seasonWp;
      projectedFinal = Math.round(st.wins + rem * weightedWp);
    }

    return {
      standing: st,
      baseRank: entry.baseRank,
      simRank,
      rankDelta,
      projectedFinal,
      expectedSeasonGames,
      formL5,
      nextGame: ctx?.nextGame ?? null,
    };
  });
}
