import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Building2,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Loader2,
  MapPin,
  Navigation,
  Repeat,
} from 'lucide-react';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { calculateDrivingRoute, searchAddresses, type GeoPlace } from '../lib/routing';
import type { CompanyProfile, FareEstimate, RideDocument, UiLang } from '../types';

interface Props {
  lang: UiLang;
  onNavigate?: (tab: 'documents') => void;
}

const QUICK_HOURS = [1, 2, 3, 4, 6, 8];
const QUICK_SURCHARGES = [
  { pct: 0, key: 'surchargeNone' as const },
  { pct: 20, key: 'surchargeNight' as const },
  { pct: 25, key: 'surchargeSunday' as const },
  { pct: 30, key: 'surchargeVip' as const },
];

export function CalculatorTab({ lang, onNavigate }: Props) {
  const [companies, setCompanies] = useState<CompanyProfile[]>([]);
  const [companyId, setCompanyId] = useState<number | ''>('');

  const [mode, setMode] = useState<'transfer' | 'hourly'>('transfer');
  const [pickupText, setPickupText] = useState('');
  const [dropoffText, setDropoffText] = useState('');
  const [pickupPlace, setPickupPlace] = useState<GeoPlace | null>(null);
  const [dropoffPlace, setDropoffPlace] = useState<GeoPlace | null>(null);
  const [routingBusy, setRoutingBusy] = useState(false);
  const [routeAutoFilled, setRouteAutoFilled] = useState(false);

  const [distance, setDistance] = useState('25');
  const [duration, setDuration] = useState('35');
  const [hours, setHours] = useState('4');
  const [includedKmPerHour, setIncludedKmPerHour] = useState('25');
  const [roundTrip, setRoundTrip] = useState(false);
  const [surchargePct, setSurchargePct] = useState('0');

  const [showAdvancedCosts, setShowAdvancedCosts] = useState(false);
  const [tolls, setTolls] = useState('0');
  const [parking, setParking] = useState('0');
  const [commission, setCommission] = useState('0');
  const [approachKm, setApproachKm] = useState('0');
  const [returnEmptyKm, setReturnEmptyKm] = useState('0');

  const [estimate, setEstimate] = useState<FareEstimate | null>(null);
  const [busy, setBusy] = useState(false);
  const [creatingType, setCreatingType] = useState<RideDocument['type'] | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Load user's saved companies so pricing & VAT rules match the chosen company
  useEffect(() => {
    let active = true;
    api
      .getCompanies()
      .then((list) => {
        if (!active) return;
        setCompanies(list);
        const def = list.find((c) => c.is_default) ?? list[0];
        if (def?.id) setCompanyId(def.id);
      })
      .catch(() => {
        // Non-blocking: calculator works with default profile rates even before company setup
      });
    return () => {
      active = false;
    };
  }, []);

  // Auto-calculate road distance & duration whenever both addresses are selected
  useEffect(() => {
    if (!pickupPlace || !dropoffPlace) return;
    const ctrl = new AbortController();
    setRoutingBusy(true);
    setRouteAutoFilled(false);

    calculateDrivingRoute(pickupPlace, dropoffPlace, ctrl.signal)
      .then((metrics) => {
        if (!metrics) return;
        setDistance(String(metrics.distanceKm));
        setDuration(String(metrics.durationMinutes));
        setRouteAutoFilled(true);
        // Auto-estimate right away for the "under 5 seconds" experience
        void runEstimate({
          distanceOverride: metrics.distanceKm,
          durationOverride: metrics.durationMinutes,
        });
      })
      .catch((err: any) => {
        if (err?.name !== 'AbortError') {
          setRouteAutoFilled(false);
        }
      })
      .finally(() => {
        setRoutingBusy(false);
      });

    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickupPlace, dropoffPlace]);

  async function runEstimate(overrides?: { distanceOverride?: number; durationOverride?: number; companyIdOverride?: number | '' }) {
    setBusy(true);
    setError(null);
    const chosenCompanyId = overrides?.companyIdOverride !== undefined ? overrides.companyIdOverride : companyId;
    const distVal = overrides?.distanceOverride !== undefined ? overrides.distanceOverride : Number(distance) || 0;
    const durVal =
      mode === 'hourly'
        ? Math.max(60, Math.round((Number(hours) || 1) * 60))
        : overrides?.durationOverride !== undefined
          ? overrides.durationOverride
          : Number(duration) || 0;

    try {
      const data = await api.estimateFare({
        company_profile_id: chosenCompanyId ? Number(chosenCompanyId) : null,
        pricing_mode: mode,
        distance_km: distVal,
        duration_minutes: durVal,
        round_trip: mode === 'transfer' ? roundTrip : false,
        approach_km: Number(approachKm) || 0,
        return_empty_km: Number(returnEmptyKm) || 0,
        included_km_per_hour: mode === 'hourly' ? Number(includedKmPerHour) || 0 : undefined,
        surcharge_percent: Number(surchargePct) || 0,
        tolls_ht: Number(tolls) || 0,
        parking_ht: Number(parking) || 0,
        platform_commission_percent: Number(commission) || 0,
      });
      setEstimate(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Calculation failed');
    } finally {
      setBusy(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void runEstimate();
  }

  function swapAddresses() {
    setPickupText(dropoffText);
    setDropoffText(pickupText);
    setPickupPlace(dropoffPlace);
    setDropoffPlace(pickupPlace);
  }

  async function createDocumentFromEstimate(docType: 'quote' | 'order_form' | 'invoice') {
    if (!estimate) return;
    setCreatingType(docType);
    setError(null);

    const routeLabel =
      pickupText.trim() && dropoffText.trim()
        ? `${pickupText.trim()} → ${dropoffText.trim()}`
        : `${estimate.effective_distance_km ?? distance} km / ${estimate.effective_duration_minutes ?? duration} min`;

    const modeTitle =
      estimate.pricing_mode === 'hourly'
        ? `Mise à disposition (${estimate.hours ?? hours}h${estimate.extra_km ? ` + ${estimate.extra_km} km suppl.` : ''})`
        : `Transfert${estimate.round_trip ? ' Aller-retour' : ''}`;

    const surchargeNote =
      (estimate.surcharge_percent ?? 0) > 0 ? ` · Majoration +${estimate.surcharge_percent}%` : '';

    try {
      await api.createDocument({
        type: docType,
        company_profile_id: companyId ? Number(companyId) : null,
        pricing_mode: estimate.pricing_mode,
        pickup_address: pickupText.trim() || null,
        dropoff_address: dropoffText.trim() || null,
        distance_km: estimate.effective_distance_km ?? (Number(distance) || null),
        duration_minutes: estimate.effective_duration_minutes ?? (Number(duration) || null),
        items: [
          {
            description: `${modeTitle} — ${routeLabel}${surchargeNote}`,
            quantity: 1,
            unit_price_ht: estimate.subtotal_ht,
            vat_rate: estimate.vat_rate,
          },
        ],
      });
      setToast(t(lang, 'saved'));
      setTimeout(() => {
        setToast(null);
        onNavigate?.('documents');
      }, 900);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create document');
    } finally {
      setCreatingType(null);
    }
  }

  const marginColor =
    !estimate
      ? ''
      : estimate.margin_percent >= 55
        ? 'text-emerald-700 dark:text-emerald-400'
        : estimate.margin_percent >= 30
          ? 'text-amber-600 dark:text-amber-400'
          : 'text-red-600 dark:text-red-400';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="ri-heading">{t(lang, 'navCalculator')}</h2>
        {companies.length > 1 && (
          <div className="flex items-center gap-1.5">
            <Building2 className="h-4 w-4 text-slate-400 shrink-0" />
            <select
              value={companyId}
              onChange={(e) => {
                const next = e.target.value ? Number(e.target.value) : '';
                setCompanyId(next);
                if (estimate) void runEstimate({ companyIdOverride: next });
              }}
              className="ri-input py-1.5 text-xs w-auto max-w-[230px]"
            >
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.company_name} {c.vat_exempt ? '(0% TVA)' : ''}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="ri-card p-4 sm:p-5 space-y-4">
        {/* Transfert / Mise à disposition toggle */}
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

        {/* Address-to-Address Autocomplete (Départ -> Arrivée) */}
        <div className="space-y-2 relative">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] gap-2 items-end">
            <AddressAutocompleteInput
              label={t(lang, 'pickup')}
              placeholder="Aéroport Lyon Saint-Exupéry, Gare…"
              value={pickupText}
              onChangeText={(val) => {
                setPickupText(val);
                setPickupPlace(null);
              }}
              onSelect={(place) => {
                setPickupText(place.label);
                setPickupPlace(place);
              }}
            />

            <button
              type="button"
              onClick={swapAddresses}
              title="Swap"
              className="self-center sm:self-end h-9 w-9 mx-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center justify-center shrink-0"
            >
              <ArrowUpDown className="h-4 w-4" />
            </button>

            <AddressAutocompleteInput
              label={t(lang, 'dropoff')}
              placeholder="Paris, Genève, Courchevel…"
              value={dropoffText}
              onChangeText={(val) => {
                setDropoffText(val);
                setDropoffPlace(null);
              }}
              onSelect={(place) => {
                setDropoffText(place.label);
                setDropoffPlace(place);
              }}
            />
          </div>

          {(routingBusy || routeAutoFilled) && (
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
              {routingBusy ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {t(lang, 'routeCalculating')}
                </>
              ) : (
                <>
                  <Navigation className="h-3.5 w-3.5" />
                  {t(lang, 'routeAutoCalc')} · {distance} km · {duration} min
                </>
              )}
            </div>
          )}
        </div>

        {/* Mode-specific inputs */}
        {mode === 'transfer' ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {t(lang, 'distanceKm')}
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  value={distance}
                  onChange={(e) => setDistance(e.target.value)}
                  className="ri-input"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {t(lang, 'durationMin')}
                </label>
                <input
                  type="number"
                  min="0"
                  value={duration}
                  onChange={(e) => setDuration(e.target.value)}
                  className="ri-input"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => setRoundTrip((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold border transition ${
                roundTrip
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                  : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Repeat className="h-3.5 w-3.5" />
              {t(lang, 'roundTrip')}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                {t(lang, 'hoursLabel')}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_HOURS.map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setHours(String(h))}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                      Number(hours) === h
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {h}h
                  </button>
                ))}
                <input
                  type="number"
                  step="0.5"
                  min="1"
                  value={hours}
                  onChange={(e) => setHours(e.target.value)}
                  className="ri-input w-20 py-1 text-xs"
                  aria-label={t(lang, 'hoursLabel')}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {t(lang, 'includedKmPerHour')}
                </label>
                <input
                  type="number"
                  min="0"
                  value={includedKmPerHour}
                  onChange={(e) => setIncludedKmPerHour(e.target.value)}
                  className="ri-input"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {t(lang, 'distanceKm')}
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  value={distance}
                  onChange={(e) => setDistance(e.target.value)}
                  className="ri-input"
                />
              </div>
            </div>
          </div>
        )}

        {/* Quick Surcharges (Majorations) */}
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
            {t(lang, 'surcharge')} (%)
          </label>
          <div className="flex flex-wrap items-center gap-1.5">
            {QUICK_SURCHARGES.map(({ pct, key }) => (
              <button
                key={pct}
                type="button"
                onClick={() => setSurchargePct(String(pct))}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition ${
                  Number(surchargePct) === pct
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                }`}
              >
                {t(lang, key)}
              </button>
            ))}
            <input
              type="number"
              min="0"
              max="200"
              value={surchargePct}
              onChange={(e) => setSurchargePct(e.target.value)}
              className="ri-input w-20 py-1 text-xs"
              aria-label={t(lang, 'surcharge')}
            />
          </div>
        </div>

        {/* Collapsible Costs & Deadhead section */}
        <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
          <button
            type="button"
            onClick={() => setShowAdvancedCosts((v) => !v)}
            className="w-full flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400"
          >
            <span>{t(lang, 'costsAndDeadhead')}</span>
            {showAdvancedCosts ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>

          {showAdvancedCosts && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {t(lang, 'tollsHt')}
                </label>
                <input type="number" step="0.5" min="0" value={tolls} onChange={(e) => setTolls(e.target.value)} className="ri-input" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {t(lang, 'parkingHt')}
                </label>
                <input type="number" step="0.5" min="0" value={parking} onChange={(e) => setParking(e.target.value)} className="ri-input" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {t(lang, 'commissionPct')}
                </label>
                <input type="number" step="1" min="0" max="100" value={commission} onChange={(e) => setCommission(e.target.value)} className="ri-input" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {t(lang, 'approachKm')}
                </label>
                <input type="number" step="0.5" min="0" value={approachKm} onChange={(e) => setApproachKm(e.target.value)} className="ri-input" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {t(lang, 'returnEmptyKm')}
                </label>
                <input type="number" step="0.5" min="0" value={returnEmptyKm} onChange={(e) => setReturnEmptyKm(e.target.value)} className="ri-input" />
              </div>
            </div>
          )}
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
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 sm:p-5 space-y-4">
          {estimate.company_name && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
              <span className="font-semibold">{estimate.company_name}</span>
              <div className="flex flex-wrap gap-1.5">
                {estimate.round_trip && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 font-semibold">
                    {t(lang, 'roundTrip')}
                  </span>
                )}
                {(estimate.extra_km ?? 0) > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 font-semibold">
                    +{estimate.extra_km} {t(lang, 'extraKmBadge')} ({estimate.extra_km_ht?.toFixed(2)} €)
                  </span>
                )}
                {(estimate.surcharge_percent ?? 0) > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/60 text-blue-800 dark:text-blue-200 font-semibold">
                    +{estimate.surcharge_percent}% ({estimate.surcharge_ht?.toFixed(2)} €)
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="ri-card p-3">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">HT</div>
              <div className="font-bold text-sm sm:text-base text-slate-900 dark:text-white">
                {estimate.subtotal_ht.toFixed(2)} €
              </div>
            </div>
            <div className="ri-card p-3">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">TVA ({estimate.vat_rate}%)</div>
              <div className="font-bold text-sm sm:text-base text-slate-900 dark:text-white">
                {estimate.vat_amount.toFixed(2)} €
              </div>
            </div>
            <div className="ri-card p-3">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">TTC</div>
              <div className="font-bold text-sm sm:text-base text-emerald-700 dark:text-emerald-400">
                {estimate.total_ttc.toFixed(2)} €
              </div>
            </div>
          </div>

          <div className="ri-card p-3 space-y-1.5 text-xs">
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
              <span>
                {t(lang, 'vehicleCost')} ({estimate.total_driven_km ?? estimate.effective_distance_km ?? distance} km
                {(estimate.deadhead_km ?? 0) > 0 ? ` · incl. ${estimate.deadhead_km} km à vide` : ''})
              </span>
              <span className="font-semibold">−{estimate.costs.vehicle_cost.toFixed(2)} €</span>
            </div>
            {(estimate.costs.tolls_ht > 0 || (estimate.costs.parking_ht ?? 0) > 0 || estimate.costs.platform_fee > 0) && (
              <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                <span>{t(lang, 'totalCosts')}</span>
                <span className="font-semibold">−{estimate.costs.total_costs.toFixed(2)} €</span>
              </div>
            )}
            <div className="flex items-center justify-between pt-1.5 border-t border-slate-200 dark:border-slate-700 text-sm">
              <span className="font-medium text-slate-700 dark:text-slate-200">{t(lang, 'netProfit')}</span>
              <span className={`font-bold ${marginColor}`}>
                {estimate.estimated_net_profit.toFixed(2)} € ({estimate.margin_percent.toFixed(1)}%)
              </span>
            </div>
          </div>

          {/* 1-Click Conversion into Devis, Bon de commande, or Facture */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              disabled={creatingType !== null}
              onClick={() => void createDocumentFromEstimate('order_form')}
              className="rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white py-2.5 px-3 text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              {creatingType === 'order_form' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileCheck2 className="h-3.5 w-3.5" />}
              {t(lang, 'saveAsOrderForm')}
            </button>
            <button
              type="button"
              disabled={creatingType !== null}
              onClick={() => void createDocumentFromEstimate('quote')}
              className="rounded-xl bg-slate-900 dark:bg-slate-700 hover:opacity-90 disabled:opacity-50 text-white py-2.5 px-3 text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              {creatingType === 'quote' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />}
              {t(lang, 'saveAsQuote')}
            </button>
            <button
              type="button"
              disabled={creatingType !== null}
              onClick={() => void createDocumentFromEstimate('invoice')}
              className="ri-btn-outline py-2.5 px-3 text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              {creatingType === 'invoice' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileSpreadsheet className="h-3.5 w-3.5" />}
              {t(lang, 'saveAsInvoice')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

interface AutocompleteProps {
  label: string;
  placeholder: string;
  value: string;
  onChangeText: (value: string) => void;
  onSelect: (place: GeoPlace) => void;
}

function AddressAutocompleteInput({ label, placeholder, value, onChangeText, onSelect }: AutocompleteProps) {
  const [results, setResults] = useState<GeoPlace[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const skipNextFetchRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }
    const q = value.trim();
    if (q.length < 3) {
      setResults([]);
      setOpen(false);
      return;
    }

    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      searchAddresses(q, ctrl.signal)
        .then((list) => {
          setResults(list);
          setOpen(list.length > 0);
        })
        .catch(() => {
          // Ignore abort or offline failures
        })
        .finally(() => setLoading(false));
    }, 260);

    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [value]);

  return (
    <div ref={containerRef} className="relative">
      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">{label}</label>
      <div className="relative">
        <MapPin className="h-3.5 w-3.5 text-slate-400 absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChangeText(e.target.value)}
          onFocus={() => {
            if (results.length > 0) setOpen(true);
          }}
          className="ri-input ps-8 pe-7 text-xs"
        />
        {loading && (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400 absolute end-2.5 top-1/2 -translate-y-1/2" />
        )}
      </div>
      {open && results.length > 0 && (
        <ul className="absolute z-40 mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg max-h-56 overflow-auto divide-y divide-slate-100 dark:divide-slate-800">
          {results.map((place, idx) => (
            <li key={`${place.label}-${idx}`}>
              <button
                type="button"
                onClick={() => {
                  skipNextFetchRef.current = true;
                  onSelect(place);
                  setOpen(false);
                }}
                className="w-full text-start px-3 py-2 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition"
              >
                <div className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">{place.label}</div>
                {place.context && (
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{place.context}</div>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
