// App state: loads everything from the device into memory, saves changes atomically,
// and tells the screens to refresh.
import * as db from './db.js';
import { parseMoney, parsePercent } from '../core/money.js';
import {
  todayISO, isISODate, isMonthKey, monthOf, addMonths, addYears,
} from '../core/dates.js';
import {
  DEFAULT_MEMBERS, paymentId, sortedRents, everyOf, rentFor,
} from '../core/calc.js';
import { convertLegacy, legacyContract } from '../core/legacy.js';
import { validateData } from '../core/backup.js';

export const APP_VERSION = '2.1.0';

const DEFAULT_SETTINGS = {
  setupDone: false,
  members: DEFAULT_MEMBERS,
  backup: { lastAt: null, lastFile: null, changes: 0 },
  createdAt: null,
  upgradeNote: null,
  contractsChecked: false,
};

const state = {
  settings: structuredClone(DEFAULT_SETTINGS),
  properties: [],
  payments: [],
  adjustments: [],
  items: [],
  lock: null,
  ready: false,
};

const listeners = new Set();
export const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const notify = () => listeners.forEach((fn) => {
  try {
    fn();
  } catch (e) {
    console.error(e);
  }
});

export const getState = () => state;
export const today = () => todayISO();
const nowIso = () => new Date().toISOString();

export function uid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const byCreated = (a, b) => String(a.createdAt).localeCompare(String(b.createdAt));

export async function init() {
  await db.openDB();
  const [properties, payments, adjustments, items, kv] = await Promise.all([
    db.getAll('properties'), db.getAll('payments'), db.getAll('adjustments'), db.getAll('items'), db.getAll('kv'),
  ]);
  const map = Object.fromEntries(kv.map((r) => [r.key, r.value]));
  state.properties = properties.sort(byCreated);
  state.payments = payments;
  state.adjustments = adjustments.sort(byCreated);
  state.items = items.sort(byCreated);
  state.lock = map.lock || null;
  if (map.settings) {
    state.settings = { ...structuredClone(DEFAULT_SETTINGS), ...map.settings, backup: { ...DEFAULT_SETTINGS.backup, ...(map.settings.backup || {}) } };
    if (!state.settings.contractsChecked) await bringBackContractDetails();
  } else {
    await upgradeFromEarlierVersion();
  }
  state.ready = true;
  return state;
}

/**
 * Version 2.0 did not keep contract dates and increases from the earlier version.
 * Copy them back once, for properties that came from it and have none yet.
 */
async function bringBackContractDetails() {
  const ops = [];
  if (state.settings.setupDone && state.properties.length) {
    const old = await db.readLegacyDatabase();
    for (const op of old?.properties || []) {
      const p = state.properties.find((x) => x.id === String(op.id));
      if (!p || p.contractStart || p.contractEnd || p.increase) continue;
      const c = legacyContract(op);
      if (!c.contractStart && !c.contractEnd && !c.increase) continue;
      const next = { ...p, ...c };
      ops.push({ store: 'properties', type: 'put', value: next });
      state.properties = state.properties.map((x) => (x.id === p.id ? next : x));
    }
  }
  state.settings = { ...state.settings, contractsChecked: true };
  ops.push({ store: 'kv', type: 'put', value: { key: 'settings', value: state.settings } });
  await db.write(ops);
}

/** First launch of the simple version: bring over data saved by the earlier version, if any. */
async function upgradeFromEarlierVersion() {
  const old = await db.readLegacyDatabase();
  if (!old || !old.settings?.setupComplete) return;
  const converted = convertLegacy(old, todayISO());
  const settings = {
    ...structuredClone(DEFAULT_SETTINGS),
    setupDone: true,
    members: converted.settings.members,
    backup: { lastAt: old.settings.backup?.lastConfirmedAt || null, lastFile: old.settings.backup?.lastFileName || null, changes: 0 },
    createdAt: nowIso(),
    contractsChecked: true,
    upgradeNote: {
      at: nowIso(),
      properties: converted.properties.length,
      payments: converted.payments.length,
      warnings: converted.warnings,
      transfersDropped: converted.transfersDropped,
      seen: false,
    },
  };
  const pin = old.settings.security?.pinEnabled && old.settings.security?.pin?.hash ? old.settings.security.pin : null;
  await db.write([
    ...converted.properties.map((value) => ({ store: 'properties', type: 'put', value })),
    ...converted.payments.map((value) => ({ store: 'payments', type: 'put', value })),
    ...converted.adjustments.map((value) => ({ store: 'adjustments', type: 'put', value })),
    { store: 'kv', type: 'put', value: { key: 'settings', value: settings } },
    ...(pin ? [{ store: 'kv', type: 'put', value: { key: 'lock', value: pin } }] : []),
  ]);
  state.settings = settings;
  state.properties = converted.properties.sort(byCreated);
  state.payments = converted.payments;
  state.adjustments = converted.adjustments;
  state.lock = pin;
}

function settingsOp(patch, { counts = true } = {}) {
  const backup = counts ? { ...state.settings.backup, changes: (state.settings.backup.changes || 0) + 1 } : state.settings.backup;
  state.settings = { ...state.settings, ...patch, backup: patch.backup || backup };
  return { store: 'kv', type: 'put', value: { key: 'settings', value: state.settings } };
}

async function commit(ops, apply) {
  await db.write(ops);
  apply?.();
  notify();
}

/* ---------------- Family ---------------- */

export function validateMembers(members) {
  if (!members.length) return 'Add at least one family member.';
  for (const m of members) {
    if (!String(m.name || '').trim()) return 'Enter a name for each family member.';
    if (!Number.isInteger(m.weight) || m.weight <= 0) return `Enter the parts for ${m.name || 'each person'} (for example 2 or 1).`;
  }
  if (members.filter((m) => m.isMe).length !== 1) return 'Choose which person is you.';
  return null;
}

export async function saveMembers(members, { setup = false } = {}) {
  const clean = members.map((m) => ({ ...m, name: String(m.name).trim() }));
  const error = validateMembers(clean);
  if (error) throw new Error(error);
  const removed = state.settings.members.filter((m) => !clean.some((c) => c.id === m.id)).map((m) => m.id);
  const dropAdj = state.adjustments.filter((a) => removed.includes(a.memberId));
  const patch = { members: clean };
  if (setup) Object.assign(patch, { setupDone: true, createdAt: state.settings.createdAt || nowIso() });
  await commit([
    settingsOp(patch),
    ...dropAdj.map((a) => ({ store: 'adjustments', type: 'delete', key: a.id })),
  ], () => {
    state.adjustments = state.adjustments.filter((a) => !removed.includes(a.memberId));
  });
}

export async function dismissUpgradeNote() {
  if (!state.settings.upgradeNote) return;
  await commit([settingsOp({ upgradeNote: { ...state.settings.upgradeNote, seen: true } }, { counts: false })]);
}

/* ---------------- Properties ---------------- */

/** Contract dates and annual increase from the form. increaseType: '' | 'percent' | 'fixed'. */
function readContract(input, existing) {
  const pick = (k) => (input[k] === undefined && existing ? existing[k] || null : input[k] || null);
  const contractStart = pick('contractStart');
  const contractEnd = pick('contractEnd');
  if (contractStart && !isISODate(contractStart)) throw new Error('Choose a valid contract start date.');
  if (contractEnd && !isISODate(contractEnd)) throw new Error('Choose a valid contract end date.');
  if (contractStart && contractEnd && contractEnd < contractStart) throw new Error('The contract end date is before its start date.');
  let increase = null;
  if (input.increaseType === 'percent' || input.increaseType === 'fixed') {
    const value = input.increaseType === 'percent'
      ? (typeof input.increaseValue === 'number' ? input.increaseValue : parsePercent(input.increaseValue))
      : (typeof input.increaseValue === 'number' ? input.increaseValue : parseMoney(input.increaseValue));
    if (!Number.isInteger(value) || value <= 0) throw new Error(input.increaseType === 'percent' ? 'Enter the yearly increase percentage.' : 'Enter the yearly increase amount.');
    if (input.increaseType === 'percent' && value > 10000) throw new Error('The increase percentage looks too high.');
    let nextDate = input.nextIncrease || null;
    if (!nextDate && contractStart) {
      nextDate = addYears(contractStart, 1);
      while (nextDate < todayISO() && nextDate.slice(0, 4) < '2200') nextDate = addYears(nextDate, 1);
    }
    if (!isISODate(nextDate)) throw new Error('Choose the date of the next rent increase.');
    increase = { type: input.increaseType, value, nextDate };
  } else if (input.increaseType === undefined && existing) {
    increase = existing.increase || null;
  }
  return { contractStart, contractEnd, increase };
}

/**
 * input: { id?, name, tenant, every, startMonth, rent (text or piasters), rentFrom?,
 *          contractStart?, contractEnd?, increaseType?, increaseValue?, nextIncrease? }
 * When an existing property's rent changes, the new amount applies from `rentFrom`;
 * earlier months keep the old amount.
 */
export async function saveProperty(input) {
  const existing = state.properties.find((p) => p.id === input.id);
  const name = String(input.name || '').trim();
  if (!name) throw new Error('Enter a name for the property.');
  const rent = typeof input.rent === 'number' ? input.rent : parseMoney(input.rent);
  if (!Number.isInteger(rent) || rent <= 0) throw new Error('Enter the rent amount.');
  const every = everyOf({ every: input.every });
  if (!isMonthKey(input.startMonth)) throw new Error('Choose the first rent month.');
  const contract = readContract(input, existing);
  const ts = nowIso();
  let rents;
  if (!existing) {
    rents = [{ from: input.startMonth, amount: rent }];
  } else {
    rents = sortedRents(existing);
    const from = isMonthKey(input.rentFrom) ? input.rentFrom : monthOf(todayISO());
    if (rentFor(existing, from) !== rent) {
      rents = [...rents.filter((r) => r.from < from), { from, amount: rent }];
    }
  }
  const property = {
    id: existing?.id || uid(),
    name,
    tenant: String(input.tenant || '').trim(),
    every,
    startMonth: input.startMonth,
    rents,
    endMonth: existing?.endMonth || null,
    ...contract,
    createdAt: existing?.createdAt || ts,
    updatedAt: ts,
  };
  await commit([{ store: 'properties', type: 'put', value: property }, settingsOp({})], () => {
    state.properties = existing ? state.properties.map((p) => (p.id === property.id ? property : p)) : [...state.properties, property];
  });
  return property;
}

/**
 * Confirm a rent increase: the new rent applies from `fromMonth`; earlier months keep the old rent.
 * The next increase moves one year on.
 */
export async function applyIncrease(id, { amount, fromMonth }) {
  const p = state.properties.find((x) => x.id === id);
  if (!p?.increase) return;
  const value = typeof amount === 'number' ? amount : parseMoney(amount);
  if (!Number.isInteger(value) || value <= 0) throw new Error('Enter the new rent.');
  if (!isMonthKey(fromMonth)) throw new Error('Choose the month the new rent starts.');
  const rents = [...sortedRents(p).filter((r) => r.from < fromMonth), { from: fromMonth, amount: value }];
  const next = {
    ...p, rents, increase: { ...p.increase, nextDate: addYears(p.increase.nextDate, 1) }, updatedAt: nowIso(),
  };
  await commit([{ store: 'properties', type: 'put', value: next }, settingsOp({})], () => {
    state.properties = state.properties.map((x) => (x.id === id ? next : x));
  });
}

/** Keep the current rent this year; remind again next year. */
export async function skipIncrease(id) {
  const p = state.properties.find((x) => x.id === id);
  if (!p?.increase) return;
  const next = { ...p, increase: { ...p.increase, nextDate: addYears(p.increase.nextDate, 1) }, updatedAt: nowIso() };
  await commit([{ store: 'properties', type: 'put', value: next }, settingsOp({})], () => {
    state.properties = state.properties.map((x) => (x.id === id ? next : x));
  });
}

/** Stop showing a property after `lastMonth` (past months and payments stay). */
export async function stopProperty(id, lastMonth) {
  const p = state.properties.find((x) => x.id === id);
  if (!p) return;
  const lastPaid = state.payments.filter((x) => x.propertyId === id).map((x) => x.month).sort().pop();
  let end = isMonthKey(lastMonth) ? lastMonth : addMonths(monthOf(todayISO()), -1);
  if (lastPaid && lastPaid > end) end = lastPaid;
  if (end < p.startMonth) end = p.startMonth;
  const next = { ...p, endMonth: end, updatedAt: nowIso() };
  await commit([{ store: 'properties', type: 'put', value: next }, settingsOp({})], () => {
    state.properties = state.properties.map((x) => (x.id === id ? next : x));
  });
}

export async function resumeProperty(id) {
  const p = state.properties.find((x) => x.id === id);
  if (!p) return;
  const next = { ...p, endMonth: null, updatedAt: nowIso() };
  await commit([{ store: 'properties', type: 'put', value: next }, settingsOp({})], () => {
    state.properties = state.properties.map((x) => (x.id === id ? next : x));
  });
}

export async function deleteProperty(id) {
  const pays = state.payments.filter((x) => x.propertyId === id);
  await commit([
    { store: 'properties', type: 'delete', key: id },
    ...pays.map((x) => ({ store: 'payments', type: 'delete', key: x.id })),
    settingsOp({}),
  ], () => {
    state.properties = state.properties.filter((x) => x.id !== id);
    state.payments = state.payments.filter((x) => x.propertyId !== id);
  });
}

/* ---------------- Payments ---------------- */

/** One payment per property per rental month. Saving again updates it. */
export async function savePayment({
  propertyId, month, amount, date,
}) {
  if (!state.properties.some((p) => p.id === propertyId)) throw new Error('This property no longer exists.');
  if (!isMonthKey(month)) throw new Error('Choose the rental month.');
  const value = typeof amount === 'number' ? amount : parseMoney(amount);
  if (!Number.isInteger(value) || value <= 0) throw new Error('Enter the amount paid.');
  if (!isISODate(date)) throw new Error('Choose the date it was paid.');
  if (date > todayISO()) throw new Error('The payment date cannot be in the future.');
  const id = paymentId(propertyId, month);
  const existing = state.payments.find((p) => p.id === id);
  const ts = nowIso();
  const payment = {
    id, propertyId, month, amount: value, date, createdAt: existing?.createdAt || ts, updatedAt: ts,
  };
  await commit([{ store: 'payments', type: 'put', value: payment }, settingsOp({})], () => {
    state.payments = existing ? state.payments.map((p) => (p.id === id ? payment : p)) : [...state.payments, payment];
  });
  return payment;
}

export async function removePayment(id) {
  await commit([{ store: 'payments', type: 'delete', key: id }, settingsOp({})], () => {
    state.payments = state.payments.filter((p) => p.id !== id);
  });
}

/* ---------------- Add / deduct ---------------- */

/** amount: positive to add, negative to deduct (piasters). */
export async function addAdjustment({
  month, memberId, amount, note,
}) {
  if (!state.settings.members.some((m) => m.id === memberId)) throw new Error('Choose a family member.');
  if (!isMonthKey(month)) throw new Error('Choose the month.');
  if (!Number.isInteger(amount) || amount === 0) throw new Error('Enter an amount.');
  const adj = {
    id: uid(), month, memberId, amount, note: String(note || '').trim().slice(0, 120), createdAt: nowIso(),
  };
  await commit([{ store: 'adjustments', type: 'put', value: adj }, settingsOp({})], () => {
    state.adjustments = [...state.adjustments, adj];
  });
  return adj;
}

export async function removeAdjustment(id) {
  await commit([{ store: 'adjustments', type: 'delete', key: id }, settingsOp({})], () => {
    state.adjustments = state.adjustments.filter((a) => a.id !== id);
  });
}

/* ---------------- Shared expenses and extra income ---------------- */

/** kind: 'expense' (taken off before sharing) or 'income' (added before sharing). */
export async function saveItem({
  id, month, kind, amount, description,
}) {
  if (!['expense', 'income'].includes(kind)) throw new Error('Choose expense or extra income.');
  if (!isMonthKey(month)) throw new Error('Choose the month.');
  const value = typeof amount === 'number' ? amount : parseMoney(amount);
  if (!Number.isInteger(value) || value <= 0) throw new Error('Enter the amount.');
  const text = String(description || '').trim().slice(0, 80);
  if (!text) throw new Error('Enter a short description.');
  const existing = id ? state.items.find((i) => i.id === id) : null;
  const item = {
    id: existing?.id || uid(), month, kind, amount: value, description: text, createdAt: existing?.createdAt || nowIso(), updatedAt: nowIso(),
  };
  await commit([{ store: 'items', type: 'put', value: item }, settingsOp({})], () => {
    state.items = existing ? state.items.map((i) => (i.id === item.id ? item : i)) : [...state.items, item];
  });
  return item;
}

export async function removeItem(id) {
  await commit([{ store: 'items', type: 'delete', key: id }, settingsOp({})], () => {
    state.items = state.items.filter((i) => i.id !== id);
  });
}

/* ---------------- Lock, backup, restore ---------------- */

export async function setLock(record) {
  await commit([record ? { store: 'kv', type: 'put', value: { key: 'lock', value: record } } : { store: 'kv', type: 'delete', key: 'lock' }], () => {
    state.lock = record || null;
  });
}

export async function noteBackupSaved(fileName) {
  await commit([settingsOp({ backup: { lastAt: nowIso(), lastFile: fileName, changes: 0 } }, { counts: false })]);
}

/** A backup is due after changes when none was saved in the last 7 days. */
export function backupDue() {
  const b = state.settings.backup;
  if (!b.changes) return false;
  if (!b.lastAt) return true;
  return Date.now() - new Date(b.lastAt).getTime() > 7 * 86400000;
}

function snapshot() {
  return {
    settings: { members: state.settings.members },
    properties: state.properties,
    payments: state.payments,
    adjustments: state.adjustments,
    items: state.items,
  };
}

/** Replace all records with restored data. Returns the previous data so the restore can be undone. */
export async function replaceAll(data) {
  const errors = validateData(data);
  if (errors.length) throw new Error(`The data is not valid: ${errors[0]}`);
  const previous = structuredClone(snapshot());
  const items = data.items || [];
  const settings = {
    ...state.settings, setupDone: true, members: data.settings.members, createdAt: state.settings.createdAt || nowIso(), upgradeNote: null, contractsChecked: true,
  };
  await commit([
    { store: 'properties', type: 'clear' },
    { store: 'payments', type: 'clear' },
    { store: 'adjustments', type: 'clear' },
    { store: 'items', type: 'clear' },
    ...data.properties.map((value) => ({ store: 'properties', type: 'put', value })),
    ...items.map((value) => ({ store: 'items', type: 'put', value })),
    ...data.payments.map((value) => ({ store: 'payments', type: 'put', value })),
    ...data.adjustments.map((value) => ({ store: 'adjustments', type: 'put', value })),
    { store: 'kv', type: 'put', value: { key: 'settings', value: settings } },
  ], () => {
    state.settings = settings;
    state.properties = [...data.properties].sort(byCreated);
    state.payments = [...data.payments];
    state.adjustments = [...data.adjustments].sort(byCreated);
    state.items = [...items].sort(byCreated);
  });
  return previous;
}

export async function eraseAll() {
  await commit(['properties', 'payments', 'adjustments', 'items', 'kv'].map((store) => ({ store, type: 'clear' })), () => {
    state.settings = { ...structuredClone(DEFAULT_SETTINGS), upgradeNote: null, contractsChecked: true };
    state.properties = [];
    state.payments = [];
    state.adjustments = [];
    state.items = [];
    state.lock = null;
  });
  // Mark that setup should not re-import the earlier version's data.
  await db.write([{ store: 'kv', type: 'put', value: { key: 'settings', value: state.settings } }]);
}
