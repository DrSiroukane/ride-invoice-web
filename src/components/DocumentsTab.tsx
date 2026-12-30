import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  FileDown,
  Link2,
  Link2Off,
  Loader2,
  Plus,
  RefreshCw,
  Share2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import type { CompanyProfile, DocLang, InvoiceClient, RideDocument, RideDriver, UiLang } from '../types';
import { PdfPreviewModal } from './PdfPreviewModal';

interface Props {
  lang: UiLang;
}

export function DocumentsTab({ lang }: Props) {
  const [filter, setFilter] = useState<string>('');
  const [documents, setDocuments] = useState<RideDocument[]>([]);
  const [clients, setClients] = useState<InvoiceClient[]>([]);
  const [companies, setCompanies] = useState<CompanyProfile[]>([]);
  const [drivers, setDrivers] = useState<RideDriver[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyPdfId, setBusyPdfId] = useState<number | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ blob: Blob; filename: string; title: string } | null>(null);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3500);
  }

  async function load(type = filter) {
    setLoading(true);
    setError(null);
    try {
      const [docs, cl, comps, drvs] = await Promise.all([
        api.getDocuments(type || undefined),
        api.getClients(),
        api.getCompanies(),
        api.getDrivers(),
      ]);
      setDocuments(docs);
      setClients(cl);
      setCompanies(comps);
      setDrivers(drvs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load documents');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load(filter);
  }, [filter]);

  async function openPdf(doc: RideDocument) {
    setBusyPdfId(doc.id);
    setError(null);
    try {
      const base = doc.document_number || `${doc.type}_${doc.id}`;
      const { blob, filename } = await api.fetchDocumentPdf(doc.id, base);
      setPreview({ blob, filename, title: doc.document_number || `${doc.type.toUpperCase()} #${doc.id}` });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF preview failed');
    } finally {
      setBusyPdfId(null);
    }
  }

  async function sharePdf(doc: RideDocument) {
    setBusyPdfId(doc.id);
    setError(null);
    try {
      const base = doc.document_number || `${doc.type}_${doc.id}`;
      const { blob, filename } = await api.fetchDocumentPdf(doc.id, base);
      const file = new File([blob], filename, { type: 'application/pdf' });
      const title = doc.document_number || `${doc.type.toUpperCase()} #${doc.id}`;
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ title, files: [file] });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      if (err instanceof Error && err.name !== 'AbortError') {
        setError(err.message);
      }
    } finally {
      setBusyPdfId(null);
    }
  }

  async function shareLink(doc: RideDocument) {
    try {
      const res = await api.shareDocument(doc.id);
      if (navigator.share) {
        await navigator.share({ title: doc.document_number || `Document #${doc.id}`, url: res.share_url });
      } else {
        await navigator.clipboard.writeText(res.share_url);
        showToast(t(lang, 'linkCopied'));
      }
      await load();
    } catch (err) {
      if (err instanceof Error && err.name !== 'AbortError') setError(err.message);
    }
  }

  async function revokeLink(doc: RideDocument) {
    try {
      await api.revokeShare(doc.id);
      showToast(t(lang, 'linkRevoked'));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke link');
    }
  }

  async function runDocAction(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    }
  }

  return (
    <div className="space-y-4">
      {preview && (
        <PdfPreviewModal
          lang={lang}
          blob={preview.blob}
          filename={preview.filename}
          title={preview.title}
          onClose={() => setPreview(null)}
        />
      )}

      {showCreate && (
        <CreateDocumentModal
          lang={lang}
          clients={clients}
          companies={companies}
          drivers={drivers}
          onClose={() => setShowCreate(false)}
          onCreated={async () => {
            setShowCreate(false);
            await load();
          }}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="ri-heading">{t(lang, 'navDocuments')}</h2>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 text-xs font-semibold shadow-xs"
          >
            <Plus className="h-4 w-4" />
            {t(lang, 'newDocument')}
          </button>
          <button type="button" onClick={() => load()} className="ri-btn-outline p-2">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          { id: '', label: t(lang, 'filterAll') },
          { id: 'order_form', label: t(lang, 'filterOrders') },
          { id: 'quote', label: t(lang, 'filterQuotes') },
          { id: 'invoice', label: t(lang, 'filterInvoices') },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setFilter(item.id)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              filter === item.id
                ? 'bg-emerald-600 text-white'
                : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {toast && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-3.5 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4" />
          {toast}
        </div>
      )}
      {error && (
        <div className="rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 px-3.5 py-2 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {loading && documents.length === 0 ? (
        <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-emerald-600" /></div>
      ) : documents.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
          {t(lang, 'noDocuments')}
        </div>
      ) : (
        <div className="space-y-3">
          {documents.map((doc) => {
            const clientName =
              doc.client?.company_name || doc.client?.name || doc.client_snapshot?.company_name || doc.client_snapshot?.name;
            const clientPhone = doc.client?.phone || doc.client_snapshot?.phone;
            const isBusy = busyPdfId === doc.id;

            return (
              <div
                key={doc.id}
                className="ri-card p-4 hover:border-emerald-400 dark:hover:border-emerald-700 transition"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <button type="button" onClick={() => openPdf(doc)} className="text-start group min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900 dark:text-white group-hover:text-emerald-700 dark:group-hover:text-emerald-400">
                        {doc.document_number || `DRAFT #${doc.id}`}
                      </span>
                      <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-700 dark:text-slate-300">
                        {doc.type.replace('_', ' ')} · {doc.status}
                        {doc.document_language ? ` · ${doc.document_language}` : ''}
                      </span>
                    </div>
                    {clientName && (
                      <div className="text-sm font-medium text-slate-700 dark:text-slate-200 mt-1">
                        {clientName} {clientPhone ? <span className="text-slate-400">· {clientPhone}</span> : null}
                      </div>
                    )}
                    {(doc.pickup_address || doc.dropoff_address) && (
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {doc.pickup_address || '—'} → {doc.dropoff_address || '—'}
                      </div>
                    )}
                    {(doc.flight_number || doc.passengers > 1) && (
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {doc.passengers} pax {doc.flight_number ? `· ✈ ${doc.flight_number}` : ''}
                      </div>
                    )}
                    {(doc.seller_snapshot?.company_name || doc.company_profile?.company_name || doc.driver_name) && (
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-0.5 font-medium">
                        {[
                          doc.seller_snapshot?.company_name || doc.company_profile?.company_name,
                          doc.driver_name,
                          doc.vehicle_plate,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    )}
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => openPdf(doc)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 dark:bg-emerald-950 hover:bg-emerald-100 dark:hover:bg-emerald-900 text-emerald-700 dark:text-emerald-300 px-2.5 py-1.5 text-xs font-semibold"
                      title={t(lang, 'previewPdf')}
                    >
                      {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
                      <span className="hidden sm:inline">{t(lang, 'previewPdf')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => sharePdf(doc)}
                      className="ri-btn-outline p-1.5"
                      title={t(lang, 'sharePdf')}
                    >
                      <FileDown className="h-4 w-4" />
                    </button>
                    {doc.status !== 'cancelled' && (
                      <button
                        type="button"
                        onClick={() => shareLink(doc)}
                        className="ri-btn-outline p-1.5"
                        title={t(lang, 'shareLink')}
                      >
                        {doc.public_token ? <Link2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" /> : <Share2 className="h-4 w-4" />}
                      </button>
                    )}
                    {doc.public_token && (
                      <button
                        type="button"
                        onClick={() => revokeLink(doc)}
                        className="rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-amber-50 dark:hover:bg-amber-950/50 p-1.5 text-amber-600 dark:text-amber-400"
                        title={t(lang, 'revokeLink')}
                      >
                        <Link2Off className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                    {doc.type === 'order_form' && doc.total_ttc <= 0
                      ? (doc.ride_date ? doc.ride_date.slice(0, 16).replace('T', ' ') : 'Bon de commande')
                      : `${doc.total_ttc.toFixed(2)} ${doc.currency} TTC`}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {doc.status === 'draft' && (
                      <button
                        type="button"
                        onClick={() => runDocAction(() => api.issueDocument(doc.id))}
                        className="rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1 text-xs font-semibold"
                      >
                        {t(lang, 'issue')}
                      </button>
                    )}
                    {(doc.type === 'quote' || doc.type === 'order_form') && (
                      <button
                        type="button"
                        onClick={() => runDocAction(() => api.convertDocument(doc.id, 'invoice'))}
                        className="ri-btn-outline px-3 py-1 text-xs font-semibold"
                      >
                        {t(lang, 'toInvoice')}
                      </button>
                    )}
                    {doc.status === 'issued' && doc.type === 'invoice' && (
                      <button
                        type="button"
                        onClick={() => runDocAction(() => api.markDocumentPaid(doc.id))}
                        className="rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1 text-xs font-semibold"
                      >
                        {t(lang, 'markPaid')}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function CreateDocumentModal({
  lang,
  clients,
  companies,
  drivers,
  onClose,
  onCreated,
}: {
  lang: UiLang;
  clients: InvoiceClient[];
  companies: CompanyProfile[];
  drivers: RideDriver[];
  onClose: () => void;
  onCreated: () => Promise<void>;
}) {
  const localNow = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const defaultCompany = companies.find((c) => c.is_default) || companies[0];
  const defaultDriver = drivers.find((d) => d.is_default) || drivers[0];

  const [type, setType] = useState<'order_form' | 'quote' | 'invoice'>('order_form');
  const [pricingMode, setPricingMode] = useState<'transfer' | 'hourly'>('transfer');
  const [companyId, setCompanyId] = useState<string>(defaultCompany?.id ? String(defaultCompany.id) : '');
  const [driverId, setDriverId] = useState<string>(defaultDriver?.id ? String(defaultDriver.id) : 'custom');
  const [customDriverName, setCustomDriverName] = useState('');
  const [customDriverPhone, setCustomDriverPhone] = useState('');
  const [customVehicleLabel, setCustomVehicleLabel] = useState('');
  const [customVehiclePlate, setCustomVehiclePlate] = useState('');
  const [clientId, setClientId] = useState<string>('');
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [rideDate, setRideDate] = useState(localNow);
  const [pickup, setPickup] = useState('');
  const [dropoff, setDropoff] = useState('');
  const [passengers, setPassengers] = useState('1');
  const [flightNumber, setFlightNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [docLang, setDocLang] = useState<'' | DocLang>('');
  const [description, setDescription] = useState('');
  const [priceHt, setPriceHt] = useState('');
  const [vatRate, setVatRate] = useState('10');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isOrderForm = type === 'order_form';
  const isCustomDriver = driverId === 'custom';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const items = isOrderForm
        ? []
        : [
            {
              description: description.trim() || `${pickup} -> ${dropoff}`.trim() || 'VTC Transfer',
              quantity: 1,
              unit_price_ht: Number(priceHt),
              vat_rate: Number(vatRate || 10),
            },
          ];

      const created = await api.createDocument({
        type,
        company_profile_id: companyId ? Number(companyId) : null,
        driver_id: !isCustomDriver && driverId ? Number(driverId) : null,
        driver_name: isCustomDriver ? customDriverName.trim() || null : null,
        driver_phone: isCustomDriver ? customDriverPhone.trim() || null : null,
        vehicle_label: isCustomDriver ? customVehicleLabel.trim() || null : null,
        vehicle_plate: isCustomDriver ? customVehiclePlate.trim() || null : null,
        client_id: clientId ? Number(clientId) : null,
        client_name: !clientId ? clientName.trim() || null : null,
        client_phone: !clientId ? clientPhone.trim() || null : null,
        pricing_mode: pricingMode,
        ride_date: rideDate ? rideDate.replace('T', ' ') : null,
        pickup_address: pickup.trim() || null,
        dropoff_address: dropoff.trim() || null,
        passengers: Math.max(1, Number(passengers) || 1),
        flight_number: flightNumber.trim() || null,
        document_language: docLang || null,
        notes: notes.trim() || null,
        items,
      });

      if (isOrderForm) {
        await api.issueDocument(created.id);
      }
      await onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create document');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3">
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto ri-modal p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">{t(lang, 'newDocument')}</h3>
          <button type="button" onClick={onClose} className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="h-5 w-5 text-slate-500 dark:text-slate-400" />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['order_form', 'BON'],
                ['quote', 'DEVIS'],
                ['invoice', 'FACTURE'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setType(val)}
                className={`rounded-xl py-2 text-xs font-bold border transition ${
                  type === val
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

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
                onClick={() => setPricingMode(val)}
                className={`rounded-lg py-1.5 text-xs font-semibold border ${
                  pricingMode === val
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {companies.length > 0 && (
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">{t(lang, 'selectCompany')}</label>
              <select value={companyId} onChange={(e) => setCompanyId(e.target.value)} className="ri-input">
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.company_name} {c.is_default ? `(${t(lang, 'defaultBadge')})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">{t(lang, 'selectDriver')}</label>
            <select value={driverId} onChange={(e) => setDriverId(e.target.value)} className="ri-input">
              {drivers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} {d.vehicle_plate ? `(${d.vehicle_plate})` : ''} {d.is_default ? `· ${t(lang, 'defaultBadge')}` : ''}
                </option>
              ))}
              <option value="custom">{t(lang, 'customDriver')}</option>
            </select>
          </div>

          {isCustomDriver && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-2.5">
              <input type="text" placeholder={t(lang, 'driverName')} value={customDriverName} onChange={(e) => setCustomDriverName(e.target.value)} className="ri-input text-xs py-1.5" />
              <input type="tel" placeholder={t(lang, 'driverPhone')} value={customDriverPhone} onChange={(e) => setCustomDriverPhone(e.target.value)} className="ri-input text-xs py-1.5" />
              <input type="text" placeholder={t(lang, 'vehicleType')} value={customVehicleLabel} onChange={(e) => setCustomVehicleLabel(e.target.value)} className="ri-input text-xs py-1.5" />
              <input type="text" placeholder={t(lang, 'vehiclePlate')} value={customVehiclePlate} onChange={(e) => setCustomVehiclePlate(e.target.value)} className="ri-input text-xs py-1.5 uppercase" />
            </div>
          )}

          <div>
            <select value={clientId} onChange={(e) => setClientId(e.target.value)} className="ri-input">
              <option value="">{t(lang, 'walkIn')}</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.company_name || c.name} {c.phone ? `(${c.phone})` : ''}
                </option>
              ))}
            </select>
          </div>

          {!clientId && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input type="text" placeholder={t(lang, 'clientName')} value={clientName} onChange={(e) => setClientName(e.target.value)} className="ri-input" />
              <input type="tel" placeholder={t(lang, 'clientPhone')} value={clientPhone} onChange={(e) => setClientPhone(e.target.value)} className="ri-input" />
            </div>
          )}

          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">{t(lang, 'pickupDateTime')}</label>
            <input type="datetime-local" value={rideDate} onChange={(e) => setRideDate(e.target.value)} className="ri-input" />
          </div>

          <input type="text" placeholder={t(lang, 'pickup')} value={pickup} onChange={(e) => setPickup(e.target.value)} className="ri-input" />
          <input type="text" placeholder={t(lang, 'dropoff')} value={dropoff} onChange={(e) => setDropoff(e.target.value)} className="ri-input" />

          <div className="grid grid-cols-2 gap-2">
            <input type="number" min={1} placeholder={t(lang, 'passengers')} value={passengers} onChange={(e) => setPassengers(e.target.value)} className="ri-input" />
            <input type="text" placeholder={t(lang, 'flightNumber')} value={flightNumber} onChange={(e) => setFlightNumber(e.target.value)} className="ri-input" />
          </div>

          {!isOrderForm && (
            <>
              <input type="text" placeholder={t(lang, 'description')} value={description} onChange={(e) => setDescription(e.target.value)} className="ri-input" />
              <div className="grid grid-cols-2 gap-2">
                <input type="number" step="0.01" required placeholder={t(lang, 'priceHt')} value={priceHt} onChange={(e) => setPriceHt(e.target.value)} className="ri-input" />
                <input type="number" step="0.1" placeholder={t(lang, 'vatPct')} value={vatRate} onChange={(e) => setVatRate(e.target.value)} className="ri-input" />
              </div>
            </>
          )}

          <textarea rows={2} placeholder={t(lang, 'remarks')} value={notes} onChange={(e) => setNotes(e.target.value)} className="ri-input" />

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{t(lang, 'docLanguage')}</span>
            <div className="flex gap-1.5">
              {(
                [
                  ['', t(lang, 'defaultLang')],
                  ['fr', 'FR'],
                  ['en', 'EN'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setDocLang(val)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                    docLang === val
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div className="rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800">
              {t(lang, 'cancel')}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-4 py-2 text-xs font-semibold"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {isOrderForm ? t(lang, 'generateBon') : t(lang, 'saveDraft')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
