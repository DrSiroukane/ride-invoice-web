import { useEffect, useState } from 'react';
import { Download, FileCheck, FileText, Loader2, Receipt, RefreshCw, TrendingUp } from 'lucide-react';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import type { DashboardSummary, UiLang } from '../types';

interface Props {
  lang: UiLang;
  planBadge?: string | null;
  onNavigate: (tab: 'documents' | 'calculator' | 'clients' | 'profile') => void;
}

export function DashboardTab({ lang, planBadge, onNavigate }: Props) {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      setSummary(await api.getDashboardSummary());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function exportCsv() {
    setExporting(true);
    try {
      const blob = await api.downloadAccountingCsv();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ride-invoice-accounting-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV export failed');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="ri-heading">{t(lang, 'navDashboard')}</h2>
          {planBadge && (
            <span className="mt-1 inline-block rounded-full bg-emerald-100 dark:bg-emerald-950 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 uppercase">
              {planBadge}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={exportCsv}
            disabled={exporting}
            className="inline-flex items-center gap-1.5 ri-btn-outline px-3 py-2 text-xs font-semibold"
          >
            {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {t(lang, 'exportCsv')}
          </button>
          <button
            type="button"
            onClick={load}
            className="ri-btn-outline p-2"
            aria-label="Refresh"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 p-3 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {loading && !summary ? (
        <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-emerald-600" /></div>
      ) : summary && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiCard label={t(lang, 'revenueHt')} value={`${summary.revenue.total_ht.toFixed(2)} €`} accent="text-slate-900 dark:text-white" />
            <KpiCard label={t(lang, 'collected')} value={`${summary.revenue.collected_ttc.toFixed(2)} €`} accent="text-emerald-700 dark:text-emerald-400" />
            <KpiCard label={t(lang, 'expenses')} value={`${summary.expenses.total_ht.toFixed(2)} €`} accent="text-rose-600 dark:text-rose-400" />
            <KpiCard label={t(lang, 'netProfit')} value={`${summary.net_profit_ht.toFixed(2)} €`} accent="text-emerald-700 dark:text-emerald-400" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 p-4 flex items-center justify-between">
              <div>
                <div className="text-xs font-medium text-amber-800 dark:text-amber-300">{t(lang, 'unpaid')}</div>
                <div className="text-2xl font-bold text-amber-900 dark:text-amber-200 mt-1">{summary.revenue.unpaid_ttc.toFixed(2)} €</div>
              </div>
              <TrendingUp className="h-8 w-8 text-amber-600/60 dark:text-amber-400/50" />
            </div>

            <div className="ri-card p-4 grid grid-cols-3 gap-2 text-center">
              <button type="button" onClick={() => onNavigate('documents')} className="rounded-xl p-2 hover:bg-slate-50 dark:hover:bg-slate-800">
                <FileCheck className="h-5 w-5 mx-auto text-emerald-600 dark:text-emerald-400" />
                <div className="text-lg font-bold text-slate-900 dark:text-white mt-1">{summary.document_counts.order_forms}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{t(lang, 'filterOrders')}</div>
              </button>
              <button type="button" onClick={() => onNavigate('documents')} className="rounded-xl p-2 hover:bg-slate-50 dark:hover:bg-slate-800">
                <FileText className="h-5 w-5 mx-auto text-sky-600 dark:text-sky-400" />
                <div className="text-lg font-bold text-slate-900 dark:text-white mt-1">{summary.document_counts.quotes}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{t(lang, 'filterQuotes')}</div>
              </button>
              <button type="button" onClick={() => onNavigate('documents')} className="rounded-xl p-2 hover:bg-slate-50 dark:hover:bg-slate-800">
                <Receipt className="h-5 w-5 mx-auto text-indigo-600 dark:text-indigo-400" />
                <div className="text-lg font-bold text-slate-900 dark:text-white mt-1">{summary.document_counts.invoices}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{t(lang, 'filterInvoices')}</div>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigate('documents')}
              className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 text-sm font-semibold"
            >
              + {t(lang, 'generateBon')}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              className="ri-btn-outline px-4 py-2.5 text-sm font-semibold"
            >
              {t(lang, 'navProfile')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function KpiCard({ label, value, accent }: { label: string; value: string; accent: string }) {
  return (
    <div className="ri-card p-4">
      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</div>
      <div className={`text-xl font-bold mt-1 ${accent}`}>{value}</div>
    </div>
  );
}
