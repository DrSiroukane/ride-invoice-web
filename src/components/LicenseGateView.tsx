import { useEffect, useState } from 'react';
import { AlertTriangle, KeyRound, Loader2, LogOut, Smartphone } from 'lucide-react';
import { ApiError, api } from '../lib/api';
import { t } from '../lib/i18n';
import type { UiLang } from '../types';

interface Props {
  lang: UiLang;
  reasonStatus: string;
  reasonMessage?: string | null;
  onActivated: () => void;
  onLogout: () => void;
}

export function LicenseGateView({ lang, reasonStatus, reasonMessage, onActivated, onLogout }: Props) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showDevices, setShowDevices] = useState(reasonStatus === 'license_required');
  const [devices, setDevices] = useState<
    Array<{ id: number; extra_id: string; device_name?: string; os?: string; licenses?: Array<{ id: number; license_key: string; pivot?: { status?: string } }> }>
  >([]);
  const [loadingDevices, setLoadingDevices] = useState(false);

  const isSuspended = reasonStatus === 'license_suspended';
  const isExpired = reasonStatus === 'license_expired';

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

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.activateLicense(key.trim());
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

        {showDevices && (
          <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-4">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Smartphone className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              Active devices on your license
            </div>
            {loadingDevices ? (
              <div className="flex justify-center py-4"><Loader2 className="h-4 w-4 animate-spin text-emerald-600" /></div>
            ) : devices.length === 0 ? (
              <p className="text-xs text-slate-400">No active devices found.</p>
            ) : (
              <div className="space-y-2">
                {devices.map((d) => {
                  const activeLic = d.licenses?.find((l) => l.pivot?.status === 'active') || d.licenses?.[0];
                  return (
                    <div key={d.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">{d.device_name || d.extra_id}</div>
                        <div className="text-[11px] text-slate-400">{d.os || 'device'}</div>
                      </div>
                      {activeLic && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => replaceDevice(d.id, activeLic.id)}
                          className="shrink-0 rounded-lg bg-amber-600 hover:bg-amber-700 text-white px-2.5 py-1.5 text-[11px] font-semibold"
                        >
                          Replace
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
