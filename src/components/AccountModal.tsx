import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Crown,
  Loader2,
  LogOut,
  Plus,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  User,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import {
  adminGrantSubscription,
  adminListSubscriptions,
  adminListYapeRequests,
  adminManageSubscription,
  adminReviewYapeRequest,
  deleteMyAccount,
  signOutAccount,
  type AdminSubscriptionRow,
  type AdminYapeRequestRow,
  type UserProfile,
} from '../services/authService';
import {
  adminSetSubscriptionsEnabled,
  getRemainingProDays,
  PRO_MONTHLY_PRICE_PEN,
  PRO_MONTHLY_PRICE_USD,
  type ProSubscriptionState,
} from '../services/subscriptionService';
import { isNativeAndroid } from '../utils/platform';
import { ModalDialog } from './ModalDialog';

interface AccountModalProps {
  profile: UserProfile;
  subscription: ProSubscriptionState | null;
  billingEnabled: boolean;
  onBillingSettingsChanged: (enabled: boolean) => void;
  onClose: () => void;
  onOpenProModal: () => void;
  onSignedOut: () => void;
}

function formatAdminError(err: unknown, fallback: string): string {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (
    msg.includes('Could not find the function') ||
    msg.includes('PGRST202') ||
    msg.includes('does not exist')
  ) {
    return 'Falta ejecutar la migración 20261202_billing_toggle_and_admin_subscriptions.sql en Supabase SQL Editor.';
  }
  return msg || fallback;
}

export function AccountModal({
  profile,
  subscription,
  billingEnabled,
  onBillingSettingsChanged,
  onClose,
  onOpenProModal,
  onSignedOut,
}: AccountModalProps) {
  const androidNative = isNativeAndroid();
  const [signingOut, setSigningOut] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Admin state
  const [adminTab, setAdminTab] = useState<'subscriptions' | 'yape'>('subscriptions');
  const [yapeReqs, setYapeReqs] = useState<AdminYapeRequestRow[]>([]);
  const [subscriptions, setSubscriptions] = useState<AdminSubscriptionRow[]>([]);
  const [loadingAdmin, setLoadingAdmin] = useState(false);
  const [togglingBilling, setTogglingBilling] = useState(false);
  const [reviewingId, setReviewingId] = useState<number | null>(null);
  const [managingSubId, setManagingSubId] = useState<number | null>(null);
  const [grantEmail, setGrantEmail] = useState('');
  const [grantDays, setGrantDays] = useState<number>(30);
  const [granting, setGranting] = useState(false);
  const [subSearch, setSubSearch] = useState('');
  const [adminMsg, setAdminMsg] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);

  const remainingDays = getRemainingProDays(subscription);
  const initials = (profile.fullName || profile.email || 'CV')
    .trim()
    .slice(0, 2)
    .toUpperCase();

  const loadAdminData = async () => {
    if (!profile.isAdmin) return;
    setLoadingAdmin(true);
    try {
      const [reqResult, subResult] = await Promise.allSettled([
        adminListYapeRequests(),
        adminListSubscriptions(150),
      ]);
      if (reqResult.status === 'fulfilled') {
        setYapeReqs(reqResult.value);
      }
      if (subResult.status === 'fulfilled') {
        setSubscriptions(subResult.value);
      } else {
        setAdminMsg({
          text: formatAdminError(subResult.reason, 'No se pudo cargar la lista de suscripciones.'),
          tone: 'err',
        });
      }
    } finally {
      setLoadingAdmin(false);
    }
  };

  useEffect(() => {
    if (profile.isAdmin) {
      void loadAdminData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.isAdmin]);

  const handleToggleGlobalBilling = async () => {
    setTogglingBilling(true);
    setAdminMsg(null);
    const nextEnabled = !billingEnabled;
    try {
      const res = await adminSetSubscriptionsEnabled(nextEnabled);
      onBillingSettingsChanged(res.subscriptionsEnabled);
      setAdminMsg({
        text: res.subscriptionsEnabled
          ? 'Membresía ACTIVADA: el Plan Pro y los cobros ahora están habilitados.'
          : 'Membresía DESACTIVADA: toda la web y app ahora son 100% gratis para todos.',
        tone: 'ok',
      });
    } catch (err) {
      setAdminMsg({
        text: formatAdminError(err, 'No se pudo cambiar el estado de cobro.'),
        tone: 'err',
      });
    } finally {
      setTogglingBilling(false);
    }
  };

  const handleGrantSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = grantEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setAdminMsg({ text: 'Ingresa un correo electrónico válido.', tone: 'err' });
      return;
    }
    setGranting(true);
    setAdminMsg(null);
    try {
      const row = await adminGrantSubscription(cleanEmail, grantDays);
      setGrantEmail('');
      setAdminMsg({
        text: `PRO activado para ${row.email} (${grantDays} días · Código: ${row.access_code}).`,
        tone: 'ok',
      });
      await loadAdminData();
    } catch (err) {
      setAdminMsg({
        text: formatAdminError(err, 'No se pudo activar la suscripción.'),
        tone: 'err',
      });
    } finally {
      setGranting(false);
    }
  };

  const handleManageSubscription = async (
    subId: number,
    action: 'activate' | 'deactivate' | 'extend',
    email: string,
  ) => {
    setManagingSubId(subId);
    setAdminMsg(null);
    try {
      await adminManageSubscription(subId, action, 30);
      setAdminMsg({
        text:
          action === 'deactivate'
            ? `Suscripción de ${email} desactivada.`
            : action === 'extend'
              ? `Suscripción de ${email} extendida +30 días.`
              : `Suscripción de ${email} activada por 30 días.`,
        tone: 'ok',
      });
      await loadAdminData();
    } catch (err) {
      setAdminMsg({
        text: formatAdminError(err, 'No se pudo actualizar la suscripción.'),
        tone: 'err',
      });
    } finally {
      setManagingSubId(null);
    }
  };

  const handleReview = async (requestId: number, decision: 'approved' | 'rejected') => {
    setReviewingId(requestId);
    setAdminMsg(null);
    try {
      const res = await adminReviewYapeRequest(requestId, decision);
      setAdminMsg({
        text:
          decision === 'approved'
            ? `Pago #${requestId} aprobado · Código generado: ${res.access_code}`
            : `Solicitud #${requestId} rechazada.`,
        tone: 'ok',
      });
      await loadAdminData();
    } catch (err) {
      setAdminMsg({
        text: formatAdminError(err, 'No se pudo actualizar la solicitud.'),
        tone: 'err',
      });
    } finally {
      setReviewingId(null);
    }
  };

  const filteredSubscriptions = useMemo(() => {
    const q = subSearch.trim().toLowerCase();
    if (!q) return subscriptions;
    return subscriptions.filter(
      (s) =>
        s.email.toLowerCase().includes(q) ||
        s.access_code.toLowerCase().includes(q) ||
        s.provider.toLowerCase().includes(q),
    );
  }, [subscriptions, subSearch]);

  const pendingYapeCount = useMemo(
    () => yapeReqs.filter((r) => r.status === 'pending').length,
    [yapeReqs],
  );

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOutAccount();
      onSignedOut();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <ModalDialog
      onClose={onClose}
      ariaLabelledBy="account-modal-title"
      maxWidthCss={profile.isAdmin ? '40rem' : '32rem'}
      borderClass="border border-white/[0.12]"
    >
      {(requestClose) => (
        <div className="flex flex-col flex-1 min-h-0">
        {/* Header */}
        <div className="p-5 border-b border-white/[0.08] bg-[#12151c] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {profile.avatarUrl ? (
              <img
                src={profile.avatarUrl}
                alt={profile.fullName || profile.email}
                className="w-12 h-12 rounded-xl object-cover border border-white/[0.14] shrink-0"
              />
            ) : (
              <div className="w-12 h-12 rounded-xl bg-white/[0.06] border border-white/[0.14] text-slate-200 font-bold text-base flex items-center justify-center shrink-0">
                {initials}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 id="account-modal-title" className="text-base font-bold text-white truncate">
                  {profile.fullName || 'Usuario CourtVision'}
                </h2>
                {profile.isAdmin && (
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white/[0.08] text-slate-200 border border-white/[0.14] uppercase">
                    Admin
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-400 truncate">{profile.email}</div>
            </div>
          </div>

          <button
            type="button"
            onClick={requestClose}
            className="p-1.5 rounded-full bg-white/[0.05] text-slate-400 hover:text-white border border-white/[0.08]"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-auto sb-scroller p-5 space-y-4">
          {/* Plan Status Card */}
          {!billingEnabled ? (
            <div className="rounded-xl bg-emerald-500/[0.08] border border-emerald-500/30 p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300 uppercase tracking-wide">
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  Acceso total gratuito
                </span>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-200 border border-emerald-500/30">
                  Sin cobros
                </span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Todas las funciones, métricas avanzadas y análisis de props (incluidos 68%+) están desbloqueados gratis para tu cuenta.
              </p>
              {subscription && (
                <div className="text-[11px] text-slate-400 pt-1.5 border-t border-white/[0.08]">
                  Pase guardado: <span className="font-mono text-slate-200">{subscription.accessCode}</span> · Vence{' '}
                  {new Date(subscription.expiresAt).toLocaleDateString('es-PE')}
                </div>
              )}
            </div>
          ) : subscription ? (
            <div className="rounded-xl bg-emerald-500/[0.08] border border-emerald-500/30 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300 uppercase tracking-wide">
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  Plan Pro activo
                </span>
                <span className="text-xs font-semibold text-slate-200 tabular-nums">
                  {remainingDays} días restantes
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-white/[0.08]">
                <div>
                  <div className="text-[11px] text-slate-400">Código vinculado</div>
                  <div className="font-mono font-bold text-white">{subscription.accessCode}</div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Vencimiento</div>
                  <div className="font-semibold text-slate-200">
                    {new Date(subscription.expiresAt).toLocaleDateString('es-PE')}
                  </div>
                </div>
              </div>
              <div className="text-[11px] text-slate-400">
                Sincronizado con tu cuenta · Método:{' '}
                <span className="uppercase text-slate-200">{subscription.provider}</span>
              </div>
            </div>
          ) : (
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                    <User className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                    Plan actual: Gratuito
                  </div>
                  <p className="text-xs text-slate-400 mt-1">
                    Incluye marcadores, box scores, gráficas y análisis estándar. Con el Plan Pro accedes a todos los análisis avanzados (68%+).
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenProModal();
                }}
                className="w-full py-2.5 px-4 rounded-lg cv-btn-primary text-xs sm:text-sm inline-flex items-center justify-center gap-2"
              >
                <Crown className="w-4 h-4" aria-hidden="true" />
                {androidNative
                  ? 'Sincronizar o vincular Plan Pro'
                  : `Suscribirse al Plan Pro ($${PRO_MONTHLY_PRICE_USD.toFixed(0)} USD / S/ ${PRO_MONTHLY_PRICE_PEN.toFixed(0)})`}
              </button>
            </div>
          )}

          {/* Admin Panel: Global Billing Toggle + Subscriptions Manager + Yape/Plin Requests */}
          {profile.isAdmin && (
            <div className="rounded-xl bg-[#0e1117] border border-white/[0.12] p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-200 uppercase tracking-wide">
                  <Sparkles className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  Panel Admin · Membresías y Cobros
                </div>
                <button
                  type="button"
                  onClick={loadAdminData}
                  disabled={loadingAdmin}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-300 hover:text-white px-2 py-1 rounded-lg bg-white/[0.04] border border-white/[0.1]"
                >
                  <RefreshCw className={`w-3 h-3 ${loadingAdmin ? 'animate-spin' : ''}`} aria-hidden="true" />
                  Actualizar
                </button>
              </div>

              {/* Global Switch: Cobrar vs Gratis */}
              <div
                className={`rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${
                  billingEnabled
                    ? 'bg-amber-500/[0.07] border-amber-500/30'
                    : 'bg-emerald-500/[0.07] border-emerald-500/30'
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-white">Estado de la membresía</span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wide ${
                        billingEnabled
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                          : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                      }`}
                    >
                      {billingEnabled ? 'Cobro activado (Plan Pro)' : 'Desactivada (100% Gratis)'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    {billingEnabled
                      ? 'Los análisis 68%+ requieren suscripción Pro activa y se muestran los botones de pago.'
                      : 'Nadie paga: todos los usuarios ven el 100% de los props y funciones sin candados ni botones de cobro.'}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={togglingBilling}
                  onClick={handleToggleGlobalBilling}
                  className={`shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors disabled:opacity-50 whitespace-nowrap ${
                    billingEnabled
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                      : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                  }`}
                >
                  {togglingBilling ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Power className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {billingEnabled ? 'Desactivar cobro (Gratis)' : 'Activar cobro (Plan Pro)'}
                </button>
              </div>

              {adminMsg && (
                <div
                  role="status"
                  aria-live="polite"
                  className={`rounded-lg border px-3 py-2 text-[11px] font-semibold ${
                    adminMsg.tone === 'err'
                      ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                      : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                  }`}
                >
                  {adminMsg.text}
                </div>
              )}

              {/* Admin Sub-tabs */}
              <div className="flex items-center gap-1.5 border-b border-white/[0.08] pb-2">
                <button
                  type="button"
                  onClick={() => setAdminTab('subscriptions')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    adminTab === 'subscriptions'
                      ? 'cv-tab-active'
                      : 'bg-white/[0.04] text-slate-300 hover:text-white'
                  }`}
                >
                  Suscripciones ({subscriptions.length})
                </button>
                <button
                  type="button"
                  onClick={() => setAdminTab('yape')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 ${
                    adminTab === 'yape'
                      ? 'cv-tab-active'
                      : 'bg-white/[0.04] text-slate-300 hover:text-white'
                  }`}
                >
                  <span>Yape / Plin</span>
                  {pendingYapeCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-amber-400 text-slate-950 text-[10px] font-extrabold tabular-nums">
                      {pendingYapeCount}
                    </span>
                  )}
                </button>
              </div>

              {adminTab === 'subscriptions' ? (
                <div className="space-y-3">
                  {/* Quick Manual Grant Form */}
                  <form
                    onSubmit={handleGrantSubscription}
                    className="rounded-lg bg-[#12151c] border border-white/[0.08] p-3 space-y-2"
                  >
                    <div className="text-[11px] font-bold text-slate-200 inline-flex items-center gap-1.5">
                      <UserPlus className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                      Activar o regalar membresía manual
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="email"
                        value={grantEmail}
                        onChange={(e) => setGrantEmail(e.target.value)}
                        placeholder="correo@usuario.com"
                        aria-label="Correo del usuario a activar"
                        className="flex-1 bg-[#0b0d11] border border-white/[0.12] rounded-lg px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500"
                      />
                      <select
                        value={grantDays}
                        onChange={(e) => setGrantDays(Number(e.target.value))}
                        aria-label="Duración en días"
                        className="bg-[#0b0d11] border border-white/[0.12] rounded-lg px-2.5 py-1.5 text-xs text-slate-200"
                      >
                        <option value={7}>7 días</option>
                        <option value={15}>15 días</option>
                        <option value={30}>30 días</option>
                        <option value={90}>90 días</option>
                        <option value={365}>365 días</option>
                      </select>
                      <button
                        type="submit"
                        disabled={granting}
                        className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs inline-flex items-center justify-center gap-1 disabled:opacity-50 whitespace-nowrap"
                      >
                        {granting ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        Activar PRO
                      </button>
                    </div>
                  </form>

                  {/* Search Subscriptions */}
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" aria-hidden="true" />
                    <input
                      type="search"
                      value={subSearch}
                      onChange={(e) => setSubSearch(e.target.value)}
                      placeholder="Buscar por correo o código CVPRO..."
                      aria-label="Buscar suscripciones"
                      className="w-full bg-[#12151c] border border-white/[0.1] rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500"
                    />
                  </div>

                  {loadingAdmin && subscriptions.length === 0 ? (
                    <div className="py-4 text-center text-xs text-slate-400">Cargando suscripciones...</div>
                  ) : filteredSubscriptions.length === 0 ? (
                    <div className="py-4 text-center text-xs text-slate-400">
                      No hay suscripciones que coincidan con la búsqueda.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-auto pr-1">
                      {filteredSubscriptions.map((sub) => {
                        const expiresMs = new Date(sub.expires_at).getTime();
                        const isExpired = expiresMs <= Date.now();
                        const isActiveNow = sub.status === 'active' && !isExpired;
                        const daysLeft = Math.max(0, Math.ceil((expiresMs - Date.now()) / (24 * 60 * 60 * 1000)));
                        const busy = managingSubId === sub.id;

                        return (
                          <div
                            key={sub.id}
                            className="rounded-lg bg-[#12151c] border border-white/[0.08] p-2.5 space-y-2 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-white truncate">{sub.email}</span>
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase shrink-0 ${
                                  isActiveNow
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : sub.status === 'cancelled'
                                      ? 'bg-rose-500/15 text-rose-300'
                                      : 'bg-white/[0.08] text-slate-300'
                                }`}
                              >
                                {isActiveNow
                                  ? `Activa (${daysLeft}d)`
                                  : sub.status === 'cancelled'
                                    ? 'Desactivada'
                                    : 'Vencida'}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 tabular-nums">
                              <span>
                                <strong className="text-slate-200 font-mono">{sub.access_code}</strong> ·{' '}
                                <span className="uppercase">{sub.provider}</span>
                                {sub.test_mode ? ' · TEST' : ''}
                              </span>
                              <span>
                                Vence: {new Date(sub.expires_at).toLocaleDateString('es-PE')}
                              </span>
                            </div>

                            <div className="flex items-center gap-2 pt-0.5">
                              {isActiveNow ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleManageSubscription(sub.id, 'extend', sub.email)}
                                    className="py-1 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-slate-200 font-semibold text-[11px] disabled:opacity-50"
                                  >
                                    +30 días
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleManageSubscription(sub.id, 'deactivate', sub.email)}
                                    className="py-1 px-2.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 font-semibold text-[11px] inline-flex items-center gap-1 disabled:opacity-50"
                                  >
                                    {busy ? <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" /> : <XCircle className="w-3 h-3" aria-hidden="true" />}
                                    Desactivar
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleManageSubscription(sub.id, 'activate', sub.email)}
                                  className="py-1 px-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-[11px] inline-flex items-center gap-1 disabled:opacity-50"
                                >
                                  {busy ? <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="w-3 h-3" aria-hidden="true" />}
                                  Activar (30 días)
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : loadingAdmin && yapeReqs.length === 0 ? (
                <div className="py-4 text-center text-xs text-slate-400">Cargando solicitudes...</div>
              ) : yapeReqs.length === 0 ? (
                <div className="py-4 text-center text-xs text-slate-400">
                  No hay solicitudes de Yape/Plin registradas aún.
                </div>
              ) : (
                <div className="space-y-2 max-h-60 overflow-auto pr-1">
                  {yapeReqs.map((req) => (
                    <div
                      key={req.request_id}
                      className="rounded-lg bg-[#12151c] border border-white/[0.08] p-2.5 space-y-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-white truncate">{req.email}</span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase ${
                            req.status === 'approved'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : req.status === 'rejected'
                                ? 'bg-rose-500/15 text-rose-300'
                                : 'bg-white/[0.08] text-slate-300'
                          }`}
                        >
                          {req.status}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 tabular-nums">
                        <span>
                          Op: <strong className="text-slate-100 font-mono">{req.operation_code}</strong> · S/{' '}
                          {Number(req.amount_pen).toFixed(2)}
                          {req.sender_name ? ` · ${req.sender_name}` : ''}
                        </span>
                        {req.access_code && (
                          <span className="text-emerald-300 font-mono font-bold">{req.access_code}</span>
                        )}
                      </div>

                      {req.status === 'pending' && (
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            disabled={reviewingId === req.request_id}
                            onClick={() => handleReview(req.request_id, 'approved')}
                            className="flex-1 py-1.5 px-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-[11px] inline-flex items-center justify-center gap-1 disabled:opacity-50"
                          >
                            {reviewingId === req.request_id ? (
                              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                            ) : (
                              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                            )}
                            Aprobar y activar Pro
                          </button>
                          <button
                            type="button"
                            disabled={reviewingId === req.request_id}
                            onClick={() => handleReview(req.request_id, 'rejected')}
                            className="py-1.5 px-2.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 font-bold text-[11px] inline-flex items-center justify-center gap-1 disabled:opacity-50"
                          >
                            <XCircle className="w-3 h-3" aria-hidden="true" />
                            Rechazar
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Sign Out */}
          <button
            type="button"
            disabled={signingOut || deletingAccount}
            onClick={handleSignOut}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.1] text-xs font-semibold text-slate-200 transition-colors disabled:opacity-50"
          >
            {signingOut ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <LogOut className="w-4 h-4 text-slate-400" aria-hidden="true" />
            )}
            Cerrar sesión
          </button>

          {/* Account Deletion (Google Play Policy) */}
          <div className="pt-2 border-t border-white/[0.06] space-y-2">
            {!confirmDeleteOpen ? (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <div className="flex items-center gap-3">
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
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDeleteOpen(true);
                    setDeleteConfirmText('');
                    setDeleteError(null);
                  }}
                  className="inline-flex items-center gap-1 text-rose-300/90 hover:text-rose-200 font-semibold"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Eliminar mi cuenta
                </button>
              </div>
            ) : (
              <div className="rounded-xl bg-rose-500/[0.07] border border-rose-500/25 p-3 space-y-2.5">
                <div className="text-xs font-bold text-rose-200">
                  Eliminar cuenta y todos tus datos
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  Esta acción es permanente: se borrará tu perfil y acceso vinculado. Escribe{' '}
                  <strong className="text-white font-mono">ELIMINAR</strong> para confirmar.
                </p>
                <input
                  type="text"
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="ELIMINAR"
                  aria-label="Escribe ELIMINAR para confirmar"
                  className="w-full bg-[#0b0d11] border border-rose-500/30 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono placeholder:font-sans placeholder:text-slate-500"
                />
                {deleteError && (
                  <div className="text-[11px] text-rose-300 font-medium">{deleteError}</div>
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={deletingAccount || deleteConfirmText.trim().toUpperCase() !== 'ELIMINAR'}
                    onClick={async () => {
                      setDeletingAccount(true);
                      setDeleteError(null);
                      try {
                        await deleteMyAccount();
                        onSignedOut();
                      } catch (err) {
                        setDeleteError(
                          err instanceof Error ? err.message : 'No se pudo eliminar tu cuenta.',
                        );
                      } finally {
                        setDeletingAccount(false);
                      }
                    }}
                    className="flex-1 py-1.5 px-3 rounded-lg bg-rose-500/80 hover:bg-rose-500 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-45"
                  >
                    {deletingAccount ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    {deletingAccount ? 'Eliminando...' : 'Confirmar eliminación'}
                  </button>
                  <button
                    type="button"
                    disabled={deletingAccount}
                    onClick={() => setConfirmDeleteOpen(false)}
                    className="py-1.5 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 font-semibold text-xs"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
        </div>
      )}
    </ModalDialog>
  );
}
