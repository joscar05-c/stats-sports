import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Lock,
  Plus,
  Shield,
  SlidersHorizontal,
  User,
  X,
} from 'lucide-react';
import {
  fetchAvailableGameDates,
  fetchFootballGameBettingContext,
  fetchGameBettingContext,
  fetchGameBoxScore,
  fetchGamesByDate,
  type FootballGameBettingContext,
  type GameBettingContext,
} from '../services/basketballApi';
import { supabase } from '../lib/supabase';
import {
  buildGamePropsRecommendations,
  isHighProbabilityProp,
  PRO_CONFIDENCE_THRESHOLD,
  summarizeTeamRecent,
  type FootballMarketCategory,
  type PropContextBadge,
  type PropRecommendation,
  type PropStrategyMode,
} from '../utils/betting';
import {
  buildFootballPropsRecommendations,
  evaluateAnyPropStatus,
  FOOTBALL_MARKET_CATEGORY_TABS,
  summarizeAnyGamePropsEffectiveness,
} from '../utils/footballProps';
import type { Game, PlayerGameStat } from '../types/database';
import { isNativeAndroid } from '../utils/platform';
import { PropsEffectivenessCard, type PropResultFilter } from './PropsEffectivenessCard';
import { closeTopLayerDialog } from './ModalDialog';

export type AnyBettingContext = GameBettingContext | FootballGameBettingContext;

export interface SelectedPropPayload {
  game: Game;
  prop: PropRecommendation;
  context: AnyBettingContext;
}

interface PropsSidebarProps {
  leagueId: number;
  sport?: 'basketball' | 'football';
  syncVersion: number;
  toggleSignal?: number;
  isPro: boolean;
  activePropId: string | null;
  slipLegKeys?: Set<string>;
  onToggleSlipLeg?: (game: Game, prop: PropRecommendation) => void;
  onSelectProp: (selection: SelectedPropPayload) => void;
  onOpenProModal: () => void;
  onDesktopExpandedChange?: (expanded: boolean) => void;
}

function formatDateOption(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.round((dt.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  const dayMonth = dt.toLocaleDateString('es-PE', { day: '2-digit', month: 'short' }).replace('.', '');
  if (diffDays === 0) return `Hoy · ${dayMonth}`;
  if (diffDays === -1) return `Ayer · ${dayMonth}`;
  if (diffDays === 1) return `Mañana · ${dayMonth}`;
  return `${dt.toLocaleDateString('es-PE', { weekday: 'short' }).replace('.', '').toUpperCase()} · ${dayMonth}`;
}

function contextBadgeClass(tone: PropContextBadge['tone']): string {
  switch (tone) {
    case 'emerald':
      return 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25';
    case 'rose':
      return 'bg-rose-500/10 text-rose-300 border-rose-500/25';
    default:
      return 'bg-white/[0.04] text-slate-300 border-white/[0.08]';
  }
}

export function PropsSidebar({
  leagueId,
  sport = 'basketball',
  syncVersion,
  toggleSignal = 0,
  isPro,
  activePropId,
  slipLegKeys,
  onToggleSlipLeg,
  onSelectProp,
  onOpenProModal,
  onDesktopExpandedChange,
}: PropsSidebarProps) {
  const [dates, setDates] = useState<string[]>([]);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [games, setGames] = useState<Game[]>([]);
  const [loadingGames, setLoadingGames] = useState(true);

  const [focusedGameId, setFocusedGameId] = useState<number | null>(null);
  const [desktopOpen, setDesktopOpen] = useState(false);
  const [desktopPinned, setDesktopPinned] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const isDesktopExpanded = desktopOpen || desktopPinned;

  useEffect(() => {
    onDesktopExpandedChange?.(isDesktopExpanded);
  }, [isDesktopExpanded, onDesktopExpandedChange]);

  const [contextsByGame, setContextsByGame] = useState<Record<number, AnyBettingContext>>({});
  const [boxScoresByGame, setBoxScoresByGame] = useState<Record<number, PlayerGameStat[]>>({});
  const [loadingCtxId, setLoadingCtxId] = useState<number | null>(null);

  const [scopeFilter, setScopeFilter] = useState<'all' | 'team' | 'player'>('all');
  const [strategyFilter, setStrategyFilter] = useState<'safe' | 'value' | 'all'>('safe');
  const [marketCategoryFilter, setMarketCategoryFilter] = useState<'all' | FootballMarketCategory>('all');
  const [reliableOnly, setReliableOnly] = useState(true);
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [resultFilter, setResultFilter] = useState<PropResultFilter>('all');

  useEffect(() => {
    setResultFilter('all');
    setMarketCategoryFilter('all');
  }, [focusedGameId, sport]);

  const inFlightRef = useRef<Set<number>>(new Set());
  const boxInFlightRef = useRef<Set<number>>(new Set());
  const mobileDialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = mobileDialogRef.current;
    if (!mobileOpen || !dialog) return;

    if (!dialog.open) {
      dialog.showModal();
    }

    const handleClose = () => {
      dialog.returnValue = '';
      setMobileOpen(false);
    };

    const handleCancel = (e: Event) => {
      e.preventDefault();
      void closeTopLayerDialog(dialog);
    };

    dialog.addEventListener('close', handleClose);
    dialog.addEventListener('cancel', handleCancel);

    let cleanupLightDismiss: (() => void) | undefined;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e)) {
          void closeTopLayerDialog(dialog);
        }
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      cleanupLightDismiss = () => {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('cancel', handleCancel);
      cleanupLightDismiss?.();
      if (dialog.open) {
        dialog.close();
      }
    };
  }, [mobileOpen]);

  const requestMobileClose = () => {
    const dialog = mobileDialogRef.current;
    if (dialog && dialog.open) {
      void closeTopLayerDialog(dialog);
    } else {
      setMobileOpen(false);
    }
  };

  // Respond cleanly to the Header "Props" button on both mobile and desktop
  useEffect(() => {
    if (toggleSignal <= 0) return;
    if (window.innerWidth < 768) {
      setMobileOpen((prev) => !prev);
    } else {
      const next = !(desktopOpen || desktopPinned);
      setDesktopOpen(next);
      setDesktopPinned(next);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toggleSignal]);

  useEffect(() => {
    let active = true;
    fetchAvailableGameDates(leagueId)
      .then((avail) => {
        if (!active) return;
        setDates(avail);
        if (avail.length > 0) {
          const now = new Date();
          const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
          const best = avail.includes(todayIso)
            ? todayIso
            : avail
                .slice()
                .reverse()
                .find((d) => d >= todayIso) ?? avail[0];
          setSelectedDate(best);
        } else {
          setLoadingGames(false);
        }
      })
      .catch(() => {
        if (active) setLoadingGames(false);
      });
    return () => {
      active = false;
    };
  }, [leagueId, syncVersion]);

  useEffect(() => {
    if (!selectedDate) return;
    let active = true;
    setLoadingGames(true);

    const loadGamesSilently = async () => {
      try {
        const res = await fetchGamesByDate(leagueId, selectedDate);
        if (!active) return;
        setGames(res.data);
        if (res.data.length > 0) {
          setFocusedGameId((prev) =>
            prev && res.data.some((g) => g.id === prev) ? prev : res.data[0].id,
          );
        }
      } catch {
        // Ignore transient network errors
      }
    };

    fetchGamesByDate(leagueId, selectedDate)
      .then((res) => {
        if (!active) return;
        setGames(res.data);
        if (res.data.length > 0) {
          setFocusedGameId((prev) =>
            prev && res.data.some((g) => g.id === prev) ? prev : res.data[0].id,
          );
        } else {
          setFocusedGameId(null);
        }
      })
      .finally(() => {
        if (active) setLoadingGames(false);
      });

    const interval = window.setInterval(loadGamesSilently, 15000);
    const channel = supabase
      .channel(`sidebar_games_${leagueId}_${selectedDate}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'games' }, () => {
        void loadGamesSilently();
      })
      .subscribe();

    return () => {
      active = false;
      window.clearInterval(interval);
      supabase.removeChannel(channel);
    };
  }, [leagueId, selectedDate, syncVersion]);

  const focusedGame = useMemo(
    () => games.find((g) => g.id === focusedGameId) ?? games[0] ?? null,
    [games, focusedGameId],
  );

  // Lazy load betting context (and boxscore when live/final) for the focused game
  useEffect(() => {
    const isAnyDrawerVisible = desktopOpen || desktopPinned || mobileOpen;
    if (!focusedGame || !isAnyDrawerVisible) return;

    let active = true;
    if (!contextsByGame[focusedGame.id] && !inFlightRef.current.has(focusedGame.id)) {
      inFlightRef.current.add(focusedGame.id);
      setLoadingCtxId(focusedGame.id);

      const fetcher =
        sport === 'football'
          ? fetchFootballGameBettingContext(focusedGame)
          : fetchGameBettingContext(focusedGame);

      fetcher
        .then((ctx) => {
          if (!active) return;
          setContextsByGame((prev) => ({ ...prev, [focusedGame.id]: ctx }));
        })
        .catch(() => {})
        .finally(() => {
          inFlightRef.current.delete(focusedGame.id);
          if (active) setLoadingCtxId((curr) => (curr === focusedGame.id ? null : curr));
        });
    }

    if (
      focusedGame.status !== 'scheduled' &&
      !boxScoresByGame[focusedGame.id] &&
      !boxInFlightRef.current.has(focusedGame.id)
    ) {
      boxInFlightRef.current.add(focusedGame.id);
      fetchGameBoxScore(focusedGame.id)
        .then((rows) => {
          if (!active) return;
          setBoxScoresByGame((prev) => ({ ...prev, [focusedGame.id]: rows }));
        })
        .catch(() => {})
        .finally(() => {
          boxInFlightRef.current.delete(focusedGame.id);
        });
    }

    return () => {
      active = false;
    };
  }, [focusedGame, sport, desktopOpen, desktopPinned, mobileOpen, contextsByGame, boxScoresByGame]);

  const focusedContext = focusedGame ? contextsByGame[focusedGame.id] ?? null : null;
  const focusedBoxStats = focusedGame ? boxScoresByGame[focusedGame.id] ?? [] : [];

  const gameProps = useMemo(() => {
    if (!focusedGame || !focusedContext) return [];
    const homeRecent = summarizeTeamRecent(focusedGame.home_team_id, focusedContext.homeRecentGames);
    const awayRecent = summarizeTeamRecent(focusedGame.away_team_id, focusedContext.awayRecentGames);
    if (sport === 'football') {
      const fbCtx = focusedContext as FootballGameBettingContext;
      return buildFootballPropsRecommendations({
        game: focusedGame,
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
    const nbaCtx = focusedContext as GameBettingContext;
    return buildGamePropsRecommendations({
      game: focusedGame,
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
  }, [focusedGame, focusedContext, sport]);

  const footballCategoryCounts = useMemo(() => {
    const strategyFiltered = gameProps.filter(
      (p) => strategyFilter === 'all' || ((p.strategy ?? 'value') as PropStrategyMode) === strategyFilter,
    );
    const counts: Record<string, number> = { all: strategyFiltered.length };
    if (sport !== 'football') return counts;
    for (const p of strategyFiltered) {
      const cat = p.marketCategory ?? (p.scope === 'player' ? 'player' : 'other');
      counts[cat] = (counts[cat] ?? 0) + 1;
    }
    return counts;
  }, [gameProps, sport, strategyFilter]);

  const scopedProps = useMemo(() => {
    let list = gameProps.filter((p) => {
      if (scopeFilter !== 'all' && p.scope !== scopeFilter) return false;
      if (strategyFilter !== 'all' && ((p.strategy ?? 'value') as PropStrategyMode) !== strategyFilter) {
        return false;
      }
      if (sport === 'football' && marketCategoryFilter !== 'all') {
        const cat = p.marketCategory ?? (p.scope === 'player' ? 'player' : 'other');
        if (cat !== marketCategoryFilter) return false;
      }
      return true;
    });
    const reliable = list.filter((p) => p.confidence >= 58);
    if (reliableOnly && reliable.length > 0) {
      list = reliable;
    }
    return list.toSorted((a, b) =>
      sortOrder === 'asc' ? a.confidence - b.confidence : b.confidence - a.confidence,
    );
  }, [gameProps, scopeFilter, strategyFilter, sport, marketCategoryFilter, reliableOnly, sortOrder]);

  const propsEffectiveness = useMemo(() => {
    if (!focusedGame || focusedGame.status !== 'final') return null;
    return summarizeAnyGamePropsEffectiveness(scopedProps, focusedGame, focusedBoxStats, sport);
  }, [focusedGame, focusedBoxStats, scopedProps, sport]);

  const visibleProps = useMemo(() => {
    if (!focusedGame || focusedGame.status !== 'final' || resultFilter === 'all') {
      return scopedProps;
    }
    return scopedProps.filter(
      (p) => evaluateAnyPropStatus(p, focusedGame, focusedBoxStats, sport)?.state === resultFilter,
    );
  }, [scopedProps, focusedGame, focusedBoxStats, sport, resultFilter]);

  const handleGameLogoSelect = (gameId: number) => {
    setFocusedGameId(gameId);
    setDesktopOpen(true);
    setDesktopPinned(true);
  };

  const renderLogoRail = (isMobileOverlay: boolean) => (
    <div
      className="w-[68px] shrink-0 h-full bg-[#0b0d11] border-r border-white/[0.08] flex flex-col items-center py-2.5"
      style={
        isMobileOverlay
          ? {
              paddingTop: 'max(0.625rem, env(safe-area-inset-top, 0px))',
              paddingBottom: 'max(0.625rem, env(safe-area-inset-bottom, 0px))',
              paddingLeft: 'env(safe-area-inset-left, 0px)',
            }
          : undefined
      }
    >
      <button
        type="button"
        onClick={() => {
          if (isMobileOverlay) {
            requestMobileClose();
          } else {
            const next = !(desktopOpen || desktopPinned);
            setDesktopOpen(next);
            setDesktopPinned(next);
          }
        }}
        title={desktopOpen || desktopPinned ? 'Ocultar panel de análisis' : 'Abrir panel de análisis'}
        className="w-10 h-9 rounded-lg bg-white/[0.04] border border-white/[0.1] hover:border-white/[0.22] text-slate-200 flex items-center justify-center transition-colors mb-2 shrink-0"
      >
        {isMobileOverlay || desktopOpen || desktopPinned ? (
          <ChevronLeft className="w-4 h-4" />
        ) : (
          <ChevronRight className="w-4 h-4" />
        )}
      </button>

      <div className="text-[9px] font-semibold uppercase tracking-widest text-slate-400 mb-2">
        Juegos
      </div>

      <div className="flex-1 w-full overflow-y-auto no-scrollbar px-1.5 space-y-2 pb-6">
        {loadingGames ? (
          [1, 2, 3, 4].map((i) => (
            <div key={i} className="h-14 rounded-lg bg-white/[0.04] animate-pulse" />
          ))
        ) : games.length === 0 ? (
          <div className="text-[10px] text-slate-400 text-center px-1 py-4">Sin juegos</div>
        ) : (
          games.map((g) => {
            const isSelected = focusedGame?.id === g.id;
            const isLive = g.status === 'live';
            return (
              <button
                key={g.id}
                type="button"
                onClick={() =>
                  isMobileOverlay ? setFocusedGameId(g.id) : handleGameLogoSelect(g.id)
                }
                title={`${g.away_team.abbreviation} @ ${g.home_team.abbreviation}`}
                className={`relative w-full py-2 px-1 rounded-lg border flex flex-col items-center justify-center gap-1 transition-colors ${
                  isSelected
                    ? 'bg-white/[0.1] border-white/[0.3] text-white'
                    : 'bg-white/[0.02] border-white/[0.07] text-slate-400 hover:border-white/[0.18] hover:bg-white/[0.05]'
                }`}
              >
                {isLive && (
                  <span
                    className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-red-500"
                    title="En vivo"
                  />
                )}
                <div className="flex items-center justify-center -space-x-1.5">
                  {g.away_team.logo_url ? (
                    <img
                      src={g.away_team.logo_url}
                      alt={g.away_team.abbreviation}
                      className="w-6 h-6 object-contain"
                    />
                  ) : (
                    <span className="text-[9px] font-bold">{g.away_team.abbreviation}</span>
                  )}
                  {g.home_team.logo_url ? (
                    <img
                      src={g.home_team.logo_url}
                      alt={g.home_team.abbreviation}
                      className="w-6 h-6 object-contain"
                    />
                  ) : (
                    <span className="text-[9px] font-bold">{g.home_team.abbreviation}</span>
                  )}
                </div>
                <span className="text-[9px] font-semibold tracking-tight text-slate-200 tabular-nums leading-none">
                  {g.away_team.abbreviation}/{g.home_team.abbreviation}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );

  const renderDrawerContent = (isMobileOverlay: boolean) => {
    return (
      <div className="flex-1 h-full flex flex-col bg-[#0e1117] min-w-0">
        {/* Drawer Header */}
        <div
          className="p-3.5 border-b border-white/[0.08] space-y-2.5 shrink-0 bg-[#12151c]"
          style={
            isMobileOverlay
              ? {
                  paddingTop: 'max(0.875rem, env(safe-area-inset-top, 0px))',
                  paddingRight: 'max(0.875rem, env(safe-area-inset-right, 0px))',
                }
              : undefined
          }
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              <span className="text-xs font-bold text-white tracking-wide uppercase truncate">
                Análisis de Props
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {dates.length > 0 && (
                <select
                  aria-label="Seleccionar fecha de props"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="bg-[#0b0d11] border border-white/[0.1] rounded-lg px-2 py-1 text-[11px] font-medium text-slate-200"
                >
                  {dates.slice(0, 14).map((d) => (
                    <option key={d} value={d}>
                      {formatDateOption(d)}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={() => {
                  if (isMobileOverlay) {
                    requestMobileClose();
                  } else {
                    setDesktopOpen(false);
                    setDesktopPinned(false);
                  }
                }}
                className="p-1.5 rounded-lg bg-white/[0.04] border border-white/[0.1] text-slate-400 hover:text-white cv-touch-target inline-flex items-center justify-center"
                aria-label="Cerrar panel"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Focused Game Summary */}
          {focusedGame && (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-[#0b0d11] border border-white/[0.08] px-3 py-2">
              <div className="flex items-center gap-2 min-w-0">
                {focusedGame.away_team.logo_url && (
                  <img
                    src={focusedGame.away_team.logo_url}
                    alt={focusedGame.away_team.abbreviation}
                    className="w-5 h-5 object-contain"
                  />
                )}
                <span className="text-xs font-semibold text-white truncate">
                  {focusedGame.away_team.short_name} @ {focusedGame.home_team.short_name}
                </span>
                {focusedGame.home_team.logo_url && (
                  <img
                    src={focusedGame.home_team.logo_url}
                    alt={focusedGame.home_team.abbreviation}
                    className="w-5 h-5 object-contain"
                  />
                )}
              </div>
              <span className="text-[11px] font-semibold text-slate-200 tabular-nums shrink-0">
                {focusedGame.status === 'scheduled'
                  ? focusedGame.status_detail?.split('-').pop()?.trim() || 'Prog.'
                  : `${focusedGame.away_score}-${focusedGame.home_score}`}
              </span>
            </div>
          )}

          {/* Filters */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-1.5">
              <div className="inline-flex rounded-lg bg-[#0b0d11] border border-white/[0.08] p-0.5 w-full">
                {(
                  [
                    { key: 'safe', label: 'Seguras' },
                    { key: 'value', label: 'Valor' },
                    { key: 'all', label: 'Todas' },
                  ] as const
                ).map((s) => {
                  const active = strategyFilter === s.key;
                  return (
                    <button
                      key={s.key}
                      type="button"
                      onClick={() => setStrategyFilter(s.key)}
                      className={`flex-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                        active
                          ? s.key === 'safe'
                            ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/35'
                            : 'cv-tab-active'
                          : 'text-slate-400 hover:text-white'
                      }`}
                      title={
                        s.key === 'safe'
                          ? 'Líneas alternativas conservadoras con mayor probabilidad real de acierto'
                          : s.key === 'value'
                            ? 'Líneas estándar con ventaja estadística calibrada'
                            : 'Mostrar todas las recomendaciones'
                      }
                    >
                      {s.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-1.5 flex-wrap">
              <div className="inline-flex rounded-lg bg-[#0b0d11] border border-white/[0.08] p-0.5">
                {(
                  [
                    { key: 'all', label: 'Todos', icon: null },
                    { key: 'team', label: 'Equipo', icon: Shield },
                    { key: 'player', label: 'Jugador', icon: User },
                  ] as const
                ).map((f) => {
                  const Icon = f.icon;
                  const active = scopeFilter === f.key;
                  return (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => {
                        setScopeFilter(f.key);
                        setMarketCategoryFilter('all');
                      }}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                        active
                          ? 'cv-tab-active'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {Icon && <Icon className="w-3 h-3" aria-hidden="true" />}
                      {f.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setReliableOnly((r) => !r)}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                    reliableOnly
                      ? 'bg-white/[0.1] border-white/[0.2] text-white'
                      : 'bg-white/[0.03] border-white/[0.08] text-slate-400'
                  }`}
                  title="Mostrar análisis con índice >= 58% o todos"
                >
                  {reliableOnly ? 'Filtrados' : 'Todos %'}
                </button>
                <button
                  type="button"
                  onClick={() => setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'))}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-white/[0.04] border border-white/[0.1] text-slate-200 hover:border-white/[0.2]"
                  title="Invertir orden"
                >
                  <ArrowUpDown className="w-3 h-3 text-slate-400" aria-hidden="true" />
                  {sortOrder === 'desc' ? 'Mayor→Menor' : 'Menor→Mayor'}
                </button>
              </div>
            </div>

            {sport === 'football' && gameProps.length > 0 && (footballCategoryCounts.all ?? 0) > 0 && (
              <div
                role="region"
                aria-label="Categorías de mercados de fútbol"
                className="flex items-center gap-1 overflow-x-auto no-scrollbar sb-scroll-fade-x pt-0.5"
              >
                {FOOTBALL_MARKET_CATEGORY_TABS.filter((c) => (footballCategoryCounts[c.key] ?? 0) > 0).map(
                  (cat) => {
                    const active = marketCategoryFilter === cat.key;
                    const count = footballCategoryCounts[cat.key] ?? 0;
                    return (
                      <button
                        key={cat.key}
                        type="button"
                        aria-pressed={active}
                        onClick={(e) => {
                          setMarketCategoryFilter(cat.key);
                          if (cat.key !== 'all') setScopeFilter('all');
                          e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                        }}
                        className={`shrink-0 px-2 py-1 rounded-md text-[10px] font-semibold border transition-colors whitespace-nowrap tabular-nums ${
                          active
                            ? 'cv-tab-active'
                            : 'bg-[#0b0d11] text-slate-300 border-white/[0.08] hover:border-white/[0.18] hover:text-white'
                        }`}
                      >
                        {cat.label} ({count})
                      </button>
                    );
                  },
                )}
              </div>
            )}
          </div>
        </div>

        {/* Props List */}
        <div className="flex-1 overflow-y-auto sb-scroller p-3 space-y-2.5 pb-[calc(4rem+env(safe-area-inset-bottom,0px))]">
          {!isPro && (
            <button
              type="button"
              onClick={onOpenProModal}
              className="w-full rounded-lg sb-card hover:border-white/[0.2] px-3 py-2.5 flex items-center justify-between gap-2 text-left transition-colors"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-100">
                  Análisis avanzado ({PRO_CONFIDENCE_THRESHOLD}%+)
                </div>
                <div className="text-[11px] text-slate-400">
                  Incluido en Plan Pro{!isNativeAndroid() ? ' · $5 USD o S/ 19' : ''}
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-md bg-white/[0.08] text-slate-100 border border-white/[0.14] shrink-0">
                <Lock className="w-3 h-3" aria-hidden="true" />
                Plan Pro
              </span>
            </button>
          )}

          {!focusedGame ? (
            <div className="py-10 text-center text-xs text-slate-400">
              Selecciona un partido en el riel izquierdo.
            </div>
          ) : loadingCtxId === focusedGame.id && !focusedContext ? (
            <div className="space-y-2">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="h-24 rounded-lg bg-white/[0.04] animate-pulse" />
              ))}
            </div>
          ) : scopedProps.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              No hay registros disponibles para este filtro en el partido seleccionado.
            </div>
          ) : (
            <>
              {propsEffectiveness && (
                <PropsEffectivenessCard
                  summary={propsEffectiveness}
                  variant="compact"
                  isPro={isPro}
                  resultFilter={resultFilter}
                  onChangeResultFilter={setResultFilter}
                />
              )}
              {visibleProps.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  No hay props en la categoría &ldquo;{resultFilter === 'won' ? 'Salieron' : 'No salieron'}&rdquo; para este filtro.
                </div>
              ) : (
                visibleProps.map((prop) => {
                  const isActive = activePropId === prop.id;
                  const locked = !isPro && isHighProbabilityProp(prop.confidence);
                  const liveStatus = evaluateAnyPropStatus(
                    prop,
                    focusedGame,
                    focusedBoxStats,
                    sport,
                  );

              const stripeColor =
                prop.confidence >= 75
                  ? 'bg-blue-400'
                  : prop.confidence >= PRO_CONFIDENCE_THRESHOLD
                    ? 'bg-slate-400'
                    : 'bg-slate-600';

              const confBarColor =
                prop.confidence >= 75
                  ? 'bg-blue-400'
                  : prop.confidence >= PRO_CONFIDENCE_THRESHOLD
                    ? 'bg-slate-300'
                    : 'bg-slate-500';

              const statusPillClass =
                liveStatus?.state === 'won'
                  ? 'bg-emerald-500/12 text-emerald-300 border-emerald-500/25'
                  : liveStatus?.state === 'lost'
                    ? 'bg-rose-500/12 text-rose-300 border-rose-500/25'
                    : 'bg-white/[0.05] text-slate-300 border-white/[0.1]';

              const inSlip = Boolean(slipLegKeys?.has(`${focusedGame.id}__${prop.id}`));

              return (
                <div
                  key={prop.id}
                  className={`relative w-full rounded-lg border overflow-hidden transition-colors ${
                    isActive
                      ? 'bg-[#181c25] border-blue-400/60'
                      : inSlip
                        ? 'sb-card border-blue-400/45'
                        : 'sb-card hover:border-white/[0.18]'
                  }`}
                >
                  {/* Left Confidence Stripe */}
                  <span className={`absolute left-0 top-0 bottom-0 w-1 ${stripeColor}`} />

                  <button
                    type="button"
                    onClick={() => {
                      if (!focusedGame || !focusedContext) return;
                      onSelectProp({
                        game: focusedGame,
                        prop,
                        context: focusedContext,
                      });
                      if (isMobileOverlay) requestMobileClose();
                    }}
                    className="w-full text-left p-2.5 pl-3.5 pb-1.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded border shrink-0 bg-white/[0.04] text-slate-300 border-white/[0.08]">
                          {prop.scope === 'team' ? 'Equipo' : 'Jugador'}
                        </span>
                        <span className="text-xs font-bold text-white truncate">
                          {prop.subjectName}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white/[0.05] text-slate-300 border border-white/[0.08]">
                          {prop.estimatedMultiplier.toFixed(2)}x
                        </span>
                        <span className="text-[11px] font-bold text-slate-100">
                          {prop.confidence}%
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-400 truncate">{prop.marketLabel}</span>
                      {locked ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-200 bg-white/[0.06] border border-white/[0.12] px-2 py-0.5 rounded shrink-0">
                          <Lock className="w-3 h-3" aria-hidden="true" />
                          Plan Pro
                        </span>
                      ) : (
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded tabular-nums shrink-0 ${
                            prop.pick === 'OVER' || prop.pick === 'DC'
                              ? 'sb-neon-over'
                              : prop.pick === 'UNDER'
                                ? 'sb-neon-under'
                                : 'bg-white/[0.08] text-slate-100 border border-white/[0.14]'
                          }`}
                        >
                          {prop.pickLabel}
                        </span>
                      )}
                    </div>

                    {/* Confidence Bar */}
                    <div className="w-full h-1 rounded-full bg-white/[0.07] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${confBarColor}`}
                        style={{ width: `${prop.confidence}%` }}
                      />
                    </div>
                  </button>

                  {/* Engine Context Badges + Live Status + Add to Slip */}
                  <div className="px-2.5 pl-3.5 pb-2.5 pt-0.5 flex items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1 min-w-0">
                      {!locked && liveStatus && (
                        <span
                          className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border tabular-nums ${statusPillClass}`}
                        >
                          {liveStatus.label}
                        </span>
                      )}
                      {locked &&
                        focusedGame.status === 'final' &&
                        liveStatus &&
                        (liveStatus.state === 'won' || liveStatus.state === 'lost') && (
                          <span
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border tabular-nums ${statusPillClass}`}
                          >
                            {liveStatus.state === 'won' ? 'Salió (Pro)' : 'No salió (Pro)'}
                          </span>
                        )}
                      {!locked ? (
                        prop.contextBadges.slice(0, 2).map((b, i) => (
                          <span
                            key={`${b.label}_${i}`}
                            className={`text-[10px] font-medium px-1.5 py-0.5 rounded border tabular-nums ${contextBadgeClass(b.tone)}`}
                          >
                            {b.label}
                          </span>
                        ))
                      ) : (
                        <span className="text-[10px] text-slate-400">
                          Incluye métricas de minutos, splits y descanso · Plan Pro
                        </span>
                      )}
                    </div>

                    {!locked && onToggleSlipLeg && (
                      <button
                        type="button"
                        aria-pressed={inSlip}
                        onClick={() => onToggleSlipLeg(focusedGame, prop)}
                        className={`shrink-0 inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded-md border transition-colors ${
                          inSlip
                            ? 'bg-blue-500/20 text-blue-200 border-blue-400/50 hover:bg-blue-500/30'
                            : 'bg-white/[0.05] text-slate-200 border-white/[0.12] hover:bg-white/[0.12]'
                        }`}
                        title={inSlip ? 'Quitar del boleto de combinada' : 'Agregar al boleto de combinada'}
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
                  </div>
                </div>
              );
            })
              )}
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Desktop Persistent Left Rail + Slide-out Drawer */}
      <aside
        className="hidden md:flex fixed left-0 bottom-0 z-30 shadow-2xl shadow-black/50"
        style={{
          top: 'calc(108px + env(safe-area-inset-top, 0px))',
          left: 'env(safe-area-inset-left, 0px)',
        }}
      >
        {renderLogoRail(false)}
        <div
          className={`h-full border-r border-white/[0.08] overflow-hidden transition-all duration-200 ${
            isDesktopExpanded ? 'w-[328px] lg:w-[368px] opacity-100' : 'w-0 opacity-0 border-r-0'
          }`}
        >
          <div className="w-[328px] lg:w-[368px] h-full">{renderDrawerContent(false)}</div>
        </div>
      </aside>

      {/* Mobile Overlay Drawer (triggered from mobile header Análisis button) */}
      {mobileOpen && (
        <dialog
          id="mobile-props-drawer"
          ref={mobileDialogRef}
          aria-label="Panel lateral de Props"
          className="md:hidden sb-drawer-dialog border-r border-white/[0.1] shadow-2xl"
          {...({ closedby: 'any' } as Record<string, string>)}
        >
          <div className="h-full w-full flex">
            {renderLogoRail(true)}
            {renderDrawerContent(true)}
          </div>
        </dialog>
      )}
    </>
  );
}
