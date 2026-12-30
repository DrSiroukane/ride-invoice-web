import { useEffect, useState } from 'react';
import {
  Building2,
  Calculator,
  Car,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Loader2,
  Pencil,
  Plus,
  Save,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import type { CompanyProfile, DocLang, RideDriver, UiLang } from '../types';
import { ConfirmModal } from './ConfirmModal';

interface Props {
  lang: UiLang;
}

export function CompanyProfileTab({ lang }: Props) {
  const [subTab, setSubTab] = useState<'companies' | 'drivers'>('companies');
  const [companies, setCompanies] = useState<CompanyProfile[]>([]);
  const [drivers, setDrivers] = useState<RideDriver[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [editingCompany, setEditingCompany] = useState<Partial<CompanyProfile> | null>(null);
  const [editingDriver, setEditingDriver] = useState<Partial<RideDriver> | null>(null);
  const [pendingDelete, setPendingDelete] = useState<
    | { kind: 'company'; item: CompanyProfile }
    | { kind: 'driver'; item: RideDriver }
    | null
  >(null);
  const [busyDelete, setBusyDelete] = useState(false);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((c) => (c === msg ? null : c)), 3000);
  }

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [c, d] = await Promise.all([api.getCompanies(), api.getDrivers()]);
      setCompanies(c);
      setDrivers(d);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load data');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function setDefaultCompany(c: CompanyProfile) {
    if (!c.id) return;
    await api.updateCompany(c.id, { is_default: true });
    showToast(t(lang, 'saved'));
    await load();
  }

  async function confirmPendingDelete() {
    if (!pendingDelete) return;
    setBusyDelete(true);
    setError(null);
    try {
      if (pendingDelete.kind === 'company' && pendingDelete.item.id) {
        await api.deleteCompany(pendingDelete.item.id);
      } else if (pendingDelete.kind === 'driver') {
        await api.deleteDriver(pendingDelete.item.id);
      }
      setPendingDelete(null);
      showToast(t(lang, 'saved'));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setBusyDelete(false);
    }
  }

  async function setDefaultDriver(d: RideDriver) {
    await api.updateDriver(d.id, { is_default: true });
    showToast(t(lang, 'saved'));
    await load();
  }

  return (
    <div className="space-y-4">
      {pendingDelete && (
        <ConfirmModal
          lang={lang}
          variant="danger"
          busy={busyDelete}
          title={
            pendingDelete.kind === 'company'
              ? t(lang, 'confirmDeleteCompanyTitle')
              : t(lang, 'confirmDeleteDriverTitle')
          }
          message={
            pendingDelete.kind === 'company'
              ? `${pendingDelete.item.company_name} — ${t(lang, 'confirmDeleteCompanyBody')}`
              : `${pendingDelete.item.name} — ${t(lang, 'confirmDeleteDriverBody')}`
          }
          confirmLabel={t(lang, 'deleteLabel')}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => void confirmPendingDelete()}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSubTab('companies')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
              subTab === 'companies' ? 'bg-emerald-600 text-white' : 'ri-btn-outline'
            }`}
          >
            <Building2 className="h-4 w-4" />
            {t(lang, 'companiesTab')} ({companies.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('drivers')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
              subTab === 'drivers' ? 'bg-emerald-600 text-white' : 'ri-btn-outline'
            }`}
          >
            <Car className="h-4 w-4" />
            {t(lang, 'driversTab')} ({drivers.length})
          </button>
        </div>

        {subTab === 'companies' ? (
          <button
            type="button"
            onClick={() =>
              setEditingCompany({
                company_name: '',
                document_language: 'fr',
                vat_exempt: false,
                vehicle_cost_per_km: 0.35,
                default_rate_per_km_ht: 1.8,
                default_hourly_rate_ht: 60,
                is_default: companies.length === 0,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 text-xs font-semibold"
          >
            <Plus className="h-4 w-4" />
            {t(lang, 'addCompany')}
          </button>
        ) : (
          <button
            type="button"
            onClick={() =>
              setEditingDriver({
                name: '',
                company_profile_id: companies.find((c) => c.is_default)?.id ?? null,
                is_default: drivers.length === 0,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 text-xs font-semibold"
          >
            <Plus className="h-4 w-4" />
            {t(lang, 'addDriver')}
          </button>
        )}
      </div>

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

      {editingCompany && (
        <CompanyFormModal
          lang={lang}
          initial={editingCompany}
          onClose={() => setEditingCompany(null)}
          onSaved={async () => {
            setEditingCompany(null);
            showToast(t(lang, 'saved'));
            await load();
          }}
        />
      )}

      {editingDriver && (
        <DriverFormModal
          lang={lang}
          initial={editingDriver}
          companies={companies}
          onClose={() => setEditingDriver(null)}
          onSaved={async () => {
            setEditingDriver(null);
            showToast(t(lang, 'saved'));
            await load();
          }}
        />
      )}

      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
        </div>
      ) : subTab === 'companies' ? (
        companies.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            {t(lang, 'noCompaniesYet')}
          </div>
        ) : (
          <div className="space-y-3">
            {companies.map((c) => (
              <div key={c.id} className="ri-card p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-start gap-3 min-w-0">
                    {c.logo_url && (
                      <img
                        src={c.logo_url}
                        alt={c.company_name}
                        className="h-11 w-11 rounded-lg object-contain border border-slate-200 dark:border-slate-700 bg-white p-1 shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-900 dark:text-white">{c.company_name}</span>
                        {c.is_default && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 dark:bg-emerald-950 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
                            <Star className="h-3 w-3 fill-emerald-600 text-emerald-600 dark:fill-emerald-400 dark:text-emerald-400" />
                            {t(lang, 'defaultBadge')}
                          </span>
                        )}
                        <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300">
                          PDF: {(c.document_language || 'fr').toUpperCase()}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 space-x-2">
                        {c.siret && <span>SIRET: {c.siret}</span>}
                        {c.evtc_number && <span>· EVTC: {c.evtc_number}</span>}
                        {c.city && <span>· {c.postal_code} {c.city}</span>}
                      </div>
                      {(c.driver_name || c.vehicle_name || c.vehicle_plate) && (
                        <div className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                          {[c.driver_name, c.vehicle_name, c.vehicle_plate].filter(Boolean).join(' · ')}
                        </div>
                      )}
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-1 font-medium">
                        {c.default_rate_per_km_ht?.toFixed(2) ?? '1.80'} €/km · {c.default_hourly_rate_ht?.toFixed(0) ?? '60'} €/h · {t(lang, 'costPerKmLabel')}: {c.vehicle_cost_per_km?.toFixed(2) ?? '0.35'} €
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {!c.is_default && (
                      <button
                        type="button"
                        onClick={() => setDefaultCompany(c)}
                        className="ri-btn-outline px-2.5 py-1.5 text-xs font-semibold"
                      >
                        {t(lang, 'setAsDefault')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setEditingCompany(c)}
                      className="ri-btn-outline p-1.5"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDelete({ kind: 'company', item: c })}
                      className="rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-red-50 dark:hover:bg-red-950/50 p-1.5 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : drivers.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
          {t(lang, 'noDriversYet')}
        </div>
      ) : (
        <div className="space-y-3">
          {drivers.map((d) => {
            const linkedCompany = companies.find((c) => c.id === d.company_profile_id);
            return (
              <div key={d.id} className="ri-card p-4 flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-900 dark:text-white">{d.name}</span>
                    {d.is_default && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 dark:bg-emerald-950 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
                        <Star className="h-3 w-3 fill-emerald-600 text-emerald-600 dark:fill-emerald-400 dark:text-emerald-400" />
                        {t(lang, 'defaultBadge')}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {[d.phone, d.vehicle_name, d.vehicle_plate].filter(Boolean).join(' · ') || '—'}
                  </div>
                  {linkedCompany && (
                    <div className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-0.5 font-medium">{linkedCompany.company_name}</div>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {!d.is_default && (
                    <button
                      type="button"
                      onClick={() => setDefaultDriver(d)}
                      className="ri-btn-outline px-2.5 py-1.5 text-xs font-semibold"
                    >
                      {t(lang, 'setAsDefault')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setEditingDriver(d)}
                    className="ri-btn-outline p-1.5"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingDelete({ kind: 'driver', item: d })}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-red-50 dark:hover:bg-red-950/50 p-1.5 text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function CompanyFormModal({
  lang,
  initial,
  onClose,
  onSaved,
}: {
  lang: UiLang;
  initial: Partial<CompanyProfile>;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [companyName, setCompanyName] = useState(initial.company_name || '');
  const [legalForm, setLegalForm] = useState(initial.legal_form || '');
  const [shareCapital, setShareCapital] = useState(initial.share_capital != null ? String(initial.share_capital) : '');
  const [siret, setSiret] = useState(initial.siret || '');
  const [vatNumber, setVatNumber] = useState(initial.vat_number || '');
  const [vatExempt, setVatExempt] = useState(Boolean(initial.vat_exempt));
  const [evtc, setEvtc] = useState(initial.evtc_number || '');
  const [vtcCard, setVtcCard] = useState(initial.vtc_card_number || '');
  const [address, setAddress] = useState(initial.address || '');
  const [postalCode, setPostalCode] = useState(initial.postal_code || '');
  const [city, setCity] = useState(initial.city || '');
  const [iban, setIban] = useState(initial.iban || '');
  const [bic, setBic] = useState(initial.bic || '');
  const [driverName, setDriverName] = useState(initial.driver_name || '');
  const [phone, setPhone] = useState(initial.phone || '');
  const [docLang, setDocLang] = useState<DocLang>(initial.document_language || 'fr');
  const [vehicleName, setVehicleName] = useState(initial.vehicle_name || '');
  const [vehiclePlate, setVehiclePlate] = useState(initial.vehicle_plate || '');
  const [baseFareHt, setBaseFareHt] = useState(String(initial.default_base_fare_ht ?? 10));
  const [ratePerKmHt, setRatePerKmHt] = useState(String(initial.default_rate_per_km_ht ?? 1.8));
  const [ratePerMinHt, setRatePerMinHt] = useState(String(initial.default_rate_per_minute_ht ?? 0.35));
  const [hourlyRateHt, setHourlyRateHt] = useState(String(initial.default_hourly_rate_ht ?? 60));
  const [vehicleCostPerKm, setVehicleCostPerKm] = useState(String(initial.vehicle_cost_per_km ?? 0.35));
  const [logoUrl, setLogoUrl] = useState<string | null>(initial.logo_url ?? null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [showCostHelper, setShowCostHelper] = useState(false);
  const [mLeasing, setMLeasing] = useState('600');
  const [mInsurance, setMInsurance] = useState('220');
  const [mFuel, setMFuel] = useState('450');
  const [mMaintenance, setMMaintenance] = useState('150');
  const [mKm, setMKm] = useState('3500');
  const [isDefault, setIsDefault] = useState(Boolean(initial.is_default));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const computedCostPerKm = (() => {
    const km = Number(mKm) || 0;
    if (km <= 0) return 0;
    const total = (Number(mLeasing) || 0) + (Number(mInsurance) || 0) + (Number(mFuel) || 0) + (Number(mMaintenance) || 0);
    return Math.round((total / km) * 100) / 100;
  })();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const payload: Partial<CompanyProfile> = {
      company_name: companyName.trim(),
      legal_form: legalForm.trim() || null,
      share_capital: shareCapital ? Number(shareCapital) : null,
      siret: siret.trim() || null,
      vat_number: vatNumber.trim() || null,
      vat_exempt: vatExempt,
      evtc_number: evtc.trim() || null,
      vtc_card_number: vtcCard.trim() || null,
      address: address.trim() || null,
      postal_code: postalCode.trim() || null,
      city: city.trim() || null,
      iban: iban.trim() || null,
      bic: bic.trim() || null,
      driver_name: driverName.trim() || null,
      phone: phone.trim() || null,
      document_language: docLang,
      vehicle_name: vehicleName.trim() || null,
      vehicle_plate: vehiclePlate.trim() || null,
      default_base_fare_ht: Number(baseFareHt) || 0,
      default_rate_per_km_ht: Number(ratePerKmHt) || 0,
      default_rate_per_minute_ht: Number(ratePerMinHt) || 0,
      default_hourly_rate_ht: Number(hourlyRateHt) || 0,
      vehicle_cost_per_km: Number(vehicleCostPerKm) || 0,
      is_default: isDefault,
    };
    try {
      const saved = initial.id
        ? await api.updateCompany(initial.id, payload)
        : await api.createCompany(payload);
      if (logoFile && saved.id) {
        await api.uploadCompanyLogo(logoFile, saved.id);
      }
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3">
      <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto ri-modal p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            {initial.id ? t(lang, 'editCompany') : t(lang, 'addCompany')}
          </h3>
          <button type="button" onClick={onClose} className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="h-5 w-5 text-slate-500 dark:text-slate-400" />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-3">
          {/* Company Logo Upload */}
          <div className="flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-3">
            {logoUrl ? (
              <img src={logoUrl} alt="Logo" className="h-12 w-12 rounded-lg object-contain bg-white p-1 border border-slate-200" />
            ) : (
              <div className="h-12 w-12 rounded-lg bg-slate-200 dark:bg-slate-700 flex items-center justify-center text-slate-400">
                <ImagePlus className="h-5 w-5" />
              </div>
            )}
            <div className="flex-1 min-w-0">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">{t(lang, 'companyLogo')}</div>
              <label className="mt-1 inline-flex items-center gap-1.5 cursor-pointer text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline">
                <ImagePlus className="h-3.5 w-3.5" />
                {t(lang, 'uploadLogo')}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setLogoFile(f);
                    setLogoUrl(URL.createObjectURL(f));
                  }}
                />
              </label>
            </div>
          </div>

          <input type="text" required placeholder={t(lang, 'companyName')} value={companyName} onChange={(e) => setCompanyName(e.target.value)} className="ri-input" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input type="text" placeholder={t(lang, 'legalForm')} value={legalForm} onChange={(e) => setLegalForm(e.target.value)} className="ri-input" />
            <input type="number" step="0.01" placeholder={t(lang, 'shareCapital')} value={shareCapital} onChange={(e) => setShareCapital(e.target.value)} className="ri-input" />
            <input type="text" placeholder={t(lang, 'siret')} value={siret} onChange={(e) => setSiret(e.target.value)} className="ri-input" />
            <input type="text" placeholder={t(lang, 'evtc')} value={evtc} onChange={(e) => setEvtc(e.target.value)} className="ri-input" />
            <input type="text" placeholder={t(lang, 'vatNumber')} value={vatNumber} onChange={(e) => setVatNumber(e.target.value)} className="ri-input" />
            <input type="text" placeholder={t(lang, 'vtcCard')} value={vtcCard} onChange={(e) => setVtcCard(e.target.value)} className="ri-input" />
          </div>

          <input type="text" placeholder={t(lang, 'address')} value={address} onChange={(e) => setAddress(e.target.value)} className="ri-input" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input type="text" placeholder={t(lang, 'postalCode')} value={postalCode} onChange={(e) => setPostalCode(e.target.value)} className="ri-input" />
            <input type="text" placeholder={t(lang, 'city')} value={city} onChange={(e) => setCity(e.target.value)} className="ri-input" />
            <input type="text" placeholder={t(lang, 'iban')} value={iban} onChange={(e) => setIban(e.target.value)} className="ri-input font-mono" />
            <input type="text" placeholder={t(lang, 'bic')} value={bic} onChange={(e) => setBic(e.target.value)} className="ri-input font-mono" />
            <input type="text" placeholder={t(lang, 'driverName')} value={driverName} onChange={(e) => setDriverName(e.target.value)} className="ri-input" />
            <input type="tel" placeholder={t(lang, 'driverPhone')} value={phone} onChange={(e) => setPhone(e.target.value)} className="ri-input" />
            <input type="text" placeholder={t(lang, 'vehicleType')} value={vehicleName} onChange={(e) => setVehicleName(e.target.value)} className="ri-input" />
            <input type="text" placeholder={t(lang, 'vehiclePlate')} value={vehiclePlate} onChange={(e) => setVehiclePlate(e.target.value)} className="ri-input uppercase" />
          </div>

          {/* Default Rates & Real Cost-Per-Km Section (UpDrive profitability setup) */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2.5">
            <div className="text-xs font-bold text-slate-700 dark:text-slate-200">{t(lang, 'ratesAndCostSection')}</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">{t(lang, 'baseFareHt')}</label>
                <input type="number" step="0.5" min="0" value={baseFareHt} onChange={(e) => setBaseFareHt(e.target.value)} className="ri-input py-1.5 text-xs" />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">{t(lang, 'ratePerKmHt')}</label>
                <input type="number" step="0.1" min="0" value={ratePerKmHt} onChange={(e) => setRatePerKmHt(e.target.value)} className="ri-input py-1.5 text-xs" />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">{t(lang, 'ratePerMinHt')}</label>
                <input type="number" step="0.05" min="0" value={ratePerMinHt} onChange={(e) => setRatePerMinHt(e.target.value)} className="ri-input py-1.5 text-xs" />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">{t(lang, 'hourlyRateHt')}</label>
                <input type="number" step="1" min="0" value={hourlyRateHt} onChange={(e) => setHourlyRateHt(e.target.value)} className="ri-input py-1.5 text-xs" />
              </div>
              <div className="col-span-2 sm:col-span-2">
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">{t(lang, 'costPerKmLabel')}</label>
                <input type="number" step="0.01" min="0" value={vehicleCostPerKm} onChange={(e) => setVehicleCostPerKm(e.target.value)} className="ri-input py-1.5 text-xs font-semibold" />
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowCostHelper((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              <Calculator className="h-3.5 w-3.5" />
              {t(lang, 'costHelperToggle')}
              {showCostHelper ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>

            {showCostHelper && (
              <div className="rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 p-2.5 space-y-2">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-600 dark:text-slate-300">{t(lang, 'monthlyLeasing')}</label>
                    <input type="number" min="0" value={mLeasing} onChange={(e) => setMLeasing(e.target.value)} className="ri-input py-1 text-xs" />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-600 dark:text-slate-300">{t(lang, 'monthlyInsurance')}</label>
                    <input type="number" min="0" value={mInsurance} onChange={(e) => setMInsurance(e.target.value)} className="ri-input py-1 text-xs" />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-600 dark:text-slate-300">{t(lang, 'monthlyFuel')}</label>
                    <input type="number" min="0" value={mFuel} onChange={(e) => setMFuel(e.target.value)} className="ri-input py-1 text-xs" />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-600 dark:text-slate-300">{t(lang, 'monthlyMaintenance')}</label>
                    <input type="number" min="0" value={mMaintenance} onChange={(e) => setMMaintenance(e.target.value)} className="ri-input py-1 text-xs" />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-600 dark:text-slate-300">{t(lang, 'monthlyKm')}</label>
                    <input type="number" min="100" value={mKm} onChange={(e) => setMKm(e.target.value)} className="ri-input py-1 text-xs" />
                  </div>
                  <div className="flex items-end">
                    <button
                      type="button"
                      onClick={() => {
                        setVehicleCostPerKm(computedCostPerKm.toFixed(2));
                        setShowCostHelper(false);
                      }}
                      className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white py-1.5 px-2 text-[11px] font-bold"
                    >
                      {t(lang, 'applyCostPerKm')}: {computedCostPerKm.toFixed(2)} €
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t(lang, 'docLanguage')}</span>
            <div className="flex gap-1.5">
              {(['fr', 'en'] as DocLang[]).map((dl) => (
                <button
                  key={dl}
                  type="button"
                  onClick={() => setDocLang(dl)}
                  className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                    docLang === dl
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {dl.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-4 pt-1">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input type="checkbox" checked={vatExempt} onChange={(e) => setVatExempt(e.target.checked)} />
              {t(lang, 'vatExempt')}
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} />
              {t(lang, 'setAsDefault')}
            </label>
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
            <button type="submit" disabled={busy || !companyName.trim()} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-4 py-2 text-xs font-semibold">
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              {t(lang, 'save')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function DriverFormModal({
  lang,
  initial,
  companies,
  onClose,
  onSaved,
}: {
  lang: UiLang;
  initial: Partial<RideDriver>;
  companies: CompanyProfile[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState(initial.name || '');
  const [phone, setPhone] = useState(initial.phone || '');
  const [vtcCard, setVtcCard] = useState(initial.vtc_card_number || '');
  const [vehicleName, setVehicleName] = useState(initial.vehicle_name || '');
  const [vehiclePlate, setVehiclePlate] = useState(initial.vehicle_plate || '');
  const [companyId, setCompanyId] = useState(initial.company_profile_id ? String(initial.company_profile_id) : '');
  const [isDefault, setIsDefault] = useState(Boolean(initial.is_default));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const payload: Partial<RideDriver> = {
      name: name.trim(),
      phone: phone.trim() || null,
      vtc_card_number: vtcCard.trim() || null,
      vehicle_name: vehicleName.trim() || null,
      vehicle_plate: vehiclePlate.trim() || null,
      company_profile_id: companyId ? Number(companyId) : null,
      is_default: isDefault,
    };
    try {
      if (initial.id) {
        await api.updateDriver(initial.id, payload);
      } else {
        await api.createDriver(payload);
      }
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3">
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto ri-modal p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            {initial.id ? t(lang, 'editDriver') : t(lang, 'addDriver')}
          </h3>
          <button type="button" onClick={onClose} className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="h-5 w-5 text-slate-500 dark:text-slate-400" />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-3">
          <input type="text" required placeholder={t(lang, 'driverName')} value={name} onChange={(e) => setName(e.target.value)} className="ri-input" />
          <input type="tel" placeholder={t(lang, 'driverPhone')} value={phone} onChange={(e) => setPhone(e.target.value)} className="ri-input" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input type="text" placeholder={t(lang, 'vehicleType')} value={vehicleName} onChange={(e) => setVehicleName(e.target.value)} className="ri-input" />
            <input type="text" placeholder={t(lang, 'vehiclePlate')} value={vehiclePlate} onChange={(e) => setVehiclePlate(e.target.value)} className="ri-input uppercase" />
          </div>
          <input type="text" placeholder={t(lang, 'vtcCard')} value={vtcCard} onChange={(e) => setVtcCard(e.target.value)} className="ri-input" />

          {companies.length > 0 && (
            <select value={companyId} onChange={(e) => setCompanyId(e.target.value)} className="ri-input">
              <option value="">{t(lang, 'linkedCompany')}</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>{c.company_name}</option>
              ))}
            </select>
          )}

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
            <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} />
            {t(lang, 'setAsDefault')}
          </label>

          {error && (
            <div className="rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800">
              {t(lang, 'cancel')}
            </button>
            <button type="submit" disabled={busy || !name.trim()} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-4 py-2 text-xs font-semibold">
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              {t(lang, 'save')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
