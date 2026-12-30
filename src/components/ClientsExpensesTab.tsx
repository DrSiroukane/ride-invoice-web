import { useEffect, useState } from 'react';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import type { InvoiceClient, RideExpense, UiLang } from '../types';

interface Props {
  lang: UiLang;
}

export function ClientsExpensesTab({ lang }: Props) {
  const [subTab, setSubTab] = useState<'clients' | 'expenses'>('clients');
  const [clients, setClients] = useState<InvoiceClient[]>([]);
  const [expenses, setExpenses] = useState<RideExpense[]>([]);
  const [loading, setLoading] = useState(true);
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

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [cl, ex] = await Promise.all([api.getClients(), api.getExpenses()]);
      setClients(cl);
      setExpenses(ex);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load data');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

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
      await load();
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
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add expense');
    }
  }

  return (
    <div className="space-y-4">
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

      {error && (
        <div className="rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 p-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {subTab === 'clients' ? (
        <div className="space-y-4">
          <form onSubmit={addClient} className="ri-card p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input type="text" required placeholder={t(lang, 'clientName')} value={cName} onChange={(e) => setCName(e.target.value)} className="ri-input" />
            <input type="tel" placeholder={t(lang, 'clientPhone')} value={cPhone} onChange={(e) => setCPhone(e.target.value)} className="ri-input" />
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

          {loading ? (
            <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-emerald-600" /></div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {clients.map((c) => (
                <div key={c.id} className="ri-card p-3.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-slate-900 dark:text-white truncate">{c.company_name || c.name}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {[c.company_name ? c.name : null, c.phone, c.email].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => { await api.deleteClient(c.id); await load(); }}
                    className="rounded-lg p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50 shrink-0"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <form onSubmit={addExpense} className="ri-card p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select value={eCategory} onChange={(e) => setECategory(e.target.value)} className="ri-input">
              <option value="fuel">Fuel / Carburant</option>
              <option value="tolls">Tolls / Péages</option>
              <option value="parking">Parking</option>
              <option value="maintenance">Maintenance</option>
              <option value="insurance">Insurance / Assurance</option>
              <option value="washing">Wash / Lavage</option>
              <option value="other">Other / Autre</option>
            </select>
            <input type="date" value={eDate} onChange={(e) => setEDate(e.target.value)} className="ri-input" />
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
                  <div className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                    {ex.vendor || ex.category.toUpperCase()} <span className="text-xs font-normal text-slate-400">· {ex.expense_date}</span>
                  </div>
                  <div className="text-xs text-rose-600 dark:text-rose-400 font-semibold">{ex.amount_ttc.toFixed(2)} {ex.currency} TTC</div>
                </div>
                <button
                  type="button"
                  onClick={async () => { await api.deleteExpense(ex.id); await load(); }}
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
