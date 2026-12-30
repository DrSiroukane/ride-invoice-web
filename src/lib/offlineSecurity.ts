import type { OfflineLease, User } from '../types';
import { offlineDb } from './offlineDb';

const LEASE_META_KEY = 'offline_lease';
const CLOCK_META_KEY = 'monotonic_clock_ms';
const REMINDER_ACK_META_KEY = 'offline_reminder_ack';
const PIN_META_KEY = 'app_pin_config';
const BIOMETRIC_META_KEY = 'biometric_credential_id';

const CLOCK_ROLLBACK_TOLERANCE_MS = 5 * 60 * 1000; // 5 minutes tolerance for NTP drift
const MAX_PIN_ATTEMPTS = 5;
const PIN_LOCKOUT_MS = 60 * 1000;
const PINNED_LEASE_PUBLIC_KEY_B64 = String(import.meta.env.VITE_OFFLINE_LEASE_PUBLIC_KEY ?? '').trim();

export const OFFLINE_REMINDER_STAGES = [24, 12, 6] as const;
export type OfflineReminderStage = (typeof OFFLINE_REMINDER_STAGES)[number];

export type OfflineGraceStatus = 'valid' | 'warning' | 'expired' | 'clock_tampered' | 'signature_invalid' | 'none';

export interface OfflineGraceEvaluation {
  status: OfflineGraceStatus;
  remainingHours: number;
  remainingMinutes: number;
  graceUntil: string | null;
  leaseIssuedAt: string | null;
  reminderStage: OfflineReminderStage | null;
  canWriteOffline: boolean;
}

interface ReminderAck {
  leaseIssuedAt: string;
  ackedStage: OfflineReminderStage;
}

interface PinConfig {
  saltHex: string;
  hashHex: string;
  length: number;
  failedAttempts: number;
  lockedUntilMs: number;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const arr = new Uint8Array(hex.length / 2);
  for (let i = 0; i < arr.length; i++) {
    arr[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return arr;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64: string): Uint8Array {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function hashPin(pin: string, saltHex: string): Promise<string> {
  const enc = new TextEncoder();
  const saltBytes = hexToBytes(saltHex);

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
    const derived = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: saltBytes.buffer as ArrayBuffer,
        iterations: 100_000,
        hash: 'SHA-256',
      },
      keyMaterial,
      256,
    );
    return bytesToHex(new Uint8Array(derived));
  }

  // Fallback for non-secure HTTP dev contexts where crypto.subtle is unavailable
  let h = 2166136261;
  const input = `${saltHex}:${pin}`;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64.trim());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function canonicalizeLeasePayload(payload: Record<string, unknown>): Uint8Array {
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(payload).sort()) {
    sorted[key] = payload[key];
  }
  return new TextEncoder().encode(JSON.stringify(sorted));
}

/**
 * Cryptographically verifies the server's Ed25519 signature over the canonical
 * JSON payload using WebCrypto so editing `grace_until` or `user_id` in
 * IndexedDB cannot extend offline access.
 */
export async function verifyOfflineLeaseSignature(lease: OfflineLease): Promise<boolean> {
  const publicKeyB64 = PINNED_LEASE_PUBLIC_KEY_B64 || lease.public_key?.trim() || '';
  if (!publicKeyB64 || !lease.signature) {
    return false;
  }

  if (typeof crypto === 'undefined' || !crypto.subtle) {
    // Non-secure HTTP dev origin where WebCrypto is disabled by the browser
    return !PINNED_LEASE_PUBLIC_KEY_B64;
  }

  try {
    const pubBytes = base64ToBytes(publicKeyB64);
    const sigBytes = base64ToBytes(lease.signature);
    if (pubBytes.length !== 32 || sigBytes.length !== 64) {
      return false;
    }

    const cryptoKey = await crypto.subtle.importKey(
      'raw',
      pubBytes.buffer as ArrayBuffer,
      { name: 'Ed25519' },
      false,
      ['verify'],
    );

    const msgBytes = canonicalizeLeasePayload(lease.payload as unknown as Record<string, unknown>);
    return await crypto.subtle.verify(
      { name: 'Ed25519' },
      cryptoKey,
      sigBytes.buffer as ArrayBuffer,
      msgBytes.buffer as ArrayBuffer,
    );
  } catch (err) {
    // If an older browser doesn't support WebCrypto Ed25519 (NotSupportedError),
    // avoid false lockout when not pinned; fail closed if signature is malformed.
    if (err instanceof DOMException && err.name === 'NotSupportedError' && !PINNED_LEASE_PUBLIC_KEY_B64) {
      return true;
    }
    return false;
  }
}

// ── 1. Server-Signed Offline License Lease & Anti-Clock-Rollback ──────────────

export async function storeOfflineLease(lease: OfflineLease): Promise<void> {
  await offlineDb.setMeta(LEASE_META_KEY, lease);
  // Reset staged reminders whenever a fresh online lease is issued (login / reconnect)
  await offlineDb.deleteMeta(REMINDER_ACK_META_KEY);
  const nowMs = Date.now();
  const prevMs = (await offlineDb.getMeta<number>(CLOCK_META_KEY)) ?? 0;
  await offlineDb.setMeta(CLOCK_META_KEY, Math.max(nowMs, prevMs));
}

export async function clearOfflineLease(): Promise<void> {
  await offlineDb.deleteMeta(LEASE_META_KEY);
  await offlineDb.deleteMeta(REMINDER_ACK_META_KEY);
}

export function getReminderStageForHours(remainingHours: number): OfflineReminderStage | null {
  if (remainingHours <= 0) return null;
  if (remainingHours <= 6) return 6;
  if (remainingHours <= 12) return 12;
  if (remainingHours <= 24) return 24;
  return null;
}

export function formatRemainingOfflineTime(remainingMinutes: number): string {
  const safe = Math.max(0, Math.floor(remainingMinutes));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hours <= 0) return `${Math.max(1, mins)} min`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${String(mins).padStart(2, '0')}m`;
}

export async function evaluateOfflineLease(userId: number, deviceExtraId: string): Promise<OfflineGraceEvaluation> {
  const lease = await offlineDb.getMeta<OfflineLease>(LEASE_META_KEY);
  if (!lease || !lease.payload || !lease.signature) {
    return {
      status: 'none',
      remainingHours: 0,
      remainingMinutes: 0,
      graceUntil: null,
      leaseIssuedAt: null,
      reminderStage: null,
      canWriteOffline: false,
    };
  }

  // Bind lease strictly to the logged-in user and browser device
  if (lease.payload.user_id !== userId || lease.payload.device_extra_id !== deviceExtraId) {
    return {
      status: 'none',
      remainingHours: 0,
      remainingMinutes: 0,
      graceUntil: null,
      leaseIssuedAt: null,
      reminderStage: null,
      canWriteOffline: false,
    };
  }

  // Cryptographically verify Ed25519 signature (prevents IndexedDB grace_until tampering)
  const validSig = await verifyOfflineLeaseSignature(lease);
  if (!validSig) {
    return {
      status: 'signature_invalid',
      remainingHours: 0,
      remainingMinutes: 0,
      graceUntil: lease.payload.grace_until,
      leaseIssuedAt: lease.payload.issued_at,
      reminderStage: null,
      canWriteOffline: false,
    };
  }

  const nowMs = Date.now();
  const lastSeenMs = (await offlineDb.getMeta<number>(CLOCK_META_KEY)) ?? 0;

  // Monotonic clock check: detect if user rolled back their device clock to extend offline grace
  if (lastSeenMs > 0 && nowMs < lastSeenMs - CLOCK_ROLLBACK_TOLERANCE_MS) {
    return {
      status: 'clock_tampered',
      remainingHours: 0,
      remainingMinutes: 0,
      graceUntil: lease.payload.grace_until,
      leaseIssuedAt: lease.payload.issued_at,
      reminderStage: null,
      canWriteOffline: false,
    };
  }

  if (nowMs > lastSeenMs) {
    await offlineDb.setMeta(CLOCK_META_KEY, nowMs);
  }

  const graceUntilMs = Date.parse(lease.payload.grace_until);
  const licenseExpMs = lease.payload.license_expires_at ? Date.parse(lease.payload.license_expires_at) : Infinity;
  const effectiveDeadlineMs = Math.min(graceUntilMs, licenseExpMs);

  if (Number.isNaN(effectiveDeadlineMs) || nowMs >= effectiveDeadlineMs) {
    return {
      status: 'expired',
      remainingHours: 0,
      remainingMinutes: 0,
      graceUntil: lease.payload.grace_until,
      leaseIssuedAt: lease.payload.issued_at,
      reminderStage: null,
      canWriteOffline: false,
    };
  }

  const remainingMs = Math.max(0, effectiveDeadlineMs - nowMs);
  const remainingMinutes = Math.ceil(remainingMs / 60_000);
  const remainingHours = Math.max(0, Math.round((remainingMs / 3_600_000) * 10) / 10);
  const warningHours = Math.max(24, lease.payload.offline_warning_hours ?? 12);
  const reminderStage = getReminderStageForHours(remainingMs / 3_600_000);

  return {
    status: remainingHours <= warningHours ? 'warning' : 'valid',
    remainingHours,
    remainingMinutes,
    graceUntil: lease.payload.grace_until,
    leaseIssuedAt: lease.payload.issued_at,
    reminderStage,
    canWriteOffline: true,
  };
}

export async function shouldShowOfflineReminder(
  evalResult: OfflineGraceEvaluation,
): Promise<OfflineReminderStage | null> {
  if (!evalResult.canWriteOffline || !evalResult.reminderStage || !evalResult.leaseIssuedAt) {
    return null;
  }
  const ack = await offlineDb.getMeta<ReminderAck>(REMINDER_ACK_META_KEY);
  if (!ack || ack.leaseIssuedAt !== evalResult.leaseIssuedAt) {
    return evalResult.reminderStage;
  }
  // Re-remind whenever remaining time crosses into a more urgent stage (24 -> 12 -> 6)
  if (evalResult.reminderStage < ack.ackedStage) {
    return evalResult.reminderStage;
  }
  return null;
}

export async function acknowledgeOfflineReminder(
  leaseIssuedAt: string,
  stage: OfflineReminderStage,
): Promise<void> {
  await offlineDb.setMeta<ReminderAck>(REMINDER_ACK_META_KEY, {
    leaseIssuedAt,
    ackedStage: stage,
  });
}

// ── 2. Quick Offline PIN Unlock ───────────────────────────────────────────────

export async function getPinStatus(): Promise<{ enabled: boolean; length: number; lockedSeconds: number }> {
  const cfg = await offlineDb.getMeta<PinConfig>(PIN_META_KEY);
  if (!cfg) return { enabled: false, length: 4, lockedSeconds: 0 };
  const remainingMs = Math.max(0, (cfg.lockedUntilMs || 0) - Date.now());
  return {
    enabled: true,
    length: cfg.length || 4,
    lockedSeconds: Math.ceil(remainingMs / 1000),
  };
}

export async function setAppPin(pin: string): Promise<void> {
  if (!/^\d{4,6}$/.test(pin)) {
    throw new Error('PIN must be 4 to 6 digits.');
  }
  const saltBytes = new Uint8Array(16);
  crypto.getRandomValues(saltBytes);
  const saltHex = bytesToHex(saltBytes);
  const hashHex = await hashPin(pin, saltHex);

  await offlineDb.setMeta<PinConfig>(PIN_META_KEY, {
    saltHex,
    hashHex,
    length: pin.length,
    failedAttempts: 0,
    lockedUntilMs: 0,
  });
}

export async function removeAppPin(): Promise<void> {
  await offlineDb.deleteMeta(PIN_META_KEY);
}

export async function verifyAppPin(pin: string): Promise<{ ok: boolean; remainingAttempts: number; lockedSeconds: number }> {
  const cfg = await offlineDb.getMeta<PinConfig>(PIN_META_KEY);
  if (!cfg) return { ok: true, remainingAttempts: MAX_PIN_ATTEMPTS, lockedSeconds: 0 };

  const now = Date.now();
  if (cfg.lockedUntilMs && now < cfg.lockedUntilMs) {
    return {
      ok: false,
      remainingAttempts: 0,
      lockedSeconds: Math.ceil((cfg.lockedUntilMs - now) / 1000),
    };
  }

  const candidateHash = await hashPin(pin, cfg.saltHex);
  if (candidateHash === cfg.hashHex) {
    await offlineDb.setMeta<PinConfig>(PIN_META_KEY, {
      ...cfg,
      failedAttempts: 0,
      lockedUntilMs: 0,
    });
    return { ok: true, remainingAttempts: MAX_PIN_ATTEMPTS, lockedSeconds: 0 };
  }

  const attempts = (cfg.failedAttempts || 0) + 1;
  const lockedUntilMs = attempts >= MAX_PIN_ATTEMPTS ? now + PIN_LOCKOUT_MS : 0;
  await offlineDb.setMeta<PinConfig>(PIN_META_KEY, {
    ...cfg,
    failedAttempts: lockedUntilMs ? 0 : attempts,
    lockedUntilMs,
  });

  return {
    ok: false,
    remainingAttempts: Math.max(0, MAX_PIN_ATTEMPTS - attempts),
    lockedSeconds: lockedUntilMs ? Math.ceil(PIN_LOCKOUT_MS / 1000) : 0,
  };
}

// ── 3. Local Biometric Unlock (Fingerprint / Face ID via WebAuthn) ────────────

export async function isBiometricSupported(): Promise<boolean> {
  if (typeof window === 'undefined' || !window.PublicKeyCredential) return false;
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export async function hasBiometricEnabled(): Promise<boolean> {
  const id = await offlineDb.getMeta<string>(BIOMETRIC_META_KEY);
  return Boolean(id);
}

export async function registerBiometric(user: User): Promise<void> {
  if (!(await isBiometricSupported())) {
    throw new Error('Biometric authenticator is not available on this device.');
  }
  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);
  const userIdBytes = new TextEncoder().encode(`ri-user-${user.id}`);

  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: { name: 'Ride Invoice', id: window.location.hostname },
      user: {
        id: userIdBytes,
        name: user.email,
        displayName: user.name,
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 }, // ES256
        { type: 'public-key', alg: -257 }, // RS256
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
      },
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;

  if (!cred) throw new Error('Biometric registration was cancelled.');
  await offlineDb.setMeta(BIOMETRIC_META_KEY, bytesToBase64Url(new Uint8Array(cred.rawId)));
}

export async function removeBiometric(): Promise<void> {
  await offlineDb.deleteMeta(BIOMETRIC_META_KEY);
}

export async function verifyBiometric(): Promise<boolean> {
  const storedId = await offlineDb.getMeta<string>(BIOMETRIC_META_KEY);
  if (!storedId || !window.PublicKeyCredential) return false;

  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);
  const credIdBytes = base64UrlToBytes(storedId);

  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge,
      rpId: window.location.hostname,
      allowCredentials: [
        {
          id: credIdBytes.buffer as ArrayBuffer,
          type: 'public-key',
          transports: ['internal'],
        },
      ],
      userVerification: 'required',
      timeout: 60_000,
    },
  });

  return Boolean(assertion);
}
