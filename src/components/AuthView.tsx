import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import type { AuthMode } from '../lib/router';
import type { UiLang, User } from '../types';
import type { ThemeMode } from './AccountTab';
import { ThemeSwitcher } from './ThemeSwitcher';

interface Props {
  lang: UiLang;
  onChangeLang: (lang: UiLang) => void;
  theme: ThemeMode;
  onChangeTheme: (theme: ThemeMode) => void;
  initialMode?: AuthMode;
  initialEmail?: string;
  initialToken?: string;
  onModeNavigate?: (mode: AuthMode) => void;
  onAuthenticated: (user: User) => void;
}

export function AuthView({
  lang,
  onChangeLang,
  theme,
  onChangeTheme,
  initialMode = 'login',
  initialEmail = '',
  initialToken = '',
  onModeNavigate,
  onAuthenticated,
}: Props) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [token, setToken] = useState(initialToken);
  const [hasTokenStep, setHasTokenStep] = useState(Boolean(initialToken));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    setMode(initialMode);
    if (initialEmail) setEmail(initialEmail);
    if (initialToken) {
      setToken(initialToken);
      setHasTokenStep(true);
    }
  }, [initialMode, initialEmail, initialToken]);

  function switchMode(next: AuthMode) {
    setMode(next);
    if (next !== 'reset') {
      setHasTokenStep(false);
    }
    setError(null);
    setInfo(null);
    onModeNavigate?.(next);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      if (mode === 'login') {
        const { user } = await api.login(email, password);
        onAuthenticated(user);
      } else if (mode === 'register') {
        const { user } = await api.register(name, email, password, confirmPassword);
        onAuthenticated(user);
      } else if (!hasTokenStep) {
        await api.forgotPassword(email);
        setHasTokenStep(true);
        setInfo('If that email is registered, reset instructions were sent.');
      } else {
        await api.resetPassword(email, token, password, confirmPassword);
        switchMode('login');
        setPassword('');
        setConfirmPassword('');
        setToken('');
        setInfo('Password updated. You can sign in now.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 dark:bg-gradient-to-br dark:from-emerald-950 dark:via-slate-900 dark:to-slate-950 p-4">
      <div className="w-full max-w-md ri-modal p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-2.5">
            <img
              src="/icons/icon-192.png"
              alt={t(lang, 'appName')}
              className="h-11 w-11 rounded-xl bg-white border border-slate-200 dark:border-slate-700 object-contain p-0.5 shrink-0 shadow-xs"
            />
            <div>
              <h1 className="text-lg font-bold text-slate-900 dark:text-white leading-tight">{t(lang, 'appName')}</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">{t(lang, 'tagline')}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <ThemeSwitcher lang={lang} theme={theme} onChange={onChangeTheme} />
            <div className="flex gap-0.5 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg">
              {(['fr', 'en', 'ar'] as UiLang[]).map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => onChangeLang(l)}
                  className={`px-2 py-1 text-[11px] font-bold rounded-md ${
                    lang === l
                      ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {l.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">{t(lang, 'name')}</label>
              <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className="ri-input py-2.5" />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">{t(lang, 'email')}</label>
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="ri-input py-2.5" />
          </div>

          {mode === 'reset' && hasTokenStep && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">{t(lang, 'token')}</label>
              <input type="text" required value={token} onChange={(e) => setToken(e.target.value)} className="ri-input py-2.5" />
            </div>
          )}

          {(mode !== 'reset' || hasTokenStep) && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">{t(lang, 'password')}</label>
              <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} className="ri-input py-2.5" />
            </div>
          )}

          {(mode === 'register' || (mode === 'reset' && hasTokenStep)) && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">{t(lang, 'confirmPassword')}</label>
              <input type="password" required value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="ri-input py-2.5" />
            </div>
          )}

          {error && (
            <div className="rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}
          {info && (
            <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
              {info}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold py-2.5 text-sm flex items-center justify-center gap-2 transition"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === 'login'
              ? t(lang, 'signIn')
              : mode === 'register'
                ? t(lang, 'createAccount')
                : hasTokenStep
                  ? t(lang, 'updatePassword')
                  : t(lang, 'sendResetCode')}
          </button>
        </form>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
          {mode === 'login' && (
            <>
              <button type="button" onClick={() => switchMode('reset')} className="text-emerald-700 dark:text-emerald-400 hover:underline">
                {t(lang, 'forgotPassword')}
              </button>
              <button type="button" onClick={() => switchMode('register')} className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline">
                {t(lang, 'createAccount')}
              </button>
            </>
          )}
          {mode === 'register' && (
            <button type="button" onClick={() => switchMode('login')} className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline">
              {t(lang, 'backToLogin')}
            </button>
          )}
          {mode === 'reset' && (
            <>
              {!hasTokenStep && (
                <button type="button" onClick={() => setHasTokenStep(true)} className="text-emerald-700 dark:text-emerald-400 hover:underline">
                  {t(lang, 'haveToken')}
                </button>
              )}
              <button type="button" onClick={() => switchMode('login')} className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline">
                {t(lang, 'backToLogin')}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
