import type { StorageStats } from '../types';

const DB_NAME = 'mapnerd-cache-v1';
const DB_VERSION = 1;
const STORE_TILES = 'dem-tiles';
const STORE_OSM = 'osm-cache';

interface CachedTile {
  key: string;
  blob: Blob;
  bytes: number;
  ts: number;
}

interface CachedOsm {
  key: string;
  data: unknown;
  bytes: number;
  ts: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_TILES)) {
        db.createObjectStore(STORE_TILES, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_OSM)) {
        db.createObjectStore(STORE_OSM, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

export async function getCachedTile(key: string): Promise<Blob | null> {
  try {
    const db = await openDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_TILES, 'readonly');
      const req = tx.objectStore(STORE_TILES).get(key);
      req.onsuccess = () => {
        const res = req.result as CachedTile | undefined;
        resolve(res ? res.blob : null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function putCachedTile(key: string, blob: Blob): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_TILES, 'readwrite');
      const record: CachedTile = { key, blob, bytes: blob.size, ts: Date.now() };
      tx.objectStore(STORE_TILES).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore quota or private-mode errors gracefully
  }
}

export async function getCachedOsm<T>(key: string): Promise<T | null> {
  try {
    const db = await openDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_OSM, 'readonly');
      const req = tx.objectStore(STORE_OSM).get(key);
      req.onsuccess = () => {
        const res = req.result as CachedOsm | undefined;
        resolve(res ? (res.data as T) : null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function putCachedOsm(key: string, data: unknown): Promise<void> {
  try {
    const db = await openDB();
    const bytes = new Blob([JSON.stringify(data)]).size;
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_OSM, 'readwrite');
      const record: CachedOsm = { key, data, bytes, ts: Date.now() };
      tx.objectStore(STORE_OSM).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore gracefully
  }
}

export async function getStorageStats(): Promise<StorageStats> {
  let usageBytes = 0;
  let quotaBytes = 0;
  if (navigator.storage && navigator.storage.estimate) {
    try {
      const est = await navigator.storage.estimate();
      usageBytes = est.usage ?? 0;
      quotaBytes = est.quota ?? 0;
    } catch {
      // ignore
    }
  }

  let tileCount = 0;
  let osmCount = 0;
  let approxCacheBytes = 0;

  try {
    const db = await openDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction([STORE_TILES, STORE_OSM], 'readonly');
      const tilesCursor = tx.objectStore(STORE_TILES).openCursor();
      tilesCursor.onsuccess = () => {
        const cur = tilesCursor.result;
        if (cur) {
          tileCount++;
          approxCacheBytes += (cur.value as CachedTile).bytes || 0;
          cur.continue();
        }
      };
      const osmCursor = tx.objectStore(STORE_OSM).openCursor();
      osmCursor.onsuccess = () => {
        const cur = osmCursor.result;
        if (cur) {
          osmCount++;
          approxCacheBytes += (cur.value as CachedOsm).bytes || 0;
          cur.continue();
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }

  return { usageBytes, quotaBytes, tileCount, osmCount, approxCacheBytes };
}

export async function clearAllCache(): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction([STORE_TILES, STORE_OSM], 'readwrite');
      tx.objectStore(STORE_TILES).clear();
      tx.objectStore(STORE_OSM).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
