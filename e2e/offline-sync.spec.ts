import crypto from 'node:crypto';
import { expect, test } from '@playwright/test';

const { privateKey: TEST_ED25519_PRIV, publicKey: TEST_ED25519_PUB } = crypto.generateKeyPairSync('ed25519');
// Raw 32-byte Ed25519 public key (last 32 bytes of SPKI DER encoding)
const TEST_ED25519_PUB_B64 = TEST_ED25519_PUB.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64');

function signEd25519Lease(payload: Record<string, unknown>) {
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(payload).sort()) {
    sorted[key] = payload[key];
  }
  const canonical = Buffer.from(JSON.stringify(sorted), 'utf8');
  const sig = crypto.sign(null, canonical, TEST_ED25519_PRIV).toString('base64');
  return {
    alg: 'Ed25519',
    payload,
    signature: sig,
    public_key: TEST_ED25519_PUB_B64,
  };
}

const DEMO_USER = {
  id: 27,
  application_id: 2,
  name: 'Ali Laiche (VTC)',
  email: 'multi@demo.test',
};

const DEMO_COMPANIES = [
  {
    id: 1,
    is_default: true,
    company_name: 'LAICHE SERVICES',
    vat_exempt: false,
    vehicle_cost_per_km: 0.4,
    default_currency: 'EUR',
    document_language: 'fr',
    default_base_fare_ht: 10,
    default_rate_per_km_ht: 2.0,
    default_rate_per_minute_ht: 0.5,
    default_hourly_rate_ht: 75,
  },
];

test.describe('Offline-first mode: PIN lock, offline writes, backup export, and auto-sync', () => {
  test('sets PIN, locks on reload, creates Client & Bon offline, calculates offline, exports backup, and auto-syncs online', async ({
    page,
    context,
  }) => {
    const syncedClients: Array<Record<string, any>> = [];
    const syncedDocs: Array<Record<string, any>> = [];
    let isOffline = false;

    await page.route('**/api/**', async (route) => {
      if (isOffline) {
        return route.abort('internetdisconnected');
      }
      const req = route.request();
      const url = new URL(req.url());
      const path = url.pathname;
      const method = req.method();

      const ok = (data: unknown, message: string | null = null, status = 'success', code = 200) =>
        route.fulfill({
          status: code,
          contentType: 'application/json',
          body: JSON.stringify({ status, message, data }),
        });

      if (path === '/api/license/status') {
        const now = new Date();
        const graceUntil = new Date(now.getTime() + 72 * 3_600_000).toISOString();
        return ok(
          {
            license_feature_enabled: true,
            plan: 'plus',
            is_trial: false,
            expired_at: new Date(now.getTime() + 30 * 86_400_000).toISOString(),
            offline_grace_period_hours: 72,
            offline_warning_hours: 12,
            offline_lease: signEd25519Lease({
              v: 2,
              user_id: DEMO_USER.id,
              application_id: 2,
              device_id: 99,
              device_extra_id: 'web-offline-test-device',
              plan: 'plus',
              issued_at: now.toISOString(),
              grace_until: graceUntil,
              license_expires_at: new Date(now.getTime() + 30 * 86_400_000).toISOString(),
              offline_grace_hours: 72,
              offline_warning_hours: 12,
            }),
          },
          'License is valid for this device.',
          'ok',
        );
      }

      if (path === '/api/license/devices') return ok({ devices: [] });
      if (path === '/api/ride-invoice/companies') return ok({ companies: DEMO_COMPANIES });
      if (path === '/api/ride-invoice/drivers') return ok({ drivers: [] });
      if (path === '/api/ride-invoice/dashboard/summary') {
        return ok({
          onboarding: { has_company_profile: true, has_documents: true },
          revenue: { total_ht: 200, total_vat: 20, total_ttc: 220, collected_ttc: 220, unpaid_ttc: 0 },
          expenses: { total_ht: 50, total_vat: 10, total_ttc: 60 },
          net_profit_ht: 150,
          document_counts: { quotes: 0, order_forms: 1, invoices: 1, credit_notes: 0 },
          upcoming_rides: [],
        });
      }

      if (path === '/api/ride-invoice/clients' && method === 'GET') {
        return ok({ clients: syncedClients, archived_count: 0 });
      }
      if (path === '/api/ride-invoice/clients' && method === 'POST') {
        const body = req.postDataJSON();
        const saved = { id: 700 + syncedClients.length, ...body };
        syncedClients.push(saved);
        return ok({ client: saved }, 'Client created.', 'success', 201);
      }

      if (path === '/api/ride-invoice/documents' && method === 'GET') {
        return ok({ documents: syncedDocs });
      }
      if (path === '/api/ride-invoice/documents' && method === 'POST') {
        const body = req.postDataJSON();
        const saved = {
          id: 800 + syncedDocs.length,
          ...body,
          status: body.auto_issue ? 'issued' : 'draft',
          document_number: body.auto_issue ? 'BON-2026-0101' : null,
          subtotal_ht: 0,
          vat_amount: 0,
          total_ttc: 0,
          currency: 'EUR',
          items: [],
        };
        syncedDocs.push(saved);
        return ok({ document: saved }, 'Document created.', 'success', 201);
      }

      if (path === '/api/ride-invoice/expenses' && method === 'GET') {
        return ok({ expenses: [] });
      }

      return ok({});
    });

    // Seed auth session before load
    await page.addInitScript(() => {
      localStorage.setItem('ri_access_token', 'mock-token-offline');
      localStorage.setItem('ri_user', JSON.stringify({ id: 27, name: 'Ali Laiche (VTC)', email: 'multi@demo.test' }));
      localStorage.setItem('ri_device_id', 'web-offline-test-device');
      localStorage.setItem('ri_ui_lang', 'fr');
    });

    // 1. Load online so signed offline_lease + snapshots populate IndexedDB
    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { name: 'Accueil' })).toBeVisible();
    await page.goto('/profile');
    await expect(page.getByText('LAICHE SERVICES')).toBeVisible();

    // 2. Set a 4-digit PIN (1234) in Account
    await page.goto('/account');
    await page.getByPlaceholder('1234').fill('1234');
    await page.getByRole('button', { name: 'Définir le PIN' }).click();
    await expect(page.getByText('PIN actif')).toBeVisible();

    // 3. Go OFFLINE & reload — verify PIN Lock Screen protects the app offline
    isOffline = true;
    await context.setOffline(true);
    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { name: 'Déverrouiller Ride Invoice' })).toBeVisible();

    // Wrong PIN (9999) is rejected
    for (const d of ['9', '9', '9', '9']) {
      await page.getByRole('button', { name: d, exact: true }).click();
    }
    await expect(page.getByText(/Code PIN incorrect/i)).toBeVisible();

    // Correct PIN (1234) unlocks cleanly even while offline!
    for (const d of ['1', '2', '3', '4']) {
      await page.getByRole('button', { name: d, exact: true }).click();
    }
    await expect(page.getByRole('heading', { name: 'Accueil' })).toBeVisible();
    await expect(page.getByText(/Mode hors ligne/i)).toBeVisible();

    async function openTab(label: string) {
      await page.locator('aside button, nav button').filter({ hasText: label }).locator('visible=true').first().click();
    }

    // 4. Create a Client completely OFFLINE (in-app navigation keeps the unlocked session)
    await openTab('Clients');
    await page.getByPlaceholder('Nom du client').fill('Client Tunnel Alpin');
    await page.getByRole('button', { name: /Ajouter un client/i }).click();
    await expect(page.getByText('Client Tunnel Alpin')).toBeVisible();
    await expect(page.getByText('Hors ligne', { exact: true }).first()).toBeVisible();

    // 5. Create a Bon de commande completely OFFLINE
    await openTab('Documents');
    await page.getByRole('button', { name: /Nouveau document/i }).click();
    await page.getByPlaceholder('Nom du client').fill('Passager Courchevel');
    await page.getByRole('button', { name: 'Générer le Bon' }).click();
    await expect(page.getByText('Passager Courchevel')).toBeVisible();

    // 6. Use Fare Calculator completely OFFLINE (uses cached company rates)
    await openTab('Calculateur');
    await page.getByRole('button', { name: /Calculer tarif/i }).click();
    await expect(page.getByText('Bénéfice net')).toBeVisible();

    // 7. Export Offline Backup JSON while still OFFLINE
    await openTab('Compte');
    await expect(page.getByText(/En attente de synchronisation:\s*2/i)).toBeVisible();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /Exporter sauvegarde/i }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^ride-invoice-offline-backup-\d{4}-\d{2}-\d{2}\.json$/);

    // 8. Go BACK ONLINE — verify automatic FIFO outbox sync pushes both records with client_uuid!
    isOffline = false;
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));

    await expect.poll(() => syncedClients.length, { timeout: 8000 }).toBe(1);
    await expect.poll(() => syncedDocs.length, { timeout: 8000 }).toBe(1);
    expect(syncedClients[0].client_uuid).toBeTruthy();
    expect(syncedDocs[0].client_uuid).toBeTruthy();
    expect(syncedDocs[0].auto_issue).toBe(true);
    await expect(page.getByText(/En attente de synchronisation:\s*0/i)).toBeVisible();
  });

  test('shows staged reminders at 24h, 12h, and 6h offline, and resets countdown + reminders upon returning online', async ({
    page,
    context,
  }) => {
    let isOffline = false;
    let licenseChecks = 0;
    // Start with a lease that has 20h left so going offline triggers the 24h reminder first
    let nextGraceHours = 20;

    await page.route('**/api/**', async (route) => {
      if (isOffline) {
        return route.abort('internetdisconnected');
      }
      const req = route.request();
      const path = new URL(req.url()).pathname;

      const ok = (data: unknown, message: string | null = null, status = 'success', code = 200) =>
        route.fulfill({
          status: code,
          contentType: 'application/json',
          body: JSON.stringify({ status, message, data }),
        });

      if (path === '/api/license/status') {
        licenseChecks++;
        const now = new Date();
        const graceUntil = new Date(now.getTime() + nextGraceHours * 3_600_000).toISOString();
        return ok(
          {
            license_feature_enabled: true,
            plan: 'plus',
            is_trial: false,
            expired_at: new Date(now.getTime() + 30 * 86_400_000).toISOString(),
            offline_grace_period_hours: 72,
            offline_warning_hours: 12,
            offline_lease: signEd25519Lease({
              v: 2,
              user_id: DEMO_USER.id,
              application_id: 2,
              device_id: 99,
              device_extra_id: 'web-offline-reminder-device',
              plan: 'plus',
              issued_at: new Date(now.getTime() + licenseChecks * 1000).toISOString(),
              grace_until: graceUntil,
              license_expires_at: new Date(now.getTime() + 30 * 86_400_000).toISOString(),
              offline_grace_hours: 72,
              offline_warning_hours: 12,
            }),
          },
          'License is valid for this device.',
          'ok',
        );
      }

      if (path === '/api/ride-invoice/dashboard/summary') {
        return ok({
          onboarding: { has_company_profile: true, has_documents: true },
          revenue: { total_ht: 0, total_vat: 0, total_ttc: 0, collected_ttc: 0, unpaid_ttc: 0 },
          expenses: { total_ht: 0, total_vat: 0, total_ttc: 0 },
          net_profit_ht: 0,
          document_counts: { quotes: 0, order_forms: 0, invoices: 0, credit_notes: 0 },
          upcoming_rides: [],
        });
      }

      return ok({});
    });

    await page.addInitScript(() => {
      localStorage.setItem('ri_access_token', 'mock-token-reminders');
      localStorage.setItem('ri_user', JSON.stringify({ id: 27, name: 'Ali Laiche (VTC)', email: 'multi@demo.test' }));
      localStorage.setItem('ri_device_id', 'web-offline-reminder-device');
      localStorage.setItem('ri_ui_lang', 'fr');
    });

    // Helper to re-sign the stored lease with a new grace_until (preserving issued_at)
    // to simulate time elapsing offline across the 24h -> 12h -> 6h milestones with valid Ed25519 signature.
    async function setStoredLeaseRemainingHours(hoursLeft: number) {
      const existingLease = await page.evaluate(async () => {
        return await new Promise<any>((resolve, reject) => {
          const req = indexedDB.open('ride_invoice_offline_v1', 1);
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction('meta', 'readonly');
            const getReq = tx.objectStore('meta').get('offline_lease');
            getReq.onsuccess = () => {
              const res = getReq.result;
              db.close();
              resolve(res);
            };
            getReq.onerror = () => reject(getReq.error);
          };
        });
      });

      const updatedPayload = {
        ...existingLease.payload,
        grace_until: new Date(Date.now() + hoursLeft * 3_600_000).toISOString(),
      };
      const signedLease = signEd25519Lease(updatedPayload);

      await page.evaluate(async (lease) => {
        await new Promise<void>((resolve, reject) => {
          const req = indexedDB.open('ride_invoice_offline_v1', 1);
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction('meta', 'readwrite');
            tx.objectStore('meta').put(lease, 'offline_lease');
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
        });
        window.dispatchEvent(new Event('offline'));
      }, signedLease);
    }

    // 1. Load online — NO reminder shown while online
    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { name: 'Accueil' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // 2. Go offline with 20h remaining -> 24h reminder dialog triggers!
    isOffline = true;
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/moins de 24h restantes/i)).toBeVisible();

    // Dismiss 24h reminder -> stays hidden while still at 18h remaining
    await dialog.getByRole('button', { name: /Me rappeler plus tard/i }).click();
    await expect(dialog).toHaveCount(0);
    await setStoredLeaseRemainingHours(18);
    await expect(dialog).toHaveCount(0);

    // 3. Cross below 12h (10h remaining) -> 12h reminder triggers again!
    await setStoredLeaseRemainingHours(10);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/moins de 12h restantes/i)).toBeVisible();
    await dialog.getByRole('button', { name: /Me rappeler plus tard/i }).click();
    await expect(dialog).toHaveCount(0);

    // 4. Cross below 6h (4h remaining) -> urgent 6h reminder triggers!
    await setStoredLeaseRemainingHours(4);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/Urgent : moins de 6h hors ligne restantes/i)).toBeVisible();

    // 5. Return ONLINE -> fresh 72h lease issued, reminder disappears & countdown restarts!
    nextGraceHours = 72;
    isOffline = false;
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));

    await expect(dialog).toHaveCount(0);
    await expect.poll(() => licenseChecks, { timeout: 6000 }).toBeGreaterThanOrEqual(2);

    // 6. Go offline again right after renewing online -> full 72h countdown, NO reminder dialog!
    isOffline = true;
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await expect(page.getByText(/Mode hors ligne/i)).toBeVisible();
    await expect(page.getByText(/7[12]h/)).toBeVisible();
    await expect(dialog).toHaveCount(0);

    // 7. Anti-tamper check: editing grace_until directly in IndexedDB WITHOUT a valid Ed25519 signature locks the app!
    await page.evaluate(async () => {
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ride_invoice_offline_v1', 1);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('meta', 'readwrite');
          const store = tx.objectStore('meta');
          const getReq = store.get('offline_lease');
          getReq.onsuccess = () => {
            const lease = getReq.result;
            if (lease?.payload) {
              lease.payload.grace_until = new Date(Date.now() + 365 * 86_400_000).toISOString();
              store.put(lease, 'offline_lease');
            }
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      });
      window.dispatchEvent(new Event('offline'));
    });

    await expect(page.getByRole('heading', { name: 'Activer une licence' })).toBeVisible();
  });
});
