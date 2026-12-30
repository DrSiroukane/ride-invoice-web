import type {
  CompanyProfile,
  DashboardSummary,
  FareEstimate,
  InvoiceClient,
  LicenseStatusData,
  RideDocument,
  RideDocumentItem,
  RideDriver,
  RideExpense,
  User,
} from '../types';
import { offlineDb } from './offlineDb';
import { clearOfflineLease, evaluateOfflineLease, storeOfflineLease } from './offlineSecurity';
import {
  enqueueOfflineItem,
  estimateFareOffline,
  generateClientUuid,
  mergePendingIntoList,
  runOutboxSync,
} from './offlineSync';

export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
export const PACKAGE_ID = import.meta.env.VITE_PACKAGE_ID || 'com.siroukane.rideinvoice';

const TOKEN_KEY = 'ri_access_token';
const USER_KEY = 'ri_user';
const DEVICE_KEY = 'ri_device_id';
const LICENSE_VERIFIED_KEY = 'ri_license_verified_at';
const LICENSE_GRACE_HOURS_KEY = 'ri_license_grace_hours';
const PDF_CACHE_NAME = 'ride-invoice-pdfs-v1';

type SecurityHandlers = {
  onUnauthorized?: () => void;
  onLicenseRequired?: (message?: string) => void;
};

let securityHandlers: SecurityHandlers = {};

export function setSecurityHandlers(handlers: SecurityHandlers): void {
  securityHandlers = handlers;
}

export function markLicenseVerified(offlineGraceHours = 72): void {
  localStorage.setItem(LICENSE_VERIFIED_KEY, String(Date.now()));
  localStorage.setItem(LICENSE_GRACE_HOURS_KEY, String(Math.max(1, offlineGraceHours)));
}

export function clearLicenseVerification(): void {
  localStorage.removeItem(LICENSE_VERIFIED_KEY);
  localStorage.removeItem(LICENSE_GRACE_HOURS_KEY);
}

export function isWithinOfflineLicenseGrace(): boolean {
  const verifiedAt = Number(localStorage.getItem(LICENSE_VERIFIED_KEY) || '0');
  if (!verifiedAt || Number.isNaN(verifiedAt)) return false;
  const graceHours = Number(localStorage.getItem(LICENSE_GRACE_HOURS_KEY) || '72');
  const maxAgeMs = Math.max(1, graceHours) * 60 * 60 * 1000;
  const elapsed = Date.now() - verifiedAt;
  return elapsed >= 0 && elapsed < maxAgeMs;
}

export function formatDeviceLabel(rawName?: string | null, fallbackId?: string): string {
  const raw = (rawName || '').trim();
  if (!raw) return fallbackId || 'Device';
  if (!raw.startsWith('Mozilla/')) return raw;

  const browser =
    /Edg\//i.test(raw) ? 'Edge' :
    /Firefox\//i.test(raw) ? 'Firefox' :
    /Chrome\//i.test(raw) ? 'Chrome' :
    /Safari\//i.test(raw) ? 'Safari' : 'Browser';

  const os =
    /Android/i.test(raw) ? 'Android' :
    /iPhone|iPad|iPod/i.test(raw) ? 'iOS' :
    /Windows/i.test(raw) ? 'Windows' :
    /Mac OS X/i.test(raw) ? 'macOS' :
    /Linux/i.test(raw) ? 'Linux' : 'Web';

  return `${browser} · ${os}`;
}

function getFriendlyBrowserDeviceName(): string {
  return formatDeviceLabel(navigator.userAgent, 'Web Browser');
}

export function getDeviceId(): string {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? `web-${crypto.randomUUID()}`
      : `web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser(): User | null {
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as User;
  } catch {
    return null;
  }
}

export function saveAuth(token: string, user: User): void {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuth(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  clearLicenseVerification();
  void clearOfflineLease();
}

function isNetworkFailure(err: unknown): boolean {
  if (!navigator.onLine) return true;
  return err instanceof TypeError || (err instanceof Error && /network|fetch|offline/i.test(err.message));
}

async function assertOfflineWriteAllowed(): Promise<void> {
  const user = getStoredUser();
  if (!user) {
    throw new ApiError('Please sign in online first.', 401, 'unauthenticated');
  }
  const evalResult = await evaluateOfflineLease(user.id, getDeviceId());
  if (!evalResult.canWriteOffline) {
    const msg =
      evalResult.status === 'clock_tampered'
        ? 'Device clock rollback detected. Reconnect online to verify your license.'
        : 'Offline grace period expired. Reconnect online to continue creating records.';
    throw new ApiError(msg, 403, evalResult.status);
  }
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function baseHeaders(includeAuth = true, isJson = true): HeadersInit {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Device-ID': getDeviceId(),
    'X-Package-ID': PACKAGE_ID,
  };
  if (isJson) {
    headers['Content-Type'] = 'application/json';
  }
  if (includeAuth) {
    const token = getStoredToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

let inFlightDeviceRegister: Promise<void> | null = null;

async function ensureDeviceRegistered(): Promise<void> {
  if (!inFlightDeviceRegister) {
    inFlightDeviceRegister = requestJson(
      '/api/device/register',
      {
        method: 'POST',
        body: JSON.stringify({
          extra_id: getDeviceId(),
          brand: 'Web',
          device_name: getFriendlyBrowserDeviceName(),
          os: 'web',
        }),
      },
      false,
      true,
    )
      .then(() => undefined)
      .finally(() => {
        inFlightDeviceRegister = null;
      });
  }
  return inFlightDeviceRegister;
}

async function requestJson<T>(
  path: string,
  options: RequestInit = {},
  includeAuth = true,
  retriedDeviceRecovery = false,
): Promise<T> {
  const resp = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      ...baseHeaders(includeAuth, options.body !== undefined),
      ...(options.headers || {}),
    },
  });

  const text = await resp.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  // Mirror Android's DeviceRecoveryInterceptor: if the server pruned or lost
  // this browser's device row, re-register idempotently and retry once.
  if (
    !resp.ok &&
    resp.status === 400 &&
    json?.code === 'device_not_found' &&
    !retriedDeviceRecovery &&
    path !== '/api/device/register'
  ) {
    await ensureDeviceRegistered();
    return requestJson<T>(path, options, includeAuth, true);
  }

  if (!resp.ok) {
    const firstFieldError = json?.errors
      ? Object.values(json.errors).flat().find((v): v is string => typeof v === 'string')
      : undefined;
    const message = firstFieldError || json?.message || `HTTP ${resp.status}`;
    const code = json?.code || json?.status;

    if (includeAuth) {
      if (resp.status === 401 || code === 'wrong_application_account' || code === 'token_device_mismatch') {
        clearAuth();
        securityHandlers.onUnauthorized?.();
      } else if (resp.status === 403 && code === 'license_required') {
        clearLicenseVerification();
        securityHandlers.onLicenseRequired?.(message);
      }
    }

    throw new ApiError(message, resp.status, code);
  }

  return json as T;
}

async function fetchBinaryWithRecovery(
  url: string,
  retriedDeviceRecovery = false,
): Promise<Response> {
  const resp = await fetch(url, { headers: baseHeaders(true, false) });
  if (resp.status === 400 && !retriedDeviceRecovery) {
    try {
      const cloned = await resp.clone().json();
      if (cloned?.code === 'device_not_found') {
        await ensureDeviceRegistered();
        return fetchBinaryWithRecovery(url, true);
      }
    } catch {
      // Not JSON — fall through and let caller handle error status
    }
  }
  return resp;
}

export const api = {
  async registerDevice(): Promise<void> {
    await ensureDeviceRegistered();
  },

  async login(email: string, password: string): Promise<{ token: string; user: User }> {
    await this.registerDevice();
    const res = await requestJson<any>(
      '/api/login',
      { method: 'POST', body: JSON.stringify({ email, password }) },
      false,
    );
    const token = res.data.access_token || res.data.token;
    const user = res.data.user as User;
    saveAuth(token, user);
    return { token, user };
  },

  async register(
    name: string,
    email: string,
    password: string,
    passwordConfirmation: string,
  ): Promise<{ token: string; user: User }> {
    await this.registerDevice();
    const res = await requestJson<any>(
      '/api/register',
      {
        method: 'POST',
        body: JSON.stringify({
          name,
          email,
          password,
          password_confirmation: passwordConfirmation,
        }),
      },
      false,
    );
    const token = res?.data?.access_token || res?.data?.token;
    const user = res?.data?.user as User | undefined;
    if (token && user) {
      saveAuth(token, user);
      return { token, user };
    }
    return this.login(email, password);
  },

  async forgotPassword(email: string): Promise<void> {
    await requestJson(
      '/api/auth/forgot-password',
      { method: 'POST', body: JSON.stringify({ email }) },
      false,
    );
  },

  async resetPassword(
    email: string,
    token: string,
    password: string,
    passwordConfirmation: string,
  ): Promise<void> {
    await requestJson(
      '/api/auth/reset-password',
      {
        method: 'POST',
        body: JSON.stringify({
          email,
          token,
          password,
          password_confirmation: passwordConfirmation,
        }),
      },
      false,
    );
  },

  async logout(): Promise<void> {
    try {
      await requestJson('/api/logout', { method: 'POST' }, true);
    } catch {
      // Ignore network errors on logout
    } finally {
      clearAuth();
    }
  },

  async updateProfile(name: string, email: string): Promise<User> {
    const res = await requestJson<{ data: { user: User } }>('/api/user', {
      method: 'PUT',
      body: JSON.stringify({ name: name.trim(), email: email.trim() }),
    });
    const updated = res.data.user;
    const token = getStoredToken();
    if (token) saveAuth(token, updated);
    return updated;
  },

  async changePassword(
    currentPassword: string,
    newPassword: string,
    newPasswordConfirmation: string,
  ): Promise<void> {
    const res = await requestJson<{ data?: { token?: string } }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({
        current_password: currentPassword,
        new_password: newPassword,
        new_password_confirmation: newPasswordConfirmation,
      }),
    });
    const rotatedToken = res.data?.token;
    const currentUser = getStoredUser();
    if (rotatedToken && currentUser) {
      saveAuth(rotatedToken, currentUser);
    }
  },

  async deleteAccount(currentPassword: string): Promise<void> {
    await requestJson('/api/auth/user', {
      method: 'DELETE',
      body: JSON.stringify({ current_password: currentPassword }),
    });
    clearAuth();
  },

  async submitSupportTicket(payload: {
    name: string;
    email: string;
    issue_type: 'general' | 'bug' | 'billing' | 'account' | 'other';
    subject: string;
    message: string;
  }): Promise<{ ticketId: number | null; message: string }> {
    const res = await requestJson<{ message?: string; data?: { ticket?: { id?: number }; id?: number } }>(
      '/api/support/tickets',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
    return {
      ticketId: res.data?.ticket?.id ?? res.data?.id ?? null,
      message: res.message || 'Support request submitted.',
    };
  },

  async checkLicenseStatus(): Promise<{ status: string; message?: string; data: LicenseStatusData }> {
    const res = await requestJson<{ status: string; message?: string; data: LicenseStatusData }>('/api/license/status');
    if (res.status === 'ok' && res.data?.offline_lease) {
      await storeOfflineLease(res.data.offline_lease);
    }
    return res;
  },

  async activateLicense(licenseKey: string): Promise<{ status: string; message?: string }> {
    const res = await requestJson<{ status: string; message?: string }>('/api/license/activate', {
      method: 'POST',
      body: JSON.stringify({ license_key: licenseKey }),
    });
    if (res.status !== 'license_valid') {
      throw new ApiError(res.message || 'License activation failed.', 400, res.status);
    }
    return res;
  },

  async getLicensedDevices(): Promise<Array<{ id: number; extra_id: string; device_name?: string; os?: string; licenses?: Array<{ id: number; license_key: string; status?: string; pivot?: { status?: string } }> }>> {
    const res = await requestJson<{ data: { devices: any[] } }>('/api/license/devices');
    return res.data?.devices ?? [];
  },

  async suspendAndActivate(deviceToSuspendId: number, licenseId: number): Promise<void> {
    const res = await requestJson<{ status: string; message?: string }>('/api/license/suspend-and-activate', {
      method: 'POST',
      body: JSON.stringify({ suspend_device_id: deviceToSuspendId, license_id: licenseId }),
    });
    if (
      res.status !== 'device_replaced' &&
      res.status !== 'license_valid' &&
      res.status !== 'success' &&
      res.status !== 'ok'
    ) {
      throw new ApiError(res.message || 'Could not replace device.', 400, res.status);
    }
  },

  async getDashboardSummary(dateFrom?: string, dateTo?: string): Promise<DashboardSummary> {
    const params = new URLSearchParams();
    if (dateFrom) params.set('date_from', dateFrom);
    if (dateTo) params.set('date_to', dateTo);
    const qs = params.toString() ? `?${params.toString()}` : '';
    try {
      const res = await requestJson<{ data: DashboardSummary }>(`/api/ride-invoice/dashboard/summary${qs}`);
      await offlineDb.setSnapshot('dashboard', res.data);
      return res.data;
    } catch (err) {
      if (isNetworkFailure(err)) {
        const cached = await offlineDb.getSnapshot<DashboardSummary>('dashboard');
        if (cached) return cached;
      }
      throw err;
    }
  },

  async getCompanyProfile(): Promise<CompanyProfile | null> {
    const res = await requestJson<{ data: { company_profile: CompanyProfile | null } }>(
      '/api/ride-invoice/company-profile',
    );
    return res.data.company_profile;
  },

  async upsertCompanyProfile(payload: Partial<CompanyProfile>): Promise<CompanyProfile> {
    const res = await requestJson<{ data: { company_profile: CompanyProfile } }>(
      '/api/ride-invoice/company-profile',
      { method: 'PUT', body: JSON.stringify(payload) },
    );
    return res.data.company_profile;
  },

  async getCompanies(): Promise<CompanyProfile[]> {
    try {
      const res = await requestJson<{ data: { companies: CompanyProfile[] } }>('/api/ride-invoice/companies');
      await offlineDb.setSnapshot('companies', res.data.companies);
      return res.data.companies;
    } catch (err) {
      if (isNetworkFailure(err)) {
        const cached = await offlineDb.getSnapshot<CompanyProfile[]>('companies');
        if (cached) return cached;
      }
      throw err;
    }
  },

  async createCompany(payload: Partial<CompanyProfile>): Promise<CompanyProfile> {
    const res = await requestJson<{ data: { company: CompanyProfile } }>('/api/ride-invoice/companies', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.data.company;
  },

  async updateCompany(id: number, payload: Partial<CompanyProfile>): Promise<CompanyProfile> {
    const res = await requestJson<{ data: { company: CompanyProfile } }>(`/api/ride-invoice/companies/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    return res.data.company;
  },

  async deleteCompany(id: number): Promise<void> {
    await requestJson(`/api/ride-invoice/companies/${id}`, { method: 'DELETE' });
  },

  async uploadCompanyLogo(file: File, companyProfileId?: number): Promise<{ logo_path: string; logo_url: string }> {
    const form = new FormData();
    form.append('logo', file);
    if (companyProfileId) form.append('company_profile_id', String(companyProfileId));
    const resp = await fetch(`${API_BASE_URL}/api/ride-invoice/company-profile/logo`, {
      method: 'POST',
      headers: baseHeaders(true, false),
      body: form,
    });
    const json = await resp.json().catch(() => null);
    if (!resp.ok) {
      throw new ApiError(json?.message || `Logo upload failed (${resp.status})`, resp.status, json?.code);
    }
    return json.data;
  },

  async getDrivers(): Promise<RideDriver[]> {
    try {
      const res = await requestJson<{ data: { drivers: RideDriver[] } }>('/api/ride-invoice/drivers');
      await offlineDb.setSnapshot('drivers', res.data.drivers);
      return res.data.drivers;
    } catch (err) {
      if (isNetworkFailure(err)) {
        const cached = await offlineDb.getSnapshot<RideDriver[]>('drivers');
        if (cached) return cached;
      }
      throw err;
    }
  },

  async createDriver(payload: Partial<RideDriver>): Promise<RideDriver> {
    const res = await requestJson<{ data: { driver: RideDriver } }>('/api/ride-invoice/drivers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.data.driver;
  },

  async updateDriver(id: number, payload: Partial<RideDriver>): Promise<RideDriver> {
    const res = await requestJson<{ data: { driver: RideDriver } }>(`/api/ride-invoice/drivers/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    return res.data.driver;
  },

  async deleteDriver(id: number): Promise<void> {
    await requestJson(`/api/ride-invoice/drivers/${id}`, { method: 'DELETE' });
  },

  async getClients(search = '', archived: '0' | '1' | 'all' = '0'): Promise<InvoiceClient[]> {
    const { clients } = await this.getClientsWithMeta(search, archived);
    return clients;
  },

  async getClientsWithMeta(
    search = '',
    archived: '0' | '1' | 'all' = '0',
  ): Promise<{ clients: InvoiceClient[]; archivedCount: number }> {
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (archived !== '0') params.set('archived', archived);
    const qs = params.toString() ? `?${params.toString()}` : '';
    try {
      const res = await requestJson<{ data: { clients: InvoiceClient[]; archived_count?: number } }>(
        `/api/ride-invoice/clients${qs}`,
      );
      if (!search && archived === '0') {
        await offlineDb.setSnapshot('clients', res.data.clients);
      }
      const merged = archived === '0' ? await mergePendingIntoList('client', res.data.clients) : res.data.clients;
      return {
        clients: merged,
        archivedCount: res.data.archived_count ?? 0,
      };
    } catch (err) {
      if (isNetworkFailure(err)) {
        const cached = (await offlineDb.getSnapshot<InvoiceClient[]>('clients')) ?? [];
        const merged = archived === '0' ? await mergePendingIntoList('client', cached) : [];
        return { clients: merged, archivedCount: 0 };
      }
      throw err;
    }
  },

  async createClient(payload: Partial<InvoiceClient>): Promise<InvoiceClient> {
    const client_uuid = payload.client_uuid || generateClientUuid();
    const body = { ...payload, client_uuid };
    try {
      const res = await requestJson<{ data: { client: InvoiceClient } }>('/api/ride-invoice/clients', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      return res.data.client;
    } catch (err) {
      if (isNetworkFailure(err)) {
        await assertOfflineWriteAllowed();
        const localClient: InvoiceClient = {
          id: -Date.now(),
          client_uuid,
          _offline_pending: true,
          type: (payload.type as 'individual' | 'company') || 'individual',
          name: payload.name || 'Client',
          company_name: payload.company_name ?? null,
          email: payload.email ?? null,
          phone: payload.phone ?? null,
          documents_count: 0,
        };
        await enqueueOfflineItem('client', body, localClient);
        return localClient;
      }
      throw err;
    }
  },

  async deleteClient(id: number): Promise<{ action?: 'archived' | 'deleted'; message?: string }> {
    const res = await requestJson<{ message?: string; data?: { action?: 'archived' | 'deleted' } }>(
      `/api/ride-invoice/clients/${id}`,
      { method: 'DELETE' },
    );
    return { action: res.data?.action, message: res.message };
  },

  async restoreClient(id: number): Promise<InvoiceClient> {
    const res = await requestJson<{ data: { client: InvoiceClient } }>(`/api/ride-invoice/clients/${id}/restore`, {
      method: 'POST',
    });
    return res.data.client;
  },

  async getDocumentsWithMeta(
    type?: string,
    archived: '0' | '1' = '0',
  ): Promise<{ documents: RideDocument[]; archivedCount: number }> {
    const params = new URLSearchParams();
    if (type) params.set('type', type);
    params.set('archived', archived);
    const qs = `?${params.toString()}`;
    try {
      const res = await requestJson<{ data: { documents: RideDocument[]; archived_count?: number } }>(
        `/api/ride-invoice/documents${qs}`,
      );
      if (!type && archived === '0') {
        await offlineDb.setSnapshot('documents', res.data.documents);
      }
      const list = archived === '0' ? await mergePendingIntoList('document', res.data.documents) : res.data.documents;
      return {
        documents: type ? list.filter((d) => d.type === type) : list,
        archivedCount: res.data.archived_count ?? 0,
      };
    } catch (err) {
      if (isNetworkFailure(err)) {
        const cached = (await offlineDb.getSnapshot<RideDocument[]>('documents')) ?? [];
        const merged = archived === '0' ? await mergePendingIntoList('document', cached) : [];
        const filtered = merged.filter((d) => (archived === '1' ? d.status === 'cancelled' : d.status !== 'cancelled'));
        return {
          documents: type ? filtered.filter((d) => d.type === type) : filtered,
          archivedCount: cached.filter((d) => d.status === 'cancelled').length,
        };
      }
      throw err;
    }
  },

  async getDocuments(type?: string): Promise<RideDocument[]> {
    const res = await this.getDocumentsWithMeta(type, '0');
    return res.documents;
  },

  async createDocument(payload: {
    client_uuid?: string;
    auto_issue?: boolean;
    type: RideDocument['type'];
    company_profile_id?: number | null;
    client_id?: number | null;
    driver_id?: number | null;
    client_name?: string | null;
    client_phone?: string | null;
    pricing_mode?: 'transfer' | 'hourly';
    ride_date?: string | null;
    pickup_address?: string | null;
    dropoff_address?: string | null;
    distance_km?: number | null;
    duration_minutes?: number | null;
    passengers?: number;
    flight_number?: string | null;
    driver_name?: string | null;
    driver_phone?: string | null;
    vehicle_label?: string | null;
    vehicle_plate?: string | null;
    document_language?: 'fr' | 'en' | null;
    notes?: string | null;
    items?: RideDocumentItem[];
  }): Promise<RideDocument> {
    const client_uuid = payload.client_uuid || generateClientUuid();
    const body = { ...payload, client_uuid };
    try {
      const res = await requestJson<{ data: { document: RideDocument } }>('/api/ride-invoice/documents', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      return res.data.document;
    } catch (err) {
      if (isNetworkFailure(err)) {
        await assertOfflineWriteAllowed();
        const items = payload.items ?? [];
        const subtotalHt = items.reduce((s, it) => s + (Number(it.quantity) || 1) * (Number(it.unit_price_ht) || 0), 0);
        const vatAmount = items.reduce(
          (s, it) => s + (Number(it.quantity) || 1) * (Number(it.unit_price_ht) || 0) * ((Number(it.vat_rate) || 0) / 100),
          0,
        );
        const localDoc: RideDocument = {
          id: -Date.now(),
          client_uuid,
          _offline_pending: true,
          company_profile_id: payload.company_profile_id ?? null,
          driver_id: payload.driver_id ?? null,
          type: payload.type,
          status: 'draft',
          document_number: `HORS-LIGNE-${String(Date.now()).slice(-4)}`,
          pricing_mode: payload.pricing_mode ?? 'transfer',
          ride_date: payload.ride_date ?? null,
          pickup_address: payload.pickup_address ?? null,
          dropoff_address: payload.dropoff_address ?? null,
          distance_km: payload.distance_km ?? null,
          duration_minutes: payload.duration_minutes ?? null,
          passengers: payload.passengers ?? 1,
          flight_number: payload.flight_number ?? null,
          driver_name: payload.driver_name ?? null,
          driver_phone: payload.driver_phone ?? null,
          vehicle_label: payload.vehicle_label ?? null,
          vehicle_plate: payload.vehicle_plate ?? null,
          revenue_channel: 'private',
          subtotal_ht: Math.round(subtotalHt * 100) / 100,
          vat_amount: Math.round(vatAmount * 100) / 100,
          total_ttc: Math.round((subtotalHt + vatAmount) * 100) / 100,
          currency: 'EUR',
          document_language: payload.document_language ?? 'fr',
          notes: payload.notes ?? null,
          client_snapshot: payload.client_name
            ? { name: payload.client_name, phone: payload.client_phone ?? null }
            : null,
          items,
        };
        await enqueueOfflineItem('document', body, localDoc, payload.type === 'order_form' || Boolean(payload.auto_issue));
        return localDoc;
      }
      throw err;
    }
  },

  async updateDocument(
    id: number,
    payload: {
      company_profile_id?: number | null;
      client_id?: number | null;
      driver_id?: number | null;
      client_name?: string | null;
      client_phone?: string | null;
      pricing_mode?: 'transfer' | 'hourly';
      ride_date?: string | null;
      pickup_address?: string | null;
      dropoff_address?: string | null;
      distance_km?: number | null;
      duration_minutes?: number | null;
      passengers?: number;
      flight_number?: string | null;
      driver_name?: string | null;
      driver_phone?: string | null;
      vehicle_label?: string | null;
      vehicle_plate?: string | null;
      document_language?: 'fr' | 'en' | null;
      notes?: string | null;
      items?: RideDocumentItem[];
    },
  ): Promise<RideDocument> {
    const res = await requestJson<{ data: { document: RideDocument } }>(`/api/ride-invoice/documents/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    return res.data.document;
  },

  async deleteDocument(id: number): Promise<void> {
    await requestJson(`/api/ride-invoice/documents/${id}`, { method: 'DELETE' });
  },

  async duplicateDocument(id: number): Promise<RideDocument> {
    const res = await requestJson<{ data: { document: RideDocument } }>(`/api/ride-invoice/documents/${id}/duplicate`, {
      method: 'POST',
    });
    return res.data.document;
  },

  async cancelDocument(id: number): Promise<RideDocument> {
    const res = await requestJson<{ data: { document: RideDocument } }>(`/api/ride-invoice/documents/${id}/cancel`, {
      method: 'POST',
    });
    return res.data.document;
  },

  async issueDocument(id: number): Promise<RideDocument> {
    if (id < 0) {
      // Offline provisional Bon de commande — will auto-issue when synced online
      const cached = (await offlineDb.getSnapshot<RideDocument[]>('documents')) ?? [];
      const merged = await mergePendingIntoList('document', cached);
      const found = merged.find((d) => d.id === id);
      if (found) return found;
    }
    const res = await requestJson<{ data: { document: RideDocument } }>(`/api/ride-invoice/documents/${id}/issue`, {
      method: 'POST',
    });
    return res.data.document;
  },

  async convertDocument(id: number, targetType: RideDocument['type']): Promise<RideDocument> {
    const res = await requestJson<{ data: { document: RideDocument } }>(`/api/ride-invoice/documents/${id}/convert`, {
      method: 'POST',
      body: JSON.stringify({ target_type: targetType }),
    });
    return res.data.document;
  },

  async markDocumentPaid(id: number): Promise<RideDocument> {
    const res = await requestJson<{ data: { document: RideDocument } }>(`/api/ride-invoice/documents/${id}/mark-paid`, {
      method: 'POST',
    });
    return res.data.document;
  },

  async shareDocument(id: number): Promise<{ public_token: string; share_url: string; pdf_url: string }> {
    const res = await requestJson<{ data: { public_token: string; share_url: string; pdf_url: string } }>(
      `/api/ride-invoice/documents/${id}/share`,
      { method: 'POST' },
    );
    return res.data;
  },

  async revokeShare(id: number): Promise<void> {
    await requestJson(`/api/ride-invoice/documents/${id}/share`, { method: 'DELETE' });
  },

  async fetchDocumentHtml(id: number): Promise<string> {
    const cacheKey = new Request(`${API_BASE_URL}/api/ride-invoice/documents/${id}/html`);
    try {
      const resp = await fetchBinaryWithRecovery(cacheKey.url);
      if (!resp.ok) throw new ApiError(`Preview error (${resp.status})`, resp.status);
      const html = await resp.text();
      if ('caches' in window) {
        const cache = await caches.open(PDF_CACHE_NAME);
        await cache.put(cacheKey, new Response(html, { headers: { 'Content-Type': 'text/html; charset=UTF-8' } }));
      }
      return html;
    } catch (err) {
      if ('caches' in window) {
        const cache = await caches.open(PDF_CACHE_NAME);
        const cached = await cache.match(cacheKey);
        if (cached) return await cached.text();
      }
      throw err;
    }
  },

  /**
   * Fetches the PDF blob and stores it in the browser Cache API so drivers can
   * reopen previously generated Bons de commande even while offline.
   */
  async fetchDocumentPdf(id: number, filenameBase: string): Promise<{ blob: Blob; filename: string }> {
    const safeName = filenameBase.replace(/[^A-Za-z0-9_-]/g, '_') || `document_${id}`;
    const filename = `${safeName}.pdf`;
    const cacheKey = new Request(`${API_BASE_URL}/api/ride-invoice/documents/${id}/pdf`);

    try {
      const resp = await fetchBinaryWithRecovery(cacheKey.url);
      if (!resp.ok) throw new ApiError(`PDF error (${resp.status})`, resp.status);

      const blob = await resp.blob();
      if ('caches' in window) {
        const cache = await caches.open(PDF_CACHE_NAME);
        await cache.put(cacheKey, new Response(blob, { headers: { 'Content-Type': 'application/pdf' } }));
      }
      return { blob, filename };
    } catch (err) {
      if ('caches' in window) {
        const cache = await caches.open(PDF_CACHE_NAME);
        const cached = await cache.match(cacheKey);
        if (cached) {
          return { blob: await cached.blob(), filename };
        }
      }
      throw err;
    }
  },

  async downloadAccountingCsv(dateFrom?: string, dateTo?: string): Promise<Blob> {
    const params = new URLSearchParams();
    if (dateFrom) params.set('date_from', dateFrom);
    if (dateTo) params.set('date_to', dateTo);
    const qs = params.toString() ? `?${params.toString()}` : '';
    const resp = await fetchBinaryWithRecovery(`${API_BASE_URL}/api/ride-invoice/exports/accounting${qs}`);
    if (!resp.ok) throw new ApiError(`CSV export failed (${resp.status})`, resp.status);
    return resp.blob();
  },

  async getExpenses(): Promise<RideExpense[]> {
    try {
      const res = await requestJson<{ data: { expenses: RideExpense[] } }>('/api/ride-invoice/expenses');
      await offlineDb.setSnapshot('expenses', res.data.expenses);
      return await mergePendingIntoList('expense', res.data.expenses);
    } catch (err) {
      if (isNetworkFailure(err)) {
        const cached = (await offlineDb.getSnapshot<RideExpense[]>('expenses')) ?? [];
        return await mergePendingIntoList('expense', cached);
      }
      throw err;
    }
  },

  async createExpense(payload: {
    client_uuid?: string;
    category: string;
    expense_date: string;
    vendor?: string;
    description?: string;
    amount_ht: number;
    vat_amount?: number;
  }): Promise<RideExpense> {
    const client_uuid = payload.client_uuid || generateClientUuid();
    const body = { ...payload, client_uuid };
    try {
      const res = await requestJson<{ data: { expense: RideExpense } }>('/api/ride-invoice/expenses', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      return res.data.expense;
    } catch (err) {
      if (isNetworkFailure(err)) {
        await assertOfflineWriteAllowed();
        const ht = Number(payload.amount_ht) || 0;
        const vat = Number(payload.vat_amount) || 0;
        const localExp: RideExpense = {
          id: -Date.now(),
          client_uuid,
          _offline_pending: true,
          category: payload.category,
          expense_date: payload.expense_date,
          vendor: payload.vendor ?? null,
          description: payload.description ?? null,
          amount_ht: ht,
          vat_amount: vat,
          amount_ttc: Math.round((ht + vat) * 100) / 100,
          currency: 'EUR',
        };
        await enqueueOfflineItem('expense', body, localExp);
        return localExp;
      }
      throw err;
    }
  },

  async deleteExpense(id: number): Promise<void> {
    await requestJson(`/api/ride-invoice/expenses/${id}`, { method: 'DELETE' });
  },

  async estimateFare(payload: {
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
  }): Promise<FareEstimate> {
    try {
      const res = await requestJson<{ data: FareEstimate }>('/api/ride-invoice/calculator/estimate', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      return res.data;
    } catch (err) {
      if (isNetworkFailure(err)) {
        const cachedCompanies = (await offlineDb.getSnapshot<CompanyProfile[]>('companies')) ?? [];
        return estimateFareOffline(payload, cachedCompanies);
      }
      throw err;
    }
  },

  async syncPendingOutbox(): Promise<{ synced: number; failed: number; remaining: number }> {
    return runOutboxSync({
      createClient: async (p) => {
        const res = await requestJson<{ data: { client: InvoiceClient } }>('/api/ride-invoice/clients', {
          method: 'POST',
          body: JSON.stringify(p),
        });
        return res.data.client;
      },
      createDocument: async (p) => {
        const res = await requestJson<{ data: { document: RideDocument } }>('/api/ride-invoice/documents', {
          method: 'POST',
          body: JSON.stringify(p),
        });
        return res.data.document;
      },
      createExpense: async (p) => {
        const res = await requestJson<{ data: { expense: RideExpense } }>('/api/ride-invoice/expenses', {
          method: 'POST',
          body: JSON.stringify(p),
        });
        return res.data.expense;
      },
    });
  },
};
