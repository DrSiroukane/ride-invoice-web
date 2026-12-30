import type { CompanyProfile, FareEstimate, InvoiceClient, RideDocument, RideExpense, User } from '../types';
import { offlineDb, type OutboxItem } from './offlineDb';

type OutboxListener = (items: OutboxItem[]) => void;
const listeners = new Set<OutboxListener>();

export function subscribeOutbox(listener: OutboxListener): () => void {
  listeners.add(listener);
  void offlineDb.listOutbox().then(listener);
  return () => listeners.delete(listener);
}

export async function notifyOutboxListeners(): Promise<OutboxItem[]> {
  const items = await offlineDb.listOutbox();
  listeners.forEach((fn) => fn(items));
  return items;
}

export function generateClientUuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `offline-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function enqueueOfflineItem(
  entity: OutboxItem['entity'],
  payload: Record<string, any>,
  localRecord: Record<string, any>,
  autoIssue = false,
): Promise<OutboxItem> {
  const client_uuid = (payload.client_uuid as string) || generateClientUuid();
  const item: OutboxItem = {
    client_uuid,
    entity,
    payload: { ...payload, client_uuid },
    auto_issue: autoIssue,
    local_record: { ...localRecord, client_uuid, _offline_pending: true },
    created_at: new Date().toISOString(),
    status: 'pending',
    attempts: 0,
    last_error: null,
  };

  await offlineDb.putOutbox(item);
  await notifyOutboxListeners();
  return item;
}

export async function mergePendingIntoList<T extends { client_uuid?: string | null }>(
  entity: OutboxItem['entity'],
  serverItems: T[],
): Promise<T[]> {
  const outbox = await offlineDb.listOutbox();
  const serverUuids = new Set(serverItems.map((i) => i.client_uuid).filter(Boolean));
  const pendingRecords = outbox
    .filter((o) => o.entity === entity && !serverUuids.has(o.client_uuid))
    .map((o) => o.local_record as T);
  return [...pendingRecords.reverse(), ...serverItems];
}

/**
 * Offline Fare Estimator mirroring RideAnalyticsController::estimateFare()
 * using cached CompanyProfile rates so VTC drivers can quote fares with zero signal.
 */
export function estimateFareOffline(
  payload: {
    company_profile_id?: number | null;
    pricing_mode: 'transfer' | 'hourly';
    distance_km: number;
    duration_minutes: number;
    round_trip?: boolean;
    approach_km?: number;
    return_empty_km?: number;
    included_km_per_hour?: number;
    surcharge_percent?: number;
    tolls_ht: number;
    parking_ht?: number;
    extras_ht?: number;
    platform_commission_percent: number;
  },
  companies: CompanyProfile[],
): FareEstimate {
  const profile =
    (payload.company_profile_id
      ? companies.find((c) => c.id === payload.company_profile_id)
      : undefined) ||
    companies.find((c) => c.is_default) ||
    companies[0];

  const mode = payload.pricing_mode;
  const distanceKm = Number(payload.distance_km) || 0;
  const durationMinutes = Number(payload.duration_minutes) || 0;
  const roundTrip = Boolean(payload.round_trip);
  const approachKm = Number(payload.approach_km) || 0;
  const returnEmptyKm = Number(payload.return_empty_km) || 0;
  const surchargePct = Number(payload.surcharge_percent) || 0;
  const tollsHt = Number(payload.tolls_ht) || 0;
  const parkingHt = Number(payload.parking_ht) || 0;
  const extrasHt = Number(payload.extras_ht) || 0;
  const vehicleCostPerKm = profile?.vehicle_cost_per_km ?? 0.35;
  const commissionPct = Number(payload.platform_commission_percent) || 0;

  let effectiveDistanceKm = distanceKm;
  let effectiveDurationMinutes = durationMinutes;
  let hours: number | null = null;
  let includedKm: number | null = null;
  let extraKm = 0;
  let extraKmHt = 0;
  let rawFareHt = 0;
  let defaultVat = 10;

  if (mode === 'hourly') {
    hours = Math.max(1, Math.ceil(durationMinutes / 30) * 0.5);
    const hourlyRate = profile?.default_hourly_rate_ht ?? 60;
    const includedKmPerHour = payload.included_km_per_hour ?? 25;
    const extraKmRate = profile?.default_rate_per_km_ht ?? 1.8;
    includedKm = Math.round(hours * includedKmPerHour * 10) / 10;
    extraKm = includedKmPerHour > 0 ? Math.max(0, Math.round((effectiveDistanceKm - includedKm) * 10) / 10) : 0;
    extraKmHt = Math.round(extraKm * extraKmRate * 100) / 100;
    rawFareHt = hours * hourlyRate + extraKmHt;
    defaultVat = 20;
  } else {
    const mult = roundTrip ? 2 : 1;
    effectiveDistanceKm = Math.round(distanceKm * mult * 10) / 10;
    effectiveDurationMinutes = durationMinutes * mult;
    const baseFare = profile?.default_base_fare_ht ?? 10;
    const ratePerKm = profile?.default_rate_per_km_ht ?? 1.8;
    const ratePerMin = profile?.default_rate_per_minute_ht ?? 0.35;
    rawFareHt = baseFare + effectiveDistanceKm * ratePerKm + effectiveDurationMinutes * ratePerMin;
    defaultVat = 10;
  }

  const surchargeHt = Math.round(rawFareHt * (surchargePct / 100) * 100) / 100;
  const subtotalHt = Math.round((rawFareHt + surchargeHt + tollsHt + parkingHt + extrasHt) * 100) / 100;
  const vatRate = profile?.vat_exempt ? 0 : defaultVat;
  const vatAmount = Math.round(subtotalHt * (vatRate / 100) * 100) / 100;
  const totalTtc = Math.round((subtotalHt + vatAmount) * 100) / 100;

  const deadheadKm = Math.round((approachKm + returnEmptyKm) * 10) / 10;
  const totalDrivenKm = Math.round((effectiveDistanceKm + deadheadKm) * 10) / 10;
  const vehicleCost = Math.round(totalDrivenKm * vehicleCostPerKm * 100) / 100;
  const platformFee = Math.round(subtotalHt * (commissionPct / 100) * 100) / 100;
  const totalCosts = Math.round((vehicleCost + tollsHt + parkingHt + platformFee) * 100) / 100;
  const estimatedNetProfit = Math.round((subtotalHt - totalCosts) * 100) / 100;
  const marginPercent = subtotalHt > 0 ? Math.round((estimatedNetProfit / subtotalHt) * 1000) / 10 : 0;

  return {
    company_profile_id: profile?.id ?? null,
    company_name: profile?.company_name ?? null,
    pricing_mode: mode,
    round_trip: mode === 'transfer' && roundTrip,
    effective_distance_km: effectiveDistanceKm,
    effective_duration_minutes: effectiveDurationMinutes,
    deadhead_km: deadheadKm,
    total_driven_km: totalDrivenKm,
    hours,
    included_km: includedKm,
    extra_km: extraKm,
    extra_km_ht: extraKmHt,
    surcharge_percent: surchargePct,
    surcharge_ht: surchargeHt,
    parking_ht: parkingHt,
    extras_ht: extrasHt,
    currency: profile?.default_currency ?? 'EUR',
    subtotal_ht: subtotalHt,
    vat_rate: vatRate,
    vat_amount: vatAmount,
    total_ttc: totalTtc,
    costs: {
      vehicle_cost: vehicleCost,
      tolls_ht: tollsHt,
      parking_ht: parkingHt,
      platform_fee: platformFee,
      total_costs: totalCosts,
    },
    estimated_net_profit: estimatedNetProfit,
    margin_percent: marginPercent,
  };
}

/**
 * Generates a clean provisional printable HTML view for an offline Bon de commande
 * so drivers can show a compliant booking voucher during roadside inspection even with zero signal.
 */
export function openOfflineBonPrintView(doc: RideDocument, company?: CompanyProfile | null): void {
  const esc = (v?: string | number | null) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  const html = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <title>BON PROVISOIRE (HORS LIGNE)</title>
  <style>
    body { font-family: Arial, sans-serif; color: #111827; max-width: 720px; margin: 28px auto; padding: 0 20px; font-size: 13px; line-height: 1.5; }
    .banner { background: #fef3c7; border: 1px solid #f59e0b; color: #92400e; padding: 10px 14px; border-radius: 8px; font-weight: 700; text-align: center; margin-bottom: 20px; }
    h1 { color: #059669; font-size: 16px; text-align: center; margin-bottom: 22px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 20px; }
    h2 { color: #059669; font-size: 12px; text-transform: uppercase; margin: 0 0 8px 0; }
    .box { border: 1px solid #e5e7eb; border-radius: 8px; padding: 12px; }
    .print-btn { display: inline-block; margin-bottom: 16px; padding: 8px 16px; background: #059669; color: #fff; border: none; border-radius: 8px; font-weight: 700; cursor: pointer; }
    @media print { .print-btn { display: none; } }
  </style>
</head>
<body>
  <button class="print-btn" onclick="window.print()">Imprimer / Enregistrer PDF</button>
  <div class="banner">BON DE COMMANDE PROVISOIRE — CRÉÉ HORS LIGNE (En attente de numérotation serveur)</div>
  <h1>${esc(doc.document_number || 'HORS-LIGNE')}</h1>
  <div class="grid">
    <div class="box">
      <h2>Entreprise</h2>
      <div><strong>${esc(company?.company_name || doc.seller_snapshot?.company_name || '')}</strong></div>
      ${company?.address ? `<div>${esc(company.address)} ${esc(company.postal_code)} ${esc(company.city)}</div>` : ''}
      ${company?.siret ? `<div>SIRET : ${esc(company.siret)}</div>` : ''}
      ${company?.evtc_number ? `<div>EVTC : ${esc(company.evtc_number)}</div>` : ''}
    </div>
    <div class="box">
      <h2>Client</h2>
      <div><strong>${esc(doc.client?.company_name || doc.client?.name || doc.client_snapshot?.name || 'Client')}</strong></div>
      <div>${esc(doc.client?.phone || doc.client_snapshot?.phone || '')}</div>
    </div>
  </div>
  <div class="box" style="margin-bottom: 16px;">
    <h2>Prestation (${doc.pricing_mode === 'hourly' ? 'Mise à disposition' : 'Transfert'})</h2>
    <div><strong>Date &amp; heure :</strong> ${esc(doc.ride_date || '')}</div>
    <div><strong>Prise en charge :</strong> ${esc(doc.pickup_address || '—')}</div>
    <div><strong>Destination :</strong> ${esc(doc.dropoff_address || '—')}</div>
    <div><strong>Passagers :</strong> ${esc(doc.passengers || 1)} ${doc.flight_number ? `· <strong>Vol :</strong> ${esc(doc.flight_number)}` : ''}</div>
    ${doc.driver_name ? `<div><strong>Chauffeur :</strong> ${esc(doc.driver_name)} ${doc.vehicle_plate ? `(${esc(doc.vehicle_plate)})` : ''}</div>` : ''}
    ${doc.notes ? `<div><strong>Remarques :</strong> ${esc(doc.notes)}</div>` : ''}
  </div>
</body>
</html>`;

  const w = window.open('', '_blank');
  if (w) {
    w.document.open();
    w.document.write(html);
    w.document.close();
  }
}

// ── Checksum-Verified Offline Backup Export & Import ─────────────────────────

interface BackupPayload {
  version: 1;
  exported_at: string;
  user_id: number;
  user_email: string;
  snapshots: Record<string, any>;
  outbox: OutboxItem[];
}

interface BackupEnvelope {
  data: BackupPayload;
  sha256: string;
}

async function computeSha256(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hashBuf = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic checksum in non-HTTPS dev contexts
  let h = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 16777619);
  }
  return `fnv-${(h >>> 0).toString(16).padStart(8, '0')}`;
}

export async function exportOfflineBackup(user: User): Promise<{ filename: string; json: string; outboxCount: number }> {
  const [snapshots, outbox] = await Promise.all([offlineDb.getAllSnapshots(), offlineDb.listOutbox()]);
  const data: BackupPayload = {
    version: 1,
    exported_at: new Date().toISOString(),
    user_id: user.id,
    user_email: user.email,
    snapshots,
    outbox,
  };
  const sha256 = await computeSha256(JSON.stringify(data));
  const envelope: BackupEnvelope = { data, sha256 };
  const dateTag = new Date().toISOString().slice(0, 10);
  return {
    filename: `ride-invoice-offline-backup-${dateTag}.json`,
    json: JSON.stringify(envelope, null, 2),
    outboxCount: outbox.length,
  };
}

export async function importOfflineBackup(
  jsonText: string,
  currentUser: User,
): Promise<{ importedOutbox: number; skippedDuplicates: number }> {
  let parsed: BackupEnvelope;
  try {
    parsed = JSON.parse(jsonText) as BackupEnvelope;
  } catch {
    throw new Error('Invalid backup file (corrupted JSON).');
  }

  if (!parsed?.data || parsed.data.version !== 1 || !parsed.sha256) {
    throw new Error('Unsupported backup format.');
  }

  const expectedHash = await computeSha256(JSON.stringify(parsed.data));
  if (expectedHash !== parsed.sha256) {
    throw new Error('Backup integrity check failed (file was modified or corrupted).');
  }

  if (parsed.data.user_id !== currentUser.id && parsed.data.user_email !== currentUser.email) {
    throw new Error(`This backup belongs to ${parsed.data.user_email}, not ${currentUser.email}.`);
  }

  const existingOutbox = await offlineDb.listOutbox();
  const existingUuids = new Set(existingOutbox.map((o) => o.client_uuid));

  let importedOutbox = 0;
  let skippedDuplicates = 0;

  for (const item of parsed.data.outbox ?? []) {
    if (!item?.client_uuid || !item?.entity || !item?.payload) continue;
    if (existingUuids.has(item.client_uuid)) {
      skippedDuplicates++;
      continue;
    }
    await offlineDb.putOutbox({ ...item, status: 'pending', last_error: null });
    importedOutbox++;
  }

  // Also restore local read snapshots if local cache is currently empty
  const snapshotKeys = ['dashboard', 'companies', 'drivers', 'clients', 'documents', 'expenses'] as const;
  for (const key of snapshotKeys) {
    if (parsed.data.snapshots?.[key]) {
      const current = await offlineDb.getSnapshot(key);
      if (!current) {
        await offlineDb.setSnapshot(key, parsed.data.snapshots[key]);
      }
    }
  }

  await notifyOutboxListeners();
  return { importedOutbox, skippedDuplicates };
}

export type SyncCallbacks = {
  createClient: (payload: Record<string, any>) => Promise<InvoiceClient>;
  createDocument: (payload: Record<string, any>) => Promise<RideDocument>;
  createExpense: (payload: Record<string, any>) => Promise<RideExpense>;
};

let syncInFlight: Promise<{ synced: number; failed: number; remaining: number }> | null = null;

export async function runOutboxSync(
  callbacks: SyncCallbacks,
): Promise<{ synced: number; failed: number; remaining: number }> {
  if (!navigator.onLine) {
    const current = await offlineDb.listOutbox();
    return { synced: 0, failed: 0, remaining: current.length };
  }
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    const all = await offlineDb.listOutbox();
    // Strict FIFO dependency order: clients first, then documents, then expenses
    const order: Record<OutboxItem['entity'], number> = { client: 1, document: 2, expense: 3 };
    const sorted = [...all].sort((a, b) => {
      const diff = order[a.entity] - order[b.entity];
      return diff !== 0 ? diff : a.created_at.localeCompare(b.created_at);
    });

    let synced = 0;
    let failed = 0;

    for (const item of sorted) {
      await offlineDb.putOutbox({ ...item, status: 'syncing' });
      try {
        if (item.entity === 'client') {
          await callbacks.createClient(item.payload);
        } else if (item.entity === 'document') {
          await callbacks.createDocument({
            ...item.payload,
            auto_issue: item.auto_issue ?? false,
          });
        } else if (item.entity === 'expense') {
          await callbacks.createExpense(item.payload);
        }
        await offlineDb.deleteOutbox(item.client_uuid);
        synced++;
      } catch (err: any) {
        const status = err?.status;
        // Stop sync immediately on auth/license failure — preserve outbox intact!
        if (status === 401 || status === 403) {
          await offlineDb.putOutbox({
            ...item,
            status: 'pending',
            last_error: err?.message || 'License or session required to sync.',
          });
          break;
        }
        await offlineDb.putOutbox({
          ...item,
          status: 'failed',
          attempts: item.attempts + 1,
          last_error: err instanceof Error ? err.message : 'Sync failed',
        });
        failed++;
      }
    }

    const remaining = (await notifyOutboxListeners()).length;
    return { synced, failed, remaining };
  })().finally(() => {
    syncInFlight = null;
  });

  return syncInFlight;
}
