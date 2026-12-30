/**
 * Zero-dependency IndexedDB storage layer for offline-first VTC operations.
 *
 * Object stores:
 *  - snapshots: read-through cache of API entities (dashboard, companies, drivers, clients, documents, expenses)
 *  - outbox:    durable write queue keyed by client_uuid for idempotent sync on reconnect
 *  - meta:      signed offline license lease, monotonic clock high-water mark, PIN hash & WebAuthn credential
 */

const DB_NAME = 'ride_invoice_offline_v1';
const DB_VERSION = 1;

export type SnapshotKey =
  | 'dashboard'
  | 'companies'
  | 'drivers'
  | 'clients'
  | 'documents'
  | 'expenses';

export interface OutboxItem {
  client_uuid: string;
  entity: 'client' | 'document' | 'expense';
  payload: Record<string, any>;
  auto_issue?: boolean;
  local_record: Record<string, any>;
  created_at: string;
  status: 'pending' | 'syncing' | 'failed';
  attempts: number;
  last_error?: string | null;
}

const memoryFallback = {
  snapshots: new Map<string, any>(),
  outbox: new Map<string, OutboxItem>(),
  meta: new Map<string, any>(),
};

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('snapshots')) {
            db.createObjectStore('snapshots');
          }
          if (!db.objectStoreNames.contains('outbox')) {
            db.createObjectStore('outbox', { keyPath: 'client_uuid' });
          }
          if (!db.objectStoreNames.contains('meta')) {
            db.createObjectStore('meta');
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbPromise;
}

function txGet<T>(db: IDBDatabase, storeName: string, key: IDBValidKey): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

function txPut(db: IDBDatabase, storeName: string, value: any, key?: IDBValidKey): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = key !== undefined ? store.put(value, key) : store.put(value);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function txDelete(db: IDBDatabase, storeName: string, key: IDBValidKey): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const req = tx.objectStore(storeName).delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function txGetAll<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

export const offlineDb = {
  async getSnapshot<T>(key: SnapshotKey): Promise<T | null> {
    const db = await openDb();
    if (!db) return (memoryFallback.snapshots.get(key) as T | undefined) ?? null;
    return (await txGet<T>(db, 'snapshots', key)) ?? null;
  },

  async setSnapshot<T>(key: SnapshotKey, value: T): Promise<void> {
    const db = await openDb();
    if (!db) {
      memoryFallback.snapshots.set(key, value);
      return;
    }
    await txPut(db, 'snapshots', value, key);
  },

  async getAllSnapshots(): Promise<Record<string, any>> {
    const keys: SnapshotKey[] = ['dashboard', 'companies', 'drivers', 'clients', 'documents', 'expenses'];
    const result: Record<string, any> = {};
    for (const k of keys) {
      const val = await this.getSnapshot(k);
      if (val !== null) result[k] = val;
    }
    return result;
  },

  async getMeta<T>(key: string): Promise<T | null> {
    const db = await openDb();
    if (!db) return (memoryFallback.meta.get(key) as T | undefined) ?? null;
    return (await txGet<T>(db, 'meta', key)) ?? null;
  },

  async setMeta<T>(key: string, value: T): Promise<void> {
    const db = await openDb();
    if (!db) {
      memoryFallback.meta.set(key, value);
      return;
    }
    await txPut(db, 'meta', value, key);
  },

  async deleteMeta(key: string): Promise<void> {
    const db = await openDb();
    if (!db) {
      memoryFallback.meta.delete(key);
      return;
    }
    await txDelete(db, 'meta', key);
  },

  async putOutbox(item: OutboxItem): Promise<void> {
    const db = await openDb();
    if (!db) {
      memoryFallback.outbox.set(item.client_uuid, item);
      return;
    }
    await txPut(db, 'outbox', item);
  },

  async deleteOutbox(clientUuid: string): Promise<void> {
    const db = await openDb();
    if (!db) {
      memoryFallback.outbox.delete(clientUuid);
      return;
    }
    await txDelete(db, 'outbox', clientUuid);
  },

  async listOutbox(): Promise<OutboxItem[]> {
    const db = await openDb();
    const list = !db
      ? Array.from(memoryFallback.outbox.values())
      : await txGetAll<OutboxItem>(db, 'outbox');
    return list.sort((a, b) => a.created_at.localeCompare(b.created_at));
  },

  async clearUserSessionData(): Promise<void> {
    const db = await openDb();
    if (!db) {
      memoryFallback.snapshots.clear();
      memoryFallback.outbox.clear();
      memoryFallback.meta.clear();
      return;
    }
    for (const storeName of ['snapshots', 'outbox', 'meta']) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }
  },
};
