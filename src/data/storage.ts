// On-device persistence. Nothing leaves the device: JSON state lives in
// localStorage, photos live in IndexedDB. Swappable for a cloud backend later
// (see docs/ARCHITECTURE.md) without touching UI code.
import type { AppData } from '../domain/types';

const KEY = 'closet-exe:v1';

export function loadData(): AppData | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AppData;
    return parsed && parsed.version === 1 ? parsed : null;
  } catch {
    return null;
  }
}

/** Returns false when the write failed (quota, private mode) so the UI can warn. */
export function saveData(data: AppData): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function clearData() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

// ---------------- images (IndexedDB) ----------------
const DB = 'closet-exe-images';
const STORE = 'images';

export interface StoredImage {
  id: string;
  full: Blob;
  thumb: Blob;
}

let dbPromise: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'));
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const t = d.transaction(STORE, mode);
        const r = fn(t.objectStore(STORE));
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      }),
  );
}

export const putImage = (img: StoredImage) => tx('readwrite', (s) => s.put(img)).then(() => undefined);
export const getImage = (id: string) => tx<StoredImage | undefined>('readonly', (s) => s.get(id));
export const deleteImage = (id: string) => tx('readwrite', (s) => s.delete(id)).then(() => undefined);
export const clearImages = () => tx('readwrite', (s) => s.clear()).then(() => undefined);
export const allImages = () => tx<StoredImage[]>('readonly', (s) => s.getAll());
