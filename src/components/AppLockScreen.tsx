import { useEffect, useState } from 'react';
import { Delete, Fingerprint, Loader2, LogOut } from 'lucide-react';
import { t } from '../lib/i18n';
import { getPinStatus, hasBiometricEnabled, verifyAppPin, verifyBiometric } from '../lib/offlineSecurity';
import type { UiLang, User } from '../types';

interface Props {
  lang: UiLang;
  user: User;
  onUnlocked: () => void;
  onLogout: () => void;
}

export function AppLockScreen({ lang, user, onUnlocked, onLogout }: Props) {
  const [pin, setPin] = useState('');
  const [pinLength, setPinLength] = useState(4);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockedSeconds, setLockedSeconds] = useState(0);

  useEffect(() => {
    (async () => {
      const [pinInfo, bio] = await Promise.all([getPinStatus(), hasBiometricEnabled()]);
      setPinLength(pinInfo.length || 4);
      setLockedSeconds(pinInfo.lockedSeconds);
      setBiometricAvailable(bio);
    })();
  }, []);

  useEffect(() => {
    if (lockedSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setLockedSeconds((s) => (s > 1 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockedSeconds]);

  async function submitPin(candidate: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await verifyAppPin(candidate);
      if (res.ok) {
        onUnlocked();
        return;
      }
      setPin('');
      if (res.lockedSeconds > 0) {
        setLockedSeconds(res.lockedSeconds);
        setError(
          lang === 'fr'
            ? `Trop de tentatives. Réessayez dans ${res.lockedSeconds}s.`
            : `Too many attempts. Try again in ${res.lockedSeconds}s.`,
        );
      } else {
        setError(
          lang === 'fr'
            ? `Code PIN incorrect (${res.remainingAttempts} essai(s) restant(s)).`
            : `Incorrect PIN (${res.remainingAttempts} attempt(s) left).`,
        );
      }
    } finally {
      setBusy(false);
    }
  }

  function pressDigit(digit: string) {
    if (busy || lockedSeconds > 0) return;
    const next = `${pin}${digit}`.slice(0, pinLength);
    setPin(next);
    setError(null);
    if (next.length === pinLength) {
      void submitPin(next);
    }
  }

  async function triggerBiometric() {
    setBusy(true);
    setError(null);
    try {
      const ok = await verifyBiometric();
      if (ok) {
        onUnlocked();
      } else {
        setError(lang === 'fr' ? 'Vérification biométrique annulée.' : 'Biometric verification cancelled.');
      }
    } catch {
      setError(lang === 'fr' ? 'Empreinte / Face ID indisponible. Utilisez votre PIN.' : 'Biometrics unavailable. Use your PIN.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 dark:bg-slate-950 p-4">
      <div className="w-full max-w-sm ri-modal p-6 sm:p-7 space-y-5 text-center">
        <img
          src="/icons/icon-192.png"
          alt={t(lang, 'appName')}
          className="mx-auto h-14 w-14 rounded-2xl bg-white border border-slate-200 dark:border-slate-700 object-contain p-1 shadow-xs"
        />
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">{t(lang, 'unlockAppTitle')}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
            {user.name} · {user.email}
          </p>
        </div>

        {/* PIN dots */}
        <div className="flex justify-center gap-3 py-1" aria-label="PIN progress">
          {Array.from({ length: pinLength }).map((_, idx) => (
            <div
              key={idx}
              className={`h-3.5 w-3.5 rounded-full border-2 transition ${
                idx < pin.length
                  ? 'bg-emerald-600 border-emerald-600 scale-110'
                  : 'border-slate-300 dark:border-slate-600'
              }`}
            />
          ))}
        </div>

        {error && (
          <div className="rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 px-3 py-2 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {/* Numeric keypad */}
        <div className="grid grid-cols-3 gap-2.5 max-w-[240px] mx-auto">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button
              key={d}
              type="button"
              disabled={busy || lockedSeconds > 0}
              onClick={() => pressDigit(d)}
              className="h-12 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 text-base font-bold text-slate-900 dark:text-white disabled:opacity-40 transition"
            >
              {d}
            </button>
          ))}
          {biometricAvailable ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void triggerBiometric()}
              className="h-12 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 flex items-center justify-center"
              title={t(lang, 'unlockBiometric')}
            >
              {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Fingerprint className="h-5 w-5" />}
            </button>
          ) : (
            <div />
          )}
          <button
            type="button"
            disabled={busy || lockedSeconds > 0}
            onClick={() => pressDigit('0')}
            className="h-12 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 text-base font-bold text-slate-900 dark:text-white disabled:opacity-40 transition"
          >
            0
          </button>
          <button
            type="button"
            disabled={busy || pin.length === 0}
            onClick={() => setPin((p) => p.slice(0, -1))}
            className="h-12 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center disabled:opacity-40"
            aria-label="Backspace"
          >
            <Delete className="h-5 w-5" />
          </button>
        </div>

        <button
          type="button"
          onClick={onLogout}
          className="inline-flex items-center justify-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 pt-1"
        >
          <LogOut className="h-3.5 w-3.5" />
          {t(lang, 'usePasswordInstead')}
        </button>
      </div>
    </div>
  );
}
