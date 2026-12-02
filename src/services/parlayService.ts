import { supabase } from '../lib/supabase';
import type { Game, PlayerGameStat } from '../types/database';
import type { PropRecommendation } from '../utils/betting';
import { evaluateAnyPropStatus } from '../utils/footballProps';

export type TicketCurrency = 'PEN' | 'USD';
export type ParlayLegState = 'pending' | 'live' | 'won' | 'lost' | 'push' | 'dnp';
export type SavedTicketStatus = 'pending' | 'won' | 'lost' | 'push';

export interface ParlayLeg {
  key: string;
  gameId: number;
  sport: 'basketball' | 'football';
  leagueName?: string;
  gameDate: string;
  matchupLabel: string;
  prop: PropRecommendation;
  customMultiplier?: number;
  status?: ParlayLegState;
  statusLabel?: string;
}

export interface SavedTicket {
  id: string;
  title: string;
  legs: ParlayLeg[];
  currency: TicketCurrency;
  stake: number;
  bankroll: number;
  totalOdds: number;
  combinedProbPct: number;
  expectedValuePct: number;
  potentialReturn: number;
  status: SavedTicketStatus;
  settledReturn: number;
  createdAt: string;
  updatedAt: string;
}

export interface BankrollPreferences {
  currency: TicketCurrency;
  bankroll: number;
  stake: number;
}

export interface ParlayMetrics {
  legsCount: number;
  totalOdds: number;
  combinedProb: number;
  combinedProbPct: number;
  impliedProbPct: number;
  expectedValuePct: number;
  kellyFullPct: number;
  kellyQuarterPct: number;
  recommendedStake: number;
  potentialReturn: number;
  potentialProfit: number;
  riskLabel: 'Conservador' | 'Moderado' | 'Agresivo' | 'Alto Riesgo';
  sameGameGroups: number;
}

export interface TicketsRoiSummary {
  totalTickets: number;
  settledTickets: number;
  wonTickets: number;
  lostTickets: number;
  pushTickets: number;
  pendingTickets: number;
  winRatePct: number | null;
  legWon: number;
  legLost: number;
  legEvaluated: number;
  legAccuracyPct: number | null;
  totalStaked: number;
  totalReturned: number;
  netProfit: number;
  roiPct: number | null;
}

const SLIP_STORAGE_KEY = 'cv_parlay_slip_v1';
const TICKETS_STORAGE_KEY = 'cv_parlay_tickets_v1';
const BANKROLL_STORAGE_KEY = 'cv_parlay_bankroll_v1';

export function buildParlayLegKey(gameId: number, propId: string): string {
  return `${gameId}__${propId}`;
}

export function getLegMultiplier(leg: ParlayLeg): number {
  const raw = leg.customMultiplier ?? leg.prop.estimatedMultiplier;
  if (!Number.isFinite(raw) || raw < 1.01) return 1.05;
  return Number(raw.toFixed(2));
}

export function createParlayLeg(
  game: Game,
  prop: PropRecommendation,
  sport: 'basketball' | 'football',
  leagueName?: string,
): ParlayLeg {
  const awayAbbr = game.away_team?.abbreviation || 'VIS';
  const homeAbbr = game.home_team?.abbreviation || 'LOC';
  const sep = sport === 'football' ? 'vs' : '@';
  const matchupLabel =
    sport === 'football' ? `${homeAbbr} ${sep} ${awayAbbr}` : `${awayAbbr} ${sep} ${homeAbbr}`;

  return {
    key: buildParlayLegKey(game.id, prop.id),
    gameId: game.id,
    sport,
    leagueName,
    gameDate: game.game_date,
    matchupLabel,
    prop,
    status: 'pending',
  };
}

export function computeParlayMetrics(
  legs: ParlayLeg[],
  stake: number,
  bankroll: number,
): ParlayMetrics {
  const safeStake = Number.isFinite(stake) && stake > 0 ? stake : 0;
  const safeBankroll = Number.isFinite(bankroll) && bankroll > 0 ? bankroll : 0;

  if (legs.length === 0) {
    return {
      legsCount: 0,
      totalOdds: 1,
      combinedProb: 0,
      combinedProbPct: 0,
      impliedProbPct: 0,
      expectedValuePct: 0,
      kellyFullPct: 0,
      kellyQuarterPct: 0,
      recommendedStake: 0,
      potentialReturn: 0,
      potentialProfit: 0,
      riskLabel: 'Conservador',
      sameGameGroups: 0,
    };
  }

  let totalOdds = 1;
  let combinedProb = 1;
  const gameCounts = new Map<number, number>();

  for (const leg of legs) {
    totalOdds *= getLegMultiplier(leg);
    const p = Math.max(0.05, Math.min(0.95, leg.prop.confidence / 100));
    combinedProb *= p;
    gameCounts.set(leg.gameId, (gameCounts.get(leg.gameId) ?? 0) + 1);
  }

  let sameGameGroups = 0;
  for (const count of gameCounts.values()) {
    if (count > 1) sameGameGroups += 1;
  }

  const roundedOdds = Number(totalOdds.toFixed(2));
  const combinedProbPct = Number((combinedProb * 100).toFixed(1));
  const impliedProbPct = Number(((1 / Math.max(1.01, roundedOdds)) * 100).toFixed(1));
  const expectedValuePct = Number(((combinedProb * roundedOdds - 1) * 100).toFixed(1));

  // Kelly Criterion: f* = (b*p - q) / b where b = odds - 1
  const b = Math.max(0.01, roundedOdds - 1);
  const q = 1 - combinedProb;
  const rawKelly = (b * combinedProb - q) / b;
  const kellyFullPct = Number((Math.max(0, rawKelly) * 100).toFixed(2));
  // Quarter-Kelly capped at 10% bankroll for disciplined bankroll sizing
  const kellyQuarterPct = Number(Math.min(10, kellyFullPct * 0.25).toFixed(2));
  const recommendedStake =
    safeBankroll > 0 && kellyQuarterPct > 0
      ? Number(((safeBankroll * kellyQuarterPct) / 100).toFixed(2))
      : 0;

  const potentialReturn = Number((safeStake * roundedOdds).toFixed(2));
  const potentialProfit = Number((potentialReturn - safeStake).toFixed(2));

  const riskLabel: ParlayMetrics['riskLabel'] =
    combinedProb >= 0.55
      ? 'Conservador'
      : combinedProb >= 0.35
        ? 'Moderado'
        : combinedProb >= 0.18
          ? 'Agresivo'
          : 'Alto Riesgo';

  return {
    legsCount: legs.length,
    totalOdds: roundedOdds,
    combinedProb,
    combinedProbPct,
    impliedProbPct,
    expectedValuePct,
    kellyFullPct,
    kellyQuarterPct,
    recommendedStake,
    potentialReturn,
    potentialProfit,
    riskLabel,
    sameGameGroups,
  };
}

export function loadActiveSlip(): ParlayLeg[] {
  try {
    const raw = window.localStorage.getItem(SLIP_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ParlayLeg[]) : [];
  } catch {
    return [];
  }
}

export function saveActiveSlip(legs: ParlayLeg[]): void {
  try {
    window.localStorage.setItem(SLIP_STORAGE_KEY, JSON.stringify(legs));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadBankrollPrefs(): BankrollPreferences {
  try {
    const raw = window.localStorage.getItem(BANKROLL_STORAGE_KEY);
    if (!raw) return { currency: 'PEN', bankroll: 500, stake: 20 };
    const parsed = JSON.parse(raw) as Partial<BankrollPreferences>;
    return {
      currency: parsed.currency === 'USD' ? 'USD' : 'PEN',
      bankroll:
        typeof parsed.bankroll === 'number' && Number.isFinite(parsed.bankroll) && parsed.bankroll > 0
          ? parsed.bankroll
          : 500,
      stake:
        typeof parsed.stake === 'number' && Number.isFinite(parsed.stake) && parsed.stake > 0
          ? parsed.stake
          : 20,
    };
  } catch {
    return { currency: 'PEN', bankroll: 500, stake: 20 };
  }
}

export function saveBankrollPrefs(prefs: BankrollPreferences): void {
  try {
    window.localStorage.setItem(BANKROLL_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSavedTickets(): SavedTicket[] {
  try {
    const raw = window.localStorage.getItem(TICKETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedTicket[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalTickets(tickets: SavedTicket[]): void {
  try {
    window.localStorage.setItem(TICKETS_STORAGE_KEY, JSON.stringify(tickets));
  } catch {
    // Ignore storage quota errors
  }
}

export function generateTicketId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `tkt_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function createSavedTicket(params: {
  title: string;
  legs: ParlayLeg[];
  currency: TicketCurrency;
  stake: number;
  bankroll: number;
}): SavedTicket {
  const now = new Date().toISOString();
  const metrics = computeParlayMetrics(params.legs, params.stake, params.bankroll);
  const cleanTitle =
    params.title.trim() ||
    `Boleto ${params.legs.length} ${params.legs.length === 1 ? 'selección' : 'selecciones'} · ${new Date().toLocaleDateString('es-PE', { day: '2-digit', month: 'short' })}`;

  return {
    id: generateTicketId(),
    title: cleanTitle,
    legs: params.legs.map((l) => ({ ...l, status: l.status ?? 'pending' })),
    currency: params.currency,
    stake: Number(params.stake.toFixed(2)),
    bankroll: Number(params.bankroll.toFixed(2)),
    totalOdds: metrics.totalOdds,
    combinedProbPct: metrics.combinedProbPct,
    expectedValuePct: metrics.expectedValuePct,
    potentialReturn: metrics.potentialReturn,
    status: 'pending',
    settledReturn: 0,
    createdAt: now,
    updatedAt: now,
  };
}

interface CloudTicketRow {
  id: string;
  title: string;
  currency: TicketCurrency;
  stake: number;
  bankroll: number;
  total_odds: number;
  combined_prob_pct: number;
  expected_value_pct: number;
  potential_return: number;
  status: SavedTicketStatus;
  settled_return: number;
  legs: ParlayLeg[];
  created_at: string;
  updated_at: string;
}

export async function fetchCloudTickets(userId: string): Promise<SavedTicket[] | null> {
  try {
    const { data, error } = await supabase
      .from('user_parlay_tickets')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(100);
    if (error || !data) return null;
    return (data as CloudTicketRow[]).map((r) => ({
      id: r.id,
      title: r.title,
      currency: r.currency === 'USD' ? 'USD' : 'PEN',
      stake: Number(r.stake ?? 0),
      bankroll: Number(r.bankroll ?? 500),
      totalOdds: Number(r.total_odds ?? 1),
      combinedProbPct: Number(r.combined_prob_pct ?? 0),
      expectedValuePct: Number(r.expected_value_pct ?? 0),
      potentialReturn: Number(r.potential_return ?? 0),
      status: r.status ?? 'pending',
      settledReturn: Number(r.settled_return ?? 0),
      legs: Array.isArray(r.legs) ? r.legs : [],
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  } catch {
    return null;
  }
}

export async function upsertCloudTicket(userId: string, ticket: SavedTicket): Promise<void> {
  try {
    await supabase.from('user_parlay_tickets').upsert(
      {
        id: ticket.id,
        user_id: userId,
        title: ticket.title,
        currency: ticket.currency,
        stake: ticket.stake,
        bankroll: ticket.bankroll,
        total_odds: ticket.totalOdds,
        combined_prob_pct: ticket.combinedProbPct,
        expected_value_pct: ticket.expectedValuePct,
        potential_return: ticket.potentialReturn,
        status: ticket.status,
        settled_return: ticket.settledReturn,
        legs: ticket.legs,
        created_at: ticket.createdAt,
        updated_at: ticket.updatedAt,
      },
      { onConflict: 'id' },
    );
  } catch {
    // Gracefully fallback to localStorage if migration isn't applied yet
  }
}

export async function deleteCloudTicket(userId: string, ticketId: string): Promise<void> {
  try {
    await supabase
      .from('user_parlay_tickets')
      .delete()
      .eq('id', ticketId)
      .eq('user_id', userId);
  } catch {
    // Ignore when cloud table isn't provisioned yet
  }
}

export function mergeTicketsLists(local: SavedTicket[], cloud: SavedTicket[]): SavedTicket[] {
  const byId = new Map<string, SavedTicket>();
  for (const t of local) byId.set(t.id, t);
  for (const t of cloud) {
    const prev = byId.get(t.id);
    if (!prev || new Date(t.updatedAt).getTime() >= new Date(prev.updatedAt).getTime()) {
      byId.set(t.id, t);
    }
  }
  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

/**
 * Evaluate ticket & legs against live/final Supabase games and box scores.
 */
export async function refreshTicketsWithLiveResults(
  tickets: SavedTicket[],
): Promise<{ tickets: SavedTicket[]; updatedCount: number }> {
  if (tickets.length === 0) return { tickets, updatedCount: 0 };

  const uniqueGameIds = Array.from(
    new Set(tickets.flatMap((t) => t.legs.map((l) => l.gameId))),
  );
  if (uniqueGameIds.length === 0) return { tickets, updatedCount: 0 };

  const { data: gameRows, error: gameErr } = await supabase
    .from('games')
    .select(`
      id, league_id, season_id, game_date, tipoff_at, status, status_detail,
      period, clock, home_team_id, away_team_id, home_score, away_score,
      home_linescores, away_linescores, venue, odds, sport_stats,
      home_team:teams!games_home_team_id_fkey(id, league_id, external_id, name, short_name, abbreviation, city, conference, division, primary_color, alternate_color, logo_url),
      away_team:teams!games_away_team_id_fkey(id, league_id, external_id, name, short_name, abbreviation, city, conference, division, primary_color, alternate_color, logo_url)
    `)
    .in('id', uniqueGameIds);

  if (gameErr || !gameRows) return { tickets, updatedCount: 0 };

  const gamesById = new Map<number, Game>();
  for (const row of gameRows as unknown as Game[]) {
    gamesById.set(row.id, row);
  }

  // Only fetch box scores for games that are live or final and have player legs
  const playerGameIds = Array.from(
    new Set(
      tickets
        .flatMap((t) => t.legs)
        .filter((l) => l.prop.scope === 'player')
        .map((l) => l.gameId)
        .filter((gid) => {
          const g = gamesById.get(gid);
          return g && (g.status === 'live' || g.status === 'final');
        }),
    ),
  );

  const boxByGameId = new Map<number, PlayerGameStat[]>();
  if (playerGameIds.length > 0) {
    const { data: boxRows } = await supabase
      .from('player_game_stats')
      .select('*, player:players(id, full_name, jersey_number, position, headshot_url)')
      .in('game_id', playerGameIds);

    for (const row of (boxRows ?? []) as unknown as PlayerGameStat[]) {
      const list = boxByGameId.get(row.game_id) ?? [];
      list.push(row);
      boxByGameId.set(row.game_id, list);
    }
  }

  let updatedCount = 0;
  const nowIso = new Date().toISOString();

  const nextTickets = tickets.map((ticket) => {
    let changed = false;
    const nextLegs: ParlayLeg[] = ticket.legs.map((leg) => {
      const game = gamesById.get(leg.gameId);
      if (!game) return leg;
      const box = boxByGameId.get(leg.gameId) ?? [];
      const evalRes = evaluateAnyPropStatus(leg.prop, game, box, leg.sport);

      const nextState: ParlayLegState = evalRes
        ? evalRes.state
        : game.status === 'live'
          ? 'live'
          : 'pending';
      const nextLabel = evalRes?.label;

      if (nextState !== leg.status || nextLabel !== leg.statusLabel) {
        changed = true;
      }
      return {
        ...leg,
        status: nextState,
        statusLabel: nextLabel,
      };
    });

    const hasLost = nextLegs.some((l) => l.status === 'lost');
    const allSettled =
      nextLegs.length > 0 &&
      nextLegs.every(
        (l) => l.status === 'won' || l.status === 'lost' || l.status === 'push' || l.status === 'dnp',
      );

    let nextStatus: SavedTicketStatus = 'pending';
    let nextSettledReturn = 0;

    if (hasLost) {
      nextStatus = 'lost';
      nextSettledReturn = 0;
    } else if (allSettled) {
      const wonLegs = nextLegs.filter((l) => l.status === 'won');
      if (wonLegs.length === 0) {
        nextStatus = 'push';
        nextSettledReturn = ticket.stake;
      } else {
        nextStatus = 'won';
        const effectiveOdds = wonLegs.reduce((acc, l) => acc * getLegMultiplier(l), 1);
        nextSettledReturn = Number((ticket.stake * effectiveOdds).toFixed(2));
      }
    }

    if (
      changed ||
      nextStatus !== ticket.status ||
      nextSettledReturn !== ticket.settledReturn
    ) {
      updatedCount += 1;
      return {
        ...ticket,
        legs: nextLegs,
        status: nextStatus,
        settledReturn: nextSettledReturn,
        updatedAt: nowIso,
      };
    }

    return ticket;
  });

  return { tickets: nextTickets, updatedCount };
}

export function computeTicketsRoiSummary(
  tickets: SavedTicket[],
  currencyFilter?: TicketCurrency | 'ALL',
): TicketsRoiSummary {
  const scoped =
    currencyFilter && currencyFilter !== 'ALL'
      ? tickets.filter((t) => t.currency === currencyFilter)
      : tickets;

  let wonTickets = 0;
  let lostTickets = 0;
  let pushTickets = 0;
  let pendingTickets = 0;
  let legWon = 0;
  let legLost = 0;
  let totalStaked = 0;
  let totalReturned = 0;

  for (const t of scoped) {
    if (t.status === 'won') {
      wonTickets += 1;
      totalStaked += t.stake;
      totalReturned += t.settledReturn;
    } else if (t.status === 'lost') {
      lostTickets += 1;
      totalStaked += t.stake;
    } else if (t.status === 'push') {
      pushTickets += 1;
      totalStaked += t.stake;
      totalReturned += t.settledReturn;
    } else {
      pendingTickets += 1;
    }

    for (const leg of t.legs) {
      if (leg.status === 'won') legWon += 1;
      else if (leg.status === 'lost') legLost += 1;
    }
  }

  const settledTickets = wonTickets + lostTickets + pushTickets;
  const decidedTickets = wonTickets + lostTickets;
  const winRatePct =
    decidedTickets > 0 ? Number(((wonTickets / decidedTickets) * 100).toFixed(1)) : null;
  const legEvaluated = legWon + legLost;
  const legAccuracyPct =
    legEvaluated > 0 ? Number(((legWon / legEvaluated) * 100).toFixed(1)) : null;
  const netProfit = Number((totalReturned - totalStaked).toFixed(2));
  const roiPct =
    totalStaked > 0 ? Number(((netProfit / totalStaked) * 100).toFixed(1)) : null;

  return {
    totalTickets: scoped.length,
    settledTickets,
    wonTickets,
    lostTickets,
    pushTickets,
    pendingTickets,
    winRatePct,
    legWon,
    legLost,
    legEvaluated,
    legAccuracyPct,
    totalStaked: Number(totalStaked.toFixed(2)),
    totalReturned: Number(totalReturned.toFixed(2)),
    netProfit,
    roiPct,
  };
}

export function formatMoney(amount: number, currency: TicketCurrency): string {
  const prefix = currency === 'PEN' ? 'S/ ' : '$';
  const sign = amount < 0 ? '-' : '';
  return `${sign}${prefix}${Math.abs(amount).toFixed(2)}`;
}
