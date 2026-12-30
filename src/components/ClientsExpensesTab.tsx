import { useEffect, useState } from 'react';
import { Archive, CheckCircle2, FileText, Loader2, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import type { InvoiceClient, RideExpense, UiLang } from '../types';
import { ConfirmModal } from './ConfirmModal';

interface Props {
  lang: UiLang;
}

type PendingAction =
  | { kind: 'client'; client: InvoiceClient }
  | { kind: 'expense'; expense: RideExpense };

export function ClientsExpensesTab({ lang }: Props) {
  const [subTab, setSubTab] = useState<'clients' | 'expenses'>('clients');
  const [clientView, setClientView] = useState<'active' | 'archived'>('active');
  const [clients, setClients] = useState<InvoiceClient[]>([]);
  const [archivedCount, setArchivedCount] = useState(0);
  const [expenses, setExpenses] = useState<RideExpense[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyConfirm, setBusyConfirm] = useState(false);
  const [restoringId, setRestoringId] = useState<number | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cCompany, setCCompany] = useState('');

  const [eCategory, setECategory] = useState('fuel');
  const [eDate, setEDate] = useState(new Date().toISOString().slice(0, 10));
  const [eVendor, setEVendor] = useState('');
  const [eAmountHt, setEAmountHt] = useState('');
  const [eVat, setEVat] = useState('0');

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3500);
  }

  async function load(view = clientView) {
    setLoading(true);
    setError(null);
    try {
      const [clMeta, ex] = await Promise.all([
        api.getClientsWithMeta('', view === 'archived' ? '1' : '0'),
        api.getExpenses(),
      ]);
      setClients(clMeta.clients);
      setArchivedCount(clMeta.archivedCount);
      setExpenses(ex);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load data');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load(clientView);
  }, [clientView]);

  async function addClient(e: React.FormEvent) {
    e.preventDefault();
    if (!cName.trim()) return;
    setError(null);
    try {
      await api.createClient({
        type: cCompany.trim() ? 'company' : 'individual',
        name: cName.trim(),
        company_name: cCompany.trim() || null,
        phone: cPhone.trim() || null,
        email: cEmail.trim() || null,
      });
      setCName('');
      setCPhone('');
      setCEmail('');
      setCCompany('');
      if (clientView !== 'active') {
        setClientView('active');
      } else {
        await load('active');
      }
      showToast(t(lang, 'saved'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add client');
    }
  }

  async function addExpense(e: React.FormEvent) {
    e.preventDefault();
    if (!eAmountHt) return;
    setError(null);
    try {
      await api.createExpense({
        category: eCategory,
        expense_date: eDate,
        vendor: eVendor.trim() || undefined,
        amount_ht: Number(eAmountHt),
        vat_amount: Number(eVat) || 0,
      });
      setEVendor('');
      setEAmountHt('');
      setEVat('0');
      await load();
      showToast(t(lang, 'saved'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add expense');
    }
  }

  async function confirmPendingAction() {
    if (!pendingAction) return;
    setBusyConfirm(true);
    setError(null);
    try {
      if (pendingAction.kind === 'client') {
        const res = await api.deleteClient(pendingAction.client.id);
        showToast(res.action === 'archived' ? t(lang, 'clientArchivedToast') : t(lang, 'clientDeletedToast'));
      } else {
        await api.deleteExpense(pendingAction.expense.id);
        showToast(t(lang, 'saved'));
      }
      setPendingAction(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusyConfirm(false);
    }
  }

  async function restoreClient(client: InvoiceClient) {
    setRestoringId(client.id);
    setError(null);
    try {
      await api.restoreClient(client.id);
      showToast(t(lang, 'clientRestoredToast'));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restore failed');
    } finally {
      setRestoringId(null);
    }
  }

  const pendingClientHasDocs =
    pendingAction?.kind === 'client' && (pendingAction.client.documents_count ?? 0) > 0;

  return (
    <div className="space-y-4">
      {pendingAction && (
        <ConfirmModal
          lang={lang}
          variant={pendingClientHasDocs ? 'archive' : 'danger'}
          busy={busyConfirm}
          title={
            pendingAction.kind === 'expense'
              ? t(lang, 'confirmDeleteExpenseTitle')
              : pendingClientHasDocs
                ? t(lang, 'confirmArchiveClientTitle')
                : t(lang, 'confirmDeleteClientTitle')
          }
          message={
            pendingAction.kind === 'expense'
              ? `${pendingAction.expense.vendor || pendingAction.expense.category.toUpperCase()} (${pendingAction.expense.amount_ttc.toFixed(2)} ${pendingAction.expense.currency}) — ${t(lang, 'confirmDeleteExpenseBody')}`
              : pendingClientHasDocs
                ? `${pendingAction.client.company_name || pendingAction.client.name} (${pendingAction.client.documents_count} docs) — ${t(lang, 'confirmArchiveClientBody')}`
                : `${pendingAction.client.company_name || pendingAction.client.name} — ${t(lang, 'confirmDeleteClientBody')}`
          }
          confirmLabel={pendingClientHasDocs ? t(lang, 'archive') : t(lang, 'deleteLabel')}
          onCancel={() => setPendingAction(null)}
          onConfirm={() => void confirmPendingAction()}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSubTab('clients')}
            className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
              subTab === 'clients' ? 'bg-emerald-600 text-white' : 'ri-btn-outline'
            }`}
          >
            {t(lang, 'navClients')} ({clients.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('expenses')}
            className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
              subTab === 'expenses' ? 'bg-emerald-600 text-white' : 'ri-btn-outline'
            }`}
          >
            {t(lang, 'navExpenses')} ({expenses.length})
          </button>
        </div>

        {subTab === 'clients' && (
          <div className="flex gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setClientView('active')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                clientView === 'active'
                  ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {t(lang, 'activeClients')}
            </button>
            <button
              type="button"
              onClick={() => setClientView('archived')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition ${
                clientView === 'archived'
                  ? 'bg-white dark:bg-slate-700 text-amber-700 dark:text-amber-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Archive className="h-3.5 w-3.5" />
              {t(lang, 'archivedClients')} ({archivedCount})
            </button>
          </div>
        )}
      </div>

      {toast && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 p-3 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4" />
          {toast}
        </div>
      )}
      {error && (
        <div className="rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 p-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {subTab === 'clients' ? (
        <div className="space-y-4">
          {clientView === 'active' && (
            <form onSubmit={addClient} className="ri-card p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input type="text" required autoComplete="off" placeholder={t(lang, 'clientName')} value={cName} onChange={(e) => setCName(e.target.value)} className="ri-input" />
              <input type="tel" autoComplete="off" placeholder={t(lang, 'clientPhone')} value={cPhone} onChange={(e) => setCPhone(e.target.value)} className="ri-input" />
              <input type="email" placeholder={t(lang, 'email')} value={cEmail} onChange={(e) => setCEmail(e.target.value)} className="ri-input" />
              <input type="text" placeholder={t(lang, 'companyName')} value={cCompany} onChange={(e) => setCCompany(e.target.value)} className="ri-input" />
              <button
                type="submit"
                className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 text-xs font-semibold"
              >
                <Plus className="h-4 w-4" />
                {t(lang, 'addClient')}
              </button>
            </form>
          )}

          {loading ? (
            <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-emerald-600" /></div>
          ) : clients.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              {clientView === 'archived' ? t(lang, 'noArchivedClients') : t(lang, 'noDocuments')}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {clients.map((c) => {
                const docCount = c.documents_count ?? 0;
                const isArchivedView = clientView === 'archived';
                return (
                  <div key={c.id} className="ri-card p-3.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                          {c.company_name || c.name}
                        </span>
                        {docCount > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                            <FileText className="h-3 w-3" />
                            {docCount}
                          </span>
                        )}
                        {(c._offline_pending || c.id < 0) && (
                          <span className="whitespace-nowrap rounded-full bg-amber-100 dark:bg-amber-950 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                            {t(lang, 'offlinePendingBadge')}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {[c.company_name ? c.name : null, c.phone, c.email].filter(Boolean).join(' · ') || '—'}
                      </div>
                    </div>

                    {isArchivedView ? (
                      <button
                        type="button"
                        disabled={restoringId === c.id}
                        onClick={() => void restoreClient(c)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-2.5 py-1.5 text-xs font-semibold shrink-0"
                      >
                        {restoringId === c.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                        {t(lang, 'restore')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setPendingAction({ kind: 'client', client: c })}
                        title={docCount > 0 ? t(lang, 'archive') : t(lang, 'deleteLabel')}
                        className={`rounded-lg p-1.5 shrink-0 transition ${
                          docCount > 0
                            ? 'text-slate-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/50'
                            : 'text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50'
                        }`}
                      >
                        {docCount > 0 ? <Archive className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <form onSubmit={addExpense} className="ri-card p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select value={eCategory} onChange={(e) => setECategory(e.target.value)} className="ri-input">
              <option value="fuel">Carburant / Fuel</option>
              <option value="toll">Péages / Tolls</option>
              <option value="leasing">Loyer / Leasing</option>
              <option value="insurance">Assurance / Insurance</option>
              <option value="maintenance">Entretien / Maintenance</option>
              <option value="platform_fee">Commission plateforme</option>
              <option value="other">Autre / Other</option>
            </select>
            <input
              type="date"
              value={eDate}
              onChange={(e) => setEDate(e.target.value)}
              onClick={(e) => {
                try {
                  (e.currentTarget as HTMLInputElement).showPicker?.();
                } catch {}
              }}
              className="ri-input cursor-pointer"
            />
            <input type="text" placeholder="Vendor (TotalEnergies…)" value={eVendor} onChange={(e) => setEVendor(e.target.value)} className="sm:col-span-2 ri-input" />
            <input type="number" step="0.01" required placeholder="Amount HT (€)" value={eAmountHt} onChange={(e) => setEAmountHt(e.target.value)} className="ri-input" />
            <input type="number" step="0.01" placeholder="VAT / TVA (€)" value={eVat} onChange={(e) => setEVat(e.target.value)} className="ri-input" />
            <button
              type="submit"
              className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 text-xs font-semibold"
            >
              <Plus className="h-4 w-4" />
              {t(lang, 'addExpense')}
            </button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {expenses.map((ex) => (
              <div key={ex.id} className="ri-card p-3.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-slate-900 dark:text-white truncate flex flex-wrap items-center gap-1.5">
                    <span>{ex.vendor || ex.category.toUpperCase()}</span>
                    <span className="text-xs font-normal text-slate-400">· {ex.expense_date}</span>
                    {(ex._offline_pending || ex.id < 0) && (
                      <span className="whitespace-nowrap rounded-full bg-amber-100 dark:bg-amber-950 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                        {t(lang, 'offlinePendingBadge')}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-rose-600 dark:text-rose-400 font-semibold">{ex.amount_ttc.toFixed(2)} {ex.currency} TTC</div>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingAction({ kind: 'expense', expense: ex })}
                  title={t(lang, 'deleteLabel')}
                  className="rounded-lg p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50 shrink-0"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
