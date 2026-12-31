import { useEffect, useState } from 'react';
import { Loader2, Navigation, Plus, Trash2, X } from 'lucide-react';
import { api } from '../../lib/api';
import { t } from '../../lib/i18n';
import { calculateDrivingRoute, type GeoPlace } from '../../lib/routing';
import type {
  CompanyProfile,
  DocLang,
  DocumentDraftPrefill,
  InvoiceClient,
  RideDocument,
  RideDriver,
  UiLang,
} from '../../types';
import { AddressAutocompleteInput } from '../AddressAutocompleteInput';

interface Props {
  lang: UiLang;
  mode: 'create' | 'edit';
  initialType: 'order_form' | 'quote' | 'invoice';
  prefill?: DocumentDraftPrefill;
  editingDoc?: RideDocument;
  clients: InvoiceClient[];
  companies: CompanyProfile[];
  drivers: RideDriver[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function DocumentEditorModal({
  lang,
  mode,
  initialType,
  prefill,
  editingDoc,
  clients,
  companies,
  drivers,
  onClose,
  onSaved,
}: Props) {
  const localNow = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString();
  const defaultCompany = companies.find((c) => c.is_default) || companies[0];
  const defaultDriver = drivers.find((d) => d.is_default) || drivers[0];

  const isEdit = mode === 'edit' && Boolean(editingDoc);

  const initialRideDate = editingDoc?.ride_date
    ? editingDoc.ride_date.replace(' ', 'T')
    : localNow;

  const [type, setType] = useState<'order_form' | 'quote' | 'invoice'>(initialType);
  const [pricingMode, setPricingMode] = useState<'transfer' | 'hourly'>(
    editingDoc?.pricing_mode ?? prefill?.pricing_mode ?? 'transfer',
  );
  const [companyId, setCompanyId] = useState<string>(
    String(editingDoc?.company_profile_id ?? prefill?.company_profile_id ?? defaultCompany?.id ?? ''),
  );
  const [driverId, setDriverId] = useState<string>(() => {
    if (editingDoc) {
      if (editingDoc.driver_id) return String(editingDoc.driver_id);
      if (editingDoc.driver_name) return 'custom';
    }
    return defaultDriver?.id ? String(defaultDriver.id) : 'custom';
  });
  const [customDriverName, setCustomDriverName] = useState(editingDoc?.driver_name ?? '');
  const [customDriverPhone, setCustomDriverPhone] = useState(editingDoc?.driver_phone ?? '');
  const [customVehicleLabel, setCustomVehicleLabel] = useState(editingDoc?.vehicle_label ?? '');
  const [customVehiclePlate, setCustomVehiclePlate] = useState(editingDoc?.vehicle_plate ?? '');
  const [clientId, setClientId] = useState<string>(editingDoc?.client?.id ? String(editingDoc.client.id) : '');
  const [clientName, setClientName] = useState(
    !editingDoc?.client?.id ? editingDoc?.client_snapshot?.name ?? '' : '',
  );
  const [clientPhone, setClientPhone] = useState(
    !editingDoc?.client?.id ? editingDoc?.client_snapshot?.phone ?? '' : '',
  );
  const [rideDatePart, setRideDatePart] = useState(initialRideDate.slice(0, 10));
  const [rideTimePart, setRideTimePart] = useState(initialRideDate.slice(11, 16) || '09:00');
  const [pickup, setPickup] = useState(editingDoc?.pickup_address ?? prefill?.pickup_address ?? '');
  const [dropoff, setDropoff] = useState(editingDoc?.dropoff_address ?? prefill?.dropoff_address ?? '');
  const [pickupPlace, setPickupPlace] = useState<GeoPlace | null>(null);
  const [dropoffPlace, setDropoffPlace] = useState<GeoPlace | null>(null);
  const [distanceKm, setDistanceKm] = useState<number | null>(editingDoc?.distance_km ?? prefill?.distance_km ?? null);
  const [durationMin, setDurationMin] = useState<number | null>(
    editingDoc?.duration_minutes ?? prefill?.duration_minutes ?? null,
  );
  const [passengers, setPassengers] = useState(String(editingDoc?.passengers ?? 1));
  const [flightNumber, setFlightNumber] = useState(editingDoc?.flight_number ?? '');
  const [notes, setNotes] = useState(editingDoc?.notes ?? '');
  const [docLang, setDocLang] = useState<'' | DocLang>(editingDoc?.document_language ?? '');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [depositNote, setDepositNote] = useState('');

  const defaultVatForMode = (selectedCompId: string, pm: 'transfer' | 'hourly') => {
    const comp = companies.find((c) => String(c.id) === selectedCompId);
    if (comp?.vat_exempt) return '0';
    return pm === 'hourly' ? '20' : '10';
  };

  const [lines, setLines] = useState<Array<{ description: string; quantity: string; unit_price_ht: string; vat_rate: string }>>(() => {
    const sourceItems = editingDoc?.items?.length ? editingDoc.items : prefill?.items?.length ? prefill.items : null;
    if (sourceItems) {
      return sourceItems.map((it) => ({
        description: it.description,
        quantity: String(it.quantity ?? 1),
        unit_price_ht: String(it.unit_price_ht ?? ''),
        vat_rate: String(it.vat_rate ?? 10),
      }));
    }
    return [
      {
        description: '',
        quantity: '1',
        unit_price_ht: '',
        vat_rate: defaultVatForMode(defaultCompany?.id ? String(defaultCompany.id) : '', 'transfer'),
      },
    ];
  });

  const [busyMode, setBusyMode] = useState<'draft' | 'issue' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const previewTotals = lines.reduce(
    (acc, line) => {
      const qty = Math.max(0, Number(line.quantity) || 0);
      const pu = Number(line.unit_price_ht) || 0;
      const vat = Math.max(0, Number(line.vat_rate) || 0);
      const ht = qty * pu;
      const tva = ht * (vat / 100);
      return { ht: acc.ht + ht, tva: acc.tva + tva, ttc: acc.ttc + ht + tva };
    },
    { ht: 0, tva: 0, ttc: 0 },
  );

  useEffect(() => {
    if (!pickupPlace || !dropoffPlace) return;
    const ctrl = new AbortController();
    calculateDrivingRoute(pickupPlace, dropoffPlace, ctrl.signal)
      .then((metrics) => {
        if (metrics) {
          setDistanceKm(metrics.distanceKm);
          setDurationMin(metrics.durationMinutes);
        }
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [pickupPlace, dropoffPlace]);

  const isOrderForm = type === 'order_form';
  const isCustomDriver = driverId === 'custom';

  async function saveDocument(issueImmediately: boolean) {
    setBusyMode(issueImmediately ? 'issue' : 'draft');
    setError(null);
    try {
      const populatedLines = lines.filter((l) => l.unit_price_ht !== '' || l.description.trim() !== '');
      const items = isOrderForm
        ? populatedLines
            .filter((l) => l.unit_price_ht !== '')
            .map((line) => ({
              description: line.description.trim() || `${pickup} -> ${dropoff}`.trim() || 'VTC Transfer',
              quantity: Math.max(0.01, Number(line.quantity) || 1),
              unit_price_ht: Number(line.unit_price_ht),
              vat_rate: Number(line.vat_rate || 0),
            }))
        : lines.map((line) => ({
            description: line.description.trim() || `${pickup} -> ${dropoff}`.trim() || 'VTC Transfer',
            quantity: Math.max(0.01, Number(line.quantity) || 1),
            unit_price_ht: Number(line.unit_price_ht),
            vat_rate: Number(line.vat_rate || 0),
          }));

      const extraNotes: string[] = [];
      if (notes.trim()) extraNotes.push(notes.trim());
      if (!isOrderForm && paymentMethod) {
        extraNotes.push(`${t(lang, 'paymentMethod')}: ${paymentMethod}`);
      }
      if (!isOrderForm && depositNote.trim()) {
        extraNotes.push(`Acompte: ${depositNote.trim()}`);
      }

      const payload = {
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
        ride_date: rideDatePart ? `${rideDatePart} ${rideTimePart || '00:00'}` : null,
        pickup_address: pickup.trim() || null,
        dropoff_address: dropoff.trim() || null,
        distance_km: distanceKm,
        duration_minutes: durationMin,
        passengers: Math.max(1, Number(passengers) || 1),
        flight_number: flightNumber.trim() || null,
        document_language: docLang || null,
        notes: extraNotes.length > 0 ? extraNotes.join('\n') : null,
        items,
      };

      if (isEdit && editingDoc) {
        await api.updateDocument(editingDoc.id, payload);
      } else {
        const created = await api.createDocument({
          type,
          ...payload,
          auto_issue: issueImmediately,
        });
        if (issueImmediately && created.status === 'draft' && created.id > 0) {
          await api.issueDocument(created.id);
        }
      }

      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save document');
    } finally {
      setBusyMode(null);
    }
  }

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    void saveDocument(!isEdit && isOrderForm && !prefill);
  }

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3">
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto ri-modal p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            {isEdit ? t(lang, 'editDocumentTitle') : t(lang, 'newDocument')}
          </h3>
          <button type="button" onClick={onClose} className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="h-5 w-5 text-slate-500 dark:text-slate-400" />
          </button>
        </div>

        <form onSubmit={handleFormSubmit} className="space-y-3">
          {!isEdit && (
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
          )}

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
                className={`rounded-lg py-1.5 text-xs font-semibold border transition ${
                  pricingMode === val
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border-emerald-500'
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
              <input
                type="text"
                name="walkin_client_label"
                autoComplete="off"
                data-lpignore="true"
                placeholder={t(lang, 'clientName')}
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                className="ri-input"
              />
              <input
                type="tel"
                name="walkin_client_phone"
                autoComplete="off"
                data-lpignore="true"
                placeholder={t(lang, 'clientPhone')}
                value={clientPhone}
                onChange={(e) => setClientPhone(e.target.value)}
                className="ri-input"
              />
            </div>
          )}

          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              {t(lang, 'pickupDateTime')}
            </label>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="sr-only">{t(lang, 'pickupDate')}</span>
                <input
                  type="date"
                  aria-label={t(lang, 'pickupDate')}
                  value={rideDatePart}
                  onChange={(e) => setRideDatePart(e.target.value)}
                  onClick={(e) => {
                    try {
                      (e.currentTarget as HTMLInputElement).showPicker?.();
                    } catch {
                      // Browser doesn't support showPicker
                    }
                  }}
                  className="ri-input cursor-pointer"
                />
              </div>
              <div>
                <span className="sr-only">{t(lang, 'pickupTime')}</span>
                <input
                  type="time"
                  aria-label={t(lang, 'pickupTime')}
                  value={rideTimePart}
                  onChange={(e) => setRideTimePart(e.target.value)}
                  onClick={(e) => {
                    try {
                      (e.currentTarget as HTMLInputElement).showPicker?.();
                    } catch {
                      // Ignore unsupported showPicker
                    }
                  }}
                  className="ri-input cursor-pointer"
                />
              </div>
            </div>
          </div>

          <AddressAutocompleteInput
            placeholder={t(lang, 'pickup')}
            value={pickup}
            onChangeText={(val) => {
              setPickup(val);
              setPickupPlace(null);
            }}
            onSelect={(place) => {
              setPickup(place.label);
              setPickupPlace(place);
            }}
          />
          <AddressAutocompleteInput
            placeholder={t(lang, 'dropoff')}
            value={dropoff}
            onChangeText={(val) => {
              setDropoff(val);
              setDropoffPlace(null);
            }}
            onSelect={(place) => {
              setDropoff(place.label);
              setDropoffPlace(place);
            }}
          />
          {distanceKm !== null && durationMin !== null && (
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
              <Navigation className="h-3.5 w-3.5" />
              {distanceKm} km · {durationMin} min
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">{t(lang, 'passengers')}</label>
              <input type="number" min={1} placeholder={t(lang, 'passengers')} value={passengers} onChange={(e) => setPassengers(e.target.value)} className="ri-input" />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">{t(lang, 'flightNumber')}</label>
              <input type="text" autoComplete="off" placeholder="AF7640…" value={flightNumber} onChange={(e) => setFlightNumber(e.target.value)} className="ri-input" />
            </div>
          </div>

          {(!isOrderForm || Boolean(prefill?.items?.length) || Boolean(editingDoc?.items?.length)) && (
            <div className="space-y-2.5 rounded-xl border border-slate-200 dark:border-slate-700 p-3">
              <div className="space-y-2">
                {lines.map((line, idx) => (
                  <div key={idx} className="space-y-1.5 pb-2 border-b last:border-b-0 border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        placeholder={t(lang, 'description')}
                        value={line.description}
                        onChange={(e) =>
                          setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, description: e.target.value } : l)))
                        }
                        className="ri-input text-xs py-1.5 flex-1"
                      />
                      {lines.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1.5 text-slate-400 hover:text-red-500"
                          aria-label="Remove line"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <input
                        type="number"
                        step="any"
                        min="0.01"
                        placeholder={t(lang, 'qtyShort')}
                        value={line.quantity}
                        onChange={(e) =>
                          setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, quantity: e.target.value } : l)))
                        }
                        className="ri-input text-xs py-1.5"
                      />
                      <input
                        type="number"
                        step="any"
                        required={!isOrderForm}
                        placeholder={t(lang, 'priceHt')}
                        value={line.unit_price_ht}
                        onChange={(e) =>
                          setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, unit_price_ht: e.target.value } : l)))
                        }
                        className="ri-input text-xs py-1.5"
                      />
                      <input
                        type="number"
                        step="any"
                        placeholder={t(lang, 'vatPct')}
                        value={line.vat_rate}
                        onChange={(e) =>
                          setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, vat_rate: e.target.value } : l)))
                        }
                        className="ri-input text-xs py-1.5"
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    setLines((prev) => [
                      ...prev,
                      { description: '', quantity: '1', unit_price_ht: '', vat_rate: defaultVatForMode(companyId, pricingMode) },
                    ])
                  }
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t(lang, 'addLineItem')}
                </button>
                <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  HT: {previewTotals.ht.toFixed(2)} € · TTC:{' '}
                  <span className="text-emerald-700 dark:text-emerald-400">{previewTotals.ttc.toFixed(2)} €</span>
                </div>
              </div>

              {!isOrderForm && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className="ri-input text-xs py-1.5">
                    <option value="">{t(lang, 'paymentMethod')}: {t(lang, 'paymentUnspecified')}</option>
                    <option value={t(lang, 'paymentCard')}>{t(lang, 'paymentCard')}</option>
                    <option value={t(lang, 'paymentTransfer')}>{t(lang, 'paymentTransfer')}</option>
                    <option value={t(lang, 'paymentCash')}>{t(lang, 'paymentCash')}</option>
                    <option value={t(lang, 'paymentCheck')}>{t(lang, 'paymentCheck')}</option>
                  </select>
                  <input
                    type="text"
                    placeholder={t(lang, 'depositNote')}
                    value={depositNote}
                    onChange={(e) => setDepositNote(e.target.value)}
                    className="ri-input text-xs py-1.5"
                  />
                </div>
              )}
            </div>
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

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {t(lang, 'cancel')}
            </button>
            {isEdit ? (
              <button
                type="submit"
                disabled={busyMode !== null}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-4 py-2 text-xs font-semibold"
              >
                {busyMode === 'draft' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {t(lang, 'save')}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={busyMode !== null}
                  onClick={() => void saveDocument(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 text-slate-800 dark:text-slate-100 px-3.5 py-2 text-xs font-semibold"
                >
                  {busyMode === 'draft' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {t(lang, 'saveDraft')}
                </button>
                <button
                  type="button"
                  disabled={busyMode !== null}
                  onClick={() => void saveDocument(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-4 py-2 text-xs font-semibold"
                >
                  {busyMode === 'issue' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {isOrderForm ? t(lang, 'generateBon') : t(lang, 'validateAndIssue')}
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
