import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calculator,
  Clock,
  CloudOff,
  Download,
  FileText,
  Home,
  Loader2,
  RefreshCw,
  UserCircle,
  Users,
  WifiOff,
} from 'lucide-react';
import {
  api,
  clearAuth,
  clearLicenseVerification,
  getDeviceId,
  getStoredToken,
  getStoredUser,
  isWithinOfflineLicenseGrace,
  markLicenseVerified,
  setSecurityHandlers,
} from './lib/api';
import { t } from './lib/i18n';
import {
  acknowledgeOfflineReminder,
  evaluateOfflineLease,
  formatRemainingOfflineTime,
  getPinStatus,
  hasBiometricEnabled,
  shouldShowOfflineReminder,
  type OfflineGraceEvaluation,
  type OfflineReminderStage,
} from './lib/offlineSecurity';
import { subscribeOutbox } from './lib/offlineSync';
import { useLocationSync, type AppTab, type AuthMode } from './lib/router';
import type { DocumentDraftPrefill, LicenseStatusData, UiLang, User } from './types';
import { AppLockScreen } from './components/AppLockScreen';
import { AuthView } from './components/AuthView';
import { LicenseGateView } from './components/LicenseGateView';
import { DashboardTab } from './components/DashboardTab';
import { DocumentsTab } from './components/DocumentsTab';
import { CalculatorTab } from './components/CalculatorTab';
import { ClientsExpensesTab } from './components/ClientsExpensesTab';
import { CompanyProfileTab } from './components/CompanyProfileTab';
import { AccountTab, type ThemeMode } from './components/AccountTab';
import { ThemeSwitcher } from './components/ThemeSwitcher';

type Tab = AppTab;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export default function App() {
  const { pathname, search, tab, auth, navigate } = useLocationSync();
  const [lang, setLang] = useState<UiLang>(() => (localStorage.getItem('ri_ui_lang') as UiLang) || 'fr');
  const [theme, setTheme] = useState<ThemeMode>(() => (localStorage.getItem('ri_theme') as ThemeMode) || 'system');
  const [user, setUser] = useState<User | null>(() => (getStoredToken() ? getStoredUser() : null));
  const [licenseState, setLicenseState] = useState<'checking' | 'ok' | 'required'>('checking');
  const [licenseReason, setLicenseReason] = useState<{
    status: string;
    message?: string | null;
    availableLicenses?: LicenseStatusData['availableLicenses'];
  }>({ status: 'no_license' });
  const [planBadge, setPlanBadge] = useState<string | null>(null);
  const [licenseExpiresAt, setLicenseExpiresAt] = useState<string | null>(null);
  const [offline, setOffline] = useState(!navigator.onLine);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [appLocked, setAppLocked] = useState(false);
  const [lockChecked, setLockChecked] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [syncingNow, setSyncingNow] = useState(false);
  const [offlineGrace, setOfflineGrace] = useState<OfflineGraceEvaluation | null>(null);
  const [activeReminderStage, setActiveReminderStage] = useState<OfflineReminderStage | null>(null);
  const [checkingReconnect, setCheckingReconnect] = useState(false);
  const [reconnectNotice, setReconnectNotice] = useState<string | null>(null);
  const [draftPrefill, setDraftPrefill] = useState<DocumentDraftPrefill | null>(null);
  const lastLeaseRefreshAtRef = useRef<number>(0);

  const setTab = (next: Tab) => navigate(`/${next}`);

  const evaluateOfflineAndReminders = useCallback(async () => {
    const cur = getStoredUser();
    if (!cur || !getStoredToken()) {
      setOfflineGrace(null);
      setActiveReminderStage(null);
      return;
    }

    // Never show offline reconnect reminders while online
    if (navigator.onLine) {
      setActiveReminderStage(null);
      setReconnectNotice(null);
      return;
    }

    const leaseEval = await evaluateOfflineLease(cur.id, getDeviceId());
    setOfflineGrace(leaseEval);

    if (
      leaseEval.status === 'expired' ||
      leaseEval.status === 'clock_tampered' ||
      leaseEval.status === 'signature_invalid'
    ) {
      setActiveReminderStage(null);
      setLicenseReason({
        status: leaseEval.status === 'expired' ? 'offline_expired' : leaseEval.status,
        message:
          leaseEval.status === 'clock_tampered' || leaseEval.status === 'signature_invalid'
            ? t(lang, 'offlineClockTampered')
            : t(lang, 'offlineGraceExpired'),
      });
      setLicenseState('required');
      return;
    }

    const stage = await shouldShowOfflineReminder(leaseEval);
    if (stage) {
      setActiveReminderStage(stage);
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        const titleKey =
          stage === 6
            ? 'offlineReminderTitle6'
            : stage === 12
              ? 'offlineReminderTitle12'
              : 'offlineReminderTitle24';
        try {
          new Notification(t(lang, titleKey), { body: t(lang, 'offlineReminderBody') });
        } catch {
          // Ignore notification errors in restricted browser contexts
        }
      }
    }
  }, [lang]);

  // Silently renews the server-signed offline lease while online so that each
  // time the user goes offline, their 3–7 day countdown starts fresh from then.
  const refreshOfflineLeaseSilently = useCallback(async (): Promise<boolean> => {
    if (!getStoredToken() || !navigator.onLine) {
      return false;
    }
    try {
      const res = await api.checkLicenseStatus();
      if (res.status === 'ok') {
        lastLeaseRefreshAtRef.current = Date.now();
        markLicenseVerified(res.data?.offline_grace_period_hours ?? 72);
        setPlanBadge(res.data?.plan || (res.data?.is_trial ? 'trial' : null));
        setLicenseExpiresAt(res.data?.expired_at ?? null);
        setOfflineGrace(null);
        setActiveReminderStage(null);
        setReconnectNotice(null);
        setLicenseState('ok');
        return true;
      }
      clearLicenseVerification();
      setActiveReminderStage(null);
      setLicenseReason({
        status: res.status,
        message: res.message,
        availableLicenses: res.data?.availableLicenses ?? [],
      });
      setLicenseState('required');
      return false;
    } catch (err: any) {
      if (err?.status === 401 || err?.code === 'wrong_application_account' || err?.code === 'token_device_mismatch') {
        clearAuth();
        setUser(null);
        setActiveReminderStage(null);
        navigate('/login', true);
      }
      return false;
    }
  }, [navigate]);

  useEffect(() => {
    localStorage.setItem('ri_ui_lang', lang);
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    localStorage.setItem('ri_theme', theme);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && mq.matches);
      document.documentElement.classList.toggle('dark', dark);
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);

  useEffect(() => {
    const onOnline = () => {
      setOffline(false);
      setActiveReminderStage(null);
      setReconnectNotice(null);
      // Automatically replay queued offline records and restart a fresh offline lease
      if (getStoredToken()) {
        setSyncingNow(true);
        void api
          .syncPendingOutbox()
          .finally(() => {
            setSyncingNow(false);
            void refreshOfflineLeaseSilently();
          });
      }
    };
    const onOffline = () => {
      setOffline(true);
      void evaluateOfflineAndReminders();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible' || !getStoredToken()) return;
      if (navigator.onLine) {
        // Keep the signed lease fresh while online so offline grace always starts from go-offline time
        if (Date.now() - lastLeaseRefreshAtRef.current > 5 * 60_000) {
          void refreshOfflineLeaseSilently();
        }
      } else {
        void evaluateOfflineAndReminders();
      }
    };
    const onInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('beforeinstallprompt', onInstall);
    const unsubscribeOutbox = subscribeOutbox((items) => setPendingSyncCount(items.length));

    // Periodic heartbeat: while online refresh lease every 30m (resets offline window);
    // while offline check 24h / 12h / 6h reminder thresholds every 60s.
    const tick = window.setInterval(() => {
      if (!getStoredToken()) return;
      if (navigator.onLine) {
        if (document.visibilityState === 'visible' && Date.now() - lastLeaseRefreshAtRef.current > 30 * 60_000) {
          void refreshOfflineLeaseSilently();
        }
      } else {
        void evaluateOfflineAndReminders();
      }
    }, 60_000);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('beforeinstallprompt', onInstall);
      window.clearInterval(tick);
      unsubscribeOutbox();
    };
  }, [evaluateOfflineAndReminders, refreshOfflineLeaseSilently]);

  // Check if user enabled quick PIN or Biometric unlock on app reopen
  useEffect(() => {
    if (!user) {
      setAppLocked(false);
      setLockChecked(true);
      return;
    }
    (async () => {
      const [pinInfo, bio] = await Promise.all([getPinStatus(), hasBiometricEnabled()]);
      setAppLocked(pinInfo.enabled || bio);
      setLockChecked(true);
    })();
  }, [user?.id]);

  useEffect(() => {
    setSecurityHandlers({
      onUnauthorized: () => {
        setUser(null);
        setPlanBadge(null);
        navigate('/login', true);
      },
      onLicenseRequired: (message) => {
        setLicenseReason({ status: 'license_required', message });
        setLicenseState('required');
      },
    });
    return () => setSecurityHandlers({});
  }, [navigate]);

  async function verifyLicense() {
    if (!getStoredToken()) {
      setLicenseState('ok');
      return;
    }
    setLicenseState('checking');
    try {
      const res = await api.checkLicenseStatus();
      if (res.status === 'ok') {
        lastLeaseRefreshAtRef.current = Date.now();
        markLicenseVerified(res.data?.offline_grace_period_hours ?? 72);
        setPlanBadge(res.data?.plan || (res.data?.is_trial ? 'trial' : null));
        setLicenseExpiresAt(res.data?.expired_at ?? null);
        setOfflineGrace(null);
        setActiveReminderStage(null);
        setLicenseState('ok');
      } else {
        clearLicenseVerification();
        setLicenseReason({
          status: res.status,
          message: res.message,
          availableLicenses: res.data?.availableLicenses ?? [],
        });
        setLicenseState('required');
      }
    } catch (err: any) {
      if (err?.status === 401 || err?.code === 'wrong_application_account' || err?.code === 'token_device_mismatch') {
        clearAuth();
        setUser(null);
        navigate('/login', true);
      } else if (!navigator.onLine) {
        const cur = getStoredUser();
        const leaseEval = cur ? await evaluateOfflineLease(cur.id, getDeviceId()) : null;
        setOfflineGrace(leaseEval);
        const tamperOrExpired =
          leaseEval &&
          (leaseEval.status === 'expired' ||
            leaseEval.status === 'clock_tampered' ||
            leaseEval.status === 'signature_invalid');

        if (!tamperOrExpired && ((leaseEval && (leaseEval.status === 'valid' || leaseEval.status === 'warning')) || isWithinOfflineLicenseGrace())) {
          setLicenseState('ok');
          if (leaseEval) {
            const stage = await shouldShowOfflineReminder(leaseEval);
            if (stage) setActiveReminderStage(stage);
          }
        } else {
          setLicenseReason({
            status:
              leaseEval?.status === 'clock_tampered' || leaseEval?.status === 'signature_invalid'
                ? leaseEval.status
                : 'offline_expired',
            message:
              leaseEval?.status === 'clock_tampered' || leaseEval?.status === 'signature_invalid'
                ? t(lang, 'offlineClockTampered')
                : t(lang, 'offlineGraceExpired'),
          });
          setLicenseState('required');
        }
      } else {
        setLicenseState('required');
      }
    }
  }

  useEffect(() => {
    if (user) {
      if (pathname === '/' || pathname === '/login' || pathname === '/register') {
        navigate('/dashboard', true);
      }
      void verifyLicense();
    }
  }, [user]);

  async function handleLogout() {
    await api.logout();
    setUser(null);
    setPlanBadge(null);
    navigate('/login', true);
  }

  function handleAuthModeNavigate(next: AuthMode) {
    const target = next === 'reset' ? '/reset-password' : next === 'register' ? '/register' : '/login';
    navigate(target);
  }

  async function triggerInstall() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  }

  // Always honor explicit /reset-password?token=... links from email even if a
  // previous session was cached in localStorage.
  const isResetDeepLink = pathname === '/reset-password' && Boolean(auth.token);

  if (!user || isResetDeepLink) {
    return (
      <AuthView
        lang={lang}
        onChangeLang={setLang}
        theme={theme}
        onChangeTheme={setTheme}
        initialMode={auth.mode}
        initialEmail={auth.email}
        initialToken={auth.token}
        onModeNavigate={handleAuthModeNavigate}
        onAuthenticated={(u) => {
          setUser(u);
          navigate('/dashboard', true);
        }}
      />
    );
  }

  if (!lockChecked || licenseState === 'checking') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <Loader2 className="h-7 w-7 animate-spin text-emerald-600" />
      </div>
    );
  }

  if (appLocked) {
    return (
      <AppLockScreen
        lang={lang}
        user={user}
        onUnlocked={() => {
          setAppLocked(false);
          if (!navigator.onLine) {
            void evaluateOfflineAndReminders();
          } else {
            void refreshOfflineLeaseSilently();
          }
        }}
        onLogout={() => void handleLogout()}
      />
    );
  }

  if (licenseState === 'required') {
    return (
      <LicenseGateView
        lang={lang}
        reasonStatus={licenseReason.status}
        reasonMessage={licenseReason.message}
        availableLicenses={licenseReason.availableLicenses}
        onActivated={() => void verifyLicense()}
        onLogout={handleLogout}
      />
    );
  }

  const navItems: Array<{ id: Tab; label: string; icon: typeof Home }> = [
    { id: 'dashboard', label: t(lang, 'navDashboard'), icon: Home },
    { id: 'documents', label: t(lang, 'navDocuments'), icon: FileText },
    { id: 'calculator', label: t(lang, 'navCalculator'), icon: Calculator },
    { id: 'clients', label: t(lang, 'navClients'), icon: Users },
    { id: 'profile', label: t(lang, 'navProfile'), icon: Building2 },
    { id: 'account', label: t(lang, 'navAccount'), icon: UserCircle },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {offline && activeReminderStage && offlineGrace?.leaseIssuedAt && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div
                className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${
                  activeReminderStage === 6
                    ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                    : activeReminderStage === 12
                      ? 'bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300'
                      : 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                }`}
              >
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                  {activeReminderStage === 6
                    ? t(lang, 'offlineReminderTitle6')
                    : activeReminderStage === 12
                      ? t(lang, 'offlineReminderTitle12')
                      : t(lang, 'offlineReminderTitle24')}
                </h3>
                <div className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <Clock className="h-3.5 w-3.5" />
                  <span>
                    {t(lang, 'offlineRemainingLabel')}: {formatRemainingOfflineTime(offlineGrace.remainingMinutes)}
                  </span>
                </div>
              </div>
            </div>

            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {t(lang, 'offlineReminderBody')}
            </p>

            {reconnectNotice && (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                {reconnectNotice}
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={async () => {
                  const issuedAt = offlineGrace.leaseIssuedAt;
                  if (issuedAt) {
                    await acknowledgeOfflineReminder(issuedAt, activeReminderStage);
                  }
                  setActiveReminderStage(null);
                  setReconnectNotice(null);
                }}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {t(lang, 'offlineReminderLater')}
              </button>
              <button
                type="button"
                disabled={checkingReconnect}
                onClick={async () => {
                  setCheckingReconnect(true);
                  setReconnectNotice(null);
                  try {
                    const refreshed = await refreshOfflineLeaseSilently();
                    if (!refreshed) {
                      setReconnectNotice(t(lang, 'offlineStillOffline'));
                    }
                  } finally {
                    setCheckingReconnect(false);
                  }
                }}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                  activeReminderStage === 6
                    ? 'bg-red-600 hover:bg-red-700'
                    : activeReminderStage === 12
                      ? 'bg-orange-600 hover:bg-orange-700'
                      : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${checkingReconnect ? 'animate-spin' : ''}`} />
                {t(lang, 'offlineReminderReconnect')}
              </button>
            </div>
          </div>
        </div>
      )}

      {offline && (
        <div
          className={`text-white text-xs font-medium px-4 py-1.5 flex flex-wrap items-center justify-center gap-2 ${
            offlineGrace?.reminderStage === 6
              ? 'bg-red-600'
              : offlineGrace?.reminderStage === 12
                ? 'bg-orange-600'
                : 'bg-amber-600'
          }`}
        >
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
          <span>{t(lang, 'offlineBanner')}</span>
          {offlineGrace && offlineGrace.remainingMinutes > 0 && (
            <span className="rounded-full bg-black/25 px-2 py-0.5 text-[10px] font-bold whitespace-nowrap">
              {formatRemainingOfflineTime(offlineGrace.remainingMinutes)}
            </span>
          )}
        </div>
      )}
      {!offline && pendingSyncCount > 0 && (
        <div className="bg-emerald-700 text-white text-xs font-medium px-4 py-1.5 flex items-center justify-center gap-2.5">
          <CloudOff className="h-3.5 w-3.5 shrink-0" />
          <span>
            {t(lang, 'pendingSyncCount')}: {pendingSyncCount}
          </span>
          <button
            type="button"
            disabled={syncingNow}
            onClick={async () => {
              setSyncingNow(true);
              try {
                await api.syncPendingOutbox();
              } finally {
                setSyncingNow(false);
              }
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-white/15 hover:bg-white/25 px-2.5 py-0.5 text-[11px] font-bold"
          >
            <RefreshCw className={`h-3 w-3 ${syncingNow ? 'animate-spin' : ''}`} />
            {syncingNow ? t(lang, 'syncing') : t(lang, 'syncNow')}
          </button>
        </div>
      )}

      {/* Top header */}
      <header className="sticky top-0 z-30 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/icons/icon-192.png"
            alt={t(lang, 'appName')}
            className="h-9 w-9 rounded-lg bg-white border border-slate-200 dark:border-slate-700 object-contain p-0.5 shrink-0 shadow-xs"
          />
          <div className="truncate">
            <div className="text-sm font-bold text-slate-900 dark:text-white leading-tight">{t(lang, 'appName')}</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{user.name}</div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {installPrompt && (
            <button
              type="button"
              onClick={triggerInstall}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1.5 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t(lang, 'installApp')}</span>
            </button>
          )}
          <ThemeSwitcher lang={lang} theme={theme} onChange={setTheme} />
          <div className="flex gap-0.5 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg">
            {(['fr', 'en', 'ar'] as UiLang[]).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLang(l)}
                className={`px-2 py-1 text-[11px] font-bold rounded-md ${
                  lang === l ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-xs' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {l.toUpperCase()}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setTab('account')}
            className={`rounded-lg p-1.5 ${
              tab === 'account'
                ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title={t(lang, 'navAccount')}
          >
            <UserCircle className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Main layout: Sidebar on desktop + Bottom nav on mobile */}
      <div className="flex-1 flex w-full">
        <aside className="hidden md:flex flex-col w-56 shrink-0 border-e border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 gap-1">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                tab === id
                  ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </aside>

        <main className="flex-1 p-4 pb-24 md:p-6 md:pb-8 min-w-0">
          <div className="w-full max-w-5xl mx-auto">
            {tab === 'dashboard' && (
              <DashboardTab
                lang={lang}
                planBadge={planBadge}
                onNavigate={setTab}
                onQuickCreate={(docType) => navigate(`/documents?new=${docType}`)}
              />
            )}
            {tab === 'documents' && (
              <DocumentsTab
                lang={lang}
                search={search}
                prefill={draftPrefill}
                onConsumePrefill={() => setDraftPrefill(null)}
                onClearQuery={() => navigate('/documents', true)}
              />
            )}
            {tab === 'calculator' && (
              <CalculatorTab
                lang={lang}
                onNavigate={setTab}
                onCreateDocumentPrefill={(p) => {
                  setDraftPrefill(p);
                  navigate('/documents');
                }}
              />
            )}
            {tab === 'clients' && <ClientsExpensesTab lang={lang} />}
            {tab === 'profile' && <CompanyProfileTab lang={lang} />}
            {tab === 'account' && (
              <AccountTab
                lang={lang}
                onChangeLang={setLang}
                theme={theme}
                onChangeTheme={setTheme}
                user={user}
                planBadge={planBadge}
                licenseExpiresAt={licenseExpiresAt}
                canInstall={Boolean(installPrompt)}
                onInstall={() => void triggerInstall()}
                onUserUpdated={(u) => setUser(u)}
                onLicenseChanged={() => void verifyLicense()}
                onLogout={() => void handleLogout()}
              />
            )}
          </div>
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 grid grid-cols-6 px-1 py-1.5">
        {navItems.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`flex flex-col items-center gap-0.5 py-1 rounded-lg ${
              tab === id ? 'text-emerald-700 dark:text-emerald-400 font-bold' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Icon className="h-5 w-5" />
            <span className="text-[10px] truncate max-w-full">{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
