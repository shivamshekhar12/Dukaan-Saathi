import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  signInAnonymously,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile as firebaseUpdateAuthProfile,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore/lite';
import {
  compareOccurredAtDesc,
  formatIsoToIstDate,
  getTodayIstDate,
} from './dateTimeUtils.js';
import { downloadBlob, escapeCsvCell } from '../utils/exportUtils.js';
import { getFirebaseClients } from './firebaseClient.js';
import {
  DEFAULT_CACHE_TTL_MS,
  enqueueSyncOp,
  getCachedStoreBundle,
  getPendingSyncOps,
  getStoredProfileMeta,
  isCacheFresh,
  isOfflineLikeError,
  isOnlineBrowser,
  markSyncOpStatus,
  mutateCachedStoreBundle,
  removeSyncOp,
  resetSessionSyncState,
  saveStoredProfileMeta,
  setActiveLocalUid,
  setCachedStoreBundle,
  setSyncInProgress,
} from './localFirstStore.js';

function newId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function normalizeCustomerName(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function extractPaymentMethod(type, description) {
  const desc = description || '';
  if (/\[upi\]/i.test(desc)) return 'upi';
  if (/\[cash\]/i.test(desc)) return 'cash';
  if (type === 'sale') return 'cash';
  return null;
}

function formatDescriptionWithPaymentMethod(description, paymentMethod) {
  const clean = description?.trim() || '';
  if (!paymentMethod) return clean || null;
  const tag = paymentMethod === 'upi' ? '[UPI]' : '[Cash]';
  if (/^\[(upi|cash)\]/i.test(clean)) return clean;
  return clean ? `${tag} ${clean}` : tag;
}

function computeBalanceDelta(tx) {
  const amt = Number(tx.amount_paise || 0);
  const isRev = Boolean(tx.reverses_id);
  if (tx.type === 'credit') return isRev ? -amt : amt;
  if (tx.type === 'repayment') return isRev ? amt : -amt;
  return 0;
}

function mapCustomer(docData, txs = []) {
  let balancePaise = 0;
  let lastTransactionAt = null;
  let totalCreditPaise = 0;
  let totalRepaymentPaise = 0;
  for (const tx of txs) {
    const delta = computeBalanceDelta(tx);
    balancePaise += delta;
    const amt = Number(tx.amount_paise || 0);
    const isRev = Boolean(tx.reverses_id);
    if (tx.type === 'credit') totalCreditPaise += isRev ? -amt : amt;
    else if (tx.type === 'repayment') totalRepaymentPaise += isRev ? -amt : amt;
    if (tx.occurred_at && (!lastTransactionAt || tx.occurred_at > lastTransactionAt)) {
      lastTransactionAt = tx.occurred_at;
    }
  }
  return {
    id: docData.id,
    storeId: docData.store_id,
    name: docData.name,
    normalizedName: docData.normalized_name,
    phone: docData.phone ?? null,
    address: docData.address ?? null,
    notes: docData.notes ?? null,
    dueDate: docData.due_date ?? null,
    archivedAt: docData.archived_at ?? null,
    createdAt: docData.created_at,
    updatedAt: docData.updated_at,
    balancePaise,
    totalCreditPaise,
    totalRepaymentPaise,
    lastTransactionAt,
  };
}

function mapTransaction(tx, customerName = null, isReversed = false) {
  return {
    id: tx.id,
    storeId: tx.store_id,
    customerId: tx.customer_id ?? null,
    customerName: customerName || tx.customer_name || null,
    type: tx.type,
    amountPaise: Number(tx.amount_paise),
    description: tx.description || null,
    paymentMethod: extractPaymentMethod(tx.type, tx.description),
    occurredAt: tx.occurred_at,
    createdAt: tx.created_at,
    reversesId: tx.reverses_id || null,
    isReversal: Boolean(tx.reverses_id),
    isReversed: Boolean(isReversed),
    idempotencyKey: tx.idempotency_key || null,
  };
}

const cachedStoreByUid = new Map();
const inFlightStoreFetches = new Map();

async function requireSessionContext() {
  const clients = await getFirebaseClients();
  if (!clients) throw new Error('Firebase is not initialized');
  await clients.auth.authStateReady();
  const user = clients.auth.currentUser;
  if (!user) {
    const err = new Error('Authentication required');
    err.status = 401;
    err.code = 'unauthorized';
    throw err;
  }
  const store = await ensureUserStore(clients.db, user);
  setActiveLocalUid(user.uid);
  return { ...clients, user, store };
}

function mapStoreDoc(data, fallbackId) {
  return {
    id: data.id || fallbackId,
    name: data.name,
    category: data.category ?? 'Kirana / General Store',
    address: data.address ?? '',
    phone: data.phone ?? '',
    currency: data.currency ?? 'INR',
    logoData: data.logo_data ?? '',
    role: 'owner',
    createdAt: data.created_at,
  };
}

async function ensureUserStore(db, user, preferredStoreName = null) {
  if (cachedStoreByUid.has(user.uid)) {
    return cachedStoreByUid.get(user.uid);
  }
  if (inFlightStoreFetches.has(user.uid)) {
    return inFlightStoreFetches.get(user.uid);
  }

  const pendingPromise = (async () => {
    const profileMeta = await getStoredProfileMeta(user.uid);

    async function queryOrProvision() {
      const q = query(collection(db, 'stores'), where('owner_uid', '==', user.uid));
      const snap = await getDocs(q);
      if (!snap.empty) {
        const preferredDoc =
          (profileMeta?.activeStoreId &&
            snap.docs.find((d) => (d.data().id || d.id) === profileMeta.activeStoreId)) ||
          snap.docs[0];
        const resolved = mapStoreDoc(preferredDoc.data(), preferredDoc.id);
        cachedStoreByUid.set(user.uid, resolved);
        return resolved;
      }

      const storeId = newId();
      const now = new Date().toISOString();
      const storeName =
        preferredStoreName ||
        profileMeta?.shopName ||
        (user.isAnonymous
          ? 'Guest Kirana Store'
          : user.displayName
            ? `${user.displayName}'s Kirana Store`
            : 'Dukaan Saathi Store');

      await setDoc(doc(db, 'stores', storeId), {
        id: storeId,
        owner_uid: user.uid,
        name: storeName,
        created_at: now,
        updated_at: now,
      });

      await setDoc(doc(db, 'settings', storeId), {
        id: storeId,
        owner_uid: user.uid,
        store_id: storeId,
        language: 'en',
        voice_enabled: 0,
        created_at: now,
        updated_at: now,
      });

      const createdStore = mapStoreDoc({ id: storeId, name: storeName, created_at: now }, storeId);
      cachedStoreByUid.set(user.uid, createdStore);
      return createdStore;
    }

    try {
      return await queryOrProvision();
    } catch (err) {
      // Fresh Google/Email signups can briefly hit permission-denied before the Auth token propagates to Firestore
      if (err?.code === 'permission-denied' || /permission/i.test(String(err?.message || ''))) {
        await user.getIdToken(true).catch(() => {});
        await new Promise((resolve) => setTimeout(resolve, 350));
        return queryOrProvision();
      }
      throw err;
    }
  })();

  inFlightStoreFetches.set(user.uid, pendingPromise);
  try {
    return await pendingPromise;
  } finally {
    inFlightStoreFetches.delete(user.uid);
  }
}

function formatUser(user, profileMeta = null) {
  return {
    id: user.uid,
    name:
      user.displayName ||
      profileMeta?.name ||
      (user.isAnonymous ? 'Guest Shopkeeper' : user.email?.split('@')[0] || 'Shopkeeper'),
    email: user.email || `guest-${user.uid.slice(0, 6)}@dukaansaathi.local`,
    phone: profileMeta?.phone || user.phoneNumber || '',
    isAnonymous: Boolean(user.isAnonymous),
    createdAt: user.metadata?.creationTime || new Date().toISOString(),
  };
}

function mapFirebaseAuthError(err) {
  const code = err?.code || '';
  if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
    const out = new Error(
      'This sign-in method needs to be enabled in Firebase Console (Authentication → Sign-in method).'
    );
    out.code = code;
    return out;
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
    return new Error('Invalid email or password.');
  }
  return err;
}

// ---------------- AUTH ----------------

export const firebaseAuthApi = {
  async getMe() {
    const { auth, db } = await getFirebaseClients();
    await auth.authStateReady();
    const redirectCred = await getRedirectResult(auth).catch(() => null);
    const user = redirectCred?.user || auth.currentUser;
    if (!user) {
      return {
        authenticated: false,
        user: null,
        store: null,
        oauth: { googleEnabled: true },
      };
    }
    if (redirectCred?.user) {
      await redirectCred.user.getIdToken(true).catch(() => {});
    }
    const [store, profileMeta] = await Promise.all([
      ensureUserStore(db, user),
      getStoredProfileMeta(user.uid),
    ]);
    setActiveLocalUid(user.uid);
    return {
      authenticated: true,
      user: formatUser(user, profileMeta),
      store,
      oauth: { googleEnabled: true },
    };
  },

  async login(email, password) {
    const { auth, db } = await getFirebaseClients();
    const normalized = email.trim().toLowerCase();
    try {
      let cred;
      try {
        cred = await signInWithEmailAndPassword(auth, normalized, password);
      } catch (err) {
        if (
          normalized === 'demo@dukaansaathi.in' &&
          (err?.code === 'auth/user-not-found' || err?.code === 'auth/invalid-credential')
        ) {
          try {
            cred = await createUserWithEmailAndPassword(auth, normalized, password);
          } catch (createErr) {
            if (createErr?.code === 'auth/email-already-in-use') {
              throw new Error('Invalid email or password.');
            }
            throw createErr;
          }
        } else {
          throw err;
        }
      }
      const [store, profileMeta] = await Promise.all([
        ensureUserStore(
          db,
          cred.user,
          normalized === 'demo@dukaansaathi.in' ? 'Demo Kirana Store' : null
        ),
        getStoredProfileMeta(cred.user.uid),
      ]);
      setActiveLocalUid(cred.user.uid);
      return {
        authenticated: true,
        user: formatUser(cred.user, profileMeta),
        store,
        oauth: { googleEnabled: true },
      };
    } catch (err) {
      throw mapFirebaseAuthError(err);
    }
  },

  async loginAsGuest() {
    const { auth, db } = await getFirebaseClients();
    try {
      const cred = await signInAnonymously(auth);
      const store = await ensureUserStore(db, cred.user, 'Guest Kirana Store');
      const profileMeta = await getStoredProfileMeta(cred.user.uid);
      setActiveLocalUid(cred.user.uid);
      return {
        authenticated: true,
        user: formatUser(cred.user, profileMeta),
        store,
        oauth: { googleEnabled: true },
      };
    } catch (err) {
      throw mapFirebaseAuthError(err);
    }
  },

  async loginWithGoogle() {
    const { auth, db, googleProvider } = await getFirebaseClients();
    try {
      let cred;
      try {
        cred = await signInWithPopup(auth, googleProvider);
      } catch (popupErr) {
        if (popupErr?.code === 'auth/popup-blocked') {
          await signInWithRedirect(auth, googleProvider);
          return null;
        }
        throw popupErr;
      }
      await cred.user.getIdToken(true).catch(() => {});
      const [store, profileMeta] = await Promise.all([
        ensureUserStore(db, cred.user),
        getStoredProfileMeta(cred.user.uid),
      ]);
      setActiveLocalUid(cred.user.uid);
      return {
        authenticated: true,
        user: formatUser(cred.user, profileMeta),
        store,
        oauth: { googleEnabled: true },
      };
    } catch (err) {
      throw mapFirebaseAuthError(err);
    }
  },

  async updateProfile({ name, shopName, phone }) {
    const { auth, db, user, store } = await requireSessionContext();
    const cleanName = String(name || '').trim();
    const cleanShop = String(shopName || '').trim();
    const cleanPhone = String(phone || '').trim();

    if (!cleanName) throw new Error('Full name is required');
    if (!cleanShop) throw new Error('Shop / business name is required');

    if (cleanName !== user.displayName) {
      await firebaseUpdateAuthProfile(user, { displayName: cleanName });
    }

    const now = new Date().toISOString();
    if (cleanShop !== store.name) {
      await updateDoc(doc(db, 'stores', store.id), {
        name: cleanShop,
        updated_at: now,
      });
    }

    const updatedStore = { ...store, name: cleanShop };
    cachedStoreByUid.set(user.uid, updatedStore);

    const profileMeta = await saveStoredProfileMeta(user.uid, {
      name: cleanName,
      shopName: cleanShop,
      phone: cleanPhone,
    });

    return {
      user: formatUser(auth.currentUser || user, profileMeta),
      store: updatedStore,
    };
  },

  async listBusinesses() {
    const { db, user, store } = await requireSessionContext();
    const q = query(collection(db, 'stores'), where('owner_uid', '==', user.uid));
    const snap = await getDocs(q);
    const businesses = snap.docs.map((d) => mapStoreDoc(d.data(), d.id));
    if (businesses.length === 0) businesses.push(store);
    return { businesses, activeStoreId: store.id };
  },

  async createBusiness({ name, category, address, phone, currency }) {
    const { db, user } = await requireSessionContext();
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Business name is required');
    if (cleanName.length > 120) throw new Error('Business name cannot exceed 120 characters');
    const cleanCat = category ? String(category).trim().slice(0, 80) : null;
    const cleanAddr = address ? String(address).trim().slice(0, 300) : null;
    const cleanPhone = phone ? String(phone).trim().slice(0, 30) : null;
    const cleanCurrency = currency ? String(currency).trim().slice(0, 16) : 'INR';

    const storeId = newId();
    const now = new Date().toISOString();
    const record = {
      id: storeId,
      owner_uid: user.uid,
      name: cleanName,
      category: cleanCat,
      address: cleanAddr,
      phone: cleanPhone,
      currency: cleanCurrency,
      created_at: now,
      updated_at: now,
    };
    await setDoc(doc(db, 'stores', storeId), record);
    await setDoc(doc(db, 'settings', storeId), {
      id: storeId,
      owner_uid: user.uid,
      store_id: storeId,
      language: 'en',
      voice_enabled: 0,
      created_at: now,
      updated_at: now,
    });
    const resolved = mapStoreDoc(record, storeId);
    cachedStoreByUid.set(user.uid, resolved);
    await saveStoredProfileMeta(user.uid, { activeStoreId: storeId, shopName: cleanName });
    return { store: resolved };
  },

  async switchBusiness(storeId) {
    const { db, user } = await requireSessionContext();
    const q = query(collection(db, 'stores'), where('owner_uid', '==', user.uid));
    const snap = await getDocs(q);
    const match = snap.docs.find((d) => (d.data().id || d.id) === storeId);
    if (!match) throw new Error('Business not found');
    const resolved = mapStoreDoc(match.data(), match.id);
    cachedStoreByUid.set(user.uid, resolved);
    await saveStoredProfileMeta(user.uid, { activeStoreId: resolved.id, shopName: resolved.name });
    return { store: resolved };
  },

  async updateBusiness(storeId, { name, category, address, phone, currency, logoData }) {
    const { db, user, store } = await requireSessionContext();
    const targetId = storeId || store.id;
    const cleanName = String(name ?? store.name ?? '').trim();
    if (!cleanName) throw new Error('Business name is required');
    if (cleanName.length > 120) throw new Error('Business name cannot exceed 120 characters');

    let safeLogoData;
    if (logoData !== undefined) {
      if (!logoData) {
        safeLogoData = null;
      } else {
        const rawLogo = String(logoData).trim();
        if (
          rawLogo.length > 20000 ||
          !/^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(rawLogo)
        ) {
          throw new Error('Invalid business logo format. Upload a PNG, JPG, or WebP image under 20 KB.');
        }
        safeLogoData = rawLogo;
      }
    }

    const now = new Date().toISOString();
    const patch = {
      name: cleanName,
      category: category !== undefined ? (String(category).trim().slice(0, 80) || null) : store.category || null,
      address: address !== undefined ? (String(address).trim().slice(0, 300) || null) : store.address || null,
      phone: phone !== undefined ? (String(phone).trim().slice(0, 30) || null) : store.phone || null,
      currency: currency !== undefined ? (String(currency).trim().slice(0, 16) || 'INR') : store.currency || 'INR',
      ...(logoData !== undefined ? { logo_data: safeLogoData } : {}),
      updated_at: now,
    };
    await updateDoc(doc(db, 'stores', targetId), patch);
    const updatedStore = mapStoreDoc({ ...store, ...patch, id: targetId }, targetId);
    if (store.id === targetId) {
      cachedStoreByUid.set(user.uid, updatedStore);
      await saveStoredProfileMeta(user.uid, { shopName: cleanName });
    }
    return { store: updatedStore };
  },

  async logout() {
    const { auth } = await getFirebaseClients();
    const uid = auth.currentUser?.uid;
    if (uid) cachedStoreByUid.delete(uid);
    resetSessionSyncState();
    await signOut(auth);
    return { ok: true };
  },
};

// ---------------- LOCAL-FIRST CACHE & SYNC ENGINE ----------------

function mergeQueuedOpsIntoBundle(bundle, pendingOps) {
  let customers = [...(bundle.customers || [])];
  let transactions = [...(bundle.transactions || [])];

  for (const op of pendingOps) {
    if (op.docCollection === 'customers') {
      const idx = customers.findIndex((c) => c.id === op.docId);
      if (op.opType === 'set') {
        if (idx >= 0) customers[idx] = { ...customers[idx], ...op.payload };
        else customers.push(op.payload);
      } else if (op.opType === 'update' && idx >= 0) {
        customers[idx] = { ...customers[idx], ...op.payload };
      }
    } else if (op.docCollection === 'transactions') {
      const exists = transactions.some((t) => t.id === op.docId);
      if (op.opType === 'set' && !exists) {
        transactions.push(op.payload);
      }
    }
  }
  return { customers, transactions };
}

async function fetchStoreData(db, uid, storeId, { forceRefresh = false } = {}) {
  const cached = await getCachedStoreBundle(uid, storeId);
  if (!forceRefresh && cached && (isCacheFresh(cached, DEFAULT_CACHE_TTL_MS) || !isOnlineBrowser())) {
    return {
      customers: cached.customers || [],
      transactions: cached.transactions || [],
    };
  }

  const key = `${uid}:${storeId}`;
  if (inFlightStoreFetches.has(key)) {
    return inFlightStoreFetches.get(key);
  }

  const promise = (async () => {
    try {
      const [custSnap, txSnap, pendingOps] = await Promise.all([
        getDocs(query(collection(db, 'customers'), where('owner_uid', '==', uid))),
        getDocs(query(collection(db, 'transactions'), where('owner_uid', '==', uid))),
        getPendingSyncOps(uid),
      ]);
      const remoteCustomers = custSnap.docs
        .map((d) => d.data())
        .filter((c) => c.store_id === storeId);
      const remoteTxs = txSnap.docs
        .map((d) => d.data())
        .filter((t) => t.store_id === storeId);

      const merged = mergeQueuedOpsIntoBundle(
        { customers: remoteCustomers, transactions: remoteTxs },
        pendingOps
      );
      await setCachedStoreBundle(uid, storeId, merged);
      return merged;
    } catch (err) {
      if (cached && isOfflineLikeError(err)) {
        return {
          customers: cached.customers || [],
          transactions: cached.transactions || [],
        };
      }
      throw err;
    } finally {
      inFlightStoreFetches.delete(key);
    }
  })();

  inFlightStoreFetches.set(key, promise);
  return promise;
}

async function applyIncrementalWrite({
  db,
  uid,
  storeId,
  opType,
  docCollection,
  docId,
  payload,
  mutateLocal,
}) {
  const prevBundle = mutateLocal ? await getCachedStoreBundle(uid, storeId) : null;
  const op = await enqueueSyncOp({
    id: `${opType}:${docCollection}:${docId}`,
    uid,
    storeId,
    opType,
    docCollection,
    docId,
    payload,
  });

  if (mutateLocal) {
    await mutateCachedStoreBundle(uid, storeId, mutateLocal);
  }

  if (!isOnlineBrowser()) {
    return { synced: false, queuedOpId: op.id };
  }

  try {
    const targetRef = doc(db, docCollection, docId);
    if (opType === 'set') {
      await setDoc(targetRef, payload);
    } else if (opType === 'update') {
      await updateDoc(targetRef, payload);
    }
    await markSyncOpStatus(op.id, 'synced', '', uid);
    return { synced: true, queuedOpId: op.id };
  } catch (err) {
    if (isOfflineLikeError(err)) {
      return { synced: false, queuedOpId: op.id };
    }
    // Roll back optimistic local cache and remove rejected op on hard server rejection
    if (prevBundle) {
      await setCachedStoreBundle(uid, storeId, prevBundle).catch(() => {});
    }
    await removeSyncOp(op.id, uid).catch(() => {});
    throw err;
  }
}

export async function flushPendingSync() {
  if (!isOnlineBrowser()) return { flushed: 0, remaining: 0 };
  const clients = await getFirebaseClients().catch(() => null);
  if (!clients) return { flushed: 0, remaining: 0 };
  await clients.auth.authStateReady();
  const user = clients.auth.currentUser;
  if (!user) return { flushed: 0, remaining: 0 };

  const ops = await getPendingSyncOps(user.uid);
  if (ops.length === 0) return { flushed: 0, remaining: 0 };

  setSyncInProgress(true, user.uid);
  let flushed = 0;
  try {
    for (const op of ops) {
      try {
        const ref = doc(clients.db, op.docCollection, op.docId);
        if (op.opType === 'set') {
          await setDoc(ref, op.payload);
        } else if (op.opType === 'update') {
          await updateDoc(ref, op.payload);
        }
        await markSyncOpStatus(op.id, 'synced', '', user.uid);
        flushed += 1;
      } catch (err) {
        if (isOfflineLikeError(err)) {
          await markSyncOpStatus(op.id, 'pending', 'Waiting for network', user.uid);
          break;
        }
        await markSyncOpStatus(op.id, 'failed', err?.message || 'Sync error', user.uid);
      }
    }
  } finally {
    setSyncInProgress(false, user.uid);
  }
  const remaining = (await getPendingSyncOps(user.uid)).length;
  return { flushed, remaining };
}

if (
  typeof window !== 'undefined' &&
  typeof window.addEventListener === 'function' &&
  !window.__dsOnlineListenerAttached
) {
  window.__dsOnlineListenerAttached = true;
  window.addEventListener('online', () => {
    flushPendingSync().catch(() => {});
  });
}

function getCustomerBalanceFromTxs(txs, customerId) {
  let totalCreditPaise = 0;
  let totalRepaymentPaise = 0;
  let balancePaise = 0;
  let transactionCount = 0;
  for (const tx of txs) {
    if (tx.customer_id !== customerId) continue;
    transactionCount += 1;
    const amt = Number(tx.amount_paise || 0);
    const isRev = Boolean(tx.reverses_id);
    if (tx.type === 'credit') {
      totalCreditPaise += isRev ? -amt : amt;
      balancePaise += isRev ? -amt : amt;
    } else if (tx.type === 'repayment') {
      totalRepaymentPaise += isRev ? -amt : amt;
      balancePaise += isRev ? amt : -amt;
    }
  }
  return {
    customerId,
    balancePaise,
    totalCreditPaise,
    totalRepaymentPaise,
    transactionCount,
  };
}

export const firebaseLedgerApi = {
  async listCustomers({ search = '', includeArchived = false, page = 1, limit = 100 } = {}) {
    const { db, user, store } = await requireSessionContext();
    const { customers, transactions } = await fetchStoreData(db, user.uid, store.id);

    let filtered = includeArchived ? customers : customers.filter((c) => !c.archived_at);
    if (search && search.trim()) {
      const norm = normalizeCustomerName(search);
      const raw = search.trim().toLowerCase();
      filtered = filtered.filter(
        (c) =>
          (c.normalized_name || '').includes(norm) ||
          (c.phone || '').toLowerCase().includes(raw)
      );
    }

    filtered.sort((a, b) => {
      const aArch = a.archived_at ? 1 : 0;
      const bArch = b.archived_at ? 1 : 0;
      if (aArch !== bArch) return aArch - bArch;
      return (a.normalized_name || '').localeCompare(b.normalized_name || '');
    });

    const total = filtered.length;
    const offset = (page - 1) * limit;
    const paged = filtered.slice(offset, offset + limit);

    const txByCust = new Map();
    for (const tx of transactions) {
      if (!tx.customer_id) continue;
      if (!txByCust.has(tx.customer_id)) txByCust.set(tx.customer_id, []);
      txByCust.get(tx.customer_id).push(tx);
    }

    return {
      customers: paged.map((c) => mapCustomer(c, txByCust.get(c.id) || [])),
      pagination: {
        page,
        limit,
        offset,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  },

  async getCustomer(customerId) {
    const { db, user, store } = await requireSessionContext();
    const { customers, transactions } = await fetchStoreData(db, user.uid, store.id);
    const cust = customers.find((c) => c.id === customerId);
    if (!cust) {
      throw new Error('Customer not found');
    }
    const custTxs = transactions.filter((t) => t.customer_id === customerId);
    return { customer: mapCustomer(cust, custTxs) };
  },

  async createCustomer({ name, phone, address, notes, dueDate }) {
    const { db, user, store } = await requireSessionContext();
    const trimmedName = String(name || '').trim();
    const normalizedName = normalizeCustomerName(trimmedName);
    const cleanedPhone = phone?.trim() || null;
    const cleanedAddress = address?.trim() ? address.trim().slice(0, 300) : null;
    const cleanedNotes = notes?.trim() ? notes.trim().slice(0, 500) : null;
    const cleanedDueDate = dueDate?.trim() ? dueDate.trim().slice(0, 64) : null;
    if (!trimmedName) throw new Error('Customer name is required');
    if (trimmedName.length > 120) throw new Error('Customer name cannot exceed 120 characters');
    if (cleanedPhone && cleanedPhone.length > 30) throw new Error('Phone cannot exceed 30 characters');

    const { customers } = await fetchStoreData(db, user.uid, store.id);
    if (customers.some((c) => !c.archived_at && c.normalized_name === normalizedName)) {
      throw new Error(`An active customer named "${trimmedName}" already exists`);
    }

    const id = newId();
    const now = new Date().toISOString();
    const record = {
      id,
      owner_uid: user.uid,
      store_id: store.id,
      name: trimmedName,
      normalized_name: normalizedName,
      phone: cleanedPhone,
      address: cleanedAddress,
      notes: cleanedNotes,
      due_date: cleanedDueDate,
      archived_at: null,
      created_at: now,
      updated_at: now,
    };
    await applyIncrementalWrite({
      db,
      uid: user.uid,
      storeId: store.id,
      opType: 'set',
      docCollection: 'customers',
      docId: id,
      payload: record,
      mutateLocal: (b) => ({
        ...b,
        customers: [...b.customers, record],
      }),
    });
    return { customer: mapCustomer(record, []) };
  },

  async updateCustomer(customerId, { name, phone, address, notes, dueDate }) {
    const { db, user, store } = await requireSessionContext();
    const { customers, transactions } = await fetchStoreData(db, user.uid, store.id);
    const cur = customers.find((c) => c.id === customerId);
    if (!cur) throw new Error('Customer not found');

    const nextName = name !== undefined ? name.trim() : cur.name;
    if (!nextName) throw new Error('Customer name is required');
    if (nextName.length > 120) throw new Error('Customer name cannot exceed 120 characters');
    const nextNormalized = normalizeCustomerName(nextName);
    const nextPhone = phone !== undefined ? phone?.trim() || null : cur.phone ?? null;
    if (nextPhone && nextPhone.length > 30) throw new Error('Phone cannot exceed 30 characters');
    const nextAddress =
      address !== undefined ? (address?.trim() ? address.trim().slice(0, 300) : null) : cur.address ?? null;
    const nextNotes =
      notes !== undefined ? (notes?.trim() ? notes.trim().slice(0, 500) : null) : cur.notes ?? null;
    const nextDueDate =
      dueDate !== undefined ? (dueDate?.trim() ? dueDate.trim().slice(0, 64) : null) : cur.due_date ?? null;

    if (
      !cur.archived_at &&
      customers.some(
        (c) => c.id !== customerId && !c.archived_at && c.normalized_name === nextNormalized
      )
    ) {
      throw new Error(`Another active customer named "${nextName}" already exists`);
    }

    const now = new Date().toISOString();
    const patch = {
      name: nextName,
      normalized_name: nextNormalized,
      phone: nextPhone,
      address: nextAddress,
      notes: nextNotes,
      due_date: nextDueDate,
      updated_at: now,
    };
    const updated = { ...cur, ...patch };

    await applyIncrementalWrite({
      db,
      uid: user.uid,
      storeId: store.id,
      opType: 'update',
      docCollection: 'customers',
      docId: customerId,
      payload: patch,
      mutateLocal: (b) => ({
        ...b,
        customers: b.customers.map((c) => (c.id === customerId ? updated : c)),
      }),
    });

    return {
      customer: mapCustomer(
        updated,
        transactions.filter((t) => t.customer_id === customerId)
      ),
    };
  },

  async archiveCustomer(customerId) {
    const { db, user, store } = await requireSessionContext();
    const { customers } = await fetchStoreData(db, user.uid, store.id);
    const cur = customers.find((c) => c.id === customerId);
    if (!cur) throw new Error('Customer not found');

    const now = new Date().toISOString();
    const patch = { archived_at: now, updated_at: now };
    await applyIncrementalWrite({
      db,
      uid: user.uid,
      storeId: store.id,
      opType: 'update',
      docCollection: 'customers',
      docId: customerId,
      payload: patch,
      mutateLocal: (b) => ({
        ...b,
        customers: b.customers.map((c) => (c.id === customerId ? { ...c, ...patch } : c)),
      }),
    });
    return this.getCustomer(customerId);
  },

  async restoreCustomer(customerId) {
    const { db, user, store } = await requireSessionContext();
    const { customers } = await fetchStoreData(db, user.uid, store.id);
    const cur = customers.find((c) => c.id === customerId);
    if (!cur) throw new Error('Customer not found');
    if (!cur.archived_at) {
      return this.getCustomer(customerId);
    }
    if (
      customers.some(
        (c) => c.id !== customerId && !c.archived_at && c.normalized_name === cur.normalized_name
      )
    ) {
      throw new Error(`Cannot restore: another active customer named "${cur.name}" already exists`);
    }
    const now = new Date().toISOString();
    const patch = { archived_at: null, updated_at: now };
    await applyIncrementalWrite({
      db,
      uid: user.uid,
      storeId: store.id,
      opType: 'update',
      docCollection: 'customers',
      docId: customerId,
      payload: patch,
      mutateLocal: (b) => ({
        ...b,
        customers: b.customers.map((c) => (c.id === customerId ? { ...c, ...patch } : c)),
      }),
    });
    return this.getCustomer(customerId);
  },

  async getCustomerTransactions(customerId, { page = 1, limit = 50 } = {}) {
    const { db, user, store } = await requireSessionContext();
    const { customers, transactions } = await fetchStoreData(db, user.uid, store.id);
    const cust = customers.find((c) => c.id === customerId);
    if (!cust) throw new Error('Customer not found');

    const reversedIds = new Set(transactions.filter((t) => t.reverses_id).map((t) => t.reverses_id));
    const custTxs = transactions
      .filter((t) => t.customer_id === customerId)
      .sort(compareOccurredAtDesc);

    const total = custTxs.length;
    const offset = (page - 1) * limit;
    const paged = custTxs.slice(offset, offset + limit);

    return {
      transactions: paged.map((t) => mapTransaction(t, cust.name, reversedIds.has(t.id))),
      pagination: {
        page,
        limit,
        offset,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  },

  async getCustomerBalance(customerId) {
    const { db, user, store } = await requireSessionContext();
    const { customers, transactions } = await fetchStoreData(db, user.uid, store.id);
    const cust = customers.find((c) => c.id === customerId);
    if (!cust) throw new Error('Customer not found');
    return getCustomerBalanceFromTxs(transactions, customerId);
  },

  async confirmTransaction({
    type,
    customer_id,
    amount_paise,
    description,
    payment_method,
    paymentMethod,
    occurred_at,
    idempotency_key,
  }) {
    const validTypes = ['sale', 'credit', 'repayment', 'expense', 'purchase'];
    if (!validTypes.includes(type)) {
      throw new Error('Invalid transaction type');
    }
    const numericAmount = Math.trunc(Number(amount_paise));
    if (!Number.isSafeInteger(numericAmount) || numericAmount <= 0 || numericAmount > 100_000_000) {
      throw new Error('Amount must be a positive integer up to 100,000,000 paise');
    }
    if ((type === 'credit' || type === 'repayment') && !customer_id) {
      throw new Error(`Customer is required for ${type} transactions`);
    }
    if (type !== 'credit' && type !== 'repayment' && customer_id) {
      throw new Error(`Customer is not allowed for ${type} transactions`);
    }

    const { db, user, store } = await requireSessionContext();
    const { customers, transactions } = await fetchStoreData(db, user.uid, store.id);

    if (idempotency_key) {
      const existing = transactions.find((t) => t.idempotency_key === idempotency_key);
      if (existing) {
        const cust = customers.find((c) => c.id === existing.customer_id);
        return {
          transaction: mapTransaction(existing, cust?.name || null, false),
          idempotentReplay: true,
          customerBalance: existing.customer_id
            ? getCustomerBalanceFromTxs(transactions, existing.customer_id)
            : null,
        };
      }
    }

    let customerName = null;
    if (customer_id) {
      const cust = customers.find((c) => c.id === customer_id);
      if (!cust) throw new Error('Customer not found');
      if (cust.archived_at) throw new Error('Cannot create transaction for archived customer');
      customerName = cust.name;
    }

    const effectiveMethod = payment_method ?? paymentMethod ?? null;
    const rawDesc = formatDescriptionWithPaymentMethod(
      description,
      type === 'sale' ? effectiveMethod || 'cash' : effectiveMethod
    );
    const effectiveDescription = rawDesc ? rawDesc.slice(0, 500) : null;

    const id = newId();
    const now = new Date().toISOString();
    const record = {
      id,
      owner_uid: user.uid,
      store_id: store.id,
      customer_id: customer_id || null,
      customer_name: customerName,
      type,
      amount_paise: numericAmount,
      description: effectiveDescription,
      occurred_at: occurred_at ? new Date(occurred_at).toISOString() : now,
      created_at: now,
      reverses_id: null,
      idempotency_key: idempotency_key || null,
    };

    await applyIncrementalWrite({
      db,
      uid: user.uid,
      storeId: store.id,
      opType: 'set',
      docCollection: 'transactions',
      docId: id,
      payload: record,
      mutateLocal: (b) => ({
        ...b,
        transactions: [...b.transactions, record],
      }),
    });
    const nextTxs = [...transactions, record];

    return {
      transaction: mapTransaction(record, customerName, false),
      idempotentReplay: false,
      customerBalance: customer_id ? getCustomerBalanceFromTxs(nextTxs, customer_id) : null,
    };
  },

  async reverseTransaction(transactionId, { description, occurred_at, idempotency_key }) {
    const { db, user, store } = await requireSessionContext();
    const { customers, transactions } = await fetchStoreData(db, user.uid, store.id);

    if (idempotency_key) {
      const existing = transactions.find((t) => t.idempotency_key === idempotency_key);
      if (existing) {
        return {
          transaction: mapTransaction(existing, existing.customer_name || null, false),
          idempotentReplay: true,
        };
      }
    }

    const orig = transactions.find((t) => t.id === transactionId);
    if (!orig) throw new Error('Original transaction not found');
    if (orig.reverses_id) throw new Error('Cannot reverse a reversal transaction');
    if (transactions.some((t) => t.reverses_id === transactionId)) {
      throw new Error('Transaction has already been reversed');
    }

    const id = newId();
    const now = new Date().toISOString();
    const cust = orig.customer_id ? customers.find((c) => c.id === orig.customer_id) : null;
    const record = {
      id,
      owner_uid: user.uid,
      store_id: store.id,
      customer_id: orig.customer_id ?? null,
      customer_name: cust?.name || orig.customer_name || null,
      type: orig.type,
      amount_paise: Number(orig.amount_paise),
      description: description?.trim() || `Reversal of ${orig.id}`,
      occurred_at: occurred_at ? new Date(occurred_at).toISOString() : now,
      created_at: now,
      reverses_id: orig.id,
      idempotency_key: idempotency_key || null,
    };

    await applyIncrementalWrite({
      db,
      uid: user.uid,
      storeId: store.id,
      opType: 'set',
      docCollection: 'transactions',
      docId: id,
      payload: record,
      mutateLocal: (b) => ({
        ...b,
        transactions: [...b.transactions, record],
      }),
    });
    return {
      transaction: mapTransaction(record, record.customer_name, false),
      idempotentReplay: false,
    };
  },

  async editTransaction(transactionId, {
    type,
    customer_id,
    amount_paise,
    description,
    payment_method,
    paymentMethod,
    occurred_at,
    idempotency_key,
  }) {
    const validTypes = ['sale', 'credit', 'repayment', 'expense', 'purchase'];
    const { db, user, store } = await requireSessionContext();
    const { customers, transactions } = await fetchStoreData(db, user.uid, store.id);
    const orig = transactions.find((t) => t.id === transactionId && t.store_id === store.id);
    if (!orig) throw new Error('Transaction not found');
    if (orig.reverses_id) throw new Error('Cannot edit a reversal transaction');
    if (transactions.some((t) => t.reverses_id === transactionId)) {
      throw new Error('Transaction has already been reversed or edited');
    }

    const nextType = type || orig.type;
    if (!validTypes.includes(nextType)) {
      throw new Error('Invalid transaction type');
    }
    const nextAmountPaise = Math.trunc(Number(amount_paise ?? orig.amount_paise));
    if (
      !Number.isSafeInteger(nextAmountPaise) ||
      nextAmountPaise <= 0 ||
      nextAmountPaise > 100_000_000
    ) {
      throw new Error('Amount must be a positive integer up to 100,000,000 paise');
    }

    const needsCustomer = nextType === 'credit' || nextType === 'repayment';
    const nextCustomerId = needsCustomer ? (customer_id ?? orig.customer_id) : null;
    if (needsCustomer && !nextCustomerId) {
      throw new Error(`Customer is required for ${nextType} transactions`);
    }
    if (nextCustomerId) {
      const cust = customers.find((c) => c.id === nextCustomerId);
      if (!cust) throw new Error('Customer not found');
      if (cust.archived_at) throw new Error('Cannot create transaction for archived customer');
    }

    const rawDesc = String(description ?? orig.description ?? '').trim();
    const editedDesc = (/^\[Edited\]/i.test(rawDesc)
      ? rawDesc
      : `[Edited] ${rawDesc || 'Corrected Entry'}`
    ).slice(0, 480);
    const baseKey = idempotency_key || newId();

    await this.reverseTransaction(transactionId, {
      description: `[Edited] Reversed original entry (${orig.id})`,
      occurred_at: orig.occurred_at,
      idempotency_key: `${baseKey}:rev`,
    });

    return this.confirmTransaction({
      type: nextType,
      customer_id: nextCustomerId,
      amount_paise: nextAmountPaise,
      description: editedDesc,
      payment_method: payment_method ?? paymentMethod ?? extractPaymentMethod(nextType, rawDesc),
      occurred_at: occurred_at || orig.occurred_at,
      idempotency_key: `${baseKey}:new`,
    });
  },

  async getAllStoreTransactions({ forceRefresh = false } = {}) {
    const { db, user, store } = await requireSessionContext();
    const { customers, transactions } = await fetchStoreData(db, user.uid, store.id, { forceRefresh });
    const custMap = new Map(customers.map((c) => [c.id, c.name]));
    const reversedIds = new Set(transactions.filter((t) => t.reverses_id).map((t) => t.reverses_id));
    return {
      transactions: [...transactions]
        .sort(compareOccurredAtDesc)
        .map((t) =>
          mapTransaction(t, t.customer_id ? custMap.get(t.customer_id) || null : null, reversedIds.has(t.id))
        ),
    };
  },

  async refreshStoreData() {
    const { db, user, store } = await requireSessionContext();
    await flushPendingSync();
    await fetchStoreData(db, user.uid, store.id, { forceRefresh: true });
    return { ok: true };
  },

  async exportTransactionsCsv() {
    const { db, user, store } = await requireSessionContext();
    const { customers, transactions } = await fetchStoreData(db, user.uid, store.id);
    const custMap = new Map(customers.map((c) => [c.id, c.name]));

    const sorted = [...transactions].sort((a, b) =>
      (b.occurred_at || '').localeCompare(a.occurred_at || '')
    );

    const header = 'id,occurred_at,created_at,type,customer_name,amount_paise,amount_inr,description,reverses_id';
    const lines = sorted.map((r) => {
      const paise = Number(r.amount_paise || 0);
      const inr = `${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, '0')}`;
      return [
        escapeCsvCell(r.id),
        escapeCsvCell(r.occurred_at),
        escapeCsvCell(r.created_at),
        escapeCsvCell(r.type),
        escapeCsvCell((r.customer_id && custMap.get(r.customer_id)) || r.customer_name || ''),
        escapeCsvCell(paise),
        escapeCsvCell(inr),
        escapeCsvCell(r.description || ''),
        escapeCsvCell(r.reverses_id || ''),
      ].join(',');
    });

    downloadBlob('dukaan-saathi-transactions.csv', [header, ...lines].join('\r\n'), 'text/csv;charset=utf-8');
  },

  // ---------------- DASHBOARD ----------------

  async getDailySummary(istDate, { forceRefresh = false } = {}) {
    const { db, user, store } = await requireSessionContext();
    const { customers, transactions } = await fetchStoreData(db, user.uid, store.id, { forceRefresh });

    const dateStr = istDate || getTodayIstDate();

    const startUtc = new Date(`${dateStr}T00:00:00+05:30`).toISOString();
    const endUtc = new Date(new Date(`${dateStr}T00:00:00+05:30`).getTime() + 86400000).toISOString();

    const txById = new Map(transactions.map((t) => [t.id, t]));
    const balByCust = new Map();

    let salesPaise = 0;
    let upiSalesPaise = 0;
    let creditPaise = 0;
    let repaymentsPaise = 0;
    let expensesPaise = 0;
    let purchasesPaise = 0;
    let transactionCount = 0;

    for (const tx of transactions) {
      if (tx.customer_id) {
        balByCust.set(tx.customer_id, (balByCust.get(tx.customer_id) || 0) + computeBalanceDelta(tx));
      }
      if (tx.occurred_at < startUtc || tx.occurred_at >= endUtc) continue;
      const amt = Number(tx.amount_paise || 0);
      const signed = tx.reverses_id ? -amt : amt;
      if (tx.type === 'sale') {
        salesPaise += signed;
        const orig = tx.reverses_id ? txById.get(tx.reverses_id) : null;
        if ((orig?.description || tx.description || '').toLowerCase().includes('[upi]')) {
          upiSalesPaise += signed;
        }
      } else if (tx.type === 'credit') creditPaise += signed;
      else if (tx.type === 'repayment') repaymentsPaise += signed;
      else if (tx.type === 'expense') expensesPaise += signed;
      else if (tx.type === 'purchase') purchasesPaise += signed;

      if (!tx.reverses_id) transactionCount += 1;
    }

    let totalOutstandingUdhaarPaise = 0;
    for (const c of customers) {
      if (c.archived_at) continue;
      const bal = balByCust.get(c.id) || 0;
      if (bal > 0) totalOutstandingUdhaarPaise += bal;
    }

    return {
      date: dateStr,
      timezone: 'Asia/Kolkata',
      sales_paise: salesPaise,
      cash_sales_paise: salesPaise - upiSalesPaise,
      upi_sales_paise: upiSalesPaise,
      credit_paise: creditPaise,
      repayments_paise: repaymentsPaise,
      expenses_paise: expensesPaise,
      purchases_paise: purchasesPaise,
      total_outstanding_udhaar_paise: totalOutstandingUdhaarPaise,
      transaction_count: transactionCount,
    };
  },

  async getRecentTransactions({ page = 1, limit = 20, forceRefresh = false } = {}) {
    const { db, user, store } = await requireSessionContext();
    const { customers, transactions } = await fetchStoreData(db, user.uid, store.id, { forceRefresh });
    const custMap = new Map(customers.map((c) => [c.id, c.name]));
    const reversedIds = new Set(transactions.filter((t) => t.reverses_id).map((t) => t.reverses_id));

    const sorted = [...transactions].sort(compareOccurredAtDesc);
    const total = sorted.length;
    const offset = (page - 1) * limit;
    const paged = sorted.slice(offset, offset + limit);

    return {
      transactions: paged.map((t) =>
        mapTransaction(t, t.customer_id ? custMap.get(t.customer_id) || null : null, reversedIds.has(t.id))
      ),
      pagination: {
        page,
        limit,
        offset,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  },

  async queryCustomerBalance(customerId) {
    const { db, user, store } = await requireSessionContext();
    const { customers, transactions } = await fetchStoreData(db, user.uid, store.id);
    const cust = customers.find((c) => c.id === customerId);
    if (!cust) throw new Error('Customer not found');
    const bal = getCustomerBalanceFromTxs(transactions, customerId);
    return {
      customer_id: cust.id,
      customer_name: cust.name,
      archived_at: cust.archived_at ?? null,
      balance_paise: bal.balancePaise,
      total_credit_paise: bal.totalCreditPaise,
      total_repayment_paise: bal.totalRepaymentPaise,
      transaction_count: bal.transactionCount,
    };
  },

  // ---------------- SETTINGS & SPEECH ----------------

  async getSpeechStatus() {
    const { db, store } = await requireSessionContext();
    const snap = await getDoc(doc(db, 'settings', store.id));
    const data = snap.exists() ? snap.data() : { language: 'en', voice_enabled: 0 };
    return {
      configured: typeof window !== 'undefined' && 'speechSynthesis' in window,
      voiceEnabled: data.voice_enabled === 1,
      language: data.language || 'en',
      largeAmountThresholdPaise: 1_000_000,
    };
  },

  async updateSpeechSettings({ voiceEnabled, language }) {
    const { db, user, store } = await requireSessionContext();
    const ref = doc(db, 'settings', store.id);
    const snap = await getDoc(ref);
    const cur = snap.exists() ? snap.data() : { language: 'en', voice_enabled: 0 };
    const nextLang = language ?? cur.language ?? 'en';
    const nextVoice = voiceEnabled !== undefined ? (voiceEnabled ? 1 : 0) : cur.voice_enabled ?? 0;
    const now = new Date().toISOString();

    if (snap.exists()) {
      await updateDoc(ref, {
        language: nextLang,
        voice_enabled: nextVoice,
        updated_at: now,
      });
    } else {
      await setDoc(ref, {
        id: store.id,
        owner_uid: user.uid,
        store_id: store.id,
        language: nextLang,
        voice_enabled: nextVoice,
        created_at: now,
        updated_at: now,
      });
    }

    return {
      settings: {
        id: store.id,
        storeId: store.id,
        language: nextLang,
        voiceEnabled: nextVoice === 1,
      },
    };
  },
};
