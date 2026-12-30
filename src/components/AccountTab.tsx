import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Fingerprint,
  HelpCircle,
  Info,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Monitor,
  Moon,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
  Upload,
  User as UserIcon,
  X,
} from 'lucide-react';
import { api, formatDeviceLabel } from '../lib/api';
import { t } from '../lib/i18n';
import {
  getPinStatus,
  hasBiometricEnabled,
  isBiometricSupported,
  registerBiometric,
  removeAppPin,
  removeBiometric,
  setAppPin,
} from '../lib/offlineSecurity';
import { exportOfflineBackup, importOfflineBackup, subscribeOutbox } from '../lib/offlineSync';
import type { UiLang, User } from '../types';

export type ThemeMode = 'light' | 'dark' | 'system';

interface Props {
  lang: UiLang;
  onChangeLang: (lang: UiLang) => void;
  theme: ThemeMode;
  onChangeTheme: (theme: ThemeMode) => void;
  user: User;
  planBadge?: string | null;
  licenseExpiresAt?: string | null;
  canInstall: boolean;
  onInstall: () => void;
  onUserUpdated: (user: User) => void;
  onLicenseChanged: () => void;
  onLogout: () => void;
}

export function AccountTab({
  lang,
  onChangeLang,
  theme,
  onChangeTheme,
  user,
  planBadge,
  licenseExpiresAt,
  canInstall,
  onInstall,
  onUserUpdated,
  onLicenseChanged,
  onLogout,
}: Props) {
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Edit profile
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [savingProfile, setSavingProfile] = useState(false);

  // Change password
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [savingPass, setSavingPass] = useState(false);

  // License & Devices
  const [licenseKey, setLicenseKey] = useState('');
  const [activatingKey, setActivatingKey] = useState(false);
  const [devices, setDevices] = useState<
    Array<{ id: number; extra_id: string; device_name?: string; os?: string; licenses?: Array<{ id: number; license_key: string; pivot?: { status?: string } }> }>
  >([]);
  const [loadingDevices, setLoadingDevices] = useState(true);

  // Offline PIN, Biometrics & Backup
  const [pinEnabled, setPinEnabled] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [bioSupported, setBioSupported] = useState(false);
  const [bioEnabled, setBioEnabled] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [syncingOutbox, setSyncingOutbox] = useState(false);

  // Support ticket
  const [issueType, setIssueType] = useState<'general' | 'bug' | 'billing' | 'account' | 'other'>('general');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sendingTicket, setSendingTicket] = useState(false);

  // Dialogs
  const [legalModal, setLegalModal] = useState<'terms' | 'privacy' | null>(null);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteWord, setDeleteWord] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleting, setDeleting] = useState(false);

  function showToast(msg: string) {
    setToast(msg);
    setError(null);
    setTimeout(() => setToast((c) => (c === msg ? null : c)), 3500);
  }

  useEffect(() => {
    setName(user.name);
    setEmail(user.email);
  }, [user]);

  useEffect(() => {
    (async () => {
      const [pinInfo, bioSup, bioEn] = await Promise.all([
        getPinStatus(),
        isBiometricSupported(),
        hasBiometricEnabled(),
      ]);
      setPinEnabled(pinInfo.enabled);
      setBioSupported(bioSup);
      setBioEnabled(bioEn);
    })();
    return subscribeOutbox((items) => setPendingSyncCount(items.length));
  }, []);

  async function savePin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await setAppPin(newPin.trim());
      setNewPin('');
      setPinEnabled(true);
      showToast(t(lang, 'saved'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid PIN');
    }
  }

  async function disablePin() {
    await removeAppPin();
    setPinEnabled(false);
    showToast(t(lang, 'saved'));
  }

  async function toggleBiometric() {
    setError(null);
    try {
      if (bioEnabled) {
        await removeBiometric();
        setBioEnabled(false);
      } else {
        await registerBiometric(user);
        setBioEnabled(true);
      }
      showToast(t(lang, 'saved'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Biometric setup failed');
    }
  }

  async function handleExportBackup() {
    setError(null);
    try {
      const { filename, json } = await exportOfflineBackup(user);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      showToast(t(lang, 'saved'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup export failed');
    }
  }

  async function handleImportBackup(file: File) {
    setError(null);
    try {
      const text = await file.text();
      const res = await importOfflineBackup(text, user);
      showToast(`${t(lang, 'saved')} (+${res.importedOutbox} queued)`);
      if (navigator.onLine && res.importedOutbox > 0) {
        await api.syncPendingOutbox();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup import failed');
    }
  }

  async function handleSyncNow() {
    setSyncingOutbox(true);
    setError(null);
    try {
      const res = await api.syncPendingOutbox();
      showToast(`${t(lang, 'syncedToast')} (${res.synced})`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setSyncingOutbox(false);
    }
  }

  useEffect(() => {
    (async () => {
      setLoadingDevices(true);
      try {
        setDevices(await api.getLicensedDevices());
      } catch {
        // Ignore when unlicensed or offline
      } finally {
        setLoadingDevices(false);
      }
    })();
  }, []);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    setError(null);
    try {
      const updated = await api.updateProfile(name, email);
      onUserUpdated(updated);
      showToast(t(lang, 'profileUpdated'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setSavingProfile(false);
    }
  }

  async function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    if (newPass !== confirmPass) {
      setError('Passwords do not match.');
      return;
    }
    setSavingPass(true);
    setError(null);
    try {
      await api.changePassword(curPass, newPass, confirmPass);
      setCurPass('');
      setNewPass('');
      setConfirmPass('');
      showToast(t(lang, 'passwordUpdated'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password change failed');
    } finally {
      setSavingPass(false);
    }
  }

  async function submitLicenseKey(e: React.FormEvent) {
    e.preventDefault();
    if (!licenseKey.trim()) return;
    setActivatingKey(true);
    setError(null);
    try {
      await api.activateLicense(licenseKey.trim());
      setLicenseKey('');
      onLicenseChanged();
      setDevices(await api.getLicensedDevices());
      showToast(t(lang, 'saved'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'License activation failed');
    } finally {
      setActivatingKey(false);
    }
  }

  async function submitSupport(e: React.FormEvent) {
    e.preventDefault();
    setSendingTicket(true);
    setError(null);
    try {
      const res = await api.submitSupportTicket({
        name: user.name,
        email: user.email,
        issue_type: issueType,
        subject: subject.trim(),
        message: message.trim(),
      });
      setSubject('');
      setMessage('');
      showToast(res.ticketId ? `${t(lang, 'ticketSent')} (#${res.ticketId})` : t(lang, 'ticketSent'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit support ticket');
    } finally {
      setSendingTicket(false);
    }
  }

  async function confirmDeleteAccount(e: React.FormEvent) {
    e.preventDefault();
    setDeleting(true);
    setError(null);
    try {
      await api.deleteAccount(deletePassword);
      setShowDeleteModal(false);
      onLogout();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Account deletion failed');
    } finally {
      setDeleting(false);
    }
  }

  const passwordScore =
    (newPass.length >= 12 ? 1 : 0) +
    (/[A-Z]/.test(newPass) ? 1 : 0) +
    (/[a-z]/.test(newPass) ? 1 : 0) +
    (/\d/.test(newPass) ? 1 : 0);

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="h-12 w-12 rounded-2xl bg-emerald-600 text-white font-bold text-lg flex items-center justify-center shrink-0">
            {user.name.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">{user.name}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{user.email}</p>
            <div className="flex flex-wrap items-center gap-2 mt-1">
              {planBadge && (
                <span className="rounded-full bg-emerald-100 dark:bg-emerald-950 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-800 dark:text-emerald-300">
                  {planBadge}
                </span>
              )}
              {licenseExpiresAt && (
                <span className="text-[11px] text-slate-400">
                  {t(lang, 'expiresOn')} {licenseExpiresAt.slice(0, 10)}
                </span>
              )}
            </div>
          </div>
        </div>
        {canInstall && (
          <button
            type="button"
            onClick={onInstall}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-2 text-xs font-semibold shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            {t(lang, 'installApp')}
          </button>
        )}
      </div>

      {toast && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4" />
          {toast}
        </div>
      )}
      {error && (
        <div className="rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* 1. Edit Profile (Name & Email) */}
      <form
        onSubmit={saveProfile}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
      >
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
          <UserIcon className="h-4 w-4" />
          {t(lang, 'editProfile')}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input
            type="text"
            required
            placeholder={t(lang, 'name')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm dark:text-white"
          />
          <input
            type="email"
            required
            placeholder={t(lang, 'email')}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm dark:text-white"
          />
        </div>
        <button
          type="submit"
          disabled={savingProfile}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-4 py-2 text-xs font-semibold"
        >
          {savingProfile && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {t(lang, 'save')}
        </button>
      </form>

      {/* 2. Change Password */}
      <form
        onSubmit={submitPassword}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
      >
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
          <Lock className="h-4 w-4" />
          {t(lang, 'changePassword')}
        </div>
        <input
          type="password"
          required
          placeholder={t(lang, 'currentPassword')}
          value={curPass}
          onChange={(e) => setCurPass(e.target.value)}
          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm dark:text-white"
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input
            type="password"
            required
            minLength={12}
            placeholder={t(lang, 'newPassword')}
            value={newPass}
            onChange={(e) => setNewPass(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm dark:text-white"
          />
          <input
            type="password"
            required
            minLength={12}
            placeholder={t(lang, 'confirmNewPassword')}
            value={confirmPass}
            onChange={(e) => setConfirmPass(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm dark:text-white"
          />
        </div>
        {newPass.length > 0 && (
          <div className="flex gap-1.5">
            {[1, 2, 3, 4].map((step) => (
              <div
                key={step}
                className={`h-1.5 flex-1 rounded-full ${
                  passwordScore >= step
                    ? passwordScore >= 4
                      ? 'bg-emerald-500'
                      : passwordScore >= 3
                        ? 'bg-amber-500'
                        : 'bg-rose-500'
                    : 'bg-slate-200 dark:bg-slate-700'
                }`}
              />
            ))}
          </div>
        )}
        <button
          type="submit"
          disabled={savingPass || !curPass || newPass.length < 12 || !confirmPass}
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:opacity-90 disabled:opacity-50 text-white px-4 py-2 text-xs font-semibold"
        >
          {savingPass && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {t(lang, 'updatePassword')}
        </button>
      </form>

      {/* 3. License & Active Devices */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
          <KeyRound className="h-4 w-4" />
          {t(lang, 'devicesAndLicense')}
        </div>

        <form onSubmit={submitLicenseKey} className="flex gap-2">
          <input
            type="text"
            placeholder={t(lang, 'upgradeLicense')}
            value={licenseKey}
            onChange={(e) => setLicenseKey(e.target.value)}
            className="min-w-0 flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-mono uppercase dark:text-white"
          />
          <button
            type="submit"
            disabled={activatingKey || !licenseKey.trim()}
            className="shrink-0 whitespace-nowrap rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-3.5 py-2 text-xs font-semibold"
          >
            {activatingKey ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t(lang, 'activate')}
          </button>
        </form>

        {loadingDevices ? (
          <div className="flex justify-center py-3"><Loader2 className="h-4 w-4 animate-spin text-emerald-600" /></div>
        ) : devices.length === 0 ? (
          <p className="text-xs text-slate-400">{t(lang, 'noDevicesYet')}</p>
        ) : (
          <div className="space-y-2">
            {devices.map((d) => (
              <div key={d.id} className="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3 flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <Smartphone className="h-4 w-4 text-slate-500 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {formatDeviceLabel(d.device_name, d.extra_id)}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">{d.os || 'device'} · {d.extra_id.slice(0, 16)}</div>
                  </div>
                </div>
                <span className="shrink-0 whitespace-nowrap rounded-full bg-emerald-100 dark:bg-emerald-950 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
                  {d.licenses?.length ?? 0} lic.
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 4. Appearance & Language */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
          {t(lang, 'appearance')}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{t(lang, 'themeLabel')}</span>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['light', t(lang, 'themeLight'), Sun],
                ['dark', t(lang, 'themeDark'), Moon],
                ['system', t(lang, 'themeSystem'), Monitor],
              ] as const
            ).map(([val, label, Icon]) => (
              <button
                key={val}
                type="button"
                onClick={() => onChangeTheme(val)}
                className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  theme === val
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{t(lang, 'uiLanguage')}</span>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['fr', 'Français'],
                ['en', 'English'],
                ['ar', 'العربية'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => onChangeLang(val)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  lang === val
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* 4b. Offline Security (PIN / Biometrics) & Local Backup */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
            <ShieldCheck className="h-4 w-4" />
            {t(lang, 'offlineSecurityTitle')}
          </div>
          {pinEnabled && (
            <span className="shrink-0 whitespace-nowrap rounded-full bg-emerald-100 dark:bg-emerald-950 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
              {t(lang, 'pinEnabledBadge')}
            </span>
          )}
        </div>

        {/* PIN setup */}
        <form onSubmit={savePin} className="space-y-2">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">{t(lang, 'pinCodeLabel')}</label>
          <div className="flex flex-wrap gap-2">
            <input
              type="password"
              inputMode="numeric"
              pattern="\d{4,6}"
              maxLength={6}
              placeholder="1234"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="min-w-0 flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-mono tracking-widest dark:text-white"
            />
            <button
              type="submit"
              disabled={newPin.length < 4}
              className="shrink-0 whitespace-nowrap rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-3.5 py-2 text-xs font-semibold"
            >
              {t(lang, 'pinSet')}
            </button>
            {pinEnabled && (
              <button
                type="button"
                onClick={() => void disablePin()}
                className="shrink-0 whitespace-nowrap rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {t(lang, 'pinRemove')}
              </button>
            )}
          </div>
        </form>

        {/* Biometric / Fingerprint / FaceID */}
        {bioSupported && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
              <Fingerprint className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              {t(lang, 'biometricLabel')}
            </div>
            <button
              type="button"
              onClick={() => void toggleBiometric()}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                bioEnabled
                  ? 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
              }`}
            >
              {bioEnabled ? t(lang, 'biometricDisable') : t(lang, 'biometricEnable')}
            </button>
          </div>
        )}

        {/* Offline Sync & JSON Backup Export/Import */}
        <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              {t(lang, 'backupTitle')} · {t(lang, 'pendingSyncCount')}: <strong>{pendingSyncCount}</strong>
            </span>
            {pendingSyncCount > 0 && navigator.onLine && (
              <button
                type="button"
                disabled={syncingOutbox}
                onClick={() => void handleSyncNow()}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 text-xs font-semibold"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncingOutbox ? 'animate-spin' : ''}`} />
                {t(lang, 'syncNow')}
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleExportBackup()}
              className="inline-flex items-center gap-1.5 ri-btn-outline px-3 py-2 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" />
              {t(lang, 'exportBackup')}
            </button>
            <label className="inline-flex items-center gap-1.5 ri-btn-outline px-3 py-2 text-xs font-semibold cursor-pointer">
              <Upload className="h-3.5 w-3.5" />
              {t(lang, 'importBackup')}
              <input
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleImportBackup(file);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        </div>
      </section>

      {/* 5. Contact Support */}
      <form
        onSubmit={submitSupport}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
      >
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
          <HelpCircle className="h-4 w-4" />
          {t(lang, 'contactSupport')}
        </div>
        <select
          value={issueType}
          onChange={(e) => setIssueType(e.target.value as typeof issueType)}
          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm dark:text-white"
        >
          <option value="general">General</option>
          <option value="bug">Bug / Technical Issue</option>
          <option value="billing">Billing / License</option>
          <option value="account">Account</option>
          <option value="other">Other</option>
        </select>
        <input
          type="text"
          required
          placeholder={t(lang, 'subject')}
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm dark:text-white"
        />
        <textarea
          required
          rows={3}
          placeholder={t(lang, 'message')}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm dark:text-white"
        />
        <button
          type="submit"
          disabled={sendingTicket || !subject.trim() || !message.trim()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-4 py-2 text-xs font-semibold"
        >
          {sendingTicket && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {t(lang, 'sendTicket')}
        </button>
      </form>

      {/* 6. About & Legal */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
            <Info className="h-4 w-4" />
            {t(lang, 'aboutAndLegal')}
          </div>
          <span className="text-[11px] font-mono text-slate-400">Ride Invoice PWA v1.0</span>
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            onClick={() => setLegalModal('terms')}
            className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            {t(lang, 'termsOfService')}
          </button>
          <button
            type="button"
            onClick={() => setLegalModal('privacy')}
            className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            {t(lang, 'privacyPolicy')}
          </button>
        </div>
      </section>

      {/* 7. Danger Zone (Logout & Delete Account) */}
      <section className="rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50/40 dark:bg-red-950/20 p-5 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-red-700 dark:text-red-400">
          <ShieldAlert className="h-4 w-4" />
          {t(lang, 'dangerZone')}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowLogoutConfirm(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            <LogOut className="h-3.5 w-3.5" />
            {t(lang, 'logout')}
          </button>
          <button
            type="button"
            onClick={() => setShowDeleteModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white px-4 py-2 text-xs font-semibold"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t(lang, 'deleteAccount')}
          </button>
        </div>
      </section>

      {/* Legal Modal */}
      {legalModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 p-6 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900 dark:text-white">
                {legalModal === 'terms' ? t(lang, 'termsOfService') : t(lang, 'privacyPolicy')}
              </h3>
              <button type="button" onClick={() => setLegalModal(null)} className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="h-5 w-5 text-slate-500" />
              </button>
            </div>
            {legalModal === 'terms' ? (
              <div className="text-xs text-slate-600 dark:text-slate-300 space-y-2 leading-relaxed">
                <p>This application is provided for managing VTC ride documents, quotes, order forms (Bons de commande), invoices, clients, and business expenses.</p>
                <p>You are responsible for maintaining the confidentiality of your credentials and for ensuring legal and tax compliance of all issued invoices, sequential numbering, and VTC/EVTC credentials.</p>
                <p>The service is provided as-is without warranty. Unauthorized redistribution or reverse engineering is prohibited.</p>
              </div>
            ) : (
              <div className="text-xs text-slate-600 dark:text-slate-300 space-y-2 leading-relaxed">
                <p>We collect your account identity, company/driver legal profiles (SIRET, VAT, EVTC, vehicle details, IBAN/BIC), client contacts, ride documents, and expenses strictly to operate the service.</p>
                <p>Generated PDFs may be cached locally in your browser so you can open them offline during roadside inspections. We never sell or share your data with third parties.</p>
                <p>You can permanently delete your account at any time from the Danger Zone in Account settings.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Logout confirmation */}
      {showLogoutConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-4">
            <h3 className="font-bold text-slate-900 dark:text-white">{t(lang, 'logoutConfirmTitle')}</h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">{t(lang, 'logoutConfirmBody')}</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowLogoutConfirm(false)} className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                {t(lang, 'cancel')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowLogoutConfirm(false);
                  onLogout();
                }}
                className="rounded-xl bg-red-600 text-white px-4 py-2 text-xs font-semibold"
              >
                {t(lang, 'logout')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete account confirmation */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <form onSubmit={confirmDeleteAccount} className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-3">
            <h3 className="font-bold text-red-700 dark:text-red-400">{t(lang, 'deleteAccount')}</h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">{t(lang, 'deleteAccountHint')}</p>
            <input
              type="text"
              required
              placeholder="DELETE / SUPPRIMER"
              value={deleteWord}
              onChange={(e) => setDeleteWord(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm dark:text-white"
            />
            <input
              type="password"
              required
              placeholder={t(lang, 'currentPassword')}
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm dark:text-white"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowDeleteModal(false);
                  setDeleteWord('');
                  setDeletePassword('');
                }}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="submit"
                disabled={deleting || (deleteWord !== 'DELETE' && deleteWord !== 'SUPPRIMER') || !deletePassword}
                className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white px-4 py-2 text-xs font-semibold"
              >
                {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {t(lang, 'deleteAccount')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
