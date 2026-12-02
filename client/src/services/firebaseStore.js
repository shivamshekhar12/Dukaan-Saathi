import {
  createUserWithEmailAndPassword,
  signInAnonymously,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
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
} from 'firebase/firestore';
import { getFirebaseClients } from './firebaseClient.js';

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
  for (const tx of txs) {
    balancePaise += computeBalanceDelta(tx);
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
    archivedAt: docData.archived_at ?? null,
    createdAt: docData.created_at,
    updatedAt: docData.updated_at,
    balancePaise,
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
  return { ...clients, user, store };
}

async function ensureUserStore(db, user, preferredStoreName = null) {
  const q = query(collection(db, 'stores'), where('owner_uid', '==', user.uid));
  const snap = await getDocs(q);
  if (!snap.empty) {
    const data = snap.docs[0].data();
    return {
      id: data.id || snap.docs[0].id,
      name: data.name,
      role: 'owner',
      createdAt: data.created_at,
    };
  }

  const storeId = newId();
  const now = new Date().toISOString();
  const storeName =
    preferredStoreName ||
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

  return {
    id: storeId,
    name: storeName,
    role: 'owner',
    createdAt: now,
  };
}

function formatUser(user) {
  return {
    id: user.uid,
    name: user.displayName || (user.isAnonymous ? 'Guest Shopkeeper' : user.email?.split('@')[0] || 'Shopkeeper'),
    email: user.email || `guest-${user.uid.slice(0, 6)}@dukaansaathi.local`,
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
    const user = auth.currentUser;
    if (!user) {
      return {
        authenticated: false,
        user: null,
        store: null,
        oauth: { googleEnabled: true },
      };
    }
    const store = await ensureUserStore(db, user);
    return {
      authenticated: true,
      user: formatUser(user),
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
          cred = await createUserWithEmailAndPassword(auth, normalized, password);
        } else {
          throw err;
        }
      }
      const store = await ensureUserStore(
        db,
        cred.user,
        normalized === 'demo@dukaansaathi.in' ? 'Demo Kirana Store' : null
      );
      return {
        authenticated: true,
        user: formatUser(cred.user),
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
      return {
        authenticated: true,
        user: formatUser(cred.user),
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
      const cred = await signInWithPopup(auth, googleProvider);
      const store = await ensureUserStore(db, cred.user);
      return {
        authenticated: true,
        user: formatUser(cred.user),
        store,
        oauth: { googleEnabled: true },
      };
    } catch (err) {
      throw mapFirebaseAuthError(err);
    }
  },

  async logout() {
    const { auth } = await getFirebaseClients();
    await signOut(auth);
    return { ok: true };
  },
};

// ---------------- CUSTOMERS & LEDGER ----------------

async function fetchStoreData(db, uid, storeId) {
  const [custSnap, txSnap] = await Promise.all([
    getDocs(query(collection(db, 'customers'), where('owner_uid', '==', uid))),
    getDocs(query(collection(db, 'transactions'), where('owner_uid', '==', uid))),
  ]);
  const customers = custSnap.docs.map((d) => d.data()).filter((c) => c.store_id === storeId);
  const transactions = txSnap.docs.map((d) => d.data()).filter((t) => t.store_id === storeId);
  return { customers, transactions };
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
    const snap = await getDoc(doc(db, 'customers', customerId));
    if (!snap.exists() || snap.data().owner_uid !== user.uid || snap.data().store_id !== store.id) {
      throw new Error('Customer not found');
    }
    const { transactions } = await fetchStoreData(db, user.uid, store.id);
    const custTxs = transactions.filter((t) => t.customer_id === customerId);
    return { customer: mapCustomer(snap.data(), custTxs) };
  },

  async createCustomer({ name, phone }) {
    const { db, user, store } = await requireSessionContext();
    const trimmedName = String(name || '').trim();
    const normalizedName = normalizeCustomerName(trimmedName);
    if (!trimmedName) throw new Error('Customer name is required');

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
      phone: phone?.trim() || null,
      archived_at: null,
      created_at: now,
      updated_at: now,
    };
    await setDoc(doc(db, 'customers', id), record);
    return { customer: mapCustomer(record, []) };
  },

  async updateCustomer(customerId, { name, phone }) {
    const { db, user, store } = await requireSessionContext();
    const ref = doc(db, 'customers', customerId);
    const snap = await getDoc(ref);
    if (!snap.exists() || snap.data().owner_uid !== user.uid || snap.data().store_id !== store.id) {
      throw new Error('Customer not found');
    }
    const cur = snap.data();
    const nextName = name !== undefined ? name.trim() : cur.name;
    const nextNormalized = normalizeCustomerName(nextName);
    const nextPhone = phone !== undefined ? phone?.trim() || null : cur.phone ?? null;

    const { customers, transactions } = await fetchStoreData(db, user.uid, store.id);
    if (
      !cur.archived_at &&
      customers.some(
        (c) => c.id !== customerId && !c.archived_at && c.normalized_name === nextNormalized
      )
    ) {
      throw new Error(`Another active customer named "${nextName}" already exists`);
    }

    const now = new Date().toISOString();
    await updateDoc(ref, {
      name: nextName,
      normalized_name: nextNormalized,
      phone: nextPhone,
      updated_at: now,
    });
    const updated = { ...cur, name: nextName, normalized_name: nextNormalized, phone: nextPhone, updated_at: now };
    return {
      customer: mapCustomer(
        updated,
        transactions.filter((t) => t.customer_id === customerId)
      ),
    };
  },

  async archiveCustomer(customerId) {
    const { db, user, store } = await requireSessionContext();
    const ref = doc(db, 'customers', customerId);
    const snap = await getDoc(ref);
    if (!snap.exists() || snap.data().owner_uid !== user.uid || snap.data().store_id !== store.id) {
      throw new Error('Customer not found');
    }
    const now = new Date().toISOString();
    await updateDoc(ref, { archived_at: now, updated_at: now });
    return this.getCustomer(customerId);
  },

  async restoreCustomer(customerId) {
    const { db, user, store } = await requireSessionContext();
    const ref = doc(db, 'customers', customerId);
    const snap = await getDoc(ref);
    if (!snap.exists() || snap.data().owner_uid !== user.uid || snap.data().store_id !== store.id) {
      throw new Error('Customer not found');
    }
    const cur = snap.data();
    if (!cur.archived_at) {
      return this.getCustomer(customerId);
    }
    const { customers } = await fetchStoreData(db, user.uid, store.id);
    if (
      customers.some(
        (c) => c.id !== customerId && !c.archived_at && c.normalized_name === cur.normalized_name
      )
    ) {
      throw new Error(`Cannot restore: another active customer named "${cur.name}" already exists`);
    }
    const now = new Date().toISOString();
    await updateDoc(ref, { archived_at: null, updated_at: now });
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
      .sort((a, b) => (b.occurred_at || '').localeCompare(a.occurred_at || ''));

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
    const effectiveDescription = formatDescriptionWithPaymentMethod(
      description,
      type === 'sale' ? effectiveMethod || 'cash' : effectiveMethod
    );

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

    await setDoc(doc(db, 'transactions', id), record);
    const nextTxs = [...transactions, record];

    return {
      transaction: mapTransaction(record, customerName, false),
      idempotentReplay: false,
      customerBalance: customer_id ? getCustomerBalanceFromTxs(nextTxs, customer_id) : null,
    };
  },

  async reverseTransaction(transactionId, { description, idempotency_key }) {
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
      occurred_at: now,
      created_at: now,
      reverses_id: orig.id,
      idempotency_key: idempotency_key || null,
    };

    await setDoc(doc(db, 'transactions', id), record);
    return {
      transaction: mapTransaction(record, record.customer_name, false),
      idempotentReplay: false,
    };
  },

  async exportTransactionsCsv() {
    const { db, user, store } = await requireSessionContext();
    const { customers, transactions } = await fetchStoreData(db, user.uid, store.id);
    const custMap = new Map(customers.map((c) => [c.id, c.name]));

    const sorted = [...transactions].sort((a, b) =>
      (b.occurred_at || '').localeCompare(a.occurred_at || '')
    );

    const escapeCell = (val) => {
      if (val === null || val === undefined) return '';
      let str = String(val);
      if (/^[\s]*[=+\-@\t\r]/.test(str)) str = `'${str}`;
      if (/[",\r\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
      return str;
    };

    const header = 'id,occurred_at,created_at,type,customer_name,amount_paise,amount_inr,description,reverses_id';
    const lines = sorted.map((r) => {
      const paise = Number(r.amount_paise || 0);
      const inr = `${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, '0')}`;
      return [
        escapeCell(r.id),
        escapeCell(r.occurred_at),
        escapeCell(r.created_at),
        escapeCell(r.type),
        escapeCell((r.customer_id && custMap.get(r.customer_id)) || r.customer_name || ''),
        escapeCell(paise),
        escapeCell(inr),
        escapeCell(r.description || ''),
        escapeCell(r.reverses_id || ''),
      ].join(',');
    });

    const csv = [header, ...lines].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'dukaan-saathi-transactions.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  // ---------------- DASHBOARD ----------------

  async getDailySummary(istDate) {
    const { db, user, store } = await requireSessionContext();
    const { customers, transactions } = await fetchStoreData(db, user.uid, store.id);

    const dateStr =
      istDate ||
      new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());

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

  async getRecentTransactions({ page = 1, limit = 20 } = {}) {
    const { db, user, store } = await requireSessionContext();
    const { customers, transactions } = await fetchStoreData(db, user.uid, store.id);
    const custMap = new Map(customers.map((c) => [c.id, c.name]));
    const reversedIds = new Set(transactions.filter((t) => t.reverses_id).map((t) => t.reverses_id));

    const sorted = [...transactions].sort((a, b) =>
      (b.occurred_at || '').localeCompare(a.occurred_at || '')
    );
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
