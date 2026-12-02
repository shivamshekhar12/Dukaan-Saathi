const DB_NAME = 'dukaan_saathi_local_v1';
const DB_VERSION = 1;
const STORE_CACHE = 'storeCache';
const SYNC_QUEUE = 'syncQueue';
const PROFILES = 'profiles';

export const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000;

const memoryStores = {
  [STORE_CACHE]: new Map(),
  [SYNC_QUEUE]: new Map(),
  [PROFILES]: new Map(),
};

let dbPromise = null;
let activeUid = null;
let lastSyncedAt = null;
let lastSyncError = '';
let isSyncing = false;
const listeners = new Set();

export function setActiveLocalUid(uid) {
  activeUid = uid || null;
  emitSyncState(activeUid).catch(() => {});
}

export function resetSessionSyncState() {
  activeUid = null;
  lastSyncedAt = null;
  lastSyncError = '';
  isSyncing = false;
  memoryStores[STORE_CACHE].clear();
  memoryStores[SYNC_QUEUE].clear();
  memoryStores[PROFILES].clear();
  emitSyncState(null).catch(() => {});
}

function isIdbAvailable() {
  return typeof indexedDB !== 'undefined';
}

function openLocalDb() {
  if (!isIdbAvailable()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_CACHE)) {
          db.createObjectStore(STORE_CACHE, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(SYNC_QUEUE)) {
          db.createObjectStore(SYNC_QUEUE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(PROFILES)) {
          db.createObjectStore(PROFILES, { keyPath: 'uid' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

async function idbGet(storeName, key) {
  if (memoryStores[storeName].has(key)) {
    return memoryStores[storeName].get(key);
  }
  const db = await openLocalDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => {
        if (req.result !== undefined) {
          memoryStores[storeName].set(key, req.result);
        }
        resolve(req.result || null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut(storeName, key, record) {
  memoryStores[storeName].set(key, record);
  const db = await openLocalDb();
  if (!db) return;
  await new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbGetAll(storeName) {
  const db = await openLocalDb();
  if (!db) return [...memoryStores[storeName].values()];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => {
        const rows = req.result || [];
        for (const r of rows) {
          const k = r.key ?? r.id ?? r.uid;
          if (k !== undefined) memoryStores[storeName].set(k, r);
        }
        resolve(rows);
      };
      req.onerror = () => resolve([...memoryStores[storeName].values()]);
    } catch {
      resolve([...memoryStores[storeName].values()]);
    }
  });
}

async function idbDelete(storeName, key) {
  memoryStores[storeName].delete(key);
  const db = await openLocalDb();
  if (!db) return;
  await new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function isOnlineBrowser() {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

export function isOfflineLikeError(err) {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return (
    !isOnlineBrowser() ||
    code === 'unavailable' ||
    code === 'failed-precondition' ||
    msg.includes('offline') ||
    msg.includes('network') ||
    msg.includes('failed to get document') ||
    msg.includes('could not reach cloud firestore')
  );
}

export function isCacheFresh(entry, ttlMs = DEFAULT_CACHE_TTL_MS) {
  if (!entry || !entry.cachedAt) return false;
  return Date.now() - Number(entry.cachedAt) < ttlMs;
}

export function makeStoreCacheKey(uid, storeId) {
  return `${uid}:${storeId}`;
}

export async function getCachedStoreBundle(uid, storeId) {
  if (!uid || !storeId) return null;
  return idbGet(STORE_CACHE, makeStoreCacheKey(uid, storeId));
}

export async function setCachedStoreBundle(uid, storeId, bundle) {
  if (!uid || !storeId) return null;
  const prev = await getCachedStoreBundle(uid, storeId);
  const next = {
    key: makeStoreCacheKey(uid, storeId),
    uid,
    storeId,
    store: bundle.store ?? prev?.store ?? null,
    customers: bundle.customers ?? prev?.customers ?? [],
    transactions: bundle.transactions ?? prev?.transactions ?? [],
    cachedAt: bundle.cachedAt ?? Date.now(),
    version: (prev?.version || 0) + 1,
  };
  await idbPut(STORE_CACHE, next.key, next);
  lastSyncedAt = next.cachedAt;
  await emitSyncState(uid);
  return next;
}

export async function mutateCachedStoreBundle(uid, storeId, updater) {
  if (!uid || !storeId) return null;
  const current = (await getCachedStoreBundle(uid, storeId)) || {
    key: makeStoreCacheKey(uid, storeId),
    uid,
    storeId,
    store: null,
    customers: [],
    transactions: [],
    cachedAt: Date.now(),
    version: 0,
  };
  const updated = updater({
    store: current.store,
    customers: [...(current.customers || [])],
    transactions: [...(current.transactions || [])],
  });
  const next = {
    key: makeStoreCacheKey(uid, storeId),
    uid,
    storeId,
    store: updated.store ?? current.store ?? null,
    customers: updated.customers ?? current.customers ?? [],
    transactions: updated.transactions ?? current.transactions ?? [],
    cachedAt: current.cachedAt || Date.now(),
    version: (current.version || 0) + 1,
  };
  await idbPut(STORE_CACHE, next.key, next);
  return next;
}

export async function enqueueSyncOp({
  id,
  uid,
  storeId,
  opType,
  docCollection,
  docId,
  payload,
}) {
  const now = Date.now();
  const record = {
    id: id || `${opType}:${docCollection}:${docId}:${now}`,
    uid,
    storeId,
    opType,
    docCollection,
    docId,
    payload,
    status: 'pending',
    retries: 0,
    lastError: '',
    createdAt: now,
    updatedAt: now,
  };
  await idbPut(SYNC_QUEUE, record.id, record);
  await emitSyncState(uid);
  return record;
}

export async function markSyncOpStatus(id, status, lastError = '', uid = null) {
  const existing = await idbGet(SYNC_QUEUE, id);
  if (!existing) return;
  const next = {
    ...existing,
    status,
    retries: status === 'failed' ? (existing.retries || 0) + 1 : existing.retries || 0,
    lastError: lastError || '',
    updatedAt: Date.now(),
  };
  if (status === 'synced') {
    await idbDelete(SYNC_QUEUE, id);
    lastSyncedAt = Date.now();
    lastSyncError = '';
  } else {
    await idbPut(SYNC_QUEUE, id, next);
    if (lastError) lastSyncError = lastError;
  }
  await emitSyncState(uid || existing.uid);
}

export async function removeSyncOp(id, uid = null) {
  const existing = await idbGet(SYNC_QUEUE, id);
  await idbDelete(SYNC_QUEUE, id);
  await emitSyncState(uid || existing?.uid || activeUid);
}

export async function getPendingSyncOps(uid = activeUid) {
  const all = await idbGetAll(SYNC_QUEUE);
  if (!uid) return [];
  return all
    .filter((op) => op.status !== 'synced' && op.uid === uid)
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

export async function getSyncSnapshot(uid = activeUid) {
  const effectiveUid = uid ?? activeUid;
  const pending = await getPendingSyncOps(effectiveUid);
  const failedCount = pending.filter((op) => op.status === 'failed').length;
  return {
    uid: effectiveUid,
    isOnline: isOnlineBrowser(),
    syncing: isSyncing,
    pendingCount: pending.length,
    failedCount,
    lastSyncedAt,
    lastError: lastSyncError,
  };
}

export function setSyncInProgress(flag, uid = null) {
  isSyncing = Boolean(flag);
  emitSyncState(uid).catch(() => {});
}

async function emitSyncState(uid = null) {
  if (listeners.size === 0) return;
  const snap = await getSyncSnapshot(uid);
  for (const fn of listeners) {
    try {
      fn(snap);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function subscribeSyncStatus(listener) {
  listeners.add(listener);
  getSyncSnapshot().then((snap) => listener(snap)).catch(() => {});
  return () => listeners.delete(listener);
}

export async function getStoredProfileMeta(uid) {
  if (!uid) return null;
  return idbGet(PROFILES, uid);
}

export async function saveStoredProfileMeta(uid, meta) {
  if (!uid) return null;
  const prev = await getStoredProfileMeta(uid);
  const next = {
    uid,
    name: meta.name ?? prev?.name ?? null,
    shopName: meta.shopName ?? prev?.shopName ?? null,
    phone: meta.phone !== undefined ? meta.phone : prev?.phone ?? '',
    email: meta.email !== undefined ? meta.email : prev?.email ?? '',
    activeStoreId: meta.activeStoreId !== undefined ? meta.activeStoreId : prev?.activeStoreId ?? null,
    updatedAt: new Date().toISOString(),
  };
  await idbPut(PROFILES, uid, next);
  return next;
}

export function clearMemoryCacheForTesting() {
  memoryStores[STORE_CACHE].clear();
  memoryStores[SYNC_QUEUE].clear();
  memoryStores[PROFILES].clear();
  activeUid = null;
  lastSyncedAt = null;
  lastSyncError = '';
  isSyncing = false;
}
