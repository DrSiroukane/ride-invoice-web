import { expect, test, type Page } from '@playwright/test';

interface MockState {
  licensed: boolean;
  freeSlots: boolean;
  archivedClientIds: Set<number>;
  createdDocuments: Array<Record<string, any>>;
  lastSuspendPayload: Record<string, any> | null;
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
    legal_form: 'SASU',
    siret: '98149610200014',
    evtc_number: 'EVTC0Y9240029',
    vat_exempt: false,
    driver_name: 'LAICHE Ali',
    vehicle_name: 'Mercedes Classe E Berline',
    vehicle_plate: 'GX-523-MG',
    vehicle_cost_per_km: 0.42,
    city: 'LYON',
    postal_code: '69007',
    default_currency: 'EUR',
    document_language: 'fr',
    default_base_fare_ht: 12,
    default_rate_per_km_ht: 2.1,
    default_rate_per_minute_ht: 0.55,
    default_hourly_rate_ht: 75,
  },
  {
    id: 2,
    is_default: false,
    company_name: 'RHÔNE PRESTIGE VTC',
    legal_form: 'Auto-entrepreneur',
    siret: '89412055400028',
    evtc_number: 'EVTC069231188',
    vat_exempt: true,
    driver_name: 'BENYAHIA Mehdi',
    vehicle_name: 'Mercedes Classe V Van',
    vehicle_plate: 'HD-812-KL',
    vehicle_cost_per_km: 0.52,
    city: 'LYON',
    postal_code: '69006',
    default_currency: 'EUR',
    document_language: 'fr',
    default_base_fare_ht: 15,
    default_rate_per_km_ht: 2.5,
    default_rate_per_minute_ht: 0.65,
    default_hourly_rate_ht: 90,
  },
];

const DEMO_DRIVERS = [
  {
    id: 1,
    company_profile_id: 1,
    name: 'LAICHE Ali',
    phone: '+33 6 19 26 80 75',
    vehicle_name: 'Mercedes Classe E Berline',
    vehicle_plate: 'GX-523-MG',
    is_default: true,
  },
];

const BASE_CLIENTS = [
  {
    id: 101,
    type: 'company',
    name: 'Claire Beaumont',
    company_name: 'Grand Hôtel-Dieu Lyon SAS',
    email: 'conciergerie@hotel-dieu-lyon.test',
    phone: '+33 4 72 10 20 30',
    documents_count: 2,
  },
  {
    id: 102,
    type: 'individual',
    name: 'Prospect Sans Bon',
    company_name: null,
    email: 'prospect@example.test',
    phone: '+33 6 00 00 00 00',
    documents_count: 0,
  },
];

const BASE_DOCUMENTS = [
  {
    id: 501,
    company_profile_id: 1,
    driver_id: 1,
    type: 'order_form',
    status: 'issued',
    document_number: 'BON-2026-0001',
    public_token: 'demo-token-1',
    pricing_mode: 'transfer',
    ride_date: '2026-12-31T09:30:00Z',
    pickup_address: 'Aéroport Lyon Saint-Exupéry, Terminal 1',
    dropoff_address: 'Hôtel InterContinental, Lyon',
    passengers: 2,
    flight_number: 'AF7642',
    driver_name: 'LAICHE Ali',
    vehicle_plate: 'GX-523-MG',
    revenue_channel: 'direct',
    subtotal_ht: 80,
    vat_amount: 8,
    total_ttc: 88,
    currency: 'EUR',
    document_language: 'fr',
    seller_snapshot: { company_name: 'LAICHE SERVICES' },
    client_snapshot: { name: 'June Kim', phone: '+82 10-8953-7413' },
    items: [],
  },
  {
    id: 502,
    company_profile_id: 1,
    driver_id: 1,
    type: 'invoice',
    status: 'issued',
    document_number: 'FAC-2026-0002',
    public_token: null,
    pricing_mode: 'hourly',
    ride_date: '2026-12-28T10:00:00Z',
    pickup_address: 'Lyon Confluence',
    dropoff_address: 'Lyon Confluence',
    passengers: 3,
    driver_name: 'LAICHE Ali',
    vehicle_plate: 'GX-523-MG',
    revenue_channel: 'corporate',
    subtotal_ht: 450,
    vat_amount: 90,
    total_ttc: 540,
    currency: 'EUR',
    document_language: 'fr',
    seller_snapshot: { company_name: 'LAICHE SERVICES' },
    client_snapshot: { name: 'Marc Lefèvre', company_name: 'Alpes Consulting Group', phone: '+33 4 50 99 88 77' },
    items: [],
  },
];

async function installApiMocks(page: Page, state: MockState) {
  let clients = [...BASE_CLIENTS];
  let documents = [...BASE_DOCUMENTS];
  let expenses = [
    {
      id: 301,
      category: 'fuel',
      expense_date: '2026-12-20',
      vendor: 'TotalEnergies Lyon Sud',
      amount_ht: 92.5,
      vat_amount: 18.5,
      amount_ttc: 111.0,
      currency: 'EUR',
    },
  ];

  await page.route('**/api/**', async (route) => {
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

    if (path === '/api/device/register') {
      return ok({ device: { id: 99, extra_id: 'web-test-device', device_name: 'Edge · Windows', os: 'web' } }, 'Device registered successfully.', 'success', 200);
    }

    if (path === '/api/login') {
      return ok({ access_token: 'mock-token-123', token_type: 'Bearer', password_version: 'v1', user: DEMO_USER });
    }

    if (path === '/api/logout') {
      return ok(null, 'User logged out successfully');
    }

    if (path === '/api/license/status') {
      if (state.licensed) {
        return ok(
          {
            license_feature_enabled: true,
            plan: 'plus',
            is_trial: false,
            expired_at: '2027-12-30T00:00:00Z',
            offline_grace_period_hours: 72,
          },
          'License is valid for this device.',
          'ok',
        );
      }
      return ok(
        {
          license_feature_enabled: true,
          availableLicenses: state.freeSlots
            ? [{ id: 10, license_key: 'DEMO-RIDE-PLUS-2026', plan: 'plus', available_spot: 2, status: 'active' }]
            : [],
        },
        'License is required for this device.',
        'license_required',
      );
    }

    if (path === '/api/license/activate') {
      state.licensed = true;
      return ok(null, 'License activated successfully.', 'license_valid');
    }

    if (path === '/api/license/suspend-and-activate') {
      state.lastSuspendPayload = req.postDataJSON();
      state.licensed = true;
      return ok(null, 'Old device suspended and current device activated successfully.', 'device_replaced');
    }

    if (path === '/api/license/devices') {
      return ok({
        devices: [
          {
            id: 99,
            extra_id: 'web-test-device',
            device_name: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:162.0) Gecko/20100101 Firefox/162.0',
            os: 'web',
            licenses: [{ id: 10, license_key: '****-2026', status: 'active' }],
          },
          {
            id: 12,
            extra_id: 'demo-android-s24-001',
            device_name: 'Samsung Galaxy S24 (Demo)',
            os: 'android',
            licenses: [{ id: 10, license_key: '****-2026', status: 'active' }],
          },
        ],
      });
    }

    if (path === '/api/ride-invoice/dashboard/summary') {
      return ok({
        period: { date_from: '2026-12-01', date_to: '2026-12-31' },
        onboarding: { has_company_profile: true, has_documents: true },
        revenue: {
          total_ht: 783.5,
          total_vat: 123.35,
          total_ttc: 906.85,
          collected_ttc: 394.35,
          unpaid_ttc: 540.0,
          by_channel: {
            corporate: { count: 2, total_ht: 783.5, total_ttc: 906.85 },
          },
        },
        expenses: {
          total_ht: 92.5,
          total_vat: 18.5,
          total_ttc: 111.0,
          by_category: { fuel: 111.0 },
        },
        net_profit_ht: 691.0,
        document_counts: { quotes: 1, order_forms: 2, invoices: 2, credit_notes: 1 },
        upcoming_rides: [
          {
            id: 501,
            document_number: 'BON-2026-0001',
            type: 'order_form',
            status: 'issued',
            pricing_mode: 'transfer',
            ride_date: '2026-12-31T09:30:00Z',
            pickup_address: 'Aéroport Lyon Saint-Exupéry, Terminal 1',
            dropoff_address: 'Hôtel InterContinental, Lyon',
            passengers: 2,
            flight_number: 'AF7642',
            client_name: 'June Kim',
            total_ttc: 88,
            currency: 'EUR',
          },
        ],
      });
    }

    if (path === '/api/ride-invoice/companies' && method === 'GET') {
      return ok({ companies: DEMO_COMPANIES });
    }

    if (path === '/api/ride-invoice/drivers' && method === 'GET') {
      return ok({ drivers: DEMO_DRIVERS });
    }

    if (path === '/api/ride-invoice/clients' && method === 'GET') {
      const archivedParam = url.searchParams.get('archived') || '0';
      const filtered = clients.filter((c) =>
        archivedParam === '1' ? state.archivedClientIds.has(c.id) : !state.archivedClientIds.has(c.id),
      );
      return ok({ clients: filtered, archived_count: state.archivedClientIds.size });
    }

    if (path.startsWith('/api/ride-invoice/clients/') && method === 'DELETE') {
      const id = Number(path.split('/').pop());
      const target = clients.find((c) => c.id === id);
      if (target && (target.documents_count ?? 0) > 0) {
        state.archivedClientIds.add(id);
        return ok({ action: 'archived', client_id: id }, 'Client archived.');
      }
      clients = clients.filter((c) => c.id !== id);
      return ok({ action: 'deleted', client_id: id }, 'Client deleted.');
    }

    if (path.endsWith('/restore') && method === 'POST') {
      const parts = path.split('/');
      const id = Number(parts[parts.length - 2]);
      state.archivedClientIds.delete(id);
      const restored = clients.find((c) => c.id === id);
      return ok({ client: restored }, 'Client restored.');
    }

    if (path === '/api/ride-invoice/expenses' && method === 'GET') {
      return ok({ expenses });
    }

    if (path.startsWith('/api/ride-invoice/expenses/') && method === 'DELETE') {
      const id = Number(path.split('/').pop());
      expenses = expenses.filter((e) => e.id !== id);
      return ok(null, 'Expense deleted.');
    }

    if (path === '/api/ride-invoice/documents' && method === 'GET') {
      const filterType = url.searchParams.get('type');
      const archivedParam = url.searchParams.get('archived') || '0';
      const archivedCount = documents.filter((d) => d.status === 'cancelled').length;
      let filtered = documents.filter((d) =>
        archivedParam === '1' ? d.status === 'cancelled' : d.status !== 'cancelled',
      );
      if (filterType) filtered = filtered.filter((d) => d.type === filterType);
      return ok({ documents: filtered, archived_count: archivedCount });
    }

    if (path === '/api/ride-invoice/documents' && method === 'POST') {
      const body = req.postDataJSON();
      state.createdDocuments.push(body);
      const selectedClient = body.client_id ? clients.find((c) => c.id === Number(body.client_id)) : null;
      const created = {
        id: 600 + state.createdDocuments.length,
        type: body.type,
        status: 'draft',
        document_number: null,
        pricing_mode: body.pricing_mode || 'transfer',
        ride_date: body.ride_date,
        pickup_address: body.pickup_address,
        dropoff_address: body.dropoff_address,
        passengers: body.passengers || 1,
        flight_number: body.flight_number || null,
        revenue_channel: 'direct',
        subtotal_ht: body.items?.[0]?.unit_price_ht ?? 100,
        vat_amount: 10,
        total_ttc: (body.items?.[0]?.unit_price_ht ?? 100) * 1.1,
        currency: 'EUR',
        client: selectedClient || null,
        client_snapshot: !selectedClient && body.client_name ? { name: body.client_name, phone: body.client_phone || null } : null,
        notes: body.notes || null,
        items: body.items || [],
      };
      documents = [created as any, ...documents];
      return ok({ document: created }, 'Document created.', 'success', 201);
    }

    if (/^\/api\/ride-invoice\/documents\/\d+$/.test(path) && method === 'PUT') {
      const id = Number(path.split('/').pop());
      const body = req.postDataJSON();
      const selectedClient = body.client_id ? clients.find((c) => c.id === Number(body.client_id)) : null;
      documents = documents.map((d) =>
        d.id === id
          ? {
              ...d,
              ...body,
              client: selectedClient || null,
              client_snapshot: !selectedClient && body.client_name ? { name: body.client_name, phone: body.client_phone || null } : null,
            }
          : d,
      );
      const updated = documents.find((d) => d.id === id);
      return ok({ document: updated }, 'Document draft updated.');
    }

    if (/^\/api\/ride-invoice\/documents\/\d+$/.test(path) && method === 'DELETE') {
      const id = Number(path.split('/').pop());
      documents = documents.filter((d) => d.id !== id);
      return ok(null, 'Draft deleted.');
    }

    if (path.endsWith('/duplicate') && method === 'POST') {
      const parts = path.split('/');
      const id = Number(parts[parts.length - 2]);
      const source = documents.find((d) => d.id === id);
      const copy = {
        ...(source || {}),
        id: 700 + documents.length,
        status: 'draft',
        document_number: null,
      };
      documents = [copy as any, ...documents];
      return ok({ document: copy }, 'Document duplicated as draft.', 'success', 201);
    }

    if (path.endsWith('/cancel') && method === 'POST') {
      const parts = path.split('/');
      const id = Number(parts[parts.length - 2]);
      documents = documents.map((d) => (d.id === id ? { ...d, status: 'cancelled' } : d));
      return ok({ document: documents.find((d) => d.id === id) }, 'Document cancelled.');
    }

    if (path.endsWith('/html') && method === 'GET') {
      const parts = path.split('/');
      const id = Number(parts[parts.length - 2]);
      const doc = documents.find((d) => d.id === id);
      const label = doc?.document_number || `BROUILLON #${id}`;
      const cname = doc?.client?.name || doc?.client_snapshot?.name || 'Passager';
      return route.fulfill({
        status: 200,
        contentType: 'text/html; charset=UTF-8',
        body: `<!doctype html><html><body><h1>${label}</h1><p>Client: ${cname}</p></body></html>`,
      });
    }

    if (path.endsWith('/issue') && method === 'POST') {
      const parts = path.split('/');
      const id = Number(parts[parts.length - 2]);
      documents = documents.map((d) => (d.id === id ? { ...d, status: 'issued', document_number: 'BON-2026-0099' } : d));
      return ok({ document: documents.find((d) => d.id === id) });
    }

    if (path === '/api/ride-invoice/calculator/estimate' && method === 'POST') {
      return ok({
        company_profile_id: 1,
        company_name: 'LAICHE SERVICES',
        pricing_mode: 'transfer',
        round_trip: false,
        effective_distance_km: 30,
        effective_duration_minutes: 35,
        deadhead_km: 0,
        total_driven_km: 30,
        surcharge_percent: 20,
        surcharge_ht: 18.85,
        currency: 'EUR',
        subtotal_ht: 113.1,
        vat_rate: 10,
        vat_amount: 11.31,
        total_ttc: 124.41,
        costs: { vehicle_cost: 12.6, tolls_ht: 0, parking_ht: 0, platform_fee: 0, total_costs: 12.6 },
        estimated_net_profit: 100.5,
        margin_percent: 88.9,
      });
    }

    return ok({});
  });
}

async function assertNoHorizontalOverflow(page: Page, contextLabel: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow detected on ${contextLabel}: scrollWidth=${metrics.scrollWidth} > clientWidth=${metrics.clientWidth}`,
  ).toBeLessThanOrEqual(metrics.clientWidth + 1);
}

test.describe('Ride Invoice PWA — E2E & Mobile/Desktop UI Layout Audit', () => {
  test('License Gate: 1-click free slot activation and device replacement send suspend_device_id', async ({ page }) => {
    const state: MockState = {
      licensed: false,
      freeSlots: false,
      archivedClientIds: new Set(),
      createdDocuments: [],
      lastSuspendPayload: null,
    };
    await installApiMocks(page, state);

    await page.addInitScript(() => {
      localStorage.setItem('ri_access_token', 'mock-token-123');
      localStorage.setItem('ri_user', JSON.stringify({ id: 27, name: 'Ali Laiche (VTC)', email: 'multi@demo.test' }));
      localStorage.setItem('ri_device_id', 'web-test-device');
    });

    await page.goto('/dashboard');
    await expect(page.getByText('Activer une licence')).toBeVisible();
    await assertNoHorizontalOverflow(page, 'LicenseGateView');

    // Only the OTHER device (Samsung Galaxy S24) should appear as replaceable — current browser is filtered out
    await expect(page.getByText('Samsung Galaxy S24 (Demo)')).toBeVisible();
    await page.getByRole('button', { name: /Remplacer|Replace/i }).click();

    expect(state.lastSuspendPayload).toEqual({
      suspend_device_id: 12,
      license_id: 10,
    });

    // After replacement succeeds, user enters Dashboard cleanly
    await expect(page.getByRole('heading', { name: 'Accueil' })).toBeVisible();
  });

  test('Full walkthrough across all tabs: layout, date/time picker, single-line badges, archive/restore, dark/RTL', async ({ page }) => {
    const state: MockState = {
      licensed: true,
      freeSlots: true,
      archivedClientIds: new Set(),
      createdDocuments: [],
      lastSuspendPayload: null,
    };
    await installApiMocks(page, state);

    await page.addInitScript(() => {
      localStorage.setItem('ri_access_token', 'mock-token-123');
      localStorage.setItem('ri_user', JSON.stringify({ id: 27, name: 'Ali Laiche (VTC)', email: 'multi@demo.test' }));
      localStorage.setItem('ri_device_id', 'web-test-device');
      localStorage.setItem('ri_theme', 'dark');
      localStorage.setItem('ri_ui_lang', 'fr');
    });

    // 1. Dashboard (Accueil)
    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { name: 'Accueil' })).toBeVisible();
    await expect(page.getByText('Prochaines courses')).toBeVisible();
    await expect(page.getByText('AF7642')).toBeVisible();
    await assertNoHorizontalOverflow(page, 'Dashboard');

    // 2. Calculator (Calculateur)
    await page.goto('/calculator');
    await expect(page.getByRole('heading', { name: 'Calculateur' })).toBeVisible();
    await page.getByRole('button', { name: 'Nuit +20%' }).click();
    await page.getByRole('button', { name: /Calculer tarif/i }).click();
    await expect(page.getByText('124.41 €')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Créer un Bon' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Créer un Devis' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Créer une Facture' })).toBeVisible();
    await assertNoHorizontalOverflow(page, 'Calculator');

    // 3. Documents + CreateDocumentModal with separate Date & Time pickers
    await page.goto('/documents');
    await expect(page.getByText('BON-2026-0001')).toBeVisible();
    await expect(page.getByRole('button', { name: /Relancer/i })).toBeVisible();
    await assertNoHorizontalOverflow(page, 'Documents');

    await page.getByRole('button', { name: /Nouveau document/i }).click();
    await expect(page.getByRole('heading', { name: 'Nouveau document' })).toBeVisible();
    await assertNoHorizontalOverflow(page, 'CreateDocumentModal');

    // Verify separate native date and time pickers work and submit exact ride_date
    const dateInput = page.locator('input[type="date"]');
    const timeInput = page.locator('input[type="time"]');
    await expect(dateInput).toBeVisible();
    await expect(timeInput).toBeVisible();
    await dateInput.fill('2026-12-31');
    await timeInput.fill('14:45');
    await page.getByPlaceholder('Nom du client').fill('Test Client Mobile');
    await page.getByRole('button', { name: 'Générer le Bon' }).click();

    await expect(page.getByRole('heading', { name: 'Nouveau document' })).toBeHidden();
    expect(state.createdDocuments).toHaveLength(1);
    expect(state.createdDocuments[0].ride_date).toBe('2026-12-31 14:45');

    // 4. Clients & Expenses — Archive confirmation + Archived list + Restore + Expense delete confirmation
    await page.goto('/clients');
    await expect(page.getByText('Grand Hôtel-Dieu Lyon SAS')).toBeVisible();
    await assertNoHorizontalOverflow(page, 'Clients');

    // Click Archive button on client WITH documents → ConfirmModal appears
    await page.getByTitle('Archiver').first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Archiver ce client ?' })).toBeVisible();
    await assertNoHorizontalOverflow(page, 'ArchiveConfirmModal');
    await dialog.getByRole('button', { name: 'Archiver' }).click();
    await expect(dialog).toBeHidden();

    // Switch to Archived view → see archived client and Restore it
    await page.getByRole('button', { name: /Archivés \(1\)/ }).click();
    await expect(page.getByText('Grand Hôtel-Dieu Lyon SAS')).toBeVisible();
    await page.getByRole('button', { name: 'Restaurer' }).click();
    await expect(page.getByText('Aucun client archivé.')).toBeVisible();

    // Switch to Expenses tab and verify delete confirmation modal
    await page.getByRole('button', { name: /Charges \(1\)/ }).click();
    await expect(page.getByText('TotalEnergies Lyon Sud')).toBeVisible();
    await page.getByTitle('Supprimer').first().click();
    await expect(page.getByRole('heading', { name: 'Supprimer cette charge ?' })).toBeVisible();
    await page.getByRole('button', { name: 'Annuler' }).click();
    await assertNoHorizontalOverflow(page, 'Expenses');

    // 5. Company & Drivers
    await page.goto('/profile');
    await expect(page.getByText('LAICHE SERVICES')).toBeVisible();
    await assertNoHorizontalOverflow(page, 'CompanyProfile');

    // 6. Account (Compte) — verify single-line "1 lic." badge, friendly device name, theme & Arabic RTL
    await page.goto('/account');
    await expect(page.getByText('Firefox · Windows')).toBeVisible();
    await expect(page.getByText('Thème')).toBeVisible();
    await assertNoHorizontalOverflow(page, 'Account');

    // Verify EVERY "1 lic." badge stays on a SINGLE line (height <= 26px — never wrapped onto 2 lines!)
    const licBadges = page.getByText('1 lic.');
    const count = await licBadges.count();
    expect(count).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < count; i++) {
      const box = await licBadges.nth(i).boundingBox();
      expect(box, `Badge #${i} should be visible`).not.toBeNull();
      expect(box!.height, `Badge #${i} wrapped onto multiple lines (height=${box!.height}px)`).toBeLessThanOrEqual(26);
    }

    // Switch to Arabic RTL and verify dir="rtl" + no horizontal overflow
    await page.getByRole('button', { name: 'العربية' }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await assertNoHorizontalOverflow(page, 'Account-RTL');
  });

  test('Calculator prefill -> Draft edit -> Mobile HTML preview -> Confirm issue, duplicate & archive', async ({ page }) => {
    const state: MockState = {
      licensed: true,
      freeSlots: true,
      archivedClientIds: new Set(),
      createdDocuments: [],
      lastSuspendPayload: null,
    };
    await installApiMocks(page, state);

    await page.addInitScript(() => {
      localStorage.setItem('ri_access_token', 'mock-token-123');
      localStorage.setItem('ri_user', JSON.stringify({ id: 27, name: 'Ali Laiche (VTC)', email: 'multi@demo.test' }));
      localStorage.setItem('ri_device_id', 'web-test-device');
      localStorage.setItem('ri_ui_lang', 'fr');
    });

    // 1. Calculate fare -> click "Créer un Bon" -> opens pre-filled editor modal (doesn't blindly save without client!)
    await page.goto('/calculator');
    await page.getByRole('button', { name: /Calculer tarif/i }).click();
    await expect(page.getByText('124.41 €')).toBeVisible();
    await page.getByRole('button', { name: 'Créer un Bon' }).click();

    const editorDialog = page.getByRole('dialog');
    await expect(editorDialog.getByRole('heading', { name: 'Nouveau document' })).toBeVisible();
    // Save as editable Draft WITHOUT client first
    await editorDialog.getByRole('button', { name: 'Enregistrer brouillon' }).click();
    await expect(editorDialog).toBeHidden();

    // Draft displays missing-client hint + Modifier button (and NO premature Facturer button)
    await expect(page.getByText(/Aucun client/i)).toBeVisible();
    await page.getByRole('button', { name: 'Modifier', exact: true }).first().click();

    // 2. Edit the draft to assign a client
    const editDialog = page.getByRole('dialog');
    await expect(editDialog.getByRole('heading', { name: 'Modifier le brouillon' })).toBeVisible();
    await editDialog.getByPlaceholder('Nom du client').fill('Slimane VIP');
    await editDialog.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(editDialog).toBeHidden();
    await expect(page.getByText('Slimane VIP')).toBeVisible();

    // 3. Open preview -> crisp mobile-safe HTML srcDoc iframe (NOT broken blob: PDF iframe!)
    await page.getByTitle('Ouvrir PDF').first().click();
    const previewDialog = page.getByRole('dialog');
    const iframe = previewDialog.locator('iframe');
    await expect(iframe).toBeVisible();
    await expect(iframe).toHaveAttribute('srcdoc', /Slimane VIP/);
    await previewDialog.getByLabel('Annuler').click();
    await expect(previewDialog).toBeHidden();

    // 4. Validate & Issue -> requires ConfirmModal!
    await page.getByRole('button', { name: 'Valider & Émettre' }).first().click();
    const confirmDialog = page.getByRole('dialog');
    await expect(confirmDialog.getByRole('heading', { name: /Valider et émettre ce document/i })).toBeVisible();
    await confirmDialog.getByRole('button', { name: 'Valider & Émettre' }).click();
    await expect(confirmDialog).toBeHidden();
    await expect(page.getByText('BON-2026-0099')).toBeVisible();

    // 5. Duplicate issued Bon -> requires ConfirmModal explaining NEW draft creation!
    await page.getByRole('button', { name: 'Dupliquer' }).first().click();
    await expect(page.getByRole('dialog').getByRole('heading', { name: /Dupliquer ce document/i })).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Dupliquer' }).click();
    await expect(page.getByRole('dialog').getByRole('heading', { name: 'Modifier le brouillon' })).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click();

    // 6. Archive issued Bon -> requires ConfirmModal -> moves to Archivés (1)!
    await page.getByRole('button', { name: 'Archiver' }).first().click();
    await expect(page.getByRole('dialog').getByRole('heading', { name: /Archiver \/ annuler ce document/i })).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Archiver' }).click();
    await expect(page.getByRole('button', { name: /Archivés \(1\)/ })).toBeVisible();
  });
});
