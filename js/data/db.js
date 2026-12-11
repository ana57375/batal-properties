// Minimal promise wrapper around IndexedDB.
const DB_NAME = 'batal-properties';
const DB_VERSION = 2;
export const STORES = ['properties', 'payments', 'transfers', 'adjustments', 'months', 'log', 'settings', 'snapshots'];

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
      reject(new Error('This browser does not support local storage (IndexedDB).'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('properties')) db.createObjectStore('properties', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('payments')) {
        const s = db.createObjectStore('payments', { keyPath: 'id' });
        s.createIndex('propertyId', 'propertyId', { unique: false });
      }
      if (!db.objectStoreNames.contains('transfers')) db.createObjectStore('transfers', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('log')) db.createObjectStore('log', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('snapshots')) db.createObjectStore('snapshots', { keyPath: 'id' });
      // v2: month-by-month settlement
      if (!db.objectStoreNames.contains('adjustments')) db.createObjectStore('adjustments', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('months')) db.createObjectStore('months', { keyPath: 'month' });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error || new Error('Could not open the local database.'));
    req.onblocked = () => reject(new Error('The database is open in another tab. Close other tabs and try again.'));
  });
  return dbPromise;
}

export async function getAll(store) {
  const db = await openDB();
  return promisify(db.transaction(store, 'readonly').objectStore(store).getAll());
}

export async function get(store, key) {
  const db = await openDB();
  return promisify(db.transaction(store, 'readonly').objectStore(store).get(key));
}

/**
 * Run several writes atomically. `ops` is a list of
 * { store, type: 'put'|'delete'|'clear', value?, key? }.
 * Resolves only once the transaction has committed.
 */
export async function write(ops) {
  const db = await openDB();
  const stores = [...new Set(ops.map((o) => o.store))];
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Saving failed.'));
    tx.onabort = () => reject(tx.error || new Error('Saving was aborted (storage may be full).'));
    for (const op of ops) {
      const s = tx.objectStore(op.store);
      if (op.type === 'put') s.put(op.value);
      else if (op.type === 'delete') s.delete(op.key);
      else if (op.type === 'clear') s.clear();
    }
  });
}

export async function deleteDatabase() {
  const db = await openDB();
  db.close();
  dbPromise = null;
  await promisify(indexedDB.deleteDatabase(DB_NAME));
}
