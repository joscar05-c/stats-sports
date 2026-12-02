import { supabase } from '../lib/supabase';
import type { Game, Player, PlayerGameStat, Team } from '../types/database';
import type { PropRecommendation } from '../utils/betting';
import { evaluateAnyPropStatus } from '../utils/footballProps';
import { buildParlayLegKey, type ParlayLegState } from './parlayService';

export interface FollowedPlayer {
  playerId: number;
  fullName: string;
  teamAbbr: string;
  position: string | null;
  headshotUrl: string | null;
  sport: 'basketball' | 'football';
  teamId?: number | null;
  addedAt: string;
}

export interface FollowedTeam {
  teamId: number;
  name: string;
  shortName: string;
  abbreviation: string;
  logoUrl: string | null;
  sport: 'basketball' | 'football';
  leagueId: number;
  addedAt: string;
}

export interface SavedWatchPick {
  key: string;
  gameId: number;
  sport: 'basketball' | 'football';
  leagueName?: string;
  gameDate: string;
  matchupLabel: string;
  prop: PropRecommendation;
  status?: ParlayLegState;
  statusLabel?: string;
  addedAt: string;
}

export interface WatchlistState {
  players: FollowedPlayer[];
  teams: FollowedTeam[];
  picks: SavedWatchPick[];
}

export interface TeamLiveSnapshot {
  teamId: number;
  liveOrNextGame: Game | null;
  lastFinalGame: Game | null;
  teamObj?: Team;
}

export interface PlayerLiveSnapshot {
  playerId: number;
  lastLineSummary: string;
  lastGameDate: string | null;
  lastGame: Game | null;
}

const WATCHLIST_STORAGE_KEY = 'cv_user_watchlist_v1';
const ALERTS_STORAGE_KEY = 'cv_watchlist_alerts_v1';

const EMPTY_WATCHLIST: WatchlistState = {
  players: [],
  teams: [],
  picks: [],
};

export function loadLocalWatchlist(): WatchlistState {
  try {
    const raw = window.localStorage.getItem(WATCHLIST_STORAGE_KEY);
    if (!raw) return EMPTY_WATCHLIST;
    const parsed = JSON.parse(raw) as Partial<WatchlistState>;
    return {
      players: Array.isArray(parsed.players) ? parsed.players : [],
      teams: Array.isArray(parsed.teams) ? parsed.teams : [],
      picks: Array.isArray(parsed.picks) ? parsed.picks : [],
    };
  } catch {
    return EMPTY_WATCHLIST;
  }
}

export function saveLocalWatchlist(state: WatchlistState): void {
  try {
    window.localStorage.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadAlertsEnabled(): boolean {
  try {
    return window.localStorage.getItem(ALERTS_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveAlertsEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(ALERTS_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

export function isBrowserNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export async function requestWatchlistAlertPermission(): Promise<'granted' | 'denied' | 'unsupported'> {
  if (!isBrowserNotificationSupported()) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  try {
    const res = await Notification.requestPermission();
    return res === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

export function notifyWatchlistEvent(title: string, body: string): void {
  if (!isBrowserNotificationSupported()) return;
  if (Notification.permission !== 'granted') return;
  try {
    new Notification(title, {
      body,
      icon: '/icon.svg',
    });
  } catch {
    // Ignore notification errors on restricted environments
  }
}

export function buildFollowedPlayer(
  player: Player,
  sport: 'basketball' | 'football',
): FollowedPlayer {
  return {
    playerId: player.id,
    fullName: player.full_name,
    teamAbbr: player.team?.abbreviation ?? (sport === 'football' ? 'FUT' : 'NBA'),
    position: player.position ?? null,
    headshotUrl: player.headshot_url ?? null,
    sport,
    teamId: player.team_id ?? null,
    addedAt: new Date().toISOString(),
  };
}

export function buildFollowedTeam(
  team: Team,
  sport: 'basketball' | 'football',
): FollowedTeam {
  return {
    teamId: team.id,
    name: team.name,
    shortName: team.short_name,
    abbreviation: team.abbreviation,
    logoUrl: team.logo_url ?? null,
    sport,
    leagueId: team.league_id,
    addedAt: new Date().toISOString(),
  };
}

export function buildSavedWatchPick(
  game: Game,
  prop: PropRecommendation,
  sport: 'basketball' | 'football',
  leagueName?: string,
): SavedWatchPick {
  const awayAbbr = game.away_team?.abbreviation || 'VIS';
  const homeAbbr = game.home_team?.abbreviation || 'LOC';
  const matchupLabel =
    sport === 'football' ? `${homeAbbr} vs ${awayAbbr}` : `${awayAbbr} @ ${homeAbbr}`;

  return {
    key: buildParlayLegKey(game.id, prop.id),
    gameId: game.id,
    sport,
    leagueName,
    gameDate: game.game_date,
    matchupLabel,
    prop,
    status: 'pending',
    addedAt: new Date().toISOString(),
  };
}

interface CloudWatchRow {
  item_type: 'player' | 'team' | 'pick';
  item_key: string;
  sport: 'basketball' | 'football';
  payload: unknown;
  created_at: string;
}

export async function fetchCloudWatchlist(userId: string): Promise<WatchlistState | null> {
  try {
    const { data, error } = await supabase
      .from('user_watchlist_items')
      .select('item_type, item_key, sport, payload, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(200);
    if (error || !data) return null;

    const players: FollowedPlayer[] = [];
    const teams: FollowedTeam[] = [];
    const picks: SavedWatchPick[] = [];

    for (const row of data as CloudWatchRow[]) {
      if (row.item_type === 'player' && row.payload) {
        players.push(row.payload as FollowedPlayer);
      } else if (row.item_type === 'team' && row.payload) {
        teams.push(row.payload as FollowedTeam);
      } else if (row.item_type === 'pick' && row.payload) {
        picks.push(row.payload as SavedWatchPick);
      }
    }
    return { players, teams, picks };
  } catch {
    return null;
  }
}

export async function upsertCloudWatchItem(
  userId: string,
  itemType: 'player' | 'team' | 'pick',
  itemKey: string,
  sport: 'basketball' | 'football',
  payload: FollowedPlayer | FollowedTeam | SavedWatchPick,
): Promise<void> {
  try {
    await supabase.from('user_watchlist_items').upsert(
      {
        user_id: userId,
        item_type: itemType,
        item_key: itemKey,
        sport,
        payload,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,item_type,item_key' },
    );
  } catch {
    // Gracefully stay local if migration isn't applied yet
  }
}

export async function deleteCloudWatchItem(
  userId: string,
  itemType: 'player' | 'team' | 'pick',
  itemKey: string,
): Promise<void> {
  try {
    await supabase
      .from('user_watchlist_items')
      .delete()
      .eq('user_id', userId)
      .eq('item_type', itemType)
      .eq('item_key', itemKey);
  } catch {
    // Ignore when cloud table isn't provisioned yet
  }
}

export function mergeWatchlists(local: WatchlistState, cloud: WatchlistState): WatchlistState {
  const playerMap = new Map<number, FollowedPlayer>();
  for (const p of local.players) playerMap.set(p.playerId, p);
  for (const p of cloud.players) playerMap.set(p.playerId, p);

  const teamMap = new Map<number, FollowedTeam>();
  for (const t of local.teams) teamMap.set(t.teamId, t);
  for (const t of cloud.teams) teamMap.set(t.teamId, t);

  const pickMap = new Map<string, SavedWatchPick>();
  for (const pk of local.picks) pickMap.set(pk.key, pk);
  for (const pk of cloud.picks) pickMap.set(pk.key, pk);

  return {
    players: Array.from(playerMap.values()).sort((a, b) => b.addedAt.localeCompare(a.addedAt)),
    teams: Array.from(teamMap.values()).sort((a, b) => b.addedAt.localeCompare(a.addedAt)),
    picks: Array.from(pickMap.values()).sort((a, b) => b.addedAt.localeCompare(a.addedAt)),
  };
}

const GAME_SELECT_WITH_TEAMS = `
  id, league_id, season_id, game_date, tipoff_at, status, status_detail,
  period, clock, home_team_id, away_team_id, home_score, away_score,
  home_linescores, away_linescores, venue, odds, sport_stats,
  home_team:teams!games_home_team_id_fkey(id, league_id, external_id, name, short_name, abbreviation, city, conference, division, primary_color, alternate_color, logo_url),
  away_team:teams!games_away_team_id_fkey(id, league_id, external_id, name, short_name, abbreviation, city, conference, division, primary_color, alternate_color, logo_url)
`;

/**
 * Evaluate saved picks in batch against live/final Supabase games & box scores.
 */
export async function refreshSavedWatchPicks(
  picks: SavedWatchPick[],
): Promise<{
  picks: SavedWatchPick[];
  gamesById: Map<number, Game>;
  newlyWon: SavedWatchPick[];
  updatedCount: number;
}> {
  const gamesById = new Map<number, Game>();
  if (picks.length === 0) {
    return { picks, gamesById, newlyWon: [], updatedCount: 0 };
  }

  const gameIds = Array.from(new Set(picks.map((p) => p.gameId)));
  const { data: gameRows, error } = await supabase
    .from('games')
    .select(GAME_SELECT_WITH_TEAMS)
    .in('id', gameIds);

  if (error || !gameRows) {
    return { picks, gamesById, newlyWon: [], updatedCount: 0 };
  }

  for (const g of gameRows as unknown as Game[]) {
    gamesById.set(g.id, g);
  }

  const playerGameIds = Array.from(
    new Set(
      picks
        .filter((p) => p.prop.scope === 'player')
        .map((p) => p.gameId)
        .filter((gid) => {
          const g = gamesById.get(gid);
          return g && (g.status === 'live' || g.status === 'final');
        }),
    ),
  );

  const boxByGame = new Map<number, PlayerGameStat[]>();
  if (playerGameIds.length > 0) {
    const { data: boxRows } = await supabase
      .from('player_game_stats')
      .select('*, player:players(id, full_name, jersey_number, position, headshot_url)')
      .in('game_id', playerGameIds);

    for (const row of (boxRows ?? []) as unknown as PlayerGameStat[]) {
      const list = boxByGame.get(row.game_id) ?? [];
      list.push(row);
      boxByGame.set(row.game_id, list);
    }
  }

  const newlyWon: SavedWatchPick[] = [];
  let updatedCount = 0;

  const nextPicks = picks.map((pk) => {
    const game = gamesById.get(pk.gameId);
    if (!game) return pk;
    const box = boxByGame.get(pk.gameId) ?? [];
    const evalRes = evaluateAnyPropStatus(pk.prop, game, box, pk.sport);
    const nextState: ParlayLegState = evalRes
      ? evalRes.state
      : game.status === 'live'
        ? 'live'
        : 'pending';
    const nextLabel = evalRes?.label;

    if (nextState !== pk.status || nextLabel !== pk.statusLabel) {
      updatedCount += 1;
      const updated: SavedWatchPick = {
        ...pk,
        status: nextState,
        statusLabel: nextLabel,
      };
      if (nextState === 'won' && pk.status !== 'won') {
        newlyWon.push(updated);
      }
      return updated;
    }
    return pk;
  });

  return { picks: nextPicks, gamesById, newlyWon, updatedCount };
}

/**
 * Fetch next/live game and last finished game for all followed teams.
 */
export async function fetchFollowedTeamsLiveStatus(
  teams: FollowedTeam[],
): Promise<Map<number, TeamLiveSnapshot>> {
  const result = new Map<number, TeamLiveSnapshot>();
  if (teams.length === 0) return result;

  const teamIds = teams.map((t) => t.teamId);
  const idCsv = teamIds.join(',');

  const { data: rows } = await supabase
    .from('games')
    .select(GAME_SELECT_WITH_TEAMS)
    .or(`home_team_id.in.(${idCsv}),away_team_id.in.(${idCsv})`)
    .order('game_date', { ascending: false })
    .order('id', { ascending: false })
    .limit(Math.min(180, teams.length * 8));

  const games = (rows ?? []) as unknown as Game[];

  for (const ft of teams) {
    const teamGames = games.filter(
      (g) => g.home_team_id === ft.teamId || g.away_team_id === ft.teamId,
    );
    const liveGame = teamGames.find((g) => g.status === 'live') ?? null;
    const upcomingGames = teamGames
      .filter((g) => g.status === 'scheduled')
      .sort((a, b) => a.game_date.localeCompare(b.game_date));
    const finalGames = teamGames
      .filter((g) => g.status === 'final')
      .sort((a, b) => b.game_date.localeCompare(a.game_date));

    const refGame = liveGame ?? upcomingGames[0] ?? finalGames[0] ?? null;
    const teamObj = refGame
      ? refGame.home_team_id === ft.teamId
        ? refGame.home_team
        : refGame.away_team
      : undefined;

    result.set(ft.teamId, {
      teamId: ft.teamId,
      liveOrNextGame: liveGame ?? upcomingGames[0] ?? null,
      lastFinalGame: finalGames[0] ?? null,
      teamObj,
    });
  }

  return result;
}

/**
 * Fetch latest stat line for all followed players.
 */
export async function fetchFollowedPlayersLiveStatus(
  players: FollowedPlayer[],
): Promise<Map<number, PlayerLiveSnapshot>> {
  const result = new Map<number, PlayerLiveSnapshot>();
  if (players.length === 0) return result;

  const playerIds = players.map((p) => p.playerId);
  const { data: rows } = await supabase
    .from('player_game_stats')
    .select(`
      player_id, game_id, minutes, pts, reb, ast, tpm, did_not_play, sport_stats,
      game:games(${GAME_SELECT_WITH_TEAMS})
    `)
    .in('player_id', playerIds)
    .eq('did_not_play', false)
    .order('game_id', { ascending: false })
    .limit(Math.min(120, players.length * 4));

  type JoinedStat = {
    player_id: number;
    minutes: number;
    pts: number;
    reb: number;
    ast: number;
    tpm: number;
    sport_stats?: Record<string, number> | null;
    game?: Game | null;
  };

  const sportByPlayer = new Map<number, 'basketball' | 'football'>();
  for (const p of players) sportByPlayer.set(p.playerId, p.sport);

  for (const row of (rows ?? []) as unknown as JoinedStat[]) {
    if (result.has(row.player_id)) continue;
    const sp = sportByPlayer.get(row.player_id) ?? 'basketball';
    let summary = '';
    if (sp === 'football') {
      const st = row.sport_stats ?? {};
      const parts: string[] = [`${row.minutes ?? 0}'`];
      if ((st.goals ?? 0) > 0) parts.push(`${st.goals}G`);
      if ((st.assists ?? 0) > 0) parts.push(`${st.assists}A`);
      if ((st.shots ?? 0) > 0) parts.push(`${st.shots} REM`);
      if ((st.shots_on_target ?? 0) > 0) parts.push(`${st.shots_on_target} Arco`);
      if ((st.saves ?? 0) > 0) parts.push(`${st.saves} Ataj.`);
      summary = parts.join(' · ');
    } else {
      summary = `${row.pts} PTS · ${row.reb} REB · ${row.ast} AST${row.tpm > 0 ? ` · ${row.tpm} 3PT` : ''}`;
    }

    result.set(row.player_id, {
      playerId: row.player_id,
      lastLineSummary: summary,
      lastGameDate: row.game?.game_date ?? null,
      lastGame: row.game ?? null,
    });
  }

  return result;
}
