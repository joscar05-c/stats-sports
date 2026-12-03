import { useCallback, useEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  ArrowLeftRight,
  Calendar,
  ChevronDown,
  Download,
  Flame,
  Layers,
  LogIn,
  PanelLeft,
  Radar,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Trophy,
  WifiOff,
} from 'lucide-react';
import {
  fetchCurrentSeason,
  fetchLastSync,
  fetchLeagues,
  triggerCloudSync,
} from './services/basketballApi';
import { fetchUserProfile, type UserProfile } from './services/authService';
import {
  clearProSubscription,
  fetchBillingSettings,
  getStoredBillingEnabled,
  getStoredSubscription,
  syncSubscriptionForUser,
  type ProSubscriptionState,
} from './services/subscriptionService';
import { supabase } from './lib/supabase';
import { GamesView } from './components/GamesView';
import { LeadersView } from './components/LeadersView';
import { CompareView } from './components/CompareView';
import { StandingsView } from './components/StandingsView';
import { ExploreView } from './components/ExploreView';
import { RadarView } from './components/RadarView';
import { PropsSidebar, type SelectedPropPayload } from './components/PropsSidebar';
import { PropAnalysisView } from './components/PropAnalysisView';
import { LeaguePickerModal } from './components/LeaguePickerModal';
import { ProUpgradeModal } from './components/ProUpgradeModal';
import { AuthModal } from './components/AuthModal';
import { AccountModal } from './components/AccountModal';
import { GameDetailModal } from './components/GameDetailModal';
import { PlayerDetailModal } from './components/PlayerDetailModal';
import { TeamDetailModal } from './components/TeamDetailModal';
import { ParlayBuilderModal } from './components/ParlayBuilderModal';
import { WatchlistModal } from './components/WatchlistModal';
import {
  buildFollowedPlayer,
  buildFollowedTeam,
  buildSavedWatchPick,
  deleteCloudWatchItem,
  fetchCloudWatchlist,
  loadAlertsEnabled,
  loadLocalWatchlist,
  mergeWatchlists,
  notifyWatchlistEvent,
  refreshSavedWatchPicks,
  saveAlertsEnabled,
  saveLocalWatchlist,
  upsertCloudWatchItem,
  type SavedWatchPick,
  type WatchlistState,
} from './services/watchlistService';
import {
  buildParlayLegKey,
  computeParlayMetrics,
  createParlayLeg,
  createSavedTicket,
  deleteCloudTicket,
  fetchCloudTickets,
  loadActiveSlip,
  loadBankrollPrefs,
  loadSavedTickets,
  mergeTicketsLists,
  refreshTicketsWithLiveResults,
  saveActiveSlip,
  saveBankrollPrefs,
  saveLocalTickets,
  upsertCloudTicket,
  type BankrollPreferences,
  type ParlayLeg,
  type SavedTicket,
} from './services/parlayService';
import type { PropRecommendation } from './utils/betting';
import type { Game, League, Player, Season, SyncRun, Team, TeamStanding } from './types/database';

type TabKey = 'radar' | 'games' | 'leaders' | 'compare' | 'standings' | 'explore';

const FAV_LEAGUES_STORAGE_KEY = 'cv_favorite_leagues_v1';
const DEFAULT_QUICK_LEAGUE_SLUGS = [
  'premier-league',
  'laliga',
  'libertadores',
  'mls',
  'liga-mx',
  'argentina',
  'peru',
];

function loadFavoriteLeagueIds(): number[] {
  try {
    const raw = window.localStorage.getItem(FAV_LEAGUES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is number => typeof id === 'number' && Number.isFinite(id))
      : [];
  } catch {
    return [];
  }
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function App() {
  const [tab, setTab] = useState<TabKey>('games');
  const [leagues, setLeagues] = useState<League[]>([]);
  const [activeLeague, setActiveLeague] = useState<League | null>(null);
  const [showLeaguePicker, setShowLeaguePicker] = useState(false);
  const [favoriteLeagueIds, setFavoriteLeagueIds] = useState<number[]>(loadFavoriteLeagueIds);
  const [season, setSeason] = useState<Season | null>(null);
  const [lastSync, setLastSync] = useState<SyncRun | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncVersion, setSyncVersion] = useState(0);
  const [fromCache, setFromCache] = useState(false);
  const [loadingInit, setLoadingInit] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sidebarToggleTick, setSidebarToggleTick] = useState(0);
  const [propsDrawerOpen, setPropsDrawerOpen] = useState(false);

  // Drill-down Modals & Active Main Prop View
  const [activePropView, setActivePropView] = useState<
    (SelectedPropPayload & { sport?: 'basketball' | 'football' }) | null
  >(null);
  const [selectedGame, setSelectedGame] = useState<Game | null>(null);
  const [selectedGameSport, setSelectedGameSport] = useState<'basketball' | 'football' | null>(
    null,
  );
  const [selectedPlayerId, setSelectedPlayerId] = useState<number | null>(null);
  const [selectedPlayerSport, setSelectedPlayerSport] = useState<'basketball' | 'football' | null>(
    null,
  );
  const [selectedTeam, setSelectedTeam] = useState<{
    team: Team;
    standing?: TeamStanding;
    sport?: 'basketball' | 'football';
  } | null>(null);

  // User Auth & Subscription PRO ($5 USD / S/ 19 PEN)
  const [authUser, setAuthUser] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authPromptReason, setAuthPromptReason] = useState<string | null>(null);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [returnToProAfterAuth, setReturnToProAfterAuth] = useState(false);
  const [billingEnabled, setBillingEnabled] = useState<boolean>(getStoredBillingEnabled);
  const [proSub, setProSub] = useState<ProSubscriptionState | null>(null);
  const [showProModal, setShowProModal] = useState(false);
  const hasProAccess = !billingEnabled || Boolean(proSub);

  // Parlay Builder & Ticket ROI Tracker
  const [slipLegs, setSlipLegs] = useState<ParlayLeg[]>(loadActiveSlip);
  const [savedTickets, setSavedTickets] = useState<SavedTicket[]>(loadSavedTickets);
  const [bankrollPrefs, setBankrollPrefs] = useState<BankrollPreferences>(loadBankrollPrefs);
  const [showParlayModal, setShowParlayModal] = useState(false);
  const [parlayInitialTab, setParlayInitialTab] = useState<'builder' | 'history'>('builder');
  const [refreshingTickets, setRefreshingTickets] = useState(false);

  const slipLegKeys = useMemo(
    () => new Set(slipLegs.map((l) => l.key)),
    [slipLegs],
  );
  const slipMetrics = useMemo(
    () => computeParlayMetrics(slipLegs, bankrollPrefs.stake, bankrollPrefs.bankroll),
    [slipLegs, bankrollPrefs.stake, bankrollPrefs.bankroll],
  );

  useEffect(() => {
    saveActiveSlip(slipLegs);
  }, [slipLegs]);

  useEffect(() => {
    saveBankrollPrefs(bankrollPrefs);
  }, [bankrollPrefs]);

  useEffect(() => {
    saveLocalTickets(savedTickets);
  }, [savedTickets]);

  // Sync saved parlay tickets with Supabase when user signs in
  useEffect(() => {
    if (!authUser) return;
    let active = true;
    void fetchCloudTickets(authUser.id).then((cloud) => {
      if (!active || !cloud) return;
      setSavedTickets((prev) => mergeTicketsLists(prev, cloud));
    });
    return () => {
      active = false;
    };
  }, [authUser]);

  const handleRefreshTickets = useCallback(async (): Promise<number> => {
    setRefreshingTickets(true);
    try {
      const current = loadSavedTickets();
      const { tickets: nextTickets, updatedCount } = await refreshTicketsWithLiveResults(current);
      setSavedTickets(nextTickets);
      if (authUser && updatedCount > 0) {
        void Promise.allSettled(
          nextTickets.slice(0, 25).map((t) => upsertCloudTicket(authUser.id, t)),
        );
      }
      return updatedCount;
    } finally {
      setRefreshingTickets(false);
    }
  }, [authUser]);

  // Auto-grade pending tickets when opening the Parlay modal
  useEffect(() => {
    if (!showParlayModal) return;
    if (savedTickets.some((t) => t.status === 'pending')) {
      void handleRefreshTickets();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showParlayModal]);

  // Watchlist (Mi Lista: followed players, teams & saved picks with live alerts)
  const [watchlist, setWatchlist] = useState<WatchlistState>(loadLocalWatchlist);
  const [alertsEnabled, setAlertsEnabled] = useState<boolean>(loadAlertsEnabled);
  const [showWatchlistModal, setShowWatchlistModal] = useState(false);

  const followedPlayerIds = useMemo(
    () => new Set(watchlist.players.map((p) => p.playerId)),
    [watchlist.players],
  );
  const followedTeamIds = useMemo(
    () => new Set(watchlist.teams.map((t) => t.teamId)),
    [watchlist.teams],
  );
  const savedPickKeys = useMemo(
    () => new Set(watchlist.picks.map((p) => p.key)),
    [watchlist.picks],
  );
  const watchlistTotalCount =
    watchlist.picks.length + watchlist.teams.length + watchlist.players.length;

  useEffect(() => {
    saveLocalWatchlist(watchlist);
  }, [watchlist]);

  useEffect(() => {
    saveAlertsEnabled(alertsEnabled);
  }, [alertsEnabled]);

  useEffect(() => {
    if (!authUser) return;
    let active = true;
    void fetchCloudWatchlist(authUser.id).then((cloud) => {
      if (!active || !cloud) return;
      setWatchlist((prev) => mergeWatchlists(prev, cloud));
    });
    return () => {
      active = false;
    };
  }, [authUser]);

  // Periodic background check when browser alerts are enabled
  useEffect(() => {
    if (!alertsEnabled) return;
    if (!watchlist.picks.some((p) => !p.status || p.status === 'pending' || p.status === 'live')) {
      return;
    }
    let active = true;
    const pollPicks = async () => {
      const res = await refreshSavedWatchPicks(watchlist.picks);
      if (!active) return;
      if (res.updatedCount > 0) {
        setWatchlist((prev) => ({ ...prev, picks: res.picks }));
        for (const wonPick of res.newlyWon) {
          notifyWatchlistEvent(
            'Pick cumplido · CourtVision',
            `${wonPick.prop.subjectName} — ${wonPick.prop.pickLabel} (${wonPick.matchupLabel})`,
          );
        }
      }
    };
    const timer = window.setInterval(() => void pollPicks(), 60_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [alertsEnabled, watchlist.picks]);

  // Listen for Supabase Auth session changes (Google OAuth redirect + Email login/signup)
  useEffect(() => {
    let active = true;

    const applySessionUser = (sessionUser: Parameters<typeof fetchUserProfile>[0]) => {
      if (!sessionUser) {
        if (active) {
          setAuthUser(null);
          setProSub(null);
          clearProSubscription();
          setAuthLoading(false);
        }
        return;
      }

      void fetchUserProfile(sessionUser)
        .then((profile) => {
          if (!active) return;
          setAuthUser(profile);
          setAuthLoading(false);
          if (profile) {
            const cached = getStoredSubscription(profile.id);
            if (cached) setProSub(cached);
          }
        })
        .catch(() => {
          if (active) setAuthLoading(false);
        });
    };

    void supabase.auth.getSession().then(({ data }) => {
      applySessionUser(data.session?.user ?? null);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      applySessionUser(session?.user ?? null);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  // Sync global billing toggle (free mode vs PRO paywall) in real time
  useEffect(() => {
    let active = true;
    const syncBilling = () => {
      fetchBillingSettings()
        .then((res) => {
          if (!active) return;
          setBillingEnabled(res.subscriptionsEnabled);
          if (!res.subscriptionsEnabled) {
            setShowProModal(false);
          }
        })
        .catch(() => {});
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncBilling();
    };

    syncBilling();
    window.addEventListener('focus', syncBilling);
    document.addEventListener('visibilitychange', onVisibility);
    const interval = window.setInterval(syncBilling, 30_000);
    const channel = supabase
      .channel('billing_settings_sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_settings' },
        syncBilling,
      )
      .subscribe();

    return () => {
      active = false;
      window.removeEventListener('focus', syncBilling);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(interval);
      supabase.removeChannel(channel);
    };
  }, []);

  // Reopen PRO checkout automatically if the user signed in from the PRO gate
  useEffect(() => {
    if (authUser && returnToProAfterAuth) {
      setShowAuthModal(false);
      setAuthPromptReason(null);
      setReturnToProAfterAuth(false);
      if (billingEnabled) {
        setShowProModal(true);
      }
    }
  }, [authUser, returnToProAfterAuth, billingEnabled]);

  // Sync account-bound PRO subscription via authenticated RPC + Realtime broadcast
  useEffect(() => {
    if (!authUser) {
      setProSub(null);
      return;
    }

    let active = true;
    const syncPro = () => {
      syncSubscriptionForUser(authUser)
        .then((sub) => {
          if (active) setProSub(sub);
        })
        .catch(() => {});
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncPro();
    };

    syncPro();
    window.addEventListener('focus', syncPro);
    document.addEventListener('visibilitychange', onVisibility);
    const interval = window.setInterval(syncPro, 30_000);
    const channel = supabase
      .channel('pro_unlock')
      .on('broadcast', { event: 'pro_updated' }, syncPro)
      .subscribe();

    return () => {
      active = false;
      window.removeEventListener('focus', syncPro);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(interval);
      supabase.removeChannel(channel);
    };
  }, [authUser]);

  // PWA Install Prompt
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const activeSport: 'basketball' | 'football' =
    activeLeague?.sport === 'football' ? 'football' : 'basketball';

  const handleToggleSlipLeg = useCallback(
    (
      game: Game,
      prop: PropRecommendation,
      sportOverride?: 'basketball' | 'football',
      leagueNameOverride?: string,
    ) => {
      const effSport = sportOverride ?? activeSport;
      const effLeagueName = leagueNameOverride ?? activeLeague?.short_name;
      const key = buildParlayLegKey(game.id, prop.id);
      setSlipLegs((prev) => {
        const existing = prev.find((l) => l.key === key);
        if (existing) {
          const sameSelection =
            existing.prop.pick === prop.pick &&
            Math.abs(existing.prop.lineValue - prop.lineValue) < 0.01;
          if (sameSelection) {
            return prev.filter((l) => l.key !== key);
          }
          // Replace with customized simulated line/pick
          const updated = createParlayLeg(game, prop, effSport, effLeagueName);
          return prev.map((l) => (l.key === key ? updated : l));
        }
        return [...prev, createParlayLeg(game, prop, effSport, effLeagueName)];
      });
    },
    [activeSport, activeLeague?.short_name],
  );

  const handleRemoveSlipLeg = useCallback((legKey: string) => {
    setSlipLegs((prev) => prev.filter((l) => l.key !== legKey));
  }, []);

  const handleUpdateLegOdds = useCallback((legKey: string, odds: number | undefined) => {
    setSlipLegs((prev) =>
      prev.map((l) => (l.key === legKey ? { ...l, customMultiplier: odds } : l)),
    );
  }, []);

  const handleSaveTicket = useCallback(
    (title: string): SavedTicket | null => {
      if (slipLegs.length === 0) return null;
      const ticket = createSavedTicket({
        title,
        legs: slipLegs,
        currency: bankrollPrefs.currency,
        stake: bankrollPrefs.stake,
        bankroll: bankrollPrefs.bankroll,
      });
      setSavedTickets((prev) => [ticket, ...prev]);
      setSlipLegs([]);
      if (authUser) {
        void upsertCloudTicket(authUser.id, ticket);
      }
      return ticket;
    },
    [slipLegs, bankrollPrefs, authUser],
  );

  const handleDeleteTicket = useCallback(
    (ticketId: string) => {
      setSavedTickets((prev) => prev.filter((t) => t.id !== ticketId));
      if (authUser) {
        void deleteCloudTicket(authUser.id, ticketId);
      }
    },
    [authUser],
  );

  const handleCloneTicketToSlip = useCallback((ticket: SavedTicket) => {
    setSlipLegs(
      ticket.legs.map((l) => ({
        ...l,
        status: 'pending',
        statusLabel: undefined,
      })),
    );
    setBankrollPrefs((prev) => ({
      ...prev,
      currency: ticket.currency,
      stake: ticket.stake,
    }));
  }, []);

  const handleToggleFollowPlayer = useCallback(
    (player: Player, sportOverride?: 'basketball' | 'football') => {
      const sp = sportOverride ?? activeSport;
      setWatchlist((prev) => {
        const exists = prev.players.some((p) => p.playerId === player.id);
        if (exists) {
          if (authUser) void deleteCloudWatchItem(authUser.id, 'player', String(player.id));
          return { ...prev, players: prev.players.filter((p) => p.playerId !== player.id) };
        }
        const entry = buildFollowedPlayer(player, sp);
        if (authUser) void upsertCloudWatchItem(authUser.id, 'player', String(player.id), sp, entry);
        return { ...prev, players: [entry, ...prev.players] };
      });
    },
    [activeSport, authUser],
  );

  const handleToggleFollowTeam = useCallback(
    (team: Team, sportOverride?: 'basketball' | 'football') => {
      const sp = sportOverride ?? activeSport;
      setWatchlist((prev) => {
        const exists = prev.teams.some((t) => t.teamId === team.id);
        if (exists) {
          if (authUser) void deleteCloudWatchItem(authUser.id, 'team', String(team.id));
          return { ...prev, teams: prev.teams.filter((t) => t.teamId !== team.id) };
        }
        const entry = buildFollowedTeam(team, sp);
        if (authUser) void upsertCloudWatchItem(authUser.id, 'team', String(team.id), sp, entry);
        return { ...prev, teams: [entry, ...prev.teams] };
      });
    },
    [activeSport, authUser],
  );

  const handleToggleSavePick = useCallback(
    (
      game: Game,
      prop: PropRecommendation,
      sportOverride?: 'basketball' | 'football',
      leagueNameOverride?: string,
    ) => {
      const sp = sportOverride ?? activeSport;
      const lgName = leagueNameOverride ?? activeLeague?.short_name;
      const key = buildParlayLegKey(game.id, prop.id);
      setWatchlist((prev) => {
        const exists = prev.picks.some((p) => p.key === key);
        if (exists) {
          if (authUser) void deleteCloudWatchItem(authUser.id, 'pick', key);
          return { ...prev, picks: prev.picks.filter((p) => p.key !== key) };
        }
        const entry = buildSavedWatchPick(game, prop, sp, lgName);
        if (authUser) void upsertCloudWatchItem(authUser.id, 'pick', key, sp, entry);
        return { ...prev, picks: [entry, ...prev.picks] };
      });
    },
    [activeSport, activeLeague?.short_name, authUser],
  );

  const handleUpdateWatchPicksStatus = useCallback(
    (updatedPicks: SavedWatchPick[]) => {
      setWatchlist((prev) => ({ ...prev, picks: updatedPicks }));
    },
    [],
  );

  const handleRemoveWatchPick = useCallback(
    (pickKey: string) => {
      setWatchlist((prev) => ({ ...prev, picks: prev.picks.filter((p) => p.key !== pickKey) }));
      if (authUser) void deleteCloudWatchItem(authUser.id, 'pick', pickKey);
    },
    [authUser],
  );

  const handleRemoveWatchTeam = useCallback(
    (teamId: number) => {
      setWatchlist((prev) => ({ ...prev, teams: prev.teams.filter((t) => t.teamId !== teamId) }));
      if (authUser) void deleteCloudWatchItem(authUser.id, 'team', String(teamId));
    },
    [authUser],
  );

  const handleRemoveWatchPlayer = useCallback(
    (playerId: number) => {
      setWatchlist((prev) => ({
        ...prev,
        players: prev.players.filter((p) => p.playerId !== playerId),
      }));
      if (authUser) void deleteCloudWatchItem(authUser.id, 'player', String(playerId));
    },
    [authUser],
  );
  const sportLeagues = leagues.filter(
    (l) => (l.sport === 'football' ? 'football' : 'basketball') === activeSport,
  );
  const hasBasketball = leagues.some((l) => (l.sport ?? 'basketball') === 'basketball');
  const hasFootball = leagues.some((l) => l.sport === 'football');

  const toggleFavoriteLeague = (leagueId: number) => {
    setFavoriteLeagueIds((prev) => {
      const next = prev.includes(leagueId)
        ? prev.filter((id) => id !== leagueId)
        : [...prev, leagueId];
      try {
        window.localStorage.setItem(FAV_LEAGUES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  useEffect(() => {
    if (sportLeagues.length <= 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowLeaguePicker((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sportLeagues.length]);

  const getFootballLeagueCode = (lg: League | null): string => {
    if (!lg) return 'eng.1';
    if (lg.external_id) return lg.external_id;
    const map: Record<string, string> = {
      'premier-league': 'eng.1',
      laliga: 'esp.1',
      'serie-a': 'ita.1',
      bundesliga: 'ger.1',
      'ligue-1': 'fra.1',
      'champions-league': 'uefa.champions',
      'europa-league': 'uefa.europa',
      'conference-league': 'uefa.europa.conf',
      'uefa-super-cup': 'uefa.super_cup',
      'uefa-nations-league': 'uefa.nations',
      'womens-champions-league': 'uefa.wchampions',
      'womens-europa-cup': 'uefa.w.europa',
      'copa-del-rey': 'esp.copa_del_rey',
      'coppa-italia': 'ita.coppa_italia',
      'fa-cup': 'eng.fa',
      'carabao-cup': 'eng.league_cup',
      'dfb-pokal': 'ger.dfb_pokal',
      'coupe-de-france': 'fra.coupe_de_france',
      'taca-de-portugal': 'por.taca.portugal',
      'knvb-beker': 'ned.cup',
      'scottish-cup': 'sco.tennents',
      'scottish-league-cup': 'sco.cis',
      'efl-trophy': 'eng.trophy',
      'scottish-challenge-cup': 'sco.challenge',
      'supercopa-espana': 'esp.super_cup',
      'supercoppa-italiana': 'ita.super_cup',
      'community-shield': 'eng.charity',
      'dfl-supercup': 'ger.super_cup',
      'trophee-des-champions': 'fra.super_cup',
      'johan-cruyff-shield': 'ned.supercup',
      'copa-de-la-reina': 'esp.copa_de_la_reina',
      'womens-fa-cup': 'eng.w.fa',
      'wsl-league-cup': 'eng.w.league_cup',
      'knvb-beker-vrouwen': 'ned.w.knvb_cup',
      libertadores: 'conmebol.libertadores',
      sudamericana: 'conmebol.sudamericana',
      argentina: 'arg.1',
      brasileirao: 'bra.1',
      colombia: 'col.1',
      chile: 'chi.1',
      uruguay: 'uru.1',
      paraguay: 'par.1',
      peru: 'per.1',
      ecuador: 'ecu.1',
      bolivia: 'bol.1',
      venezuela: 'ven.1',
      mls: 'usa.1',
      'liga-mx': 'mex.1',
    };
    return map[lg.slug] ?? 'eng.1';
  };

  const handleManualSync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      await triggerCloudSync(
        2,
        3,
        activeSport,
        getFootballLeagueCode(activeLeague),
      );
      const updatedSync = await fetchLastSync();
      if (updatedSync) setLastSync(updatedSync);
      setSyncVersion((v) => v + 1);
    } catch {
      // Ignore background/manual sync network errors cleanly
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    let active = true;
    setLoadingInit(true);
    Promise.all([fetchLeagues(), fetchLastSync()])
      .then(async ([lgRes, syncRes]) => {
        if (!active) return;
        setLeagues(lgRes.data);
        setFromCache(lgRes.fromCache);
        setLastSync(syncRes);
        const first = lgRes.data[0] ?? null;
        setActiveLeague(first);
        if (first) {
          const sn = await fetchCurrentSeason(first.id);
          if (active) setSeason(sn);
        }
        // Auto-sync in background if last sync was > 3 hours ago
        const lastMs = syncRes?.ran_at ? new Date(syncRes.ran_at).getTime() : 0;
        if (!lgRes.fromCache && Date.now() - lastMs > 3 * 3600 * 1000) {
          setSyncing(true);
          triggerCloudSync(2, 3)
            .then(() => fetchLastSync())
            .then((freshSync) => {
              if (!active) return;
              if (freshSync) setLastSync(freshSync);
              setSyncVersion((v) => v + 1);
            })
            .catch(() => {})
            .finally(() => {
              if (active) setSyncing(false);
            });
        }
      })
      .catch((err) => {
        if (active) setErrorMsg(err instanceof Error ? err.message : 'Error conectando con Supabase');
      })
      .finally(() => {
        if (active) setLoadingInit(false);
      });

    return () => {
      active = false;
    };
  }, []);

  // Keep lastSync badge updated in real time without page reload
  useEffect(() => {
    let active = true;
    const refreshSyncBadge = () => {
      fetchLastSync()
        .then((fresh) => {
          if (active && fresh) setLastSync(fresh);
        })
        .catch(() => {});
    };

    const interval = window.setInterval(refreshSyncBadge, 30000);
    const channel = supabase
      .channel('sync_runs_badge')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'sync_runs' },
        refreshSyncBadge,
      )
      .subscribe();

    return () => {
      active = false;
      window.clearInterval(interval);
      supabase.removeChannel(channel);
    };
  }, []);

  const handleSelectLeague = async (lg: League) => {
    setActiveLeague(lg);
    setActivePropView(null);
    setSelectedGame(null);
    setSelectedPlayerId(null);
    setSelectedTeam(null);
    const sn = await fetchCurrentSeason(lg.id);
    setSeason(sn);
  };

  const handleSelectSport = (targetSport: 'basketball' | 'football') => {
    if (targetSport === activeSport) return;
    const match = leagues.find(
      (l) => (l.sport === 'football' ? 'football' : 'basketball') === targetSport,
    );
    if (!match) return;
    navigateWithTransition(() => {
      setTab('games');
      void handleSelectLeague(match);
    }, true);
  };

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  const navigateWithTransition = (update: () => void, routeFocus = false) => {
    const doc = document as Document & {
      startViewTransition?: (callback: () => void) => { finished: Promise<void> };
    };
    const focusHeading = () => {
      if (routeFocus) {
        document.getElementById('main-view-heading')?.focus({ preventScroll: true });
      }
    };
    if (!doc.startViewTransition) {
      update();
      focusHeading();
      return;
    }
    const transition = doc.startViewTransition(() => {
      flushSync(update);
    });
    void transition.finished.finally(focusHeading);
  };

  const switchMainTab = (nextTab: TabKey) => {
    navigateWithTransition(() => {
      setActivePropView(null);
      setTab(nextTab);
    }, true);
  };

  const navItems: Array<{ key: TabKey; label: string; icon: typeof Calendar }> = [
    { key: 'radar', label: 'Radar', icon: Radar },
    { key: 'games', label: 'Partidos', icon: Calendar },
    { key: 'leaders', label: 'Líderes', icon: Flame },
    { key: 'compare', label: 'Comparar', icon: ArrowLeftRight },
    { key: 'standings', label: 'Posiciones', icon: Trophy },
    { key: 'explore', label: 'Explorar', icon: Search },
  ];

  const activeViewLabel = activePropView
    ? `Análisis de Prop: ${activePropView.prop.subjectName}`
    : navItems.find((item) => item.key === tab)?.label ?? 'Partidos';

  useEffect(() => {
    document.title = `${activeViewLabel} | CourtVision`;
  }, [activeViewLabel]);

  return (
    <div className="min-h-screen text-slate-100 pb-24 md:pb-10">
      <a href="#main-view-heading" className="visually-hidden skip-link">
        Saltar al contenido principal
      </a>
      {/* Header */}
      <header className="sticky top-0 z-40 sb-glass-header pt-safe">
        {/* Row 1: Brand Identity + Utility Controls */}
        <div className="max-w-7xl mx-auto px-3 sm:px-5 min-h-14 sm:min-h-16 py-1.5 flex items-center justify-between gap-2 sm:gap-3">
          {/* Left Brand Block */}
          <button
            type="button"
            onClick={() => switchMainTab('games')}
            className="flex items-center gap-2 sm:gap-3 min-w-0 text-left group"
          >
            <img
              src="/icon.svg"
              alt="CourtVision"
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg border border-white/[0.1] block shrink-0"
            />

            <div className="min-w-0">
              <span className="font-bold text-sm sm:text-lg tracking-tight leading-none text-slate-100 block truncate">
                CourtVision
              </span>
              <span className="block mt-0.5 text-[11px] text-slate-400 font-medium truncate">
                {season
                  ? `${activeLeague?.short_name ?? 'NBA'} · ${season.name}`
                  : 'Estadísticas y Análisis'}
              </span>
            </div>
          </button>

          {/* Right Controls Cluster */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {hasBasketball && hasFootball && (
              <div
                role="group"
                aria-label="Seleccionar deporte"
                className="hidden md:inline-flex items-center rounded-lg bg-[#12151c] border border-white/[0.1] p-0.5"
              >
                <button
                  type="button"
                  onClick={() => handleSelectSport('basketball')}
                  aria-pressed={activeSport === 'basketball'}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    activeSport === 'basketball'
                      ? 'cv-tab-active'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  NBA
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectSport('football')}
                  aria-pressed={activeSport === 'football'}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    activeSport === 'football'
                      ? 'cv-tab-active'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Fútbol
                </button>
              </div>
            )}

            {activeLeague && (
              <button
                type="button"
                onClick={() => setSidebarToggleTick((t) => t + 1)}
                className="hidden md:inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg bg-white/[0.04] text-slate-200 border border-white/[0.1] hover:bg-white/[0.08] transition-colors whitespace-nowrap"
                title="Abrir o fijar panel de análisis de Props"
              >
                <PanelLeft className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                <span>Análisis</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setParlayInitialTab(slipLegs.length > 0 ? 'builder' : savedTickets.length > 0 ? 'history' : 'builder');
                setShowParlayModal(true);
              }}
              className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition-colors whitespace-nowrap ${
                slipLegs.length > 0
                  ? 'bg-blue-500/18 text-blue-200 border-blue-400/45 hover:bg-blue-500/28'
                  : 'bg-white/[0.04] text-slate-200 border-white/[0.1] hover:bg-white/[0.08]'
              }`}
              title="Abrir Constructor de Combinadas e Historial de ROI"
            >
              <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Boleto</span>
              {(slipLegs.length > 0 || savedTickets.length > 0) && (
                <span className="px-1.5 py-0.2 rounded bg-white/[0.12] text-[10px] font-bold tabular-nums text-white">
                  {slipLegs.length > 0 ? slipLegs.length : savedTickets.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowWatchlistModal(true)}
              className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition-colors whitespace-nowrap ${
                watchlistTotalCount > 0
                  ? 'bg-amber-500/14 text-amber-200 border-amber-400/40 hover:bg-amber-500/24'
                  : 'bg-white/[0.04] text-slate-200 border-white/[0.1] hover:bg-white/[0.08]'
              }`}
              title="Abrir Mi Lista (Jugadores, Equipos y Picks guardados)"
              aria-label="Abrir Mi Lista de favoritos y picks guardados"
            >
              <Star
                className={`w-3.5 h-3.5 shrink-0 ${watchlistTotalCount > 0 ? 'fill-amber-300/30 text-amber-300' : ''}`}
                aria-hidden="true"
              />
              <span className="hidden lg:inline">Mi Lista</span>
              {watchlistTotalCount > 0 && (
                <span className="px-1.5 py-0.2 rounded bg-white/[0.12] text-[10px] font-bold tabular-nums text-white">
                  {watchlistTotalCount}
                </span>
              )}
            </button>

            {installPrompt && (
              <button
                onClick={handleInstallPwa}
                className="hidden md:inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg bg-white/[0.04] text-slate-200 border border-white/[0.1] hover:bg-white/[0.08] whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                Instalar
              </button>
            )}

            {authUser ? (
              <button
                type="button"
                onClick={() => setShowAccountModal(true)}
                className="inline-flex items-center gap-1.5 text-xs font-medium px-2 sm:px-2.5 py-1.5 rounded-lg bg-[#12151c] hover:bg-[#181c25] border border-white/[0.1] text-slate-200 transition-colors whitespace-nowrap"
                title={`Cuenta: ${authUser.email}`}
              >
                {authUser.avatarUrl ? (
                  <img
                    src={authUser.avatarUrl}
                    alt={authUser.fullName || authUser.email}
                    className="w-4 h-4 rounded-full object-cover border border-white/[0.2] shrink-0"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span className="w-4 h-4 rounded-full bg-white/[0.1] text-slate-200 text-[10px] font-bold inline-flex items-center justify-center uppercase shrink-0">
                    {(authUser.fullName || authUser.email).slice(0, 1)}
                  </span>
                )}
                <span className="hidden sm:inline max-w-[110px] truncate">
                  {authUser.fullName || authUser.email.split('@')[0]}
                </span>
              </button>
            ) : (
              <button
                type="button"
                disabled={authLoading}
                onClick={() => {
                  setAuthPromptReason(null);
                  setReturnToProAfterAuth(false);
                  setShowAuthModal(true);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg bg-[#12151c] hover:bg-[#181c25] border border-white/[0.1] text-slate-200 transition-colors disabled:opacity-60 whitespace-nowrap"
                title="Iniciar sesión o crear cuenta"
              >
                <LogIn className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                <span>Entrar</span>
              </button>
            )}

            {billingEnabled && (
              <button
                type="button"
                onClick={() => setShowProModal(true)}
                className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 sm:px-3 py-1.5 rounded-lg border transition-colors whitespace-nowrap ${
                  proSub
                    ? 'bg-emerald-500/12 text-emerald-300 border-emerald-500/30'
                    : 'bg-white/[0.06] hover:bg-white/[0.1] text-slate-100 border-white/[0.12]'
                }`}
                title={
                  proSub
                    ? `Plan Pro activo (${proSub.accessCode})`
                    : 'Información y suscripción al Plan Pro'
                }
              >
                {proSub ? (
                  <>
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Pro activo</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5 text-slate-300 shrink-0" aria-hidden="true" />
                    <span>Plan Pro</span>
                  </>
                )}
              </button>
            )}

            <button
              onClick={handleManualSync}
              disabled={syncing}
              title={
                lastSync
                  ? `Última sincronización: ${new Date(lastSync.ran_at).toLocaleString('es-PE')}. Clic para actualizar.`
                  : 'Actualizar marcadores'
              }
              className="inline-flex items-center gap-1.5 text-xs font-medium px-2 sm:px-2.5 py-1.5 rounded-lg bg-white/[0.04] text-slate-300 border border-white/[0.08] hover:border-white/[0.16] hover:text-white disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-slate-400 shrink-0 ${syncing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span className="hidden lg:inline tabular-nums">
                {syncing
                  ? 'Actualizando...'
                  : lastSync
                    ? `${new Date(lastSync.ran_at).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}`
                    : 'Actualizar'}
              </span>
            </button>
          </div>
        </div>

        {/* Row 2 (Mobile): Sport Switcher + Props Drawer Trigger */}
        <div className="md:hidden border-t border-white/[0.06] bg-[#0b0d11]/95 px-3 py-1.5 flex items-center justify-between gap-2">
          {hasBasketball && hasFootball ? (
            <div
              role="group"
              aria-label="Cambiar deporte"
              className="inline-flex items-center rounded-lg bg-[#12151c] border border-white/[0.1] p-0.5"
            >
              <button
                type="button"
                onClick={() => handleSelectSport('basketball')}
                aria-pressed={activeSport === 'basketball'}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  activeSport === 'basketball'
                    ? 'cv-tab-active'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                NBA
              </button>
              <button
                type="button"
                onClick={() => handleSelectSport('football')}
                aria-pressed={activeSport === 'football'}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  activeSport === 'football'
                    ? 'cv-tab-active'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Fútbol
              </button>
            </div>
          ) : (
            <span className="text-xs font-semibold text-slate-300 truncate">
              {activeLeague?.short_name ?? 'CourtVision'}
            </span>
          )}

          {activeLeague && (
            <button
              type="button"
              onClick={() => setSidebarToggleTick((t) => t + 1)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-[#12151c] text-slate-100 border border-white/[0.12] hover:bg-white/[0.08] transition-colors whitespace-nowrap"
              title="Abrir panel de análisis y cuotas"
            >
              <PanelLeft className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              <span>Análisis</span>
            </button>
          )}
        </div>

        {/* Row 2: Dedicated Desktop Navigation Rail */}
        <div className="hidden md:block border-t border-white/[0.06] bg-[#0b0d11]">
          <div className="max-w-7xl mx-auto px-5 min-h-11 py-1 flex items-center justify-between gap-4">
            <nav
              aria-label="Principal"
              className="flex items-center gap-1 overflow-x-auto no-scrollbar sb-scroll-fade-x"
            >
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = !activePropView && tab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => switchMainTab(item.key)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'cv-tab-active'
                        : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.05]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="hidden lg:flex items-center gap-2 text-xs text-slate-400 shrink-0">
              <span>Estadísticas oficiales · Datos en vivo</span>
            </div>
          </div>
        </div>
      </header>

      {/* Left Slide-Out Props Sidebar */}
      {activeLeague && (
        <PropsSidebar
          leagueId={activeLeague.id}
          sport={activeSport}
          syncVersion={syncVersion}
          toggleSignal={sidebarToggleTick}
          isPro={hasProAccess}
          activePropId={activePropView?.prop.id ?? null}
          slipLegKeys={slipLegKeys}
          onToggleSlipLeg={handleToggleSlipLeg}
          onSelectProp={(selection) =>
            navigateWithTransition(() => setActivePropView(selection), true)
          }
          onOpenProModal={() => setShowProModal(true)}
          onDesktopExpandedChange={setPropsDrawerOpen}
        />
      )}

      {/* Main Content (pushes smoothly right when desktop Props sidebar opens) */}
      <div
        className={`transition-[padding] duration-200 ease-out ${
          activeLeague
            ? propsDrawerOpen
              ? 'md:pl-[396px] lg:pl-[436px]'
              : 'md:pl-[68px]'
            : ''
        }`}
      >
        <main id="main-content" className="max-w-6xl mx-auto px-3 sm:px-4 pt-4">
          <h1 id="main-view-heading" tabIndex={-1} className="visually-hidden outline-none">
            CourtVision — {activeViewLabel}
          </h1>
          {fromCache && (
            <div className="mb-3 flex items-center gap-2 px-3 py-2 rounded-lg bg-white/[0.04] border border-white/[0.1] text-xs text-slate-300">
              <WifiOff className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              Mostrando datos guardados en caché local (modo sin conexión).
            </div>
          )}

          {loadingInit ? (
            <div className="space-y-3 pt-4">
              <div className="h-12 rounded-xl bg-white/[0.04] animate-pulse" />
              <div className="h-44 rounded-2xl bg-white/[0.04] animate-pulse" />
              <div className="h-44 rounded-2xl bg-white/[0.04] animate-pulse" />
            </div>
          ) : errorMsg ? (
            <div className="rounded-2xl bg-rose-500/10 border border-rose-500/30 p-5 text-sm text-rose-200">
              <div className="font-bold mb-1">No se pudo cargar Supabase</div>
              <div className="text-xs text-rose-300/90">{errorMsg}</div>
            </div>
          ) : !activeLeague || !season ? (
            <div className="sb-card rounded-2xl p-8 text-center text-sm text-slate-400">
              Aún no hay ligas cargadas en Supabase. Ejecuta el sincronizador para poblar la NBA.
            </div>
          ) : (
            <>
              {sportLeagues.length > 1 && !activePropView && tab !== 'radar' && (() => {
                const favInSport = sportLeagues.filter((lg) => favoriteLeagueIds.includes(lg.id));
                const quickBase = favInSport.length > 0
                  ? favInSport
                  : DEFAULT_QUICK_LEAGUE_SLUGS
                      .map((slug) => sportLeagues.find((lg) => lg.slug === slug))
                      .filter((lg): lg is League => Boolean(lg));
                const quickLeagues = quickBase.slice(0, 7);
                const activeSubtitle =
                  activeLeague.country && activeLeague.country !== activeLeague.short_name
                    ? `${activeLeague.country} · ${activeLeague.name}`
                    : activeLeague.name;

                return (
                  <div
                    role="region"
                    aria-label="Selector de competición"
                    className="mb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => setShowLeaguePicker(true)}
                      className="w-full sm:w-auto sm:min-w-[260px] max-w-full inline-flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-[#12151c] border border-white/[0.10] hover:border-white/[0.22] hover:bg-[#171b24] transition-colors text-left"
                      title="Explorar todas las ligas y copas (Ctrl+K)"
                    >
                      <span className="inline-flex items-center gap-2.5 min-w-0">
                        <span className="w-7 h-7 rounded-lg bg-[#0b0d11] border border-white/[0.08] flex items-center justify-center shrink-0 p-1">
                          {activeLeague.logo_url ? (
                            <img
                              src={activeLeague.logo_url}
                              alt=""
                              aria-hidden="true"
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <Trophy className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                          )}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-xs font-bold text-white truncate">
                            {activeLeague.short_name}
                          </span>
                          <span className="block text-[11px] text-slate-400 truncate">
                            {activeSubtitle}
                          </span>
                        </span>
                      </span>

                      <span className="inline-flex items-center gap-1.5 shrink-0 pl-2 border-l border-white/[0.08]">
                        <span className="text-[11px] font-semibold text-slate-300 tabular-nums">
                          {sportLeagues.length} ligas
                        </span>
                        <ChevronDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                      </span>
                    </button>

                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sb-scroll-fade-x pb-0.5 sm:pb-0">
                      {quickLeagues.map((lg) => {
                        const isSelected = activeLeague.id === lg.id;
                        return (
                          <button
                            key={lg.id}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => void handleSelectLeague(lg)}
                            className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                              isSelected
                                ? 'cv-tab-active border-transparent'
                                : 'bg-[#12151c] text-slate-300 border-white/[0.08] hover:border-white/[0.18] hover:text-white'
                            }`}
                          >
                            {lg.logo_url && (
                              <img
                                src={lg.logo_url}
                                alt=""
                                aria-hidden="true"
                                className="w-3.5 h-3.5 object-contain shrink-0"
                              />
                            )}
                            <span>{lg.short_name}</span>
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => setShowLeaguePicker(true)}
                        className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white/[0.04] text-slate-300 border border-white/[0.08] hover:border-white/[0.18] hover:text-white transition-colors"
                      >
                        <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                        <span>Explorar</span>
                      </button>
                    </div>
                  </div>
                );
              })()}

              {activePropView ? (
            <PropAnalysisView
              game={activePropView.game}
              prop={activePropView.prop}
              context={activePropView.context}
              sport={activePropView.sport ?? activeSport}
              isPro={hasProAccess}
              isInSlip={slipLegKeys.has(
                buildParlayLegKey(activePropView.game.id, activePropView.prop.id),
              )}
              isSavedPick={savedPickKeys.has(
                buildParlayLegKey(activePropView.game.id, activePropView.prop.id),
              )}
              onToggleSlipLeg={(gm, pr) =>
                handleToggleSlipLeg(gm, pr, activePropView.sport ?? activeSport)
              }
              onToggleSavePick={(gm, pr) =>
                handleToggleSavePick(gm, pr, activePropView.sport ?? activeSport)
              }
              onBack={() => setActivePropView(null)}
              onSelectProp={(nextProp) =>
                setActivePropView((prev) => (prev ? { ...prev, prop: nextProp } : null))
              }
              onOpenGameModal={(game) => {
                setSelectedGameSport(activePropView.sport ?? activeSport);
                setSelectedGame(game);
              }}
              onOpenPlayerModal={(pid) => {
                setSelectedPlayerSport(activePropView.sport ?? activeSport);
                setSelectedPlayerId(pid);
              }}
              onOpenProModal={() => setShowProModal(true)}
            />
          ) : (
            <>
              {tab === 'radar' && (
                <RadarView
                  key={`radar_${syncVersion}`}
                  leagues={leagues}
                  isPro={hasProAccess}
                  slipLegKeys={slipLegKeys}
                  savedPickKeys={savedPickKeys}
                  onToggleSlipLeg={handleToggleSlipLeg}
                  onToggleSavePick={handleToggleSavePick}
                  onOpenPropAnalysis={(payload, sp) =>
                    navigateWithTransition(() => setActivePropView({ ...payload, sport: sp }), true)
                  }
                  onSelectGame={(game, sp) => {
                    setSelectedGameSport(sp);
                    setSelectedGame(game);
                  }}
                  onSelectPlayer={(pid, sp) => {
                    setSelectedPlayerSport(sp);
                    setSelectedPlayerId(pid);
                  }}
                  onSelectTeam={(team, sp) => setSelectedTeam({ team, sport: sp })}
                  onOpenProModal={() => setShowProModal(true)}
                />
              )}
              {tab === 'games' && (
                <GamesView
                  key={`games_${activeLeague.id}_${syncVersion}`}
                  leagueId={activeLeague.id}
                  sport={activeSport}
                  leagueCode={activeSport === 'football' ? getFootballLeagueCode(activeLeague) : undefined}
                  onSelectGame={(game) => {
                    setSelectedGameSport(activeSport);
                    setSelectedGame(game);
                  }}
                  onGamesUpdated={(updatedGames) => {
                    setSelectedGame((prev) => {
                      if (!prev) return null;
                      return updatedGames.find((g) => g.id === prev.id) ?? prev;
                    });
                  }}
                />
              )}
              {tab === 'leaders' && (
                <LeadersView
                  key={`leaders_${activeLeague.id}_${syncVersion}`}
                  leagueId={activeLeague.id}
                  seasonId={season.id}
                  sport={activeSport}
                  onSelectPlayer={(pid) => {
                    setSelectedPlayerSport(activeSport);
                    setSelectedPlayerId(pid);
                  }}
                  onSelectTeam={(team) => setSelectedTeam({ team, sport: activeSport })}
                />
              )}
              {tab === 'compare' && (
                <CompareView
                  key={`compare_${activeLeague.id}_${syncVersion}`}
                  leagueId={activeLeague.id}
                  seasonId={season.id}
                  sport={activeSport}
                />
              )}
              {tab === 'standings' && (
                <StandingsView
                  key={`standings_${season.id}_${syncVersion}`}
                  seasonId={season.id}
                  sport={activeSport}
                  leagueSlug={activeLeague.slug}
                  onSelectTeam={(team, standing) =>
                    setSelectedTeam({ team, standing, sport: activeSport })
                  }
                  onSelectGame={(game) => {
                    setSelectedGameSport(activeSport);
                    setSelectedGame(game);
                  }}
                />
              )}
              {tab === 'explore' && (
                <ExploreView
                  key={`explore_${activeLeague.id}_${syncVersion}`}
                  league={activeLeague}
                  onSelectPlayer={(pid) => {
                    setSelectedPlayerSport(activeSport);
                    setSelectedPlayerId(pid);
                  }}
                  onSelectTeam={(team) => setSelectedTeam({ team, sport: activeSport })}
                />
              )}
            </>
          )}
            </>
          )}
          <footer className="mt-10 pt-5 border-t border-white/[0.06] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-slate-400 pb-4">
            <span>CourtVision Stats · Análisis y estadísticas deportivas (uso informativo)</span>
            <div className="flex flex-wrap items-center gap-4">
              <a
                href="/privacidad.html"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-slate-200 underline underline-offset-2"
              >
                Privacidad
              </a>
              <a
                href="/terminos.html"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-slate-200 underline underline-offset-2"
              >
                Términos
              </a>
              <a
                href="/eliminar-cuenta.html"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-slate-200 underline underline-offset-2"
              >
                Eliminar cuenta
              </a>
            </div>
          </footer>
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Móvil"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 sb-glass-header border-t border-b-0 pb-safe"
      >
        <div className="grid grid-cols-6">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = !activePropView && tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => switchMainTab(item.key)}
                className={`relative flex flex-col items-center justify-center py-2 px-0.5 gap-0.5 text-[10px] font-semibold transition-colors ${
                  active ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 inset-x-2 h-0.5 rounded-full bg-white"
                  />
                )}
                <Icon className="w-5 h-5" aria-hidden="true" />
                <span className="truncate max-w-full">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Drill-down Modals */}
      {selectedGame && (
        <GameDetailModal
          game={selectedGame}
          sport={selectedGameSport ?? activeSport}
          isPro={hasProAccess}
          slipLegKeys={slipLegKeys}
          onToggleSlipLeg={(gm, pr) =>
            handleToggleSlipLeg(gm, pr, selectedGameSport ?? activeSport)
          }
          onClose={() => {
            setSelectedGame(null);
            setSelectedGameSport(null);
          }}
          onSelectPlayer={(pid) => {
            setSelectedPlayerSport(selectedGameSport ?? activeSport);
            setSelectedPlayerId(pid);
          }}
          onOpenProModal={() => setShowProModal(true)}
          onSelectGame={(game) => setSelectedGame(game)}
          onSelectTeam={(team, standing) => {
            const sp = selectedGameSport ?? activeSport;
            setSelectedGame(null);
            setSelectedGameSport(null);
            setSelectedTeam({ team, standing, sport: sp });
          }}
        />
      )}

      {selectedTeam && (
        <TeamDetailModal
          team={selectedTeam.team}
          standing={selectedTeam.standing}
          sport={selectedTeam.sport ?? activeSport}
          isFollowed={followedTeamIds.has(selectedTeam.team.id)}
          onToggleFollowTeam={(tm) =>
            handleToggleFollowTeam(tm, selectedTeam.sport ?? activeSport)
          }
          onClose={() => setSelectedTeam(null)}
          onSelectPlayer={(pid) => {
            setSelectedPlayerSport(selectedTeam.sport ?? activeSport);
            setSelectedPlayerId(pid);
          }}
          onSelectGame={(game) => {
            const sp = selectedTeam.sport ?? activeSport;
            setSelectedTeam(null);
            setSelectedGameSport(sp);
            setSelectedGame(game);
          }}
        />
      )}

      {selectedPlayerId != null && (
        <PlayerDetailModal
          playerId={selectedPlayerId}
          sport={selectedPlayerSport ?? activeSport}
          isPro={hasProAccess}
          isFollowed={followedPlayerIds.has(selectedPlayerId)}
          onToggleFollowPlayer={(pl) =>
            handleToggleFollowPlayer(pl, selectedPlayerSport ?? activeSport)
          }
          onClose={() => {
            setSelectedPlayerId(null);
            setSelectedPlayerSport(null);
          }}
          onOpenProModal={() => setShowProModal(true)}
          onSelectGame={(game) => {
            const sp = selectedPlayerSport ?? activeSport;
            setSelectedPlayerId(null);
            setSelectedPlayerSport(null);
            setSelectedGameSport(sp);
            setSelectedGame(game);
          }}
        />
      )}

      {billingEnabled && showProModal && (
        <ProUpgradeModal
          user={authUser}
          subscription={proSub}
          onClose={() => setShowProModal(false)}
          onRequireAuth={() => {
            setShowProModal(false);
            setAuthPromptReason(
              'Inicia sesión o crea tu cuenta gratis para vincular tu Plan PRO en Web y App Móvil.'
            );
            setReturnToProAfterAuth(true);
            setShowAuthModal(true);
          }}
          onActivated={(sub) => {
            setProSub(sub);
            setShowProModal(false);
          }}
        />
      )}

      {showAuthModal && (
        <AuthModal
          promptReason={authPromptReason}
          onClose={() => {
            setShowAuthModal(false);
            setAuthPromptReason(null);
            setReturnToProAfterAuth(false);
          }}
          onSuccess={() => {
            setShowAuthModal(false);
            setAuthPromptReason(null);
          }}
        />
      )}

      {showLeaguePicker && activeLeague && sportLeagues.length > 1 && (
        <LeaguePickerModal
          leagues={sportLeagues}
          activeLeague={activeLeague}
          favoriteIds={favoriteLeagueIds}
          onToggleFavorite={toggleFavoriteLeague}
          onSelectLeague={(lg) => void handleSelectLeague(lg)}
          onClose={() => setShowLeaguePicker(false)}
        />
      )}

      {/* Floating Quick Parlay Slip Pill */}
      {slipLegs.length > 0 && !showParlayModal && (
        <button
          type="button"
          onClick={() => {
            setParlayInitialTab('builder');
            setShowParlayModal(true);
          }}
          className="fixed right-3 sm:right-5 bottom-[4.75rem] md:bottom-5 z-30 inline-flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#131926]/95 backdrop-blur border border-blue-400/50 shadow-xl shadow-black/60 hover:bg-[#1a2234] transition-colors text-left"
          aria-label={`Abrir boleto con ${slipLegs.length} selecciones y cuota ${slipMetrics.totalOdds.toFixed(2)}x`}
        >
          <span className="w-8 h-8 rounded-lg bg-blue-500/20 border border-blue-400/40 text-blue-200 flex items-center justify-center shrink-0">
            <Layers className="w-4 h-4" aria-hidden="true" />
          </span>
          <span className="min-w-0 tabular-nums">
            <span className="block text-xs font-bold text-white leading-tight">
              Boleto · {slipLegs.length} {slipLegs.length === 1 ? 'pick' : 'picks'}
            </span>
            <span className="block text-[11px] font-semibold text-blue-300 leading-tight mt-0.5">
              {slipMetrics.totalOdds.toFixed(2)}x · Prob. {slipMetrics.combinedProbPct.toFixed(0)}%
            </span>
          </span>
        </button>
      )}

      {showParlayModal && (
        <ParlayBuilderModal
          slipLegs={slipLegs}
          savedTickets={savedTickets}
          bankrollPrefs={bankrollPrefs}
          initialTab={parlayInitialTab}
          refreshingHistory={refreshingTickets}
          onUpdateBankrollPrefs={setBankrollPrefs}
          onRemoveLeg={handleRemoveSlipLeg}
          onUpdateLegOdds={handleUpdateLegOdds}
          onClearSlip={() => setSlipLegs([])}
          onSaveTicket={handleSaveTicket}
          onRefreshHistory={handleRefreshTickets}
          onDeleteTicket={handleDeleteTicket}
          onCloneTicketToSlip={handleCloneTicketToSlip}
          onClose={() => setShowParlayModal(false)}
        />
      )}

      {showWatchlistModal && (
        <WatchlistModal
          watchlist={watchlist}
          alertsEnabled={alertsEnabled}
          isSignedIn={Boolean(authUser)}
          slipLegKeys={slipLegKeys}
          onToggleAlerts={setAlertsEnabled}
          onUpdatePicksStatus={handleUpdateWatchPicksStatus}
          onRemovePick={handleRemoveWatchPick}
          onRemoveTeam={handleRemoveWatchTeam}
          onRemovePlayer={handleRemoveWatchPlayer}
          onToggleSlipLeg={handleToggleSlipLeg}
          onSelectGame={(gm, sp) => {
            setSelectedGameSport(sp);
            setSelectedGame(gm);
          }}
          onSelectTeam={(tm, sp) => setSelectedTeam({ team: tm, sport: sp })}
          onSelectPlayer={(pid, sp) => {
            setSelectedPlayerSport(sp);
            setSelectedPlayerId(pid);
          }}
          onClose={() => setShowWatchlistModal(false)}
        />
      )}

      {showAccountModal && authUser && (
        <AccountModal
          profile={authUser}
          subscription={proSub}
          billingEnabled={billingEnabled}
          onBillingSettingsChanged={(enabled) => setBillingEnabled(enabled)}
          onClose={() => setShowAccountModal(false)}
          onOpenProModal={() => {
            setShowAccountModal(false);
            if (billingEnabled) setShowProModal(true);
          }}
          onSignedOut={() => {
            setShowAccountModal(false);
            setAuthUser(null);
            setProSub(null);
            clearProSubscription();
          }}
        />
      )}
    </div>
  );
}

export default App;
