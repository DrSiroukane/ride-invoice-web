import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, KeyRound, Loader2, LogOut, Smartphone } from 'lucide-react';
import { ApiError, api, formatDeviceLabel, getDeviceId } from '../lib/api';
import { t } from '../lib/i18n';
import type { LicenseStatusData, UiLang } from '../types';

interface Props {
  lang: UiLang;
  reasonStatus: string;
  reasonMessage?: string | null;
  availableLicenses?: LicenseStatusData['availableLicenses'];
  onActivated: () => void;
  onLogout: () => void;
}

export function LicenseGateView({
  lang,
  reasonStatus,
  reasonMessage,
  availableLicenses = [],
  onActivated,
  onLogout,
}: Props) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showDevices, setShowDevices] = useState(reasonStatus === 'license_required');
  const [devices, setDevices] = useState<
    Array<{
      id: number;
      extra_id: string;
      device_name?: string;
      os?: string;
      licenses?: Array<{ id: number; license_key: string; status?: string; pivot?: { status?: string } }>;
    }>
  >([]);
  const [loadingDevices, setLoadingDevices] = useState(false);

  const currentDeviceId = getDeviceId();
  const isSuspended = reasonStatus === 'license_suspended';
  const isExpired = reasonStatus === 'license_expired';
  const freeLicenses = (availableLicenses || []).filter((l) => l.available_spot > 0 && Boolean(l.license_key));

  async function loadDevices() {
    setLoadingDevices(true);
    try {
      setDevices(await api.getLicensedDevices());
    } catch {
      // Ignore if none
    } finally {
      setLoadingDevices(false);
    }
  }

  useEffect(() => {
    if (showDevices) {
      void loadDevices();
    }
  }, [showDevices]);

  async function activateKey(licenseKey: string) {
    setBusy(true);
    setError(null);
    try {
      await api.activateLicense(licenseKey.trim());
      onActivated();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'device_limit_reached') {
        setShowDevices(true);
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Activation failed');
      }
    } finally {
      setBusy(false);
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    void activateKey(key);
  }

  async function replaceDevice(deviceId: number, licenseId: number) {
    setBusy(true);
    setError(null);
    try {
      await api.suspendAndActivate(deviceId, licenseId);
      onActivated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to replace device');
    } finally {
      setBusy(false);
    }
  }

  // Only show other devices that actually hold an active license slot to replace
  const replaceableDevices = devices.filter((d) => {
    if (d.extra_id === currentDeviceId) return false;
    return Boolean(d.licenses?.some((l) => l.status === 'active' || l.pivot?.status === 'active'));
  });

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 dark:bg-slate-950 p-4">
      <div className="w-full max-w-md ri-modal p-6 sm:p-8 space-y-5">
        <div className="flex items-center gap-3">
          <div
            className={`h-11 w-11 rounded-xl flex items-center justify-center shrink-0 ${
              isSuspended
                ? 'bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300'
                : 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'
            }`}
          >
            {isSuspended ? <AlertTriangle className="h-5 w-5" /> : <KeyRound className="h-5 w-5" />}
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">{t(lang, 'activateLicense')}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {reasonMessage || t(lang, 'licenseHelp')}
            </p>
          </div>
        </div>

        {(isExpired || isSuspended) && (
          <div
            className={`rounded-xl border px-3 py-2.5 text-xs ${
              isSuspended
                ? 'bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
                : 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
            }`}
          >
            {reasonMessage || (isSuspended ? 'Your license is currently suspended.' : 'Your license has expired. Enter a new key below.')}
          </div>
        )}

        {/* 1-click activation when the user already owns an active license with free device slots */}
        {!isSuspended && freeLicenses.length > 0 && (
          <div className="space-y-2 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 p-3.5">
            <div className="text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4" />
              {lang === 'fr'
                ? 'Licence active disponible sur votre compte'
                : lang === 'ar'
                  ? 'لديك ترخيص نشط متاح على حسابك'
                  : 'Active license available on your account'}
            </div>
            {freeLicenses.map((lic) => (
              <div key={lic.id} className="flex items-center justify-between gap-2 pt-1">
                <div className="min-w-0">
                  <div className="text-xs font-bold uppercase text-slate-900 dark:text-white">
                    {lic.plan || 'Standard'}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300">
                    {lic.available_spot}{' '}
                    {lang === 'fr' ? 'place(s) libre(s)' : lang === 'ar' ? 'مقعد متاح' : 'free slot(s)'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => lic.license_key && void activateKey(lic.license_key)}
                  className="shrink-0 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5"
                >
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {lang === 'fr' ? 'Activer cet appareil' : lang === 'ar' ? 'تفعيل هذا الجهاز' : 'Use on this device'}
                </button>
              </div>
            ))}
          </div>
        )}

        {!isSuspended && (
          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">{t(lang, 'licenseKey')}</label>
              <input
                type="text"
                required
                placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
                value={key}
                onChange={(e) => setKey(e.target.value)}
                className="ri-input py-2.5 font-mono uppercase"
              />
            </div>

            <button
              type="submit"
              disabled={busy || !key.trim()}
              className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold py-2.5 text-sm flex items-center justify-center gap-2"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {t(lang, 'activate')}
            </button>
          </form>
        )}

        {showDevices && (loadingDevices || replaceableDevices.length > 0) && (
          <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-4">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Smartphone className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              {lang === 'fr'
                ? 'Appareils actifs sur votre licence (remplacer un appareil)'
                : lang === 'ar'
                  ? 'الأجهزة النشطة على ترخيصك (استبدال جهاز)'
                  : 'Active devices on your license (replace a device)'}
            </div>
            {loadingDevices ? (
              <div className="flex justify-center py-4">
                <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
              </div>
            ) : (
              <div className="space-y-2">
                {replaceableDevices.map((d) => {
                  const activeLic =
                    d.licenses?.find((l) => l.status === 'active' || l.pivot?.status === 'active') || d.licenses?.[0];
                  return (
                    <div
                      key={d.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                          {formatDeviceLabel(d.device_name, d.extra_id)}
                        </div>
                        <div className="text-[11px] text-slate-400">{d.os || 'device'}</div>
                      </div>
                      {activeLic && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void replaceDevice(d.id, activeLic.id)}
                          className="shrink-0 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white px-2.5 py-1.5 text-[11px] font-semibold"
                        >
                          {lang === 'fr' ? 'Remplacer' : lang === 'ar' ? 'استبدال' : 'Replace'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 px-3 py-2 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 pt-2"
        >
          <LogOut className="h-3.5 w-3.5" />
          {t(lang, 'logout')}
        </button>
      </div>
    </div>
  );
}
