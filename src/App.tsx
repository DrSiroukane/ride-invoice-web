import { useEffect, useState } from 'react';
import {
  Building2,
  Calculator,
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
  evaluateOfflineLease,
  getPinStatus,
  hasBiometricEnabled,
  type OfflineGraceEvaluation,
} from './lib/offlineSecurity';
import { subscribeOutbox } from './lib/offlineSync';
import { useLocationSync, type AppTab, type AuthMode } from './lib/router';
import type { LicenseStatusData, UiLang, User } from './types';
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

  const setTab = (next: Tab) => navigate(`/${next}`);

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
      // Automatically replay queued offline records as soon as signal returns
      if (getStoredToken()) {
        setSyncingNow(true);
        void api
          .syncPendingOutbox()
          .finally(() => {
            setSyncingNow(false);
            void verifyLicense();
          });
      }
    };
    const onOffline = () => {
      setOffline(true);
      const cur = getStoredUser();
      if (cur) {
        void evaluateOfflineLease(cur.id, getDeviceId()).then(setOfflineGrace);
      }
    };
    const onInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('beforeinstallprompt', onInstall);
    const unsubscribeOutbox = subscribeOutbox((items) => setPendingSyncCount(items.length));
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeinstallprompt', onInstall);
      unsubscribeOutbox();
    };
  }, []);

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
        markLicenseVerified(res.data?.offline_grace_period_hours ?? 72);
        setPlanBadge(res.data?.plan || (res.data?.is_trial ? 'trial' : null));
        setLicenseExpiresAt(res.data?.expired_at ?? null);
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
        if ((leaseEval && (leaseEval.status === 'valid' || leaseEval.status === 'warning')) || isWithinOfflineLicenseGrace()) {
          setLicenseState('ok');
        } else {
          setLicenseReason({
            status: leaseEval?.status === 'clock_tampered' ? 'clock_tampered' : 'offline_expired',
            message:
              leaseEval?.status === 'clock_tampered'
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
        onUnlocked={() => setAppLocked(false)}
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
      {offline && (
        <div className="bg-amber-600 text-white text-xs font-medium px-4 py-1.5 flex flex-wrap items-center justify-center gap-2">
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
          <span>{t(lang, 'offlineBanner')}</span>
          {offlineGrace && offlineGrace.remainingHours > 0 && (
            <span className="rounded-full bg-amber-800/60 px-2 py-0.5 text-[10px] font-bold">
              {offlineGrace.remainingHours}h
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
          <div className="h-8 w-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <FileText className="h-4 w-4" />
          </div>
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
                onClearQuery={() => navigate('/documents', true)}
              />
            )}
            {tab === 'calculator' && <CalculatorTab lang={lang} onNavigate={setTab} />}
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
