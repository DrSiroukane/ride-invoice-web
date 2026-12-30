import { useState } from 'react';
import { Calculator, CheckCircle2, Loader2 } from 'lucide-react';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import type { FareEstimate, UiLang } from '../types';

interface Props {
  lang: UiLang;
}

export function CalculatorTab({ lang }: Props) {
  const [mode, setMode] = useState<'transfer' | 'hourly'>('transfer');
  const [distance, setDistance] = useState('25');
  const [duration, setDuration] = useState('35');
  const [tolls, setTolls] = useState('0');
  const [commission, setCommission] = useState('0');
  const [estimate, setEstimate] = useState<FareEstimate | null>(null);
  const [busy, setBusy] = useState(false);
  const [savingQuote, setSavingQuote] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function calculate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const data = await api.estimateFare({
        pricing_mode: mode,
        distance_km: Number(distance) || 0,
        duration_minutes: Number(duration) || 0,
        tolls_ht: Number(tolls) || 0,
        platform_commission_percent: Number(commission) || 0,
      });
      setEstimate(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Calculation failed');
    } finally {
      setBusy(false);
    }
  }

  async function saveAsQuote() {
    if (!estimate) return;
    setSavingQuote(true);
    setError(null);
    try {
      await api.createDocument({
        type: 'quote',
        pricing_mode: estimate.pricing_mode,
        items: [
          {
            description: `${estimate.pricing_mode === 'hourly' ? 'Mise à disposition' : 'Transfert'} (${distance} km / ${duration} min)`,
            quantity: 1,
            unit_price_ht: estimate.subtotal_ht,
            vat_rate: estimate.vat_rate,
          },
        ],
      });
      setToast(t(lang, 'saved'));
      setTimeout(() => setToast(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create quote');
    } finally {
      setSavingQuote(false);
    }
  }

  return (
    <div className="space-y-4">
      <h2 className="ri-heading">{t(lang, 'navCalculator')}</h2>

      <form onSubmit={calculate} className="ri-card p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ['transfer', t(lang, 'transfer')],
              ['hourly', t(lang, 'hourly')],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setMode(val)}
              className={`rounded-xl py-2.5 text-xs font-bold border transition ${
                mode === val
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">{t(lang, 'distanceKm')}</label>
            <input type="number" step="0.5" value={distance} onChange={(e) => setDistance(e.target.value)} className="ri-input" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">{t(lang, 'durationMin')}</label>
            <input type="number" value={duration} onChange={(e) => setDuration(e.target.value)} className="ri-input" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">{t(lang, 'tollsHt')}</label>
            <input type="number" step="0.5" value={tolls} onChange={(e) => setTolls(e.target.value)} className="ri-input" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">{t(lang, 'commissionPct')}</label>
            <input type="number" step="1" value={commission} onChange={(e) => setCommission(e.target.value)} className="ri-input" />
          </div>
        </div>

        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white py-2.5 text-sm font-semibold flex items-center justify-center gap-2"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Calculator className="h-4 w-4" />}
          {t(lang, 'calculate')}
        </button>
      </form>

      {error && (
        <div className="rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 p-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {toast && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 p-3 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4" />
          {toast}
        </div>
      )}

      {estimate && (
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-5 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-center">
            <div className="ri-card p-3">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">HT</div>
              <div className="font-bold text-slate-900 dark:text-white">{estimate.subtotal_ht.toFixed(2)} €</div>
            </div>
            <div className="ri-card p-3">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">TVA ({estimate.vat_rate}%)</div>
              <div className="font-bold text-slate-900 dark:text-white">{estimate.vat_amount.toFixed(2)} €</div>
            </div>
            <div className="ri-card p-3">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">TTC</div>
              <div className="font-bold text-emerald-700 dark:text-emerald-400">{estimate.total_ttc.toFixed(2)} €</div>
            </div>
          </div>

          <div className="flex items-center justify-between text-sm px-1">
            <span className="text-slate-600 dark:text-slate-300">{t(lang, 'netProfit')}</span>
            <span className="font-bold text-emerald-800 dark:text-emerald-300">
              {estimate.estimated_net_profit.toFixed(2)} € ({estimate.margin_percent.toFixed(1)}%)
            </span>
          </div>

          <button
            type="button"
            disabled={savingQuote}
            onClick={saveAsQuote}
            className="w-full rounded-xl bg-slate-900 dark:bg-emerald-600 hover:opacity-90 text-white py-2.5 text-xs font-semibold flex items-center justify-center gap-2"
          >
            {savingQuote && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {t(lang, 'saveAsQuote')}
          </button>
        </div>
      )}
    </div>
  );
}
