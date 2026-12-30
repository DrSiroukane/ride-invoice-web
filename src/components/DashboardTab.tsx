import { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Calculator,
  CalendarClock,
  CheckCircle2,
  Circle,
  Download,
  Eye,
  FileCheck,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Loader2,
  Plane,
  Receipt,
  RefreshCw,
  TrendingUp,
} from 'lucide-react';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import type { DashboardSummary, UiLang, UpcomingRide } from '../types';
import { PdfPreviewModal } from './PdfPreviewModal';

type PeriodKey = 'this_month' | 'last_month' | 'this_year';

interface Props {
  lang: UiLang;
  planBadge?: string | null;
  onNavigate: (tab: 'documents' | 'calculator' | 'clients' | 'profile') => void;
  onQuickCreate: (docType: 'order_form' | 'quote' | 'invoice') => void;
}

function getPeriodRange(period: PeriodKey): { from: string; to: string } {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  if (period === 'last_month') {
    const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const last = new Date(now.getFullYear(), now.getMonth(), 0);
    return { from: fmt(first), to: fmt(last) };
  }
  if (period === 'this_year') {
    const first = new Date(now.getFullYear(), 0, 1);
    const last = new Date(now.getFullYear(), 11, 31);
    return { from: fmt(first), to: fmt(last) };
  }
  const first = new Date(now.getFullYear(), now.getMonth(), 1);
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  return { from: fmt(first), to: fmt(last) };
}

export function DashboardTab({ lang, planBadge, onNavigate, onQuickCreate }: Props) {
  const [period, setPeriod] = useState<PeriodKey>('this_month');
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [busyPdfId, setBusyPdfId] = useState<number | null>(null);
  const [preview, setPreview] = useState<{ id: number; base: string; html: string; title: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const range = useMemo(() => getPeriodRange(period), [period]);

  async function load(p = range) {
    setLoading(true);
    setError(null);
    try {
      setSummary(await api.getDashboardSummary(p.from, p.to));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load(range);
  }, [range]);

  async function exportCsv() {
    setExporting(true);
    try {
      const blob = await api.downloadAccountingCsv(range.from, range.to);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ride-invoice-accounting-${range.from}_${range.to}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV export failed');
    } finally {
      setExporting(false);
    }
  }

  async function openUpcomingPdf(ride: UpcomingRide) {
    setBusyPdfId(ride.id);
    setError(null);
    try {
      const base = ride.document_number || `${ride.type}_${ride.id}`;
      const html = await api.fetchDocumentHtml(ride.id);
      setPreview({ id: ride.id, base, html, title: ride.document_number || `${ride.type.toUpperCase()} #${ride.id}` });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF preview failed');
    } finally {
      setBusyPdfId(null);
    }
  }

  const showOnboarding =
    summary?.onboarding && (!summary.onboarding.has_company_profile || !summary.onboarding.has_documents);

  const channels = Object.entries(summary?.revenue.by_channel ?? {});
  const totalChannelHt = channels.reduce((acc, [, v]) => acc + Math.max(0, v.total_ht), 0);

  const expenseCats = Object.entries(summary?.expenses.by_category ?? {});
  const totalExpCat = expenseCats.reduce((acc, [, v]) => acc + Math.max(0, v), 0);

  return (
    <div className="space-y-5">
      {preview && (
        <PdfPreviewModal
          lang={lang}
          html={preview.html}
          title={preview.title}
          onFetchPdf={() => api.fetchDocumentPdf(preview.id, preview.base)}
          onClose={() => setPreview(null)}
        />
      )}

      {/* Header + Period Pills + CSV */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="ri-heading">{t(lang, 'navDashboard')}</h2>
          {planBadge && (
            <span className="mt-1 inline-block rounded-full bg-emerald-100 dark:bg-emerald-950 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 uppercase">
              {planBadge}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
            {(
              [
                ['this_month', t(lang, 'periodThisMonth')],
                ['last_month', t(lang, 'periodLastMonth')],
                ['this_year', t(lang, 'periodThisYear')],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPeriod(key)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                  period === key
                    ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={exportCsv}
            disabled={exporting}
            className="inline-flex items-center gap-1.5 ri-btn-outline px-3 py-2 text-xs font-semibold"
          >
            {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            <span className="hidden sm:inline">{t(lang, 'exportCsv')}</span>
          </button>
          <button type="button" onClick={() => void load()} className="ri-btn-outline p-2" aria-label="Refresh">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* UpDrive-Style Quick Actions Hero Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <button
          type="button"
          onClick={() => onNavigate('calculator')}
          className="rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white p-3.5 text-start transition shadow-xs flex flex-col justify-between gap-2"
        >
          <Calculator className="h-5 w-5" />
          <div className="text-xs sm:text-sm font-bold leading-snug">{t(lang, 'quickCalculate')}</div>
        </button>
        <button
          type="button"
          onClick={() => onQuickCreate('order_form')}
          className="ri-card hover:border-emerald-400 dark:hover:border-emerald-600 p-3.5 text-start transition flex flex-col justify-between gap-2"
        >
          <FileCheck2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
          <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-snug">{t(lang, 'quickBon')}</div>
        </button>
        <button
          type="button"
          onClick={() => onQuickCreate('quote')}
          className="ri-card hover:border-emerald-400 dark:hover:border-emerald-600 p-3.5 text-start transition flex flex-col justify-between gap-2"
        >
          <FileText className="h-5 w-5 text-sky-600 dark:text-sky-400" />
          <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-snug">{t(lang, 'quickQuote')}</div>
        </button>
        <button
          type="button"
          onClick={() => onQuickCreate('invoice')}
          className="ri-card hover:border-emerald-400 dark:hover:border-emerald-600 p-3.5 text-start transition flex flex-col justify-between gap-2"
        >
          <FileSpreadsheet className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
          <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-snug">{t(lang, 'quickInvoice')}</div>
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 p-3 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Guided First-Time Setup Checklist */}
      {showOnboarding && summary?.onboarding && (
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 space-y-2.5">
          <div className="text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
            {t(lang, 'onboardingTitle')}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              className="ri-card p-3 flex items-center gap-2.5 text-start hover:border-emerald-400 transition"
            >
              {summary.onboarding.has_company_profile ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              ) : (
                <Circle className="h-4 w-4 text-slate-400 shrink-0" />
              )}
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">{t(lang, 'onboardingStep1')}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('calculator')}
              className="ri-card p-3 flex items-center gap-2.5 text-start hover:border-emerald-400 transition"
            >
              <Calculator className="h-4 w-4 text-emerald-600 shrink-0" />
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">{t(lang, 'onboardingStep2')}</span>
            </button>
            <button
              type="button"
              onClick={() => onQuickCreate('order_form')}
              className="ri-card p-3 flex items-center gap-2.5 text-start hover:border-emerald-400 transition"
            >
              {summary.onboarding.has_documents ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              ) : (
                <Circle className="h-4 w-4 text-slate-400 shrink-0" />
              )}
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">{t(lang, 'onboardingStep3')}</span>
            </button>
          </div>
        </div>
      )}

      {loading && !summary ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
        </div>
      ) : (
        summary && (
          <>
            {/* KPI Grid */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <KpiCard label={t(lang, 'revenueHt')} value={`${summary.revenue.total_ht.toFixed(2)} €`} accent="text-slate-900 dark:text-white" />
              <KpiCard label={t(lang, 'collected')} value={`${summary.revenue.collected_ttc.toFixed(2)} €`} accent="text-emerald-700 dark:text-emerald-400" />
              <KpiCard label={t(lang, 'expenses')} value={`${summary.expenses.total_ht.toFixed(2)} €`} accent="text-rose-600 dark:text-rose-400" />
              <KpiCard
                label={t(lang, 'netProfit')}
                value={`${summary.net_profit_ht.toFixed(2)} €`}
                accent={summary.net_profit_ht >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}
              />
            </div>

            {/* Upcoming Rides Agenda (Prochaines courses) */}
            <div className="ri-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  <CalendarClock className="h-4 w-4" />
                  {t(lang, 'upcomingRides')}
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('documents')}
                  className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                >
                  {t(lang, 'navDocuments')} →
                </button>
              </div>

              {!summary.upcoming_rides || summary.upcoming_rides.length === 0 ? (
                <div className="text-xs text-slate-500 dark:text-slate-400 py-2">{t(lang, 'noUpcomingRides')}</div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {summary.upcoming_rides.map((ride) => (
                    <div key={ride.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-bold text-emerald-700 dark:text-emerald-400">
                            {new Date(ride.ride_date).toLocaleString(lang === 'fr' ? 'fr-FR' : undefined, {
                              day: '2-digit',
                              month: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {ride.client_name || ride.document_number || `#${ride.id}`}
                          </span>
                          {ride.flight_number && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 dark:bg-sky-950 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                              <Plane className="h-3 w-3" />
                              {ride.flight_number}
                            </span>
                          )}
                        </div>
                        {(ride.pickup_address || ride.dropoff_address) && (
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {ride.pickup_address || '—'} → {ride.dropoff_address || '—'}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={busyPdfId === ride.id}
                        onClick={() => void openUpcomingPdf(ride)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 dark:bg-emerald-950 hover:bg-emerald-100 dark:hover:bg-emerald-900 text-emerald-700 dark:text-emerald-300 px-2.5 py-1.5 text-xs font-semibold shrink-0"
                      >
                        {busyPdfId === ride.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
                        PDF
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Unpaid + Document Counts */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 p-4 flex items-center justify-between">
                <div>
                  <div className="text-xs font-medium text-amber-800 dark:text-amber-300">{t(lang, 'unpaid')}</div>
                  <div className="text-2xl font-bold text-amber-900 dark:text-amber-200 mt-1">
                    {summary.revenue.unpaid_ttc.toFixed(2)} €
                  </div>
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

            {/* Private vs Platforms + Expenses by Category Breakdown */}
            {(channels.length > 0 || expenseCats.length > 0) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {channels.length > 0 && (
                  <div className="ri-card p-4 space-y-2.5">
                    <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {t(lang, 'revenueByChannel')}
                    </div>
                    {channels.map(([channel, stats]) => {
                      const pct = totalChannelHt > 0 ? Math.round((Math.max(0, stats.total_ht) / totalChannelHt) * 100) : 0;
                      return (
                        <div key={channel} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="font-semibold capitalize text-slate-700 dark:text-slate-200">
                              {channel} ({stats.count})
                            </span>
                            <span className="font-bold text-slate-900 dark:text-white">
                              {stats.total_ht.toFixed(2)} € ({pct}%)
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div className="h-full bg-emerald-600 rounded-full" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {expenseCats.length > 0 && (
                  <div className="ri-card p-4 space-y-2.5">
                    <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {t(lang, 'expensesByCategory')}
                    </div>
                    {expenseCats.map(([cat, amount]) => {
                      const pct = totalExpCat > 0 ? Math.round((Math.max(0, amount) / totalExpCat) * 100) : 0;
                      return (
                        <div key={cat} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="font-semibold capitalize text-slate-700 dark:text-slate-200">
                              {cat.replace('_', ' ')}
                            </span>
                            <span className="font-bold text-rose-600 dark:text-rose-400">
                              {amount.toFixed(2)} € ({pct}%)
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div className="h-full bg-rose-500 rounded-full" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onNavigate('profile')}
                className="inline-flex items-center gap-1.5 ri-btn-outline px-4 py-2 text-xs font-semibold"
              >
                <Building2 className="h-4 w-4" />
                {t(lang, 'navProfile')}
              </button>
            </div>
          </>
        )
      )}
    </div>
  );
}

function KpiCard({ label, value, accent }: { label: string; value: string; accent: string }) {
  return (
    <div className="ri-card p-4">
      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</div>
      <div className={`text-lg sm:text-xl font-bold mt-1 ${accent}`}>{value}</div>
    </div>
  );
}
