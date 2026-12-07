import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { AppError } from '../middleware/errorHandler.js';
import { getIstDateString, getIstDayUtcBounds } from '../summaries/time.js';
import { escapeCsvCell } from '../export/csvExport.js';

const DUMMY_PASSWORD_HASH = bcrypt.hashSync('dukaan-saathi-dummy-timing-guard', 10);

function normalizeCustomerName(name) {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function formatDescriptionWithPaymentMethod(description, paymentMethod) {
  const clean = description?.trim() || '';
  if (!paymentMethod) return clean || null;
  const tag = paymentMethod === 'upi' ? '[UPI]' : '[Cash]';
  if (/^\[(upi|cash)\]/i.test(clean)) {
    return clean;
  }
  return clean ? `${tag} ${clean}` : tag;
}

function extractPaymentMethod(type, description) {
  const desc = description || '';
  if (/\[upi\]/i.test(desc)) return 'upi';
  if (/\[cash\]/i.test(desc)) return 'cash';
  if (type === 'sale') return 'cash';
  return null;
}

function computeBalanceDelta(tx) {
  const amt = Number(tx.amount_paise || 0);
  const isRev = tx.reverses_id !== null && tx.reverses_id !== undefined;
  if (tx.type === 'credit') return isRev ? -amt : amt;
  if (tx.type === 'repayment') return isRev ? amt : -amt;
  return 0;
}

function mapCustomerDoc(doc, txs = []) {
  let balancePaise = 0;
  let lastTransactionAt = null;
  for (const tx of txs) {
    balancePaise += computeBalanceDelta(tx);
    if (tx.occurred_at && (!lastTransactionAt || tx.occurred_at > lastTransactionAt)) {
      lastTransactionAt = tx.occurred_at;
    }
  }
  return {
    id: doc.id,
    storeId: doc.store_id,
    name: doc.name,
    normalizedName: doc.normalized_name,
    phone: doc.phone ?? null,
    archivedAt: doc.archived_at ?? null,
    createdAt: doc.created_at,
    updatedAt: doc.updated_at,
    balancePaise,
    lastTransactionAt,
  };
}

function mapTransactionDoc(doc, customerName = null, isReversed = false) {
  return {
    id: doc.id,
    storeId: doc.store_id,
    customerId: doc.customer_id ?? null,
    customerName: customerName || null,
    type: doc.type,
    amountPaise: Number(doc.amount_paise),
    description: doc.description || null,
    paymentMethod: extractPaymentMethod(doc.type, doc.description),
    occurredAt: doc.occurred_at,
    createdAt: doc.created_at,
    reversesId: doc.reverses_id || null,
    isReversal: Boolean(doc.reverses_id),
    isReversed: Boolean(isReversed),
    idempotencyKey: doc.idempotency_key || null,
  };
}

async function provisionStoreUser(fs, { name, email, passwordHash = null, googleSubject = null, storeName }) {
  const now = new Date().toISOString();
  const userId = crypto.randomUUID();
  const storeId = crypto.randomUUID();
  const memberId = crypto.randomUUID();

  const batch = fs.batch();
  batch.set(fs.collection('users').doc(userId), {
    id: userId,
    name,
    email,
    password_hash: passwordHash,
    google_subject: googleSubject,
    created_at: now,
  });
  batch.set(fs.collection('stores').doc(storeId), {
    id: storeId,
    name: storeName,
    created_at: now,
  });
  batch.set(fs.collection('store_members').doc(memberId), {
    id: memberId,
    store_id: storeId,
    user_id: userId,
    role: 'owner',
  });
  batch.set(fs.collection('settings').doc(storeId), {
    id: storeId,
    store_id: storeId,
    language: 'en',
    voice_enabled: 0,
  });
  await batch.commit();

  return {
    user: { id: userId, name, email, created_at: now },
    storeId,
  };
}

// ---------------- AUTH & DEMO ----------------

export async function createSession(fs, userId, ttlHours = 168) {
  const sessionId = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000).toISOString();
  await fs.collection('sessions').doc(sessionId).set({
    id: sessionId,
    user_id: userId,
    expires_at: expiresAt,
  });
  return { sessionId, expiresAt };
}

export async function getSessionWithUser(fs, sessionId) {
  if (!sessionId || typeof sessionId !== 'string') return null;

  const sessionSnap = await fs.collection('sessions').doc(sessionId).get();
  if (!sessionSnap.exists) return null;
  const session = sessionSnap.data();

  if (session.expires_at <= new Date().toISOString()) {
    await fs.collection('sessions').doc(sessionId).delete();
    return null;
  }

  const userSnap = await fs.collection('users').doc(session.user_id).get();
  if (!userSnap.exists) return null;
  const user = userSnap.data();

  return {
    sessionId: session.id,
    expiresAt: session.expires_at,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone || null,
      createdAt: user.created_at,
    },
  };
}

export async function getUserStoreMembership(fs, userId) {
  const memberSnap = await fs
    .collection('store_members')
    .where('user_id', '==', userId)
    .get();
  if (memberSnap.empty) return null;

  const stores = [];
  for (const mDoc of memberSnap.docs) {
    const m = mDoc.data();
    const sSnap = await fs.collection('stores').doc(m.store_id).get();
    if (sSnap.exists) {
      const st = sSnap.data();
      stores.push({
        id: st.id,
        name: st.name,
        role: m.role,
        createdAt: st.created_at,
      });
    }
  }
  stores.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  return stores[0] || null;
}

export async function loginWithPassword(fs, config, email, password) {
  const normalizedEmail = email.trim().toLowerCase();
  const snap = await fs
    .collection('users')
    .where('email', '==', normalizedEmail)
    .limit(1)
    .get();

  const user = snap.empty ? null : snap.docs[0].data();
  const passwordMatches =
    typeof password === 'string' &&
    bcrypt.compareSync(password, user?.password_hash || DUMMY_PASSWORD_HASH);
  if (!user || !user.password_hash || !passwordMatches) {
    throw new AppError(401, 'invalid_credentials', 'Invalid email or password');
  }

  const store = await getUserStoreMembership(fs, user.id);
  if (!store) {
    throw new AppError(403, 'no_store_membership', 'User does not belong to an active store');
  }

  const session = await createSession(fs, user.id, config.sessionTtlHours);
  return {
    sessionId: session.sessionId,
    expiresAt: session.expiresAt,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone || null,
      createdAt: user.created_at,
    },
    store,
  };
}

export async function logoutSession(fs, sessionId) {
  if (!sessionId) return;
  await fs.collection('sessions').doc(sessionId).delete();
}

export async function loginAsGuest(fs, config) {
  const suffix = crypto.randomBytes(4).toString('hex');
  const { user } = await provisionStoreUser(fs, {
    name: 'Guest Shopkeeper',
    email: `guest-${suffix}@guest.dukaansaathi.local`,
    storeName: 'Guest Kirana Store',
  });

  const store = await getUserStoreMembership(fs, user.id);
  const session = await createSession(fs, user.id, config.sessionTtlHours);
  return {
    sessionId: session.sessionId,
    expiresAt: session.expiresAt,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      createdAt: user.created_at,
    },
    store,
  };
}

export async function authenticateGoogleUser(fs, config, code, exchangeGoogleCode) {
  const profile = await exchangeGoogleCode(config, code);
  if (!profile?.sub || !profile?.email) {
    throw new AppError(400, 'oauth_invalid_profile', 'Google profile missing required fields');
  }
  if (
    profile.email_verified === false ||
    profile.emailVerified === false ||
    (profile.email_verified !== undefined && profile.email_verified !== true) ||
    (profile.emailVerified !== undefined && profile.emailVerified !== true)
  ) {
    throw new AppError(403, 'oauth_email_unverified', 'Google account email must be verified');
  }

  const email = profile.email.trim().toLowerCase();
  const displayName = (profile.name || email.split('@')[0]).trim();

  let userSnap = await fs
    .collection('users')
    .where('google_subject', '==', profile.sub)
    .limit(1)
    .get();
  if (userSnap.empty) {
    userSnap = await fs.collection('users').where('email', '==', email).limit(1).get();
  }

  let user;
  if (userSnap.empty) {
    const provisioned = await provisionStoreUser(fs, {
      name: displayName,
      email,
      googleSubject: profile.sub,
      storeName: `${displayName}'s Kirana Store`,
    });
    user = provisioned.user;
  } else {
    const doc = userSnap.docs[0];
    user = doc.data();
    if (user.google_subject && user.google_subject !== profile.sub) {
      throw new AppError(
        403,
        'oauth_subject_mismatch',
        'This email is already linked to a different Google account'
      );
    }
    if (!user.google_subject) {
      await doc.ref.update({ google_subject: profile.sub });
    }
  }

  const store = await getUserStoreMembership(fs, user.id);
  if (!store) {
    throw new AppError(403, 'no_store_membership', 'User does not belong to an active store');
  }

  const session = await createSession(fs, user.id, config.sessionTtlHours);
  return {
    sessionId: session.sessionId,
    expiresAt: session.expiresAt,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone || null,
      createdAt: user.created_at,
    },
    store,
  };
}

export async function updateUserProfile(fs, userId, storeId, { name, shopName, phone }) {
  if (phone !== undefined && phone !== null) {
    const collisionSnap = await fs.collection('users').where('phone', '==', phone).limit(2).get();
    if (collisionSnap.docs.some((d) => d.id !== userId)) {
      throw new AppError(
        409,
        'phone_already_in_use',
        'This phone number is already linked to another account.'
      );
    }
  }
  const userPatch = {};
  if (name !== undefined) userPatch.name = name;
  if (phone !== undefined) userPatch.phone = phone;
  if (Object.keys(userPatch).length > 0) {
    await fs.collection('users').doc(userId).update(userPatch);
  }
  if (shopName !== undefined) {
    await fs.collection('stores').doc(storeId).update({ name: shopName });
  }
}

export async function ensureDemoAccount(fs, config) {
  const email = config.demoEmail;
  const userSnap = await fs.collection('users').where('email', '==', email).limit(1).get();

  if (!userSnap.empty) {
    const existingUser = userSnap.docs[0].data();
    const memberSnap = await fs
      .collection('store_members')
      .where('user_id', '==', existingUser.id)
      .limit(1)
      .get();
    if (!memberSnap.empty) {
      return { userId: existingUser.id, storeId: memberSnap.docs[0].data().store_id };
    }
  }

  const passwordHash = bcrypt.hashSync(config.demoPassword, config.bcryptRounds);
  const { user, storeId } = await provisionStoreUser(fs, {
    name: config.demoUserName,
    email,
    passwordHash,
    storeName: config.demoStoreName,
  });
  return { userId: user.id, storeId };
}

// ---------------- CUSTOMERS ----------------

export async function createCustomer(fs, storeId, { name, phone = null }) {
  const trimmedName = name.trim();
  const normalizedName = normalizeCustomerName(trimmedName);
  const cleanedPhone = phone?.trim() || null;

  const existing = await fs
    .collection('customers')
    .where('store_id', '==', storeId)
    .where('normalized_name', '==', normalizedName)
    .where('archived_at', '==', null)
    .limit(1)
    .get();

  if (!existing.empty) {
    throw new AppError(
      409,
      'duplicate_customer',
      `An active customer named "${trimmedName}" already exists`
    );
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const doc = {
    id,
    store_id: storeId,
    name: trimmedName,
    normalized_name: normalizedName,
    phone: cleanedPhone,
    archived_at: null,
    created_at: now,
    updated_at: now,
  };
  await fs.collection('customers').doc(id).set(doc);
  return mapCustomerDoc(doc, []);
}

export async function listCustomers(
  fs,
  storeId,
  { search = '', includeArchived = false, page = undefined, limit = 50, offset = 0 } = {}
) {
  const effectiveOffset = page !== undefined ? (page - 1) * limit : offset;
  const effectivePage = page !== undefined ? page : Math.floor(offset / limit) + 1;

  const custSnap = await fs.collection('customers').where('store_id', '==', storeId).get();
  let items = custSnap.docs.map((d) => d.data());

  if (!includeArchived) {
    items = items.filter((c) => !c.archived_at);
  }

  if (search && search.trim()) {
    const norm = normalizeCustomerName(search);
    const raw = search.trim().toLowerCase();
    items = items.filter(
      (c) =>
        (c.normalized_name || '').includes(norm) ||
        (c.phone || '').toLowerCase().includes(raw)
    );
  }

  items.sort((a, b) => {
    const aArch = a.archived_at ? 1 : 0;
    const bArch = b.archived_at ? 1 : 0;
    if (aArch !== bArch) return aArch - bArch;
    return (a.normalized_name || '').localeCompare(b.normalized_name || '');
  });

  const total = items.length;
  const paged = items.slice(effectiveOffset, effectiveOffset + limit);

  const txSnap = await fs.collection('transactions').where('store_id', '==', storeId).get();
  const txByCustomer = new Map();
  for (const d of txSnap.docs) {
    const tx = d.data();
    if (!tx.customer_id) continue;
    if (!txByCustomer.has(tx.customer_id)) txByCustomer.set(tx.customer_id, []);
    txByCustomer.get(tx.customer_id).push(tx);
  }

  return {
    customers: paged.map((c) => mapCustomerDoc(c, txByCustomer.get(c.id) || [])),
    pagination: {
      page: effectivePage,
      limit,
      offset: effectiveOffset,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getCustomerById(fs, storeId, customerId) {
  const snap = await fs.collection('customers').doc(customerId).get();
  if (!snap.exists || snap.data().store_id !== storeId) {
    throw new AppError(404, 'customer_not_found', 'Customer not found');
  }

  const txSnap = await fs
    .collection('transactions')
    .where('store_id', '==', storeId)
    .where('customer_id', '==', customerId)
    .get();
  const txs = txSnap.docs.map((d) => d.data());
  return mapCustomerDoc(snap.data(), txs);
}

export async function updateCustomer(fs, storeId, customerId, { name, phone }) {
  const current = await getCustomerById(fs, storeId, customerId);
  const nextName = name !== undefined ? name.trim() : current.name;
  const nextNormalized = normalizeCustomerName(nextName);
  const nextPhone = phone !== undefined ? phone?.trim() || null : current.phone;

  if (!current.archivedAt && nextNormalized !== current.normalizedName) {
    const dupSnap = await fs
      .collection('customers')
      .where('store_id', '==', storeId)
      .where('normalized_name', '==', nextNormalized)
      .where('archived_at', '==', null)
      .get();
    if (dupSnap.docs.some((d) => d.id !== customerId)) {
      throw new AppError(
        409,
        'duplicate_customer',
        `Another active customer named "${nextName}" already exists`
      );
    }
  }

  const now = new Date().toISOString();
  await fs.collection('customers').doc(customerId).update({
    name: nextName,
    normalized_name: nextNormalized,
    phone: nextPhone,
    updated_at: now,
  });
  return getCustomerById(fs, storeId, customerId);
}

export async function archiveCustomer(fs, storeId, customerId) {
  const current = await getCustomerById(fs, storeId, customerId);
  if (current.archivedAt) return current;

  const now = new Date().toISOString();
  await fs.collection('customers').doc(customerId).update({
    archived_at: now,
    updated_at: now,
  });
  return getCustomerById(fs, storeId, customerId);
}

export async function restoreCustomer(fs, storeId, customerId) {
  const current = await getCustomerById(fs, storeId, customerId);
  if (!current.archivedAt) return current;

  const dupSnap = await fs
    .collection('customers')
    .where('store_id', '==', storeId)
    .where('normalized_name', '==', current.normalizedName)
    .where('archived_at', '==', null)
    .get();
  if (dupSnap.docs.some((d) => d.id !== customerId)) {
    throw new AppError(
      409,
      'duplicate_customer',
      `Cannot restore: another active customer named "${current.name}" already exists`
    );
  }

  const now = new Date().toISOString();
  await fs.collection('customers').doc(customerId).update({
    archived_at: null,
    updated_at: now,
  });
  return getCustomerById(fs, storeId, customerId);
}

// ---------------- LEDGER ----------------

export async function createTransaction(
  fs,
  storeId,
  {
    type,
    amountPaise,
    customerId = null,
    description = null,
    paymentMethod = null,
    occurredAt = null,
    idempotencyKey = null,
  }
) {
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
    throw new AppError(400, 'invalid_amount', 'amountPaise must be a positive integer');
  }
  if ((type === 'credit' || type === 'repayment') && !customerId) {
    throw new AppError(400, 'customer_required', `customerId is required for ${type} transactions`);
  }

  const normalizedKey = idempotencyKey?.trim() || null;

  const result = await fs.runTransaction(async (t) => {
    if (normalizedKey) {
      const existingSnap = await t.get(
        fs
          .collection('transactions')
          .where('store_id', '==', storeId)
          .where('idempotency_key', '==', normalizedKey)
          .limit(1)
      );
      if (!existingSnap.empty) {
        return { existingId: existingSnap.docs[0].id, created: false };
      }
    }

    if (customerId) {
      const custSnap = await t.get(fs.collection('customers').doc(customerId));
      if (!custSnap.exists || custSnap.data().store_id !== storeId) {
        throw new AppError(404, 'customer_not_found', 'Customer not found for this store');
      }
      if (custSnap.data().archived_at) {
        throw new AppError(
          400,
          'customer_archived',
          'Cannot create transaction for an archived customer'
        );
      }
    }

    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const effectiveOccurredAt = occurredAt ? new Date(occurredAt).toISOString() : createdAt;
    const effectiveDescription = formatDescriptionWithPaymentMethod(
      description,
      type === 'sale' ? paymentMethod || 'cash' : null
    );

    t.set(fs.collection('transactions').doc(id), {
      id,
      store_id: storeId,
      customer_id: customerId || null,
      type,
      amount_paise: amountPaise,
      description: effectiveDescription,
      occurred_at: effectiveOccurredAt,
      created_at: createdAt,
      reverses_id: null,
      idempotency_key: normalizedKey,
    });

    return { newId: id, created: true };
  });

  const txId = result.created ? result.newId : result.existingId;
  return {
    transaction: await getTransactionById(fs, storeId, txId),
    created: result.created,
  };
}

export async function reverseTransaction(
  fs,
  storeId,
  transactionId,
  { description = null, occurredAt = null, idempotencyKey = null } = {}
) {
  const normalizedKey = idempotencyKey?.trim() || null;

  const result = await fs.runTransaction(async (t) => {
    if (normalizedKey) {
      const existingSnap = await t.get(
        fs
          .collection('transactions')
          .where('store_id', '==', storeId)
          .where('idempotency_key', '==', normalizedKey)
          .limit(1)
      );
      if (!existingSnap.empty) {
        return { existingId: existingSnap.docs[0].id, created: false };
      }
    }

    const origSnap = await t.get(fs.collection('transactions').doc(transactionId));
    if (!origSnap.exists || origSnap.data().store_id !== storeId) {
      throw new AppError(404, 'transaction_not_found', 'Original transaction not found');
    }
    const original = origSnap.data();

    if (original.reverses_id) {
      throw new AppError(400, 'cannot_reverse_reversal', 'Cannot reverse a reversal transaction');
    }

    const revSnap = await t.get(
      fs
        .collection('transactions')
        .where('store_id', '==', storeId)
        .where('reverses_id', '==', transactionId)
        .limit(1)
    );
    if (!revSnap.empty) {
      throw new AppError(409, 'already_reversed', 'Transaction has already been reversed');
    }

    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const effectiveOccurredAt = occurredAt ? new Date(occurredAt).toISOString() : createdAt;
    const desc = description?.trim() || `Reversal of ${original.id}`;

    t.set(fs.collection('transactions').doc(id), {
      id,
      store_id: storeId,
      customer_id: original.customer_id ?? null,
      type: original.type,
      amount_paise: original.amount_paise,
      description: desc,
      occurred_at: effectiveOccurredAt,
      created_at: createdAt,
      reverses_id: original.id,
      idempotency_key: normalizedKey,
    });

    return { newId: id, created: true };
  });

  const txId = result.created ? result.newId : result.existingId;
  return {
    transaction: await getTransactionById(fs, storeId, txId),
    created: result.created,
  };
}

export async function getTransactionById(fs, storeId, transactionId) {
  const snap = await fs.collection('transactions').doc(transactionId).get();
  if (!snap.exists || snap.data().store_id !== storeId) {
    throw new AppError(404, 'transaction_not_found', 'Transaction not found');
  }
  const tx = snap.data();

  let customerName = null;
  if (tx.customer_id) {
    const custSnap = await fs.collection('customers').doc(tx.customer_id).get();
    if (custSnap.exists && custSnap.data().store_id === storeId) {
      customerName = custSnap.data().name;
    }
  }

  const revSnap = await fs
    .collection('transactions')
    .where('store_id', '==', storeId)
    .where('reverses_id', '==', tx.id)
    .limit(1)
    .get();

  return mapTransactionDoc(tx, customerName, !revSnap.empty);
}

export async function listTransactions(
  fs,
  storeId,
  { type, customerId, from, to, page = undefined, limit = 50, offset = 0 } = {}
) {
  const effectiveOffset = page !== undefined ? (page - 1) * limit : offset;
  const effectivePage = page !== undefined ? page : Math.floor(offset / limit) + 1;

  if (customerId) {
    const custSnap = await fs.collection('customers').doc(customerId).get();
    if (!custSnap.exists || custSnap.data().store_id !== storeId) {
      throw new AppError(404, 'customer_not_found', 'Customer not found');
    }
  }

  const txSnap = await fs.collection('transactions').where('store_id', '==', storeId).get();
  const allStoreTxs = txSnap.docs.map((d) => d.data());

  const reversedIds = new Set();
  for (const tx of allStoreTxs) {
    if (tx.reverses_id) reversedIds.add(tx.reverses_id);
  }

  let filtered = allStoreTxs;
  if (type) filtered = filtered.filter((t) => t.type === type);
  if (customerId) filtered = filtered.filter((t) => t.customer_id === customerId);
  if (from) filtered = filtered.filter((t) => t.occurred_at >= from);
  if (to) filtered = filtered.filter((t) => t.occurred_at <= to);

  filtered.sort((a, b) => {
    const occ = (b.occurred_at || '').localeCompare(a.occurred_at || '');
    if (occ !== 0) return occ;
    return (b.created_at || '').localeCompare(a.created_at || '');
  });

  const total = filtered.length;
  const paged = filtered.slice(effectiveOffset, effectiveOffset + limit);

  const custSnap = await fs.collection('customers').where('store_id', '==', storeId).get();
  const custMap = new Map();
  for (const d of custSnap.docs) {
    custMap.set(d.id, d.data().name);
  }

  return {
    transactions: paged.map((tx) =>
      mapTransactionDoc(tx, tx.customer_id ? custMap.get(tx.customer_id) || null : null, reversedIds.has(tx.id))
    ),
    pagination: {
      page: effectivePage,
      limit,
      offset: effectiveOffset,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getCustomerBalance(fs, storeId, customerId) {
  const custSnap = await fs.collection('customers').doc(customerId).get();
  if (!custSnap.exists || custSnap.data().store_id !== storeId) {
    throw new AppError(404, 'customer_not_found', 'Customer not found');
  }

  const txSnap = await fs
    .collection('transactions')
    .where('store_id', '==', storeId)
    .where('customer_id', '==', customerId)
    .get();

  let totalCreditPaise = 0;
  let totalRepaymentPaise = 0;
  let balancePaise = 0;

  for (const d of txSnap.docs) {
    const tx = d.data();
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
    transactionCount: txSnap.size,
  };
}

export async function queryCustomerBalance(fs, storeId, customerId) {
  const custSnap = await fs.collection('customers').doc(customerId).get();
  if (!custSnap.exists || custSnap.data().store_id !== storeId) {
    throw new AppError(404, 'customer_not_found', 'Customer not found');
  }
  const customer = custSnap.data();
  const bal = await getCustomerBalance(fs, storeId, customer.id);

  return {
    customer_id: customer.id,
    customer_name: customer.name,
    archived_at: customer.archived_at ?? null,
    balance_paise: bal.balancePaise,
    total_credit_paise: bal.totalCreditPaise,
    total_repayment_paise: bal.totalRepaymentPaise,
    transaction_count: bal.transactionCount,
  };
}

// ---------------- SUMMARIES ----------------

export async function getDailySummary(fs, storeId, istDate = getIstDateString()) {
  let bounds;
  try {
    bounds = getIstDayUtcBounds(istDate);
  } catch (err) {
    throw new AppError(400, 'invalid_date', err?.message || 'Invalid IST date');
  }

  const txSnap = await fs.collection('transactions').where('store_id', '==', storeId).get();
  let salesPaise = 0;
  let creditPaise = 0;
  let repaymentsPaise = 0;
  let expensesPaise = 0;
  let transactionCount = 0;

  for (const d of txSnap.docs) {
    const tx = d.data();
    if (tx.occurred_at < bounds.startUtcIso || tx.occurred_at >= bounds.endUtcIso) continue;
    const amt = Number(tx.amount_paise || 0);
    const signed = tx.reverses_id ? -amt : amt;
    if (tx.type === 'sale') salesPaise += signed;
    else if (tx.type === 'credit') creditPaise += signed;
    else if (tx.type === 'repayment') repaymentsPaise += signed;
    else if (tx.type === 'expense') expensesPaise += signed;
    if (!tx.reverses_id) transactionCount += 1;
  }

  return {
    date: istDate,
    timezone: 'Asia/Kolkata',
    sales_paise: salesPaise,
    credit_paise: creditPaise,
    repayments_paise: repaymentsPaise,
    expenses_paise: expensesPaise,
    transaction_count: transactionCount,
  };
}

export async function getExtendedDailySummary(fs, storeId, istDate = getIstDateString()) {
  const base = await getDailySummary(fs, storeId, istDate);
  const bounds = getIstDayUtcBounds(istDate);

  const [txSnap, custSnap] = await Promise.all([
    fs.collection('transactions').where('store_id', '==', storeId).get(),
    fs.collection('customers').where('store_id', '==', storeId).get(),
  ]);

  const txById = new Map();
  for (const d of txSnap.docs) {
    txById.set(d.id, d.data());
  }

  let upiSalesPaise = 0;
  let purchasesPaise = 0;
  const balByCust = new Map();

  for (const d of txSnap.docs) {
    const tx = d.data();
    if (tx.customer_id) {
      balByCust.set(tx.customer_id, (balByCust.get(tx.customer_id) || 0) + computeBalanceDelta(tx));
    }

    if (tx.occurred_at < bounds.startUtcIso || tx.occurred_at >= bounds.endUtcIso) continue;
    const amt = Number(tx.amount_paise || 0);
    const signed = tx.reverses_id ? -amt : amt;

    if (tx.type === 'sale') {
      const orig = tx.reverses_id ? txById.get(tx.reverses_id) : null;
      const effectiveDesc = (orig?.description || tx.description || '').toLowerCase();
      if (effectiveDesc.includes('[upi]')) {
        upiSalesPaise += signed;
      }
    } else if (tx.type === 'purchase') {
      purchasesPaise += signed;
    }
  }

  let totalOutstandingUdhaarPaise = 0;
  for (const d of custSnap.docs) {
    const c = d.data();
    if (c.archived_at) continue;
    const net = balByCust.get(c.id) || 0;
    if (net > 0) totalOutstandingUdhaarPaise += net;
  }

  return {
    ...base,
    cash_sales_paise: base.sales_paise - upiSalesPaise,
    upi_sales_paise: upiSalesPaise,
    purchases_paise: purchasesPaise,
    total_outstanding_udhaar_paise: totalOutstandingUdhaarPaise,
  };
}

// ---------------- EXPORT, SETTINGS, SPEECH ----------------

function formatPaiseAsRupeesPlain(paise) {
  const whole = Math.floor(paise / 100);
  const rem = paise % 100;
  return `${whole}.${String(rem).padStart(2, '0')}`;
}

export async function exportStoreTransactionsCsv(fs, storeId) {
  const [txSnap, custSnap] = await Promise.all([
    fs.collection('transactions').where('store_id', '==', storeId).get(),
    fs.collection('customers').where('store_id', '==', storeId).get(),
  ]);

  const custMap = new Map();
  for (const d of custSnap.docs) custMap.set(d.id, d.data().name);

  const rows = txSnap.docs.map((d) => d.data());
  rows.sort((a, b) => {
    const occ = (b.occurred_at || '').localeCompare(a.occurred_at || '');
    if (occ !== 0) return occ;
    return (b.created_at || '').localeCompare(a.created_at || '');
  });

  const header = [
    'id',
    'occurred_at',
    'created_at',
    'type',
    'customer_name',
    'amount_paise',
    'amount_inr',
    'description',
    'reverses_id',
  ].join(',');

  const lines = rows.map((row) =>
    [
      escapeCsvCell(row.id),
      escapeCsvCell(row.occurred_at),
      escapeCsvCell(row.created_at),
      escapeCsvCell(row.type),
      escapeCsvCell((row.customer_id && custMap.get(row.customer_id)) || ''),
      escapeCsvCell(row.amount_paise),
      escapeCsvCell(formatPaiseAsRupeesPlain(Number(row.amount_paise))),
      escapeCsvCell(row.description || ''),
      escapeCsvCell(row.reverses_id || ''),
    ].join(',')
  );

  return [header, ...lines].join('\r\n');
}

export async function getStoreSettingsRow(fs, storeId) {
  const snap = await fs.collection('settings').doc(storeId).get();
  if (!snap.exists) return null;
  return snap.data();
}

export async function updateStoreSettingsRow(fs, storeId, { language, voiceEnabled }) {
  const current = await getStoreSettingsRow(fs, storeId);
  if (!current) return null;

  const nextLanguage = language ?? current.language;
  const nextVoice =
    voiceEnabled !== undefined ? (voiceEnabled ? 1 : 0) : current.voice_enabled;

  await fs.collection('settings').doc(storeId).update({
    language: nextLanguage,
    voice_enabled: nextVoice,
  });

  return getStoreSettingsRow(fs, storeId);
}
