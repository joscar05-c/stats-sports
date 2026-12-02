import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkCheck,
  Calculator,
  CheckCircle2,
  Copy,
  Download,
  History,
  Layers,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  TrendingUp,
  X,
  XCircle,
} from 'lucide-react';
import {
  computeParlayMetrics,
  computeTicketsRoiSummary,
  formatMoney,
  getLegMultiplier,
  type BankrollPreferences,
  type ParlayLeg,
  type SavedTicket,
  type SavedTicketStatus,
  type TicketCurrency,
} from '../services/parlayService';
import { downloadParlayTicketCard } from '../utils/shareCard';
import { ModalDialog } from './ModalDialog';

interface ParlayBuilderModalProps {
  slipLegs: ParlayLeg[];
  savedTickets: SavedTicket[];
  bankrollPrefs: BankrollPreferences;
  initialTab?: 'builder' | 'history';
  refreshingHistory: boolean;
  onUpdateBankrollPrefs: (prefs: BankrollPreferences) => void;
  onRemoveLeg: (legKey: string) => void;
  onUpdateLegOdds: (legKey: string, odds: number | undefined) => void;
  onClearSlip: () => void;
  onSaveTicket: (title: string) => SavedTicket | null;
  onRefreshHistory: () => Promise<number>;
  onDeleteTicket: (ticketId: string) => void;
  onCloneTicketToSlip: (ticket: SavedTicket) => void;
  onClose: () => void;
}

type HistoryFilter = 'all' | SavedTicketStatus;

function parseDecimalInput(raw: string): number {
  const normalized = raw.replace(',', '.').replace(/[^\d.]/g, '');
  const val = Number.parseFloat(normalized);
  return Number.isFinite(val) ? val : 0;
}

function legStatusBadge(leg: ParlayLeg): { text: string; cls: string } {
  switch (leg.status) {
    case 'won':
      return {
        text: leg.statusLabel || 'SALIÓ',
        cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      };
    case 'lost':
      return {
        text: leg.statusLabel || 'NO SALIÓ',
        cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
      };
    case 'live':
      return {
        text: leg.statusLabel || 'EN VIVO',
        cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      };
    case 'push':
    case 'dnp':
      return {
        text: leg.statusLabel || (leg.status === 'dnp' ? 'DNP (1.00x)' : 'EMPATE (1.00x)'),
        cls: 'bg-white/[0.08] text-slate-300 border-white/[0.14]',
      };
    default:
      return {
        text: 'Pendiente',
        cls: 'bg-white/[0.05] text-slate-400 border-white/[0.1]',
      };
  }
}

function ticketStatusBadge(status: SavedTicketStatus): { text: string; cls: string } {
  switch (status) {
    case 'won':
      return {
        text: 'GANADO',
        cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      };
    case 'lost':
      return {
        text: 'NO SALIÓ',
        cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
      };
    case 'push':
      return {
        text: 'REEMBOLSO',
        cls: 'bg-white/[0.08] text-slate-200 border-white/[0.16]',
      };
    default:
      return {
        text: 'PENDIENTE',
        cls: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
      };
  }
}

export function ParlayBuilderModal({
  slipLegs,
  savedTickets,
  bankrollPrefs,
  initialTab = 'builder',
  refreshingHistory,
  onUpdateBankrollPrefs,
  onRemoveLeg,
  onUpdateLegOdds,
  onClearSlip,
  onSaveTicket,
  onRefreshHistory,
  onDeleteTicket,
  onCloneTicketToSlip,
  onClose,
}: ParlayBuilderModalProps) {
  const uid = useId();
  const builderTabId = `${uid}-tab-builder`;
  const historyTabId = `${uid}-tab-history`;
  const builderTabRef = useRef<HTMLButtonElement>(null);
  const historyTabRef = useRef<HTMLButtonElement>(null);

  const [activeTab, setActiveTab] = useState<'builder' | 'history'>(
    slipLegs.length === 0 && savedTickets.length > 0 ? 'history' : initialTab,
  );
  const [ticketTitle, setTicketTitle] = useState('');
  const [bankrollText, setBankrollText] = useState(String(bankrollPrefs.bankroll));
  const [stakeText, setStakeText] = useState(String(bankrollPrefs.stake));
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');
  const [currencyFilter, setCurrencyFilter] = useState<'ALL' | TicketCurrency>('ALL');
  const [statusNotice, setStatusNotice] = useState<{ text: string; tone: 'ok' | 'info' | 'err' } | null>(
    null,
  );

  // Keep string inputs synced when quick stake buttons or prefs change externally
  useEffect(() => {
    setBankrollText(String(bankrollPrefs.bankroll));
  }, [bankrollPrefs.bankroll]);

  useEffect(() => {
    setStakeText(String(bankrollPrefs.stake));
  }, [bankrollPrefs.stake]);

  const metrics = useMemo(
    () => computeParlayMetrics(slipLegs, bankrollPrefs.stake, bankrollPrefs.bankroll),
    [slipLegs, bankrollPrefs.stake, bankrollPrefs.bankroll],
  );

  const roiSummary = useMemo(
    () => computeTicketsRoiSummary(savedTickets, currencyFilter),
    [savedTickets, currencyFilter],
  );

  const filteredTickets = useMemo(() => {
    return savedTickets.filter((t) => {
      if (currencyFilter !== 'ALL' && t.currency !== currencyFilter) return false;
      if (historyFilter !== 'all' && t.status !== historyFilter) return false;
      return true;
    });
  }, [savedTickets, currencyFilter, historyFilter]);

  const displayCurrency: TicketCurrency =
    currencyFilter !== 'ALL'
      ? currencyFilter
      : savedTickets[0]?.currency ?? bankrollPrefs.currency;

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      const next =
        e.key === 'Home'
          ? 'builder'
          : e.key === 'End'
            ? 'history'
            : activeTab === 'builder'
              ? 'history'
              : 'builder';
      setActiveTab(next);
      (next === 'builder' ? builderTabRef : historyTabRef).current?.focus();
    }
  };

  const handleCurrencyChange = (nextCurrency: TicketCurrency) => {
    onUpdateBankrollPrefs({ ...bankrollPrefs, currency: nextCurrency });
  };

  const handleBankrollBlur = () => {
    const val = Math.max(1, parseDecimalInput(bankrollText) || 500);
    setBankrollText(String(val));
    onUpdateBankrollPrefs({ ...bankrollPrefs, bankroll: val });
  };

  const handleStakeBlur = () => {
    const val = Math.max(1, parseDecimalInput(stakeText) || 10);
    setStakeText(String(val));
    onUpdateBankrollPrefs({ ...bankrollPrefs, stake: val });
  };

  const applyQuickStake = (amount: number) => {
    const rounded = Math.max(1, Number(amount.toFixed(2)));
    setStakeText(String(rounded));
    onUpdateBankrollPrefs({ ...bankrollPrefs, stake: rounded });
  };

  const handleSaveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (slipLegs.length === 0) {
      setStatusNotice({
        text: 'Agrega al menos 1 prop desde el panel de Análisis o Partidos.',
        tone: 'err',
      });
      return;
    }
    const created = onSaveTicket(ticketTitle);
    if (created) {
      setTicketTitle('');
      setActiveTab('history');
      setStatusNotice({
        text: `Boleto "${created.title}" guardado en tu historial. Se evaluará automáticamente cuando finalicen los partidos.`,
        tone: 'ok',
      });
    }
  };

  const handleRefreshClick = async () => {
    setStatusNotice(null);
    const updated = await onRefreshHistory();
    setStatusNotice({
      text:
        updated > 0
          ? `Se actualizaron ${updated} ${updated === 1 ? 'boleto' : 'boletos'} con los resultados más recientes.`
          : 'Todos los boletos ya están al día con el último marcador registrado.',
      tone: updated > 0 ? 'ok' : 'info',
    });
  };

  const riskBadgeClass =
    metrics.riskLabel === 'Conservador'
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
      : metrics.riskLabel === 'Moderado'
        ? 'bg-blue-500/15 text-blue-300 border-blue-500/30'
        : metrics.riskLabel === 'Agresivo'
          ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
          : 'bg-rose-500/15 text-rose-300 border-rose-500/30';

  return (
    <ModalDialog
      onClose={onClose}
      ariaLabelledBy="parlay-modal-title"
      maxWidthCss="46rem"
      borderClass="border border-white/[0.12]"
    >
      {(requestClose) => (
        <div className="flex flex-col flex-1 min-h-0">
          {/* Header */}
          <div className="px-5 pt-4 pb-0 border-b border-white/[0.08] bg-[#12151c]">
            <div className="flex items-start justify-between gap-3 pb-3">
              <div className="min-w-0">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <Layers className="w-3.5 h-3.5 text-blue-400" aria-hidden="true" />
                  Boleto de Estudio · Combinadas &amp; Tracking
                </div>
                <h1 id="parlay-modal-title" className="text-lg sm:text-xl font-bold text-white mt-0.5 truncate">
                  Constructor de Combinadas y ROI
                </h1>
              </div>

              <button
                type="button"
                onClick={requestClose}
                className="p-1.5 rounded-full bg-white/[0.05] text-slate-400 hover:text-white border border-white/[0.08] shrink-0"
                aria-label="Cerrar constructor de combinadas"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Accessible Tablist with bottom border shape indicator (WCAG 1.4.1) */}
            <div
              role="tablist"
              aria-label="Secciones del boleto de combinadas"
              onKeyDown={handleTabKeyDown}
              className="flex items-center gap-4 overflow-x-auto no-scrollbar"
            >
              <button
                ref={builderTabRef}
                id={builderTabId}
                type="button"
                role="tab"
                aria-selected={activeTab === 'builder'}
                tabIndex={activeTab === 'builder' ? 0 : -1}
                onClick={() => setActiveTab('builder')}
                className={`relative pb-2.5 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors ${
                  activeTab === 'builder'
                    ? 'text-white border-b-2 border-blue-400'
                    : 'text-slate-400 hover:text-slate-200 border-b-2 border-transparent'
                }`}
              >
                <Calculator className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Constructor</span>
                <span className="px-1.5 py-0.5 rounded-md bg-white/[0.08] text-[10px] font-bold tabular-nums text-slate-100">
                  {slipLegs.length}
                </span>
              </button>

              <button
                ref={historyTabRef}
                id={historyTabId}
                type="button"
                role="tab"
                aria-selected={activeTab === 'history'}
                tabIndex={activeTab === 'history' ? 0 : -1}
                onClick={() => setActiveTab('history')}
                className={`relative pb-2.5 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors ${
                  activeTab === 'history'
                    ? 'text-white border-b-2 border-blue-400'
                    : 'text-slate-400 hover:text-slate-200 border-b-2 border-transparent'
                }`}
              >
                <History className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Historial &amp; ROI</span>
                <span className="px-1.5 py-0.5 rounded-md bg-white/[0.08] text-[10px] font-bold tabular-nums text-slate-100">
                  {savedTickets.length}
                </span>
              </button>
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-auto sb-scroller p-4 sm:p-5 space-y-4">
            {statusNotice && (
              <div
                role="status"
                aria-live="polite"
                className={`rounded-lg border px-3 py-2 text-xs font-medium flex items-center justify-between gap-2 ${
                  statusNotice.tone === 'ok'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                    : statusNotice.tone === 'err'
                      ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                      : 'bg-blue-500/10 border-blue-500/30 text-blue-200'
                }`}
              >
                <span>{statusNotice.text}</span>
                <button
                  type="button"
                  onClick={() => setStatusNotice(null)}
                  className="text-slate-300 hover:text-white shrink-0"
                  aria-label="Ocultar aviso"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            {/* TAB 1: PARLAY BUILDER */}
            <div
              role="tabpanel"
              aria-labelledby={builderTabId}
              hidden={activeTab !== 'builder'}
            >
              {activeTab === 'builder' && (
                <div className="space-y-4">
                  {slipLegs.length === 0 ? (
                    <div className="rounded-xl bg-[#0e1117] border border-white/[0.08] p-8 text-center space-y-2.5">
                      <div className="w-11 h-11 rounded-xl bg-white/[0.05] border border-white/[0.1] mx-auto flex items-center justify-center">
                        <Layers className="w-5 h-5 text-slate-300" aria-hidden="true" />
                      </div>
                      <h2 className="text-sm font-bold text-white">Tu boleto está vacío</h2>
                      <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
                        Toca el botón <strong className="text-slate-200">+ Boleto</strong> en cualquier prop del panel lateral de Análisis, en el detalle de un partido o en la vista de análisis para armar tu combinada y simular el riesgo con Kelly.
                      </p>
                    </div>
                  ) : (
                    <>
                      {/* Selected Legs */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold uppercase tracking-wide text-slate-300">
                            Selecciones activas ({slipLegs.length})
                          </span>
                          <button
                            type="button"
                            onClick={onClearSlip}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-300 hover:text-rose-200"
                          >
                            <Trash2 className="w-3 h-3" aria-hidden="true" />
                            Vaciar boleto
                          </button>
                        </div>

                        <div className="space-y-2">
                          {slipLegs.map((leg, idx) => {
                            const effOdds = getLegMultiplier(leg);
                            const oddsInputId = `${uid}-leg-odds-${idx}`;
                            return (
                              <div
                                key={leg.key}
                                className="rounded-xl bg-[#12151c] border border-white/[0.09] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                              >
                                <div className="min-w-0 space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-white/[0.06] text-slate-300 border border-white/[0.08]">
                                      {leg.sport === 'football' ? 'Fútbol' : 'NBA'}
                                    </span>
                                    <span className="text-[11px] font-semibold text-slate-400">
                                      {leg.matchupLabel}
                                    </span>
                                    <span className="text-[11px] text-slate-500">·</span>
                                    <span className="text-[11px] text-slate-400 truncate">
                                      {leg.prop.marketLabel}
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-xs sm:text-sm font-bold text-white">
                                      {leg.prop.subjectName}
                                    </span>
                                    <span
                                      className={`text-[11px] font-bold px-2 py-0.5 rounded tabular-nums ${
                                        leg.prop.pick === 'OVER' || leg.prop.pick === 'DC'
                                          ? 'sb-neon-over'
                                          : leg.prop.pick === 'UNDER'
                                            ? 'sb-neon-under'
                                            : 'bg-white/[0.08] text-slate-100 border border-white/[0.14]'
                                      }`}
                                    >
                                      {leg.prop.pickLabel}
                                    </span>
                                    <span className="text-[11px] font-semibold text-slate-300 tabular-nums">
                                      Conf. {leg.prop.confidence}%
                                    </span>
                                  </div>
                                </div>

                                <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 pt-1 sm:pt-0 border-t sm:border-t-0 border-white/[0.06]">
                                  <div className="flex items-center gap-1.5">
                                    <label
                                      htmlFor={oddsInputId}
                                      className="text-[11px] text-slate-400 font-medium"
                                    >
                                      Cuota
                                    </label>
                                    <input
                                      id={oddsInputId}
                                      name={`odds_${idx}`}
                                      type="text"
                                      inputMode="decimal"
                                      value={
                                        leg.customMultiplier != null
                                          ? String(leg.customMultiplier)
                                          : effOdds.toFixed(2)
                                      }
                                      onChange={(e) => {
                                        const parsed = parseDecimalInput(e.target.value);
                                        if (parsed >= 1.01 && parsed <= 100) {
                                          onUpdateLegOdds(leg.key, parsed);
                                        }
                                      }}
                                      aria-label={`Cuota decimal para ${leg.prop.subjectName}`}
                                      className="w-16 text-right font-mono font-bold text-xs bg-[#0b0d11] border border-white/[0.14] rounded-lg px-2 py-1 text-white tabular-nums"
                                    />
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => onRemoveLeg(leg.key)}
                                    className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 border border-white/[0.08] transition-colors"
                                    aria-label={`Quitar ${leg.prop.subjectName} del boleto`}
                                  >
                                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Same-Game Correlation Notice */}
                      {metrics.sameGameGroups > 0 && (
                        <div className="rounded-lg bg-amber-500/[0.08] border border-amber-500/30 px-3 py-2.5 flex items-start gap-2 text-[11px] text-amber-200">
                          <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                          <span>
                            <strong>Combinada del mismo partido detectada:</strong> 2 o más selecciones pertenecen al mismo encuentro. Las casas de apuestas suelen ajustar la cuota por correlación; puedes editar la cuota manual en cada fila.
                          </span>
                        </div>
                      )}

                      {/* Live Parlay KPIs */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
                        <div className="rounded-xl bg-[#0e1117] border border-white/[0.08] p-3">
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                            Cuota Total
                          </div>
                          <div className="text-xl font-extrabold text-blue-300 mt-1">
                            {metrics.totalOdds.toFixed(2)}x
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            Implícita: {metrics.impliedProbPct.toFixed(1)}%
                          </div>
                        </div>

                        <div className="rounded-xl bg-[#0e1117] border border-white/[0.08] p-3">
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                            Prob. Conjunta
                          </div>
                          <div className="text-xl font-extrabold text-white mt-1">
                            {metrics.combinedProbPct.toFixed(1)}%
                          </div>
                          <span
                            className={`inline-block mt-1 text-[10px] font-bold px-1.5 py-0.5 rounded border ${riskBadgeClass}`}
                          >
                            {metrics.riskLabel}
                          </span>
                        </div>

                        <div className="rounded-xl bg-[#0e1117] border border-white/[0.08] p-3">
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                            Valor Esperado (EV)
                          </div>
                          <div
                            className={`text-xl font-extrabold mt-1 ${
                              metrics.expectedValuePct >= 0 ? 'text-emerald-300' : 'text-rose-300'
                            }`}
                          >
                            {metrics.expectedValuePct >= 0 ? '+' : ''}
                            {metrics.expectedValuePct.toFixed(1)}%
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {metrics.expectedValuePct >= 0 ? 'Ventaja matemática' : 'Margen negativo'}
                          </div>
                        </div>

                        <div className="rounded-xl bg-[#0e1117] border border-white/[0.08] p-3">
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                            Retorno Potencial
                          </div>
                          <div className="text-xl font-extrabold text-emerald-300 mt-1">
                            {formatMoney(metrics.potentialReturn, bankrollPrefs.currency)}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            Ganancia: +{formatMoney(metrics.potentialProfit, bankrollPrefs.currency)}
                          </div>
                        </div>
                      </div>

                      {/* Bankroll & Kelly Simulator Form */}
                      <form
                        onSubmit={handleSaveSubmit}
                        aria-labelledby={`${uid}-sim-legend`}
                        className="rounded-xl bg-[#0e1117] border border-white/[0.1] p-4 space-y-3.5"
                      >
                        <fieldset className="space-y-3">
                          <legend
                            id={`${uid}-sim-legend`}
                            className="text-xs font-bold uppercase tracking-wide text-slate-200 flex items-center gap-1.5"
                          >
                            <Sparkles className="w-3.5 h-3.5 text-blue-400" aria-hidden="true" />
                            Simulador de Bankroll y Criterio de Kelly
                          </legend>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            {/* Currency */}
                            <div className="space-y-1">
                              <span className="block text-[11px] font-semibold text-slate-300">
                                Moneda
                              </span>
                              <div className="grid grid-cols-2 rounded-lg bg-[#12151c] border border-white/[0.1] p-0.5">
                                {(['PEN', 'USD'] as const).map((cur) => (
                                  <button
                                    key={cur}
                                    type="button"
                                    aria-pressed={bankrollPrefs.currency === cur}
                                    onClick={() => handleCurrencyChange(cur)}
                                    className={`py-1.5 rounded-md text-xs font-bold transition-colors ${
                                      bankrollPrefs.currency === cur
                                        ? 'cv-tab-active'
                                        : 'text-slate-400 hover:text-white'
                                    }`}
                                  >
                                    {cur === 'PEN' ? 'S/ PEN' : '$ USD'}
                                  </button>
                                ))}
                              </div>
                            </div>

                            {/* Bankroll */}
                            <div className="space-y-1">
                              <label
                                htmlFor={`${uid}-bankroll`}
                                className="block text-[11px] font-semibold text-slate-300"
                              >
                                Tu Bankroll ({bankrollPrefs.currency === 'PEN' ? 'S/' : '$'})
                              </label>
                              <input
                                id={`${uid}-bankroll`}
                                name="bankroll"
                                type="text"
                                inputMode="decimal"
                                value={bankrollText}
                                onChange={(e) => {
                                  setBankrollText(e.target.value);
                                  const v = parseDecimalInput(e.target.value);
                                  if (v > 0) onUpdateBankrollPrefs({ ...bankrollPrefs, bankroll: v });
                                }}
                                onBlur={handleBankrollBlur}
                                className="w-full bg-[#12151c] border border-white/[0.12] rounded-lg px-3 py-1.5 text-sm font-bold text-white tabular-nums"
                              />
                            </div>

                            {/* Stake */}
                            <div className="space-y-1">
                              <label
                                htmlFor={`${uid}-stake`}
                                className="block text-[11px] font-semibold text-slate-300"
                              >
                                Stake del boleto ({bankrollPrefs.currency === 'PEN' ? 'S/' : '$'})
                              </label>
                              <input
                                id={`${uid}-stake`}
                                name="stake"
                                type="text"
                                inputMode="decimal"
                                value={stakeText}
                                onChange={(e) => {
                                  setStakeText(e.target.value);
                                  const v = parseDecimalInput(e.target.value);
                                  if (v > 0) onUpdateBankrollPrefs({ ...bankrollPrefs, stake: v });
                                }}
                                onBlur={handleStakeBlur}
                                className="w-full bg-[#12151c] border border-white/[0.12] rounded-lg px-3 py-1.5 text-sm font-bold text-white tabular-nums"
                              />
                            </div>
                          </div>

                          {/* Kelly Recommendation Bar + Quick Stake Chips */}
                          <div className="rounded-lg bg-[#12151c] border border-white/[0.08] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                            <div className="space-y-0.5">
                              <div className="font-semibold text-slate-200 inline-flex items-center gap-1.5">
                                {metrics.recommendedStake > 0 ? (
                                  <TrendingUp className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
                                ) : (
                                  <ShieldAlert className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                                )}
                                {metrics.recommendedStake > 0 ? (
                                  <span>
                                    Kelly ¼ sugerido:{' '}
                                    <strong className="text-emerald-300 tabular-nums">
                                      {formatMoney(metrics.recommendedStake, bankrollPrefs.currency)}
                                    </strong>{' '}
                                    <span className="text-slate-400">
                                      ({metrics.kellyQuarterPct.toFixed(2)}% del bankroll)
                                    </span>
                                  </span>
                                ) : (
                                  <span className="text-amber-200">
                                    Kelly sugiere 0% (EV negativo en la cuota actual · usa stake recreativo mínimo)
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              {[1, 2, 5].map((pct) => (
                                <button
                                  key={pct}
                                  type="button"
                                  onClick={() => applyQuickStake((bankrollPrefs.bankroll * pct) / 100)}
                                  className="px-2 py-1 rounded-md bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-[11px] font-semibold text-slate-200 tabular-nums"
                                >
                                  {pct}%
                                </button>
                              ))}
                              {metrics.recommendedStake > 0 && (
                                <button
                                  type="button"
                                  onClick={() => applyQuickStake(metrics.recommendedStake)}
                                  className="px-2 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-[11px] font-bold text-emerald-300"
                                >
                                  Usar Kelly ¼
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Optional Ticket Title */}
                          <div className="space-y-1">
                            <label
                              htmlFor={`${uid}-title`}
                              className="block text-[11px] font-semibold text-slate-300"
                            >
                              Nombre o nota del boleto (opcional)
                            </label>
                            <input
                              id={`${uid}-title`}
                              name="title"
                              type="text"
                              maxLength={80}
                              value={ticketTitle}
                              onChange={(e) => setTicketTitle(e.target.value)}
                              placeholder="Ej. Combinada Segura NBA + Premier"
                              className="w-full bg-[#12151c] border border-white/[0.12] rounded-lg px-3 py-2 text-xs text-white placeholder:text-slate-500"
                            />
                          </div>
                        </fieldset>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="submit"
                            className="flex-1 min-w-[180px] py-2.5 px-4 rounded-lg cv-btn-primary text-xs sm:text-sm inline-flex items-center justify-center gap-2"
                          >
                            <BookmarkCheck className="w-4 h-4" aria-hidden="true" />
                            Guardar en Historial y Trackear
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              downloadParlayTicketCard({
                                title:
                                  ticketTitle.trim() ||
                                  `Combinada ${slipLegs.length} selecciones`,
                                legs: slipLegs,
                                currency: bankrollPrefs.currency,
                                stake: bankrollPrefs.stake,
                                totalOdds: metrics.totalOdds,
                                combinedProbPct: metrics.combinedProbPct,
                                potentialReturn: metrics.potentialReturn,
                                status: 'pending',
                              })
                            }
                            className="py-2.5 px-3.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.12] text-xs font-semibold text-slate-100 inline-flex items-center gap-1.5"
                          >
                            <Download className="w-3.5 h-3.5" aria-hidden="true" />
                            Descargar PNG
                          </button>
                        </div>
                      </form>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* TAB 2: HISTORY & ROI TRACKER */}
            <div
              role="tabpanel"
              aria-labelledby={historyTabId}
              hidden={activeTab !== 'history'}
            >
              {activeTab === 'history' && (
                <div className="space-y-4">
                  {/* ROI Dashboard Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {(['ALL', 'PEN', 'USD'] as const).map((cur) => (
                        <button
                          key={cur}
                          type="button"
                          aria-pressed={currencyFilter === cur}
                          onClick={() => setCurrencyFilter(cur)}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                            currencyFilter === cur
                              ? 'cv-tab-active border-transparent'
                              : 'bg-[#12151c] text-slate-300 border-white/[0.08] hover:text-white'
                          }`}
                        >
                          {cur === 'ALL' ? 'Todas' : cur === 'PEN' ? 'S/ PEN' : '$ USD'}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      disabled={refreshingHistory || savedTickets.length === 0}
                      onClick={() => void handleRefreshClick()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.12] text-xs font-semibold text-slate-100 disabled:opacity-50"
                    >
                      {refreshingHistory ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      Evaluar resultados
                    </button>
                  </div>

                  {/* 4 ROI KPI Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
                    <div className="rounded-xl bg-[#0e1117] border border-white/[0.08] p-3">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Efectividad Boletos
                      </div>
                      <div className="text-xl font-extrabold text-white mt-1">
                        {roiSummary.winRatePct != null ? `${roiSummary.winRatePct}%` : '—'}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {roiSummary.wonTickets}G · {roiSummary.lostTickets}P · {roiSummary.pendingTickets} pend.
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#0e1117] border border-white/[0.08] p-3">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        ROI Real
                      </div>
                      <div
                        className={`text-xl font-extrabold mt-1 ${
                          roiSummary.roiPct == null
                            ? 'text-slate-300'
                            : roiSummary.roiPct >= 0
                              ? 'text-emerald-300'
                              : 'text-rose-300'
                        }`}
                      >
                        {roiSummary.roiPct != null
                          ? `${roiSummary.roiPct >= 0 ? '+' : ''}${roiSummary.roiPct}%`
                          : '—'}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Invertido: {formatMoney(roiSummary.totalStaked, displayCurrency)}
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#0e1117] border border-white/[0.08] p-3">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Balance Neto
                      </div>
                      <div
                        className={`text-xl font-extrabold mt-1 ${
                          roiSummary.netProfit > 0
                            ? 'text-emerald-300'
                            : roiSummary.netProfit < 0
                              ? 'text-rose-300'
                              : 'text-slate-200'
                        }`}
                      >
                        {roiSummary.netProfit > 0 ? '+' : ''}
                        {formatMoney(roiSummary.netProfit, displayCurrency)}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Retornado: {formatMoney(roiSummary.totalReturned, displayCurrency)}
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#0e1117] border border-white/[0.08] p-3">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Aciertos por Pick
                      </div>
                      <div className="text-xl font-extrabold text-blue-300 mt-1">
                        {roiSummary.legAccuracyPct != null ? `${roiSummary.legAccuracyPct}%` : '—'}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {roiSummary.legWon} de {roiSummary.legEvaluated} evaluados
                      </div>
                    </div>
                  </div>

                  {/* Status Filter Pills */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { key: 'all', label: `Todos (${savedTickets.length})` },
                        { key: 'pending', label: `Pendientes (${roiSummary.pendingTickets})` },
                        { key: 'won', label: `Ganados (${roiSummary.wonTickets})` },
                        { key: 'lost', label: `No salieron (${roiSummary.lostTickets})` },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.key}
                        type="button"
                        aria-pressed={historyFilter === f.key}
                        onClick={() => setHistoryFilter(f.key)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors tabular-nums ${
                          historyFilter === f.key
                            ? 'cv-tab-active border-transparent'
                            : 'bg-[#12151c] text-slate-300 border-white/[0.08] hover:text-white'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  {/* Saved Tickets List */}
                  {filteredTickets.length === 0 ? (
                    <div className="rounded-xl bg-[#0e1117] border border-white/[0.08] p-8 text-center text-xs text-slate-400">
                      {savedTickets.length === 0
                        ? 'Aún no has guardado ningún boleto. Arma una combinada en el Constructor y guárdala para trackear tus aciertos y ROI automáticamente.'
                        : 'No hay boletos con el filtro seleccionado.'}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {filteredTickets.map((ticket) => {
                        const badge = ticketStatusBadge(ticket.status);
                        const net =
                          ticket.status === 'won' || ticket.status === 'push'
                            ? ticket.settledReturn - ticket.stake
                            : ticket.status === 'lost'
                              ? -ticket.stake
                              : null;

                        return (
                          <article
                            key={ticket.id}
                            className="rounded-xl bg-[#12151c] border border-white/[0.09] p-3.5 space-y-3"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <h3 className="text-sm font-bold text-white truncate">
                                    {ticket.title}
                                  </h3>
                                  <span
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded border uppercase ${badge.cls}`}
                                  >
                                    {badge.text}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                                  {new Date(ticket.createdAt).toLocaleString('es-PE', {
                                    day: '2-digit',
                                    month: 'short',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}{' '}
                                  · {ticket.legs.length}{' '}
                                  {ticket.legs.length === 1 ? 'selección' : 'selecciones'} · Cuota{' '}
                                  <strong className="text-slate-200">
                                    {ticket.totalOdds.toFixed(2)}x
                                  </strong>{' '}
                                  · Prob. {ticket.combinedProbPct.toFixed(1)}%
                                </div>
                              </div>

                              <div className="text-right tabular-nums shrink-0">
                                <div className="text-xs font-semibold text-slate-300">
                                  Stake: {formatMoney(ticket.stake, ticket.currency)}
                                </div>
                                {net != null ? (
                                  <div
                                    className={`text-xs font-extrabold ${
                                      net > 0
                                        ? 'text-emerald-300'
                                        : net < 0
                                          ? 'text-rose-300'
                                          : 'text-slate-200'
                                    }`}
                                  >
                                    {net > 0 ? '+' : ''}
                                    {formatMoney(net, ticket.currency)}
                                  </div>
                                ) : (
                                  <div className="text-xs font-bold text-emerald-300">
                                    Potencial: {formatMoney(ticket.potentialReturn, ticket.currency)}
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Legs inside ticket */}
                            <div className="space-y-1.5">
                              {ticket.legs.map((leg) => {
                                const lb = legStatusBadge(leg);
                                return (
                                  <div
                                    key={leg.key}
                                    className="rounded-lg bg-[#0b0d11] border border-white/[0.06] px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                                  >
                                    <div className="min-w-0 flex items-center gap-2">
                                      {leg.status === 'won' ? (
                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                                      ) : leg.status === 'lost' ? (
                                        <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" aria-hidden="true" />
                                      ) : (
                                        <span className="w-2 h-2 rounded-full bg-slate-500 shrink-0" aria-hidden="true" />
                                      )}
                                      <div className="min-w-0">
                                        <div className="font-semibold text-slate-100 truncate">
                                          {leg.prop.subjectName}{' '}
                                          <span className="text-blue-300 font-bold">
                                            · {leg.prop.pickLabel}
                                          </span>
                                        </div>
                                        <div className="text-[11px] text-slate-400 truncate">
                                          {leg.matchupLabel} · {leg.prop.marketLabel}
                                        </div>
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                                      <span className="text-[11px] font-semibold text-slate-300">
                                        {getLegMultiplier(leg).toFixed(2)}x
                                      </span>
                                      <span
                                        className={`text-[10px] font-bold px-2 py-0.5 rounded border ${lb.cls}`}
                                      >
                                        {lb.text}
                                      </span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>

                            {/* Ticket Actions */}
                            <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-white/[0.06]">
                              <button
                                type="button"
                                onClick={() => {
                                  onCloneTicketToSlip(ticket);
                                  setActiveTab('builder');
                                  setStatusNotice({
                                    text: 'Selecciones cargadas en el Constructor para editar o reutilizar.',
                                    tone: 'info',
                                  });
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-[11px] font-semibold text-slate-200"
                              >
                                <Copy className="w-3 h-3" aria-hidden="true" />
                                Clonar
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  downloadParlayTicketCard({
                                    title: ticket.title,
                                    legs: ticket.legs,
                                    currency: ticket.currency,
                                    stake: ticket.stake,
                                    totalOdds: ticket.totalOdds,
                                    combinedProbPct: ticket.combinedProbPct,
                                    potentialReturn: ticket.potentialReturn,
                                    status: ticket.status,
                                    settledReturn: ticket.settledReturn,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-[11px] font-semibold text-slate-200"
                              >
                                <Download className="w-3 h-3" aria-hidden="true" />
                                PNG
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteTicket(ticket.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-[11px] font-semibold text-rose-300"
                              >
                                <Trash2 className="w-3 h-3" aria-hidden="true" />
                                Eliminar
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </ModalDialog>
  );
}
