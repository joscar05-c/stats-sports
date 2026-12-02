import { supabase } from '../lib/supabase';
import {
  fetchFootballGameBettingContext,
  fetchGameBettingContext,
  fetchGameBoxScore,
  type FootballGameBettingContext,
  type GameBettingContext,
} from './basketballApi';
import type { AnyBettingContext } from '../components/PropsSidebar';
import type { Game, League, PlayerGameStat, Team } from '../types/database';
import {
  buildGamePropsRecommendations,
  summarizeTeamRecent,
  type PropRecommendation,
} from '../utils/betting';
import {
  buildFootballPropsRecommendations,
  evaluateAnyPropStatus,
} from '../utils/footballProps';

export type RadarSportFilter = 'all' | 'basketball' | 'football';

export interface RadarPickItem {
  id: string;
  sport: 'basketball' | 'football';
  league: League;
  game: Game;
  prop: PropRecommendation;
  context: AnyBettingContext;
}

export interface HotStreakItem {
  streakId: string;
  scope: 'player' | 'team';
  sport: 'basketball' | 'football';
  leagueId: number;
  leagueName: string;
  entityId: number;
  entityName: string;
  teamAbbr: string;
  avatarUrl: string | null;
  metricLabel: string;
  hits: number;
  total: number;
  hitRatePct: number;
  consecutiveHits: number;
  avgValue: number;
  recentValues: number[];
  lastGameDate: string;
  teamObj?: Team;
}

export interface AccuracyBucket {
  key: string;
  label: string;
  won: number;
  lost: number;
  evaluated: number;
  pct: number | null;
}

export interface AuditedGameRow {
  game: Game;
  league: League;
  sport: 'basketball' | 'football';
  won: number;
  lost: number;
  evaluated: number;
  pct: number | null;
}

export interface ModelEffectivenessAudit {
  daysBack: number;
  generatedAt: string;
  gamesAudited: number;
  overall: {
    won: number;
    lost: number;
    push: number;
    dnp: number;
    evaluated: number;
    pct: number | null;
  };
  bySport: AccuracyBucket[];
  byStrategy: AccuracyBucket[];
  byTier: AccuracyBucket[];
  byMarket: AccuracyBucket[];
  auditedGames: AuditedGameRow[];
}

const CACHE_TTL_MS = 10 * 60 * 1000;
const topPicksCache = new Map<string, { ts: number; data: RadarPickItem[] }>();
const hotStreaksCache = new Map<string, { ts: number; data: HotStreakItem[] }>();
const auditCache = new Map<number, { ts: number; data: ModelEffectivenessAudit }>();

export function clearRadarCaches(): void {
  topPicksCache.clear();
  hotStreaksCache.clear();
  auditCache.clear();
}

function getIsoDaysOffset(daysDelta: number): string {
  const dt = new Date();
  dt.setDate(dt.getDate() + daysDelta);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

async function runInBatches<T, R>(
  items: T[],
  batchSize: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const chunk = items.slice(i, i + batchSize);
    const chunkRes = await Promise.all(chunk.map(worker));
    results.push(...chunkRes);
  }
  return results;
}

function buildPropsForGame(
  game: Game,
  ctx: AnyBettingContext,
  sport: 'basketball' | 'football',
): PropRecommendation[] {
  const homeRecent = summarizeTeamRecent(game.home_team_id, ctx.homeRecentGames);
  const awayRecent = summarizeTeamRecent(game.away_team_id, ctx.awayRecentGames);
  if (sport === 'football') {
    const fbCtx = ctx as FootballGameBettingContext;
    return buildFootballPropsRecommendations({
      game,
      homeStanding: fbCtx.homeStanding,
      awayStanding: fbCtx.awayStanding,
      homeTeamAvg: fbCtx.homeTeamAvg,
      awayTeamAvg: fbCtx.awayTeamAvg,
      homeRecent,
      awayRecent,
      homeRecentGames: fbCtx.homeRecentGames,
      awayRecentGames: fbCtx.awayRecentGames,
      keyPlayers: fbCtx.keyPlayers,
      playerRecentLogs: fbCtx.playerRecentLogs ?? [],
      playerStatuses: fbCtx.playerStatuses,
    });
  }
  const nbaCtx = ctx as GameBettingContext;
  return buildGamePropsRecommendations({
    game,
    homeStanding: nbaCtx.homeStanding,
    awayStanding: nbaCtx.awayStanding,
    homeTeamAvg: nbaCtx.homeTeamAvg,
    awayTeamAvg: nbaCtx.awayTeamAvg,
    homeRecent,
    awayRecent,
    homeRecentGames: nbaCtx.homeRecentGames,
    awayRecentGames: nbaCtx.awayRecentGames,
    keyPlayers: nbaCtx.keyPlayers,
    playerRecentLogs: nbaCtx.playerRecentLogs ?? [],
    playerStatuses: nbaCtx.playerStatuses,
  });
}

const GAME_SELECT_WITH_TEAMS = `
  id, league_id, season_id, game_date, tipoff_at, status, status_detail,
  period, clock, home_team_id, away_team_id, home_score, away_score,
  home_linescores, away_linescores, venue, odds, sport_stats,
  home_team:teams!games_home_team_id_fkey(id, league_id, external_id, name, short_name, abbreviation, city, conference, division, primary_color, alternate_color, logo_url),
  away_team:teams!games_away_team_id_fkey(id, league_id, external_id, name, short_name, abbreviation, city, conference, division, primary_color, alternate_color, logo_url)
`;

/**
 * 1. Cross-League Top Picks of the Day (NBA + all Football leagues)
 */
export async function fetchCrossLeagueTopPicks(
  leagues: League[],
  sportFilter: RadarSportFilter = 'all',
  forceRefresh = false,
): Promise<RadarPickItem[]> {
  const cacheKey = `${sportFilter}_${leagues.length}`;
  if (!forceRefresh) {
    const cached = topPicksCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
      return cached.data;
    }
  }

  const leagueMap = new Map<number, League>();
  for (const lg of leagues) leagueMap.set(lg.id, lg);

  const fromDate = getIsoDaysOffset(-1);
  const toDate = getIsoDaysOffset(4);

  const { data: rows, error } = await supabase
    .from('games')
    .select(GAME_SELECT_WITH_TEAMS)
    .in('status', ['live', 'scheduled'])
    .gte('game_date', fromDate)
    .lte('game_date', toDate)
    .order('game_date', { ascending: true })
    .order('tipoff_at', { ascending: true })
    .limit(60);

  if (error || !rows) return [];

  const allGames = (rows as unknown as Game[]).filter((g) => {
    const lg = leagueMap.get(g.league_id);
    if (!lg) return false;
    const sp: 'basketball' | 'football' = lg.sport === 'football' ? 'football' : 'basketball';
    if (sportFilter !== 'all' && sp !== sportFilter) return false;
    return Boolean(g.home_team && g.away_team);
  });

  // Balance selection across NBA & Football so both appear cleanly in the feed
  const nbaGames = allGames
    .filter((g) => (leagueMap.get(g.league_id)?.sport ?? 'basketball') === 'basketball')
    .slice(0, sportFilter === 'basketball' ? 12 : 7);
  const fbGames = allGames
    .filter((g) => leagueMap.get(g.league_id)?.sport === 'football')
    .slice(0, sportFilter === 'football' ? 14 : 10);

  // Live games first
  const targetGames = [...nbaGames, ...fbGames].sort((a, b) => {
    const liveA = a.status === 'live' ? 0 : 1;
    const liveB = b.status === 'live' ? 0 : 1;
    if (liveA !== liveB) return liveA - liveB;
    return a.game_date.localeCompare(b.game_date);
  });

  const perGamePicks = await runInBatches(targetGames, 4, async (game) => {
    const lg = leagueMap.get(game.league_id);
    if (!lg) return [] as RadarPickItem[];
    const sp: 'basketball' | 'football' = lg.sport === 'football' ? 'football' : 'basketball';
    try {
      const ctx: AnyBettingContext =
        sp === 'football'
          ? await fetchFootballGameBettingContext(game)
          : await fetchGameBettingContext(game);

      const recs = buildPropsForGame(game, ctx, sp);

      // Keep top 5 picks per game so feed stays rich and diverse across matches
      return recs.slice(0, 5).map<RadarPickItem>((prop) => ({
        id: `${game.id}__${prop.id}`,
        sport: sp,
        league: lg,
        game,
        prop,
        context: ctx,
      }));
    } catch {
      return [] as RadarPickItem[];
    }
  });

  const flattened = perGamePicks
    .flat()
    .sort((a, b) => {
      if (b.prop.confidence !== a.prop.confidence) {
        return b.prop.confidence - a.prop.confidence;
      }
      const safeA = a.prop.strategy === 'safe' ? 0 : 1;
      const safeB = b.prop.strategy === 'safe' ? 0 : 1;
      if (safeA !== safeB) return safeA - safeB;
      return a.game.game_date.localeCompare(b.game.game_date);
    });

  topPicksCache.set(cacheKey, { ts: Date.now(), data: flattened });
  return flattened;
}

interface HotStreakRpcRow {
  streak_id: string;
  scope: 'player' | 'team';
  sport: 'basketball' | 'football';
  league_id: number;
  league_name: string;
  entity_id: number;
  entity_name: string;
  team_abbr: string;
  avatar_url: string | null;
  metric_label: string;
  hits: number;
  total: number;
  hit_rate_pct: number;
  consecutive_hits: number;
  avg_value: number;
  recent_values: number[];
  last_game_date: string;
}

function countConsecutive(values: number[], predicate: (v: number) => boolean): number {
  let c = 0;
  for (const v of values) {
    if (predicate(v)) c += 1;
    else break;
  }
  return c;
}

/**
 * 2. Cross-League Hot Streaks (RPC first, seamless client-side fallback)
 */
export async function fetchHotStreaks(
  leagues: League[],
  sportFilter: RadarSportFilter = 'all',
  forceRefresh = false,
): Promise<HotStreakItem[]> {
  const cacheKey = `${sportFilter}_${leagues.length}`;
  if (!forceRefresh) {
    const cached = hotStreaksCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
      return cached.data;
    }
  }

  // Try fast Postgres RPC first
  try {
    const { data, error } = await supabase.rpc('get_hot_streaks', {
      p_sport: sportFilter,
      p_limit: 48,
    });
    if (!error && Array.isArray(data) && data.length > 0) {
      const mapped: HotStreakItem[] = (data as HotStreakRpcRow[]).map((r) => ({
        streakId: r.streak_id,
        scope: r.scope === 'team' ? 'team' : 'player',
        sport: r.sport === 'football' ? 'football' : 'basketball',
        leagueId: Number(r.league_id),
        leagueName: r.league_name,
        entityId: Number(r.entity_id),
        entityName: r.entity_name,
        teamAbbr: r.team_abbr,
        avatarUrl: r.avatar_url,
        metricLabel: r.metric_label,
        hits: Number(r.hits),
        total: Number(r.total),
        hitRatePct: Number(r.hit_rate_pct),
        consecutiveHits: Number(r.consecutive_hits),
        avgValue: Number(r.avg_value),
        recentValues: Array.isArray(r.recent_values) ? r.recent_values.map(Number) : [],
        lastGameDate: r.last_game_date,
      }));
      hotStreaksCache.set(cacheKey, { ts: Date.now(), data: mapped });
      return mapped;
    }
  } catch {
    // Fallback to direct read-only queries below
  }

  // Client-side fallback using public read-only PostgREST tables (works with zero migrations!)
  const leagueMap = new Map<number, League>();
  for (const lg of leagues) leagueMap.set(lg.id, lg);

  const sinceDate = getIsoDaysOffset(-35);
  const { data: gameRows } = await supabase
    .from('games')
    .select(GAME_SELECT_WITH_TEAMS)
    .eq('status', 'final')
    .gte('game_date', sinceDate)
    .order('game_date', { ascending: false })
    .order('id', { ascending: false })
    .limit(220);

  const finalGames = ((gameRows ?? []) as unknown as Game[]).filter((g) => {
    const lg = leagueMap.get(g.league_id);
    if (!lg) return false;
    const sp: 'basketball' | 'football' = lg.sport === 'football' ? 'football' : 'basketball';
    return (sportFilter === 'all' || sp === sportFilter) && Boolean(g.home_team && g.away_team);
  });

  const streaks: HotStreakItem[] = [];

  // A. Team Hot Streaks
  type TeamLog = {
    team: Team;
    league: League;
    sport: 'basketball' | 'football';
    gameDate: string;
    ptsFor: number;
    ptsAgainst: number;
    total: number;
  };
  const teamLogsMap = new Map<number, TeamLog[]>();
  for (const g of finalGames) {
    const lg = leagueMap.get(g.league_id)!;
    const sp: 'basketball' | 'football' = lg.sport === 'football' ? 'football' : 'basketball';
    const entries: TeamLog[] = [
      {
        team: g.home_team,
        league: lg,
        sport: sp,
        gameDate: g.game_date,
        ptsFor: g.home_score,
        ptsAgainst: g.away_score,
        total: g.home_score + g.away_score,
      },
      {
        team: g.away_team,
        league: lg,
        sport: sp,
        gameDate: g.game_date,
        ptsFor: g.away_score,
        ptsAgainst: g.home_score,
        total: g.home_score + g.away_score,
      },
    ];
    for (const e of entries) {
      const arr = teamLogsMap.get(e.team.id) ?? [];
      if (arr.length < 6) {
        arr.push(e);
        teamLogsMap.set(e.team.id, arr);
      }
    }
  }

  for (const [teamId, logs] of teamLogsMap.entries()) {
    if (logs.length < 4) continue;
    const first = logs[0];
    const n = logs.length;

    const pushTeamStreak = (
      idSuffix: string,
      metricLabel: string,
      vals: number[],
      pred: (idx: number) => boolean,
      avg: number,
    ) => {
      const hits = vals.reduce((acc, _v, i) => acc + (pred(i) ? 1 : 0), 0);
      const rate = (hits / n) * 100;
      if (rate < 80) return;
      let consec = 0;
      for (let i = 0; i < n; i += 1) {
        if (pred(i)) consec += 1;
        else break;
      }
      streaks.push({
        streakId: `t_${idSuffix}_${teamId}`,
        scope: 'team',
        sport: first.sport,
        leagueId: first.league.id,
        leagueName: first.league.short_name,
        entityId: teamId,
        entityName: first.team.short_name,
        teamAbbr: first.team.abbreviation,
        avatarUrl: first.team.logo_url ?? null,
        metricLabel,
        hits,
        total: n,
        hitRatePct: Number(rate.toFixed(1)),
        consecutiveHits: consec,
        avgValue: Number(avg.toFixed(1)),
        recentValues: vals,
        lastGameDate: first.gameDate,
        teamObj: first.team,
      });
    };

    // Win streak
    const marginAvg = logs.reduce((s, l) => s + (l.ptsFor - l.ptsAgainst), 0) / n;
    pushTeamStreak(
      'win',
      'Racha de Victorias',
      logs.map((l) => l.ptsFor),
      (i) => logs[i].ptsFor > logs[i].ptsAgainst,
      marginAvg,
    );

    if (first.sport === 'football') {
      const totAvg = logs.reduce((s, l) => s + l.total, 0) / n;
      pushTeamStreak(
        'o25',
        'Partidos +2.5 Goles',
        logs.map((l) => l.total),
        (i) => logs[i].total >= 3,
        totAvg,
      );
      pushTeamStreak(
        'btts',
        'Ambos Anotan (BTTS)',
        logs.map((l) => l.total),
        (i) => logs[i].ptsFor > 0 && logs[i].ptsAgainst > 0,
        totAvg,
      );
    } else {
      const ptsAvg = logs.reduce((s, l) => s + l.ptsFor, 0) / n;
      pushTeamStreak(
        'pts115',
        'Anota 115+ Puntos',
        logs.map((l) => l.ptsFor),
        (i) => logs[i].ptsFor >= 115,
        ptsAvg,
      );
    }
  }

  // B. Player Hot Streaks from recent finished games
  const nbaRecentIds = finalGames
    .filter((g) => (leagueMap.get(g.league_id)?.sport ?? 'basketball') === 'basketball')
    .slice(0, 32)
    .map((g) => g.id);
  const fbRecentIds = finalGames
    .filter((g) => leagueMap.get(g.league_id)?.sport === 'football')
    .slice(0, 36)
    .map((g) => g.id);
  const statGameIds = [...nbaRecentIds, ...fbRecentIds];

  const gameMetaById = new Map<number, Game>();
  for (const g of finalGames) gameMetaById.set(g.id, g);

  if (statGameIds.length > 0) {
    const { data: statRows } = await supabase
      .from('player_game_stats')
      .select(`
        game_id, league_id, team_id, player_id, minutes, pts, reb, ast, tpm, did_not_play, sport_stats,
        player:players(id, full_name, headshot_url),
        team:teams(abbreviation)
      `)
      .in('game_id', statGameIds)
      .eq('did_not_play', false)
      .gte('minutes', 18)
      .limit(1800);

    type StatRowJoined = {
      game_id: number;
      league_id: number;
      team_id: number;
      player_id: number;
      minutes: number;
      pts: number;
      reb: number;
      ast: number;
      tpm: number;
      sport_stats?: Record<string, number> | null;
      player?: { id: number; full_name: string; headshot_url: string | null } | null;
      team?: { abbreviation: string } | null;
    };

    const byPlayer = new Map<number, Array<{ row: StatRowJoined; gameDate: string }>>();
    for (const r of (statRows ?? []) as unknown as StatRowJoined[]) {
      const gm = gameMetaById.get(r.game_id);
      if (!gm || !r.player) continue;
      const arr = byPlayer.get(r.player_id) ?? [];
      arr.push({ row: r, gameDate: gm.game_date });
      byPlayer.set(r.player_id, arr);
    }

    for (const [playerId, items] of byPlayer.entries()) {
      items.sort((a, b) => b.gameDate.localeCompare(a.gameDate) || b.row.game_id - a.row.game_id);
      const slice = items.slice(0, 7);
      if (slice.length < 4) continue;

      const sample = slice[0].row;
      const lg = leagueMap.get(sample.league_id);
      if (!lg) continue;
      const sp: 'basketball' | 'football' = lg.sport === 'football' ? 'football' : 'basketball';
      const n = slice.length;

      const evalMetric = (
        idKey: string,
        label: string,
        vals: number[],
        threshold: number,
      ) => {
        const hits = vals.filter((v) => v >= threshold).length;
        const rate = (hits / n) * 100;
        if (rate < 75) return;
        const consec = countConsecutive(vals, (v) => v >= threshold);
        const avg = vals.reduce((a, b) => a + b, 0) / n;
        streaks.push({
          streakId: `p_${idKey}_${playerId}`,
          scope: 'player',
          sport: sp,
          leagueId: lg.id,
          leagueName: lg.short_name,
          entityId: playerId,
          entityName: sample.player?.full_name ?? `Jugador #${playerId}`,
          teamAbbr: sample.team?.abbreviation ?? (sp === 'football' ? 'FUT' : 'NBA'),
          avatarUrl: sample.player?.headshot_url ?? null,
          metricLabel: label,
          hits,
          total: n,
          hitRatePct: Number(rate.toFixed(1)),
          consecutiveHits: consec,
          avgValue: Number(avg.toFixed(1)),
          recentValues: vals,
          lastGameDate: slice[0].gameDate,
        });
      };

      if (sp === 'basketball') {
        evalMetric('pts20', '20+ Puntos', slice.map((x) => Number(x.row.pts ?? 0)), 20);
        evalMetric('reb8', '8+ Rebotes', slice.map((x) => Number(x.row.reb ?? 0)), 8);
        evalMetric('ast6', '6+ Asistencias', slice.map((x) => Number(x.row.ast ?? 0)), 6);
        evalMetric('tpm2', '2+ Triples', slice.map((x) => Number(x.row.tpm ?? 0)), 2);
      } else {
        const fbSlice = slice.filter((x) => Number(x.row.minutes ?? 0) >= 45);
        if (fbSlice.length >= 4) {
          evalMetric(
            'sh2',
            '2+ Remates',
            fbSlice.map((x) => Number(x.row.sport_stats?.shots ?? 0)),
            2,
          );
          evalMetric(
            'sot1',
            '1+ Remate al Arco',
            fbSlice.map((x) => Number(x.row.sport_stats?.shots_on_target ?? 0)),
            1,
          );
          evalMetric(
            'sav3',
            '3+ Atajadas',
            fbSlice.map((x) => Number(x.row.sport_stats?.saves ?? 0)),
            3,
          );
        }
      }
    }
  }

  const sorted = streaks
    .sort((a, b) => {
      if (b.consecutiveHits !== a.consecutiveHits) return b.consecutiveHits - a.consecutiveHits;
      if (b.hitRatePct !== a.hitRatePct) return b.hitRatePct - a.hitRatePct;
      if (b.total !== a.total) return b.total - a.total;
      return b.lastGameDate.localeCompare(a.lastGameDate);
    })
    .slice(0, 48);

  hotStreaksCache.set(cacheKey, { ts: Date.now(), data: sorted });
  return sorted;
}

function classifyAuditMarket(prop: PropRecommendation, sport: 'basketball' | 'football'): {
  key: string;
  label: string;
} {
  if (sport === 'basketball') {
    if (prop.scope === 'team') {
      if (prop.pick === 'SPREAD' || prop.pick === 'ML') {
        return { key: 'nba_side', label: 'NBA · Ganador / Spread' };
      }
      return { key: 'nba_totals', label: 'NBA · Totales de Puntos' };
    }
    if (prop.metricKey === 'pts' || prop.metricKey === 'pra') {
      return { key: 'nba_player_pts', label: 'NBA · Puntos y P+R+A' };
    }
    return { key: 'nba_player_other', label: 'NBA · Reb / Ast / 3PT' };
  }

  switch (prop.marketCategory) {
    case 'goals':
      return { key: 'fb_goals', label: 'Fútbol · Goles / 1T / BTTS' };
    case 'result':
      return { key: 'fb_result', label: 'Fútbol · 1X2 / Doble Oport.' };
    case 'corners':
      return { key: 'fb_corners', label: 'Fútbol · Córners' };
    case 'shots':
      return { key: 'fb_shots', label: 'Fútbol · Remates' };
    case 'cards':
    case 'fouls':
      return { key: 'fb_cards_fouls', label: 'Fútbol · Tarjetas y Faltas' };
    case 'player':
      return { key: 'fb_player', label: 'Fútbol · Props Jugadores' };
    default:
      return { key: 'fb_other', label: 'Fútbol · Otros Mercados' };
  }
}

function finalizeBuckets(map: Map<string, { label: string; won: number; lost: number }>): AccuracyBucket[] {
  return Array.from(map.entries())
    .map(([key, v]) => {
      const evaluated = v.won + v.lost;
      return {
        key,
        label: v.label,
        won: v.won,
        lost: v.lost,
        evaluated,
        pct: evaluated > 0 ? Number(((v.won / evaluated) * 100).toFixed(1)) : null,
      };
    })
    .filter((b) => b.evaluated > 0)
    .sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0) || b.evaluated - a.evaluated);
}

/**
 * 3. Verified Historical Model Effectiveness Audit (Last 7 / 14 / 30 days)
 */
export async function fetchModelEffectivenessAudit(
  leagues: League[],
  daysBack: 7 | 14 | 30 = 14,
  forceRefresh = false,
): Promise<ModelEffectivenessAudit> {
  if (!forceRefresh) {
    const cached = auditCache.get(daysBack);
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
      return cached.data;
    }
  }

  const leagueMap = new Map<number, League>();
  for (const lg of leagues) leagueMap.set(lg.id, lg);

  const cutoff = getIsoDaysOffset(-daysBack);
  const { data: rows } = await supabase
    .from('games')
    .select(GAME_SELECT_WITH_TEAMS)
    .eq('status', 'final')
    .gte('game_date', cutoff)
    .order('game_date', { ascending: false })
    .order('id', { ascending: false })
    .limit(90);

  const candidates = ((rows ?? []) as unknown as Game[]).filter(
    (g) => leagueMap.has(g.league_id) && Boolean(g.home_team && g.away_team),
  );

  // Sample balanced set of NBA + Football finished games for fast real-time auditing
  const nbaFinals = candidates
    .filter((g) => (leagueMap.get(g.league_id)?.sport ?? 'basketball') === 'basketball')
    .slice(0, daysBack === 7 ? 7 : 10);
  const fbFinals = candidates
    .filter((g) => leagueMap.get(g.league_id)?.sport === 'football')
    .slice(0, daysBack === 7 ? 8 : 12);

  const sampleGames = [...nbaFinals, ...fbFinals].sort((a, b) =>
    b.game_date.localeCompare(a.game_date),
  );

  let totalWon = 0;
  let totalLost = 0;
  let totalPush = 0;
  let totalDnp = 0;

  const sportMap = new Map<string, { label: string; won: number; lost: number }>([
    ['basketball', { label: 'NBA (Baloncesto)', won: 0, lost: 0 }],
    ['football', { label: 'Fútbol (Todas las ligas)', won: 0, lost: 0 }],
  ]);
  const strategyMap = new Map<string, { label: string; won: number; lost: number }>([
    ['safe', { label: 'Líneas Seguras (Safe)', won: 0, lost: 0 }],
    ['value', { label: 'Cuota / Valor (Value)', won: 0, lost: 0 }],
  ]);
  const tierMap = new Map<string, { label: string; won: number; lost: number }>([
    ['very_high', { label: 'Muy Alta (80%+)', won: 0, lost: 0 }],
    ['high', { label: 'Alta (68% – 79%)', won: 0, lost: 0 }],
    ['medium', { label: 'Media (< 68%)', won: 0, lost: 0 }],
  ]);
  const marketMap = new Map<string, { label: string; won: number; lost: number }>();

  const bump = (
    m: Map<string, { label: string; won: number; lost: number }>,
    key: string,
    label: string,
    won: boolean,
  ) => {
    const cur = m.get(key) ?? { label, won: 0, lost: 0 };
    if (won) cur.won += 1;
    else cur.lost += 1;
    m.set(key, cur);
  };

  const auditedGamesRaw = await runInBatches(sampleGames, 4, async (game) => {
    const lg = leagueMap.get(game.league_id);
    if (!lg) return null;
    const sp: 'basketball' | 'football' = lg.sport === 'football' ? 'football' : 'basketball';
    try {
      const [ctx, box]: [AnyBettingContext, PlayerGameStat[]] = await Promise.all([
        sp === 'football' ? fetchFootballGameBettingContext(game) : fetchGameBettingContext(game),
        fetchGameBoxScore(game.id),
      ]);

      const recs = buildPropsForGame(game, ctx, sp);

      let gWon = 0;
      let gLost = 0;

      for (const prop of recs) {
        const res = evaluateAnyPropStatus(prop, game, box, sp);
        if (!res) continue;
        if (res.state === 'push') {
          totalPush += 1;
          continue;
        }
        if (res.state === 'dnp') {
          totalDnp += 1;
          continue;
        }
        if (res.state !== 'won' && res.state !== 'lost') continue;

        const isWon = res.state === 'won';
        if (isWon) {
          totalWon += 1;
          gWon += 1;
        } else {
          totalLost += 1;
          gLost += 1;
        }

        bump(sportMap, sp, sp === 'basketball' ? 'NBA (Baloncesto)' : 'Fútbol (Todas las ligas)', isWon);
        const stratKey = prop.strategy === 'safe' ? 'safe' : 'value';
        bump(
          strategyMap,
          stratKey,
          stratKey === 'safe' ? 'Líneas Seguras (Safe)' : 'Cuota / Valor (Value)',
          isWon,
        );
        const tierKey =
          prop.confidence >= 80 ? 'very_high' : prop.confidence >= 68 ? 'high' : 'medium';
        const tierLabel =
          tierKey === 'very_high'
            ? 'Muy Alta (80%+)'
            : tierKey === 'high'
              ? 'Alta (68% – 79%)'
              : 'Media (< 68%)';
        bump(tierMap, tierKey, tierLabel, isWon);

        const mk = classifyAuditMarket(prop, sp);
        bump(marketMap, mk.key, mk.label, isWon);
      }

      const evaluated = gWon + gLost;
      return {
        game,
        league: lg,
        sport: sp,
        won: gWon,
        lost: gLost,
        evaluated,
        pct: evaluated > 0 ? Number(((gWon / evaluated) * 100).toFixed(1)) : null,
      } satisfies AuditedGameRow;
    } catch {
      return null;
    }
  });

  const auditedGames = auditedGamesRaw.filter((x): x is AuditedGameRow => x != null && x.evaluated > 0);
  const overallEvaluated = totalWon + totalLost;

  const audit: ModelEffectivenessAudit = {
    daysBack,
    generatedAt: new Date().toISOString(),
    gamesAudited: auditedGames.length,
    overall: {
      won: totalWon,
      lost: totalLost,
      push: totalPush,
      dnp: totalDnp,
      evaluated: overallEvaluated,
      pct: overallEvaluated > 0 ? Number(((totalWon / overallEvaluated) * 100).toFixed(1)) : null,
    },
    bySport: finalizeBuckets(sportMap),
    byStrategy: finalizeBuckets(strategyMap),
    byTier: [
      ...(['very_high', 'high', 'medium'] as const)
        .map((k) => {
          const v = tierMap.get(k)!;
          const evaluated = v.won + v.lost;
          return {
            key: k,
            label: v.label,
            won: v.won,
            lost: v.lost,
            evaluated,
            pct: evaluated > 0 ? Number(((v.won / evaluated) * 100).toFixed(1)) : null,
          };
        })
        .filter((b) => b.evaluated > 0),
    ],
    byMarket: finalizeBuckets(marketMap),
    auditedGames,
  };

  auditCache.set(daysBack, { ts: Date.now(), data: audit });
  return audit;
}
