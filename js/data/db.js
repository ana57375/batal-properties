// Small promise wrapper around IndexedDB. Everything stays on this device.
const DB_NAME = 'batal-properties-simple';
const DB_VERSION = 2;
export const STORES = ['properties', 'payments', 'adjustments', 'items', 'kv'];

let dbPromise = null;

function promisify(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in globalThis)) {
      reject(new Error('This browser cannot store data on the device.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      // v2 adds 'items': shared expenses and extra income for a month.
      for (const name of ['properties', 'payments', 'adjustments', 'items']) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error || new Error('Could not open the data on this device.'));
    req.onblocked = () => reject(new Error('The app is open in another tab. Close it and try again.'));
  });
  return dbPromise;
}

export async function getAll(store) {
  const db = await openDB();
  return promisify(db.transaction(store, 'readonly').objectStore(store).getAll());
}

/** Atomic writes. ops: [{ store, type: 'put' | 'delete' | 'clear', value?, key? }] */
export async function write(ops) {
  if (!ops.length) return;
  const db = await openDB();
  const names = [...new Set(ops.map((o) => o.store))];
  await new Promise((resolve, reject) => {
    const tx = db.transaction(names, 'readwrite');
    for (const op of ops) {
      const s = tx.objectStore(op.store);
      if (op.type === 'put') s.put(op.value);
      else if (op.type === 'delete') s.delete(op.key);
      else if (op.type === 'clear') s.clear();
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Could not save.'));
    tx.onabort = () => reject(tx.error || new Error('Saving was cancelled.'));
  });
}

/**
 * Read everything saved by the earlier version of the app (database "batal-properties"),
 * without creating or changing it. Returns null when there is none.
 */
export function readLegacyDatabase() {
  return new Promise((resolve) => {
    if (!('indexedDB' in globalThis)) {
      resolve(null);
      return;
    }
    let req;
    try {
      req = indexedDB.open('batal-properties');
    } catch {
      resolve(null);
      return;
    }
    req.onupgradeneeded = (e) => {
      // The old database does not exist: cancel so nothing is created.
      if (e.oldVersion === 0) req.transaction.abort();
    };
    req.onerror = (e) => {
      e.preventDefault?.();
      resolve(null);
    };
    req.onblocked = () => resolve(null);
    req.onsuccess = async () => {
      const db = req.result;
      try {
        const names = ['settings', 'properties', 'payments', 'transfers', 'adjustments'].filter((n) => db.objectStoreNames.contains(n));
        if (!names.includes('settings') || !names.includes('properties')) {
          resolve(null);
          return;
        }
        const tx = db.transaction(names, 'readonly');
        const out = {};
        await Promise.all(names.map(async (n) => {
          out[n] = await promisify(tx.objectStore(n).getAll());
        }));
        const settings = Object.fromEntries((out.settings || []).map((r) => [r.key, r.value]));
        resolve({
          settings, properties: out.properties || [], payments: out.payments || [], transfers: out.transfers || [], adjustments: out.adjustments || [],
        });
      } catch {
        resolve(null);
      } finally {
        db.close();
      }
    };
  });
}
