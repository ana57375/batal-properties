// Application state: loads everything from IndexedDB into memory, applies validated
// mutations atomically (data + activity log in one transaction) and notifies the UI.
import * as db from './db.js';
import { formatMoney, formatPercentBp } from '../core/money.js';
import { formatMonth, formatMonthSpan, formatDate, todayISO, isISODate, isMonthKey } from '../core/dates.js';
import {
  applyIncrease, skipIncrease, autoApplyIncreases, addRentChange, upcomingIncrease, sortedHistory,
} from '../core/rent.js';
import { allocatePayment, OPENING, isActivePayment } from '../core/ledger.js';
import { computeShares, DEFAULT_MEMBERS, memberLabel, OTHERS_ID } from '../core/shares.js';
import { DEFAULT_REMINDER_SETTINGS } from '../core/reminders.js';
import { stripDeviceSettings } from '../core/backup.js';

export const APP_VERSION = '1.0.0';

export const DEFAULT_SETTINGS = {
  setupComplete: false,
  members: DEFAULT_MEMBERS,
  distribution: { confirmed: false, confirmedAt: null, statement: '' },
  reminders: DEFAULT_REMINDER_SETTINGS,
  backup: { lastConfirmedAt: null, lastFileName: null, lastEncrypted: false, paymentsSinceBackup: 0, changesSinceBackup: 0 },
  appearance: { theme: 'system' },
  security: { pinEnabled: false, pin: null, faceId: null, autoLockMinutes: 1 },
  preferences: { lastMethod: 'bank' },
  meta: { createdAt: null, lastSnapshotDate: null },
};

const state = {
  properties: [],
  payments: [],
  transfers: [],
  log: [],
  settings: structuredClone(DEFAULT_SETTINGS),
  ready: false,
};

const listeners = new Set();

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function notify(change) {
  for (const fn of listeners) {
    try {
      fn(change);
    } catch (e) {
      console.error(e);
    }
  }
}

export function getState() {
  return state;
}

export function getSettings() {
  return state.settings;
}

export function uid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const nowIso = () => new Date().toISOString();

function mergeSettings(saved) {
  const out = structuredClone(DEFAULT_SETTINGS);
  for (const [k, v] of Object.entries(saved || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) {
      out[k] = { ...out[k], ...v };
    } else {
      out[k] = v;
    }
  }
  return out;
}

export async function init() {
  await db.openDB();
  const [properties, payments, transfers, log, settingsRows] = await Promise.all([
    db.getAll('properties'), db.getAll('payments'), db.getAll('transfers'), db.getAll('log'), db.getAll('settings'),
  ]);
  state.properties = properties.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  state.payments = payments.sort(paymentSort);
  state.transfers = transfers.sort((a, b) => (b.date === a.date ? String(b.createdAt).localeCompare(String(a.createdAt)) : b.date.localeCompare(a.date)));
  state.log = log.sort((a, b) => String(b.ts).localeCompare(String(a.ts)));
  state.settings = mergeSettings(Object.fromEntries(settingsRows.map((r) => [r.key, r.value])));
  if (!state.settings.meta.createdAt) {
    state.settings.meta.createdAt = nowIso();
    await db.write([{ store: 'settings', type: 'put', value: { key: 'meta', value: state.settings.meta } }]);
  }
  state.ready = true;
  return state;
}

function paymentSort(a, b) {
  if (a.receivedDate !== b.receivedDate) return b.receivedDate.localeCompare(a.receivedDate);
  return String(b.createdAt).localeCompare(String(a.createdAt));
}

function logEntry(action, entity, entityId, summary, details = null) {
  return { id: uid(), ts: nowIso(), action, entity, entityId, summary, details };
}

function propName(id) {
  return state.properties.find((p) => p.id === id)?.name || 'property';
}

function monthsText(allocations) {
  const keys = allocations.map((a) => a.key);
  const parts = [];
  if (keys.includes(OPENING)) parts.push('previous balance');
  const ms = keys.filter(isMonthKey);
  if (ms.length) parts.push(formatMonthSpan(ms));
  return parts.join(' + ');
}

async function commit(ops, logs, apply, change) {
  const logOps = logs.map((l) => ({ store: 'log', type: 'put', value: l }));
  await db.write([...ops, ...logOps]);
  apply();
  state.log = [...logs.reverse(), ...state.log];
  notify(change);
}

function settingsOps(keys) {
  return keys.map((k) => ({ store: 'settings', type: 'put', value: { key: k, value: state.settings[k] } }));
}

function bumpBackupCounters(newPayments = 0) {
  const b = { ...state.settings.backup };
  b.changesSinceBackup = (b.changesSinceBackup || 0) + 1;
  b.paymentsSinceBackup = (b.paymentsSinceBackup || 0) + newPayments;
  return b;
}

/* ------------------------------------------------------------------ */
/* Properties                                                           */
/* ------------------------------------------------------------------ */

export function validateProperty(p) {
  const errors = {};
  if (!p.name || !p.name.trim()) errors.name = 'Enter a property name.';
  if (!['apartment', 'shop', 'office', 'other'].includes(p.type)) errors.type = 'Choose a type.';
  const rent = sortedHistory(p)[0]?.amount;
  if (!Number.isInteger(rent) || rent <= 0) errors.rent = 'Enter the monthly rent.';
  if (!(Number.isInteger(p.dueDay) && p.dueDay >= 1 && p.dueDay <= 31)) errors.dueDay = 'Due day must be between 1 and 31.';
  const freq = Number(p.frequency || 1);
  if (![1, 3, 6, 12].includes(freq)) errors.frequency = 'Choose how often rent is paid.';
  if (freq > 1 && !isMonthKey(p.periodStart)) errors.periodStart = 'Choose the first payment month.';
  if (!isISODate(p.contractStart)) errors.contractStart = 'Enter the contract start date.';
  if (p.contractEnd && !isISODate(p.contractEnd)) errors.contractEnd = 'Invalid end date.';
  if (p.contractEnd && isISODate(p.contractStart) && p.contractEnd < p.contractStart) errors.contractEnd = 'End date is before the start date.';
  if (!isMonthKey(p.trackingStart)) errors.trackingStart = 'Choose the first month to track.';
  if (!Number.isInteger(p.openingBalance) || p.openingBalance < 0) errors.openingBalance = 'Invalid previous balance.';
  const inc = p.increase || {};
  if (inc.type !== 'none') {
    if (!(Number.isInteger(inc.value) && inc.value > 0)) errors.increaseValue = 'Enter the increase.';
    if (!isISODate(inc.nextDate)) errors.increaseDate = 'Enter the next increase date.';
  }
  const own = p.ownership || {};
  if (!(Number.isInteger(own.familyBp) && own.familyBp >= 0 && own.familyBp <= 10000)) errors.familyBp = 'Ownership must be between 0% and 100%.';
  if (own.scheme === 'custom') {
    const total = Object.values(own.weights || {}).reduce((a, b) => a + (Number(b) || 0), 0);
    if (total <= 0) errors.weights = 'Give at least one family member a share.';
  }
  return errors;
}

export async function saveProperty(input) {
  const isNew = !state.properties.some((p) => p.id === input.id);
  const ts = nowIso();
  const property = {
    ...input,
    id: input.id || uid(),
    name: input.name.trim(),
    updatedAt: ts,
    createdAt: input.createdAt || ts,
    archived: !!input.archived,
  };
  const errors = validateProperty(property);
  if (Object.keys(errors).length) {
    const err = new Error(Object.values(errors)[0]);
    err.fields = errors;
    throw err;
  }
  const before = state.properties.find((p) => p.id === property.id);
  const log = logEntry(
    isNew ? 'property.create' : 'property.update',
    'property',
    property.id,
    isNew ? `Added property ${property.name} (${formatMoney(sortedHistory(property)[0].amount)}/month)` : `Updated property ${property.name}`,
    isNew ? null : { changed: diffKeys(before, property) },
  );
  await commit(
    [{ store: 'properties', type: 'put', value: property }, ...settingsOpsFor({ backup: bumpBackupCounters() })],
    [log],
    () => {
      if (isNew) state.properties = [...state.properties, property];
      else state.properties = state.properties.map((p) => (p.id === property.id ? property : p));
    },
    { type: 'property', id: property.id },
  );
  return property;
}

function settingsOpsFor(patch) {
  Object.assign(state.settings, patch);
  return settingsOps(Object.keys(patch));
}

function diffKeys(a, b) {
  if (!a) return [];
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].filter((k) => !['updatedAt'].includes(k) && JSON.stringify(a[k]) !== JSON.stringify(b[k]));
}

async function replaceProperty(next, log) {
  await commit(
    [{ store: 'properties', type: 'put', value: next }, ...settingsOpsFor({ backup: bumpBackupCounters() })],
    [log],
    () => {
      state.properties = state.properties.map((p) => (p.id === next.id ? next : p));
    },
    { type: 'property', id: next.id },
  );
  return next;
}

export async function setArchived(id, archived) {
  const p = state.properties.find((x) => x.id === id);
  if (!p) throw new Error('Property not found');
  const next = { ...p, archived, archivedAt: archived ? todayISO() : null, updatedAt: nowIso() };
  return replaceProperty(next, logEntry(archived ? 'property.archive' : 'property.unarchive', 'property', id, `${archived ? 'Archived' : 'Restored'} property ${p.name}`));
}

export function canDeleteProperty(id) {
  return !state.payments.some((x) => x.propertyId === id && isActivePayment(x));
}

export async function deleteProperty(id) {
  const p = state.properties.find((x) => x.id === id);
  if (!p) throw new Error('Property not found');
  if (!canDeleteProperty(id)) throw new Error('This property has recorded payments. Archive it instead to keep its history.');
  const reversed = state.payments.filter((x) => x.propertyId === id);
  await commit(
    [{ store: 'properties', type: 'delete', key: id }, ...reversed.map((x) => ({ store: 'payments', type: 'delete', key: x.id })), ...settingsOpsFor({ backup: bumpBackupCounters() })],
    [logEntry('property.delete', 'property', id, `Permanently deleted property ${p.name}`, { property: p, reversedPayments: reversed.length })],
    () => {
      state.properties = state.properties.filter((x) => x.id !== id);
      state.payments = state.payments.filter((x) => x.propertyId !== id);
    },
    { type: 'property', id },
  );
}

export async function confirmIncrease(id, { newAmount, note = '' }) {
  const p = state.properties.find((x) => x.id === id);
  const inc = upcomingIncrease(p, todayISO());
  if (!inc) throw new Error('No increase is scheduled.');
  const next = applyIncrease(p, { date: inc.date, newAmount, note, nowIso: nowIso() });
  return replaceProperty(next, logEntry('rent.increase', 'property', id, `Rent increase applied to ${p.name}: ${formatMoney(inc.fromAmount)} → ${formatMoney(newAmount ?? inc.toAmount)} from ${formatMonth(inc.effectiveMonth)}`, { date: inc.date }));
}

export async function skipIncreaseOnce(id) {
  const p = state.properties.find((x) => x.id === id);
  const next = skipIncrease(p, nowIso());
  return replaceProperty(next, logEntry('rent.increase.skip', 'property', id, `Skipped the ${formatDate(p.increase.nextDate)} increase for ${p.name}; next increase ${formatDate(next.increase.nextDate)}`));
}

export async function changeRent(id, { amount, effectiveFrom, note }) {
  const p = state.properties.find((x) => x.id === id);
  const next = addRentChange(p, { amount, effectiveFrom, note, nowIso: nowIso() });
  return replaceProperty(next, logEntry('rent.change', 'property', id, `Rent for ${p.name} set to ${formatMoney(amount)} from ${formatMonth(effectiveFrom)}`));
}

export async function removeRentEntry(id, entryId) {
  const p = state.properties.find((x) => x.id === id);
  const entry = p.rentHistory.find((h) => h.id === entryId);
  if (!entry || entry.kind === 'initial') throw new Error('The starting rent cannot be removed.');
  const next = { ...p, rentHistory: p.rentHistory.filter((h) => h.id !== entryId), updatedAt: nowIso() };
  if (entry.kind === 'increase' && p.increase?.nextDate && entry.effectiveDate) {
    next.increase = { ...p.increase, nextDate: entry.effectiveDate };
  }
  return replaceProperty(next, logEntry('rent.change.remove', 'property', id, `Removed rent entry ${formatMoney(entry.amount)} (${formatMonth(entry.effectiveFrom)}) from ${p.name}`, { entry }));
}

/* ------------------------------------------------------------------ */
/* Payments                                                             */
/* ------------------------------------------------------------------ */

function buildPayment(input, existing = null) {
  const property = state.properties.find((p) => p.id === input.propertyId);
  if (!property) throw new Error('Choose a property.');
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new Error('Enter the amount received.');
  if (!isISODate(input.receivedDate)) throw new Error('Enter the date received.');
  if (input.receivedDate > todayISO()) throw new Error('The received date cannot be in the future.');
  const { allocations } = allocatePayment(property, state.payments, input.amount, input.keys || [], todayISO(), { excludePaymentId: existing?.id || null });
  const total = allocations.reduce((s, a) => s + a.amount, 0);
  if (total !== input.amount) throw new Error('Allocation error: amounts do not reconcile.');
  const ts = nowIso();
  return {
    id: existing?.id || uid(),
    propertyId: property.id,
    amount: input.amount,
    receivedDate: input.receivedDate,
    method: input.method === 'cash' ? 'cash' : 'bank',
    reference: (input.reference || '').trim(),
    note: (input.note || '').trim(),
    allocations,
    shares: computeShares(input.amount, property, state.settings.members),
    status: existing?.status || 'active',
    createdAt: existing?.createdAt || ts,
    updatedAt: ts,
  };
}

/** Preview of allocation and shares without saving. */
export function previewPayment(input, excludePaymentId = null) {
  const property = state.properties.find((p) => p.id === input.propertyId);
  if (!property || !Number.isInteger(input.amount) || input.amount <= 0) return null;
  const res = allocatePayment(property, state.payments, input.amount, input.keys || [], todayISO(), { excludePaymentId });
  return { ...res, shares: computeShares(input.amount, property, state.settings.members) };
}

export async function recordPayment(input) {
  const payment = buildPayment(input);
  const summary = `Received ${formatMoney(payment.amount)} · ${propName(payment.propertyId)} · ${monthsText(payment.allocations)}`;
  const prefs = { ...state.settings.preferences, lastMethod: payment.method };
  await commit(
    [{ store: 'payments', type: 'put', value: payment }, ...settingsOpsFor({ backup: bumpBackupCounters(1), preferences: prefs })],
    [logEntry('payment.create', 'payment', payment.id, summary, { amount: payment.amount, allocations: payment.allocations })],
    () => {
      state.payments = [payment, ...state.payments].sort(paymentSort);
    },
    { type: 'payment', id: payment.id },
  );
  return payment;
}

export async function updatePayment(id, input) {
  const existing = state.payments.find((p) => p.id === id);
  if (!existing) throw new Error('Payment not found');
  const payment = buildPayment({ ...input, propertyId: input.propertyId || existing.propertyId }, existing);
  await commit(
    [{ store: 'payments', type: 'put', value: payment }, ...settingsOpsFor({ backup: bumpBackupCounters() })],
    [logEntry('payment.update', 'payment', id, `Edited payment · ${propName(payment.propertyId)}: ${formatMoney(existing.amount)} → ${formatMoney(payment.amount)}`, {
      before: { amount: existing.amount, receivedDate: existing.receivedDate, method: existing.method, reference: existing.reference, allocations: existing.allocations },
      after: { amount: payment.amount, receivedDate: payment.receivedDate, method: payment.method, reference: payment.reference, allocations: payment.allocations },
    })],
    () => {
      state.payments = state.payments.map((p) => (p.id === id ? payment : p)).sort(paymentSort);
    },
    { type: 'payment', id },
  );
  return payment;
}

export async function reversePayment(id, reason) {
  const existing = state.payments.find((p) => p.id === id);
  if (!existing || existing.status === 'reversed') return existing;
  const next = { ...existing, status: 'reversed', reversedAt: nowIso(), reversalReason: (reason || '').trim(), updatedAt: nowIso() };
  await commit(
    [{ store: 'payments', type: 'put', value: next }, ...settingsOpsFor({ backup: bumpBackupCounters() })],
    [logEntry('payment.reverse', 'payment', id, `Reversed payment ${formatMoney(existing.amount)} · ${propName(existing.propertyId)}${reason ? ` — ${reason}` : ''}`)],
    () => {
      state.payments = state.payments.map((p) => (p.id === id ? next : p));
    },
    { type: 'payment', id },
  );
  return next;
}

export async function restorePayment(id) {
  const existing = state.payments.find((p) => p.id === id);
  if (!existing || existing.status !== 'reversed') return existing;
  // Re-allocate in case other payments now cover the original months.
  const rebuilt = buildPayment({
    propertyId: existing.propertyId,
    amount: existing.amount,
    receivedDate: existing.receivedDate,
    method: existing.method,
    reference: existing.reference,
    note: existing.note,
    keys: existing.allocations.map((a) => a.key),
  }, { ...existing, status: 'active' });
  const next = { ...rebuilt, status: 'active', reversedAt: null, reversalReason: '' };
  await commit(
    [{ store: 'payments', type: 'put', value: next }, ...settingsOpsFor({ backup: bumpBackupCounters() })],
    [logEntry('payment.restore', 'payment', id, `Restored reversed payment ${formatMoney(existing.amount)} · ${propName(existing.propertyId)}`)],
    () => {
      state.payments = state.payments.map((p) => (p.id === id ? next : p));
    },
    { type: 'payment', id },
  );
  return next;
}

/** Undo a payment recorded moments ago (removes it; the activity log keeps a record). */
export async function undoPayment(id) {
  const existing = state.payments.find((p) => p.id === id);
  if (!existing) return;
  const ageMs = Date.now() - new Date(existing.createdAt).getTime();
  if (ageMs > 5 * 60 * 1000) throw new Error('Too late to undo. Reverse the payment instead.');
  const b = { ...state.settings.backup, paymentsSinceBackup: Math.max(0, (state.settings.backup.paymentsSinceBackup || 0) - 1) };
  await commit(
    [{ store: 'payments', type: 'delete', key: id }, ...settingsOpsFor({ backup: b })],
    [logEntry('payment.undo', 'payment', id, `Undid payment ${formatMoney(existing.amount)} · ${propName(existing.propertyId)} right after recording`, { payment: existing })],
    () => {
      state.payments = state.payments.filter((p) => p.id !== id);
    },
    { type: 'payment', id },
  );
}

/* ------------------------------------------------------------------ */
/* Transfers to family members                                         */
/* ------------------------------------------------------------------ */

export async function recordTransfer(input) {
  const valid = [...state.settings.members.filter((m) => !m.isMe).map((m) => m.id), OTHERS_ID];
  if (!valid.includes(input.memberId)) throw new Error('Choose who received the transfer.');
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new Error('Enter the amount transferred.');
  if (!isISODate(input.date)) throw new Error('Enter the transfer date.');
  const ts = nowIso();
  const t = {
    id: uid(),
    memberId: input.memberId,
    amount: input.amount,
    date: input.date,
    method: input.method === 'cash' ? 'cash' : 'bank',
    reference: (input.reference || '').trim(),
    note: (input.note || '').trim(),
    status: 'active',
    createdAt: ts,
    updatedAt: ts,
  };
  const member = state.settings.members.find((m) => m.id === t.memberId) || { id: OTHERS_ID };
  await commit(
    [{ store: 'transfers', type: 'put', value: t }, ...settingsOpsFor({ backup: bumpBackupCounters() })],
    [logEntry('transfer.create', 'transfer', t.id, `Transferred ${formatMoney(t.amount)} to ${memberLabel(member)}`)],
    () => {
      state.transfers = [t, ...state.transfers].sort((a, b) => (b.date === a.date ? String(b.createdAt).localeCompare(String(a.createdAt)) : b.date.localeCompare(a.date)));
    },
    { type: 'transfer', id: t.id },
  );
  return t;
}

export async function reverseTransfer(id, reason) {
  const t = state.transfers.find((x) => x.id === id);
  if (!t || t.status === 'reversed') return;
  const next = { ...t, status: 'reversed', reversedAt: nowIso(), reversalReason: (reason || '').trim(), updatedAt: nowIso() };
  const member = state.settings.members.find((m) => m.id === t.memberId) || { id: OTHERS_ID };
  await commit(
    [{ store: 'transfers', type: 'put', value: next }, ...settingsOpsFor({ backup: bumpBackupCounters() })],
    [logEntry('transfer.reverse', 'transfer', id, `Reversed transfer of ${formatMoney(t.amount)} to ${memberLabel(member)}${reason ? ` — ${reason}` : ''}`)],
    () => {
      state.transfers = state.transfers.map((x) => (x.id === id ? next : x));
    },
    { type: 'transfer', id },
  );
}

/* ------------------------------------------------------------------ */
/* Settings                                                             */
/* ------------------------------------------------------------------ */

export async function updateSettings(patch, summary = null, { silent = false } = {}) {
  const keys = Object.keys(patch);
  for (const k of keys) {
    const cur = state.settings[k];
    state.settings[k] = cur && typeof cur === 'object' && !Array.isArray(cur) && patch[k] && typeof patch[k] === 'object' && !Array.isArray(patch[k])
      ? { ...cur, ...patch[k] }
      : patch[k];
  }
  const logs = summary ? [logEntry('settings.update', 'settings', keys.join(','), summary)] : [];
  await db.write([...settingsOps(keys), ...logs.map((l) => ({ store: 'log', type: 'put', value: l }))]);
  if (logs.length) state.log = [...logs, ...state.log];
  if (!silent) notify({ type: 'settings', keys });
}

/** Save family members & distribution confirmation; optionally recalculate past payments. */
export async function saveDistribution({ members, statement, recalculatePast = false }) {
  state.settings.members = members;
  state.settings.distribution = { confirmed: true, confirmedAt: nowIso(), statement };
  const ops = settingsOps(['members', 'distribution']);
  const logs = [logEntry('distribution.confirm', 'settings', 'members', `Confirmed distribution: ${members.map((m) => `${memberLabel(m)} ${m.weight / 100}`).join(', ')}`)];
  let recalculated = [];
  if (recalculatePast) {
    recalculated = state.payments.map((p) => {
      const property = state.properties.find((x) => x.id === p.propertyId);
      return { ...p, shares: computeShares(p.amount, property, members) };
    });
    ops.push(...recalculated.map((p) => ({ store: 'payments', type: 'put', value: p })));
    logs.push(logEntry('distribution.recalculate', 'payments', 'all', `Recalculated shares for ${recalculated.length} past payments`));
  }
  await commit(ops, logs, () => {
    if (recalculatePast) state.payments = recalculated.sort(paymentSort);
  }, { type: 'settings' });
}

/** Recalculate stored shares (e.g. after changing a property's ownership). */
export async function recalculateShares(propertyId = null) {
  const updated = state.payments
    .filter((p) => !propertyId || p.propertyId === propertyId)
    .map((p) => ({ ...p, shares: computeShares(p.amount, state.properties.find((x) => x.id === p.propertyId), state.settings.members) }));
  await commit(
    updated.map((p) => ({ store: 'payments', type: 'put', value: p })),
    [logEntry('distribution.recalculate', 'payments', propertyId || 'all', `Recalculated shares for ${updated.length} payment${updated.length === 1 ? '' : 's'}${propertyId ? ` of ${propName(propertyId)}` : ''}`)],
    () => {
      const map = new Map(updated.map((p) => [p.id, p]));
      state.payments = state.payments.map((p) => map.get(p.id) || p);
    },
    { type: 'payments' },
  );
  return updated.length;
}

export async function markBackupConfirmed(fileName, encrypted) {
  const b = { ...state.settings.backup, lastConfirmedAt: nowIso(), lastFileName: fileName, lastEncrypted: !!encrypted, paymentsSinceBackup: 0, changesSinceBackup: 0 };
  state.settings.backup = b;
  const log = logEntry('backup.export', 'backup', fileName, `Backup saved (${encrypted ? 'password-protected' : 'standard'}): ${fileName}`);
  await db.write([...settingsOps(['backup']), { store: 'log', type: 'put', value: log }]);
  state.log = [log, ...state.log];
  notify({ type: 'settings', keys: ['backup'] });
}

/* ------------------------------------------------------------------ */
/* Automations, snapshots, restore                                     */
/* ------------------------------------------------------------------ */

/** Apply approved automatic increases and take a daily local snapshot. */
export async function runAutomations(today = todayISO()) {
  const applied = [];
  for (const p of state.properties) {
    const res = autoApplyIncreases(p, today, nowIso());
    if (res.applied.length) {
      await replaceProperty(res.property, logEntry('rent.increase.auto', 'property', p.id,
        `Automatic increase for ${p.name}: ${res.applied.map((a) => `${formatMoney(a.fromAmount)} → ${formatMoney(a.toAmount)} (${formatDate(a.date)})`).join('; ')}`));
      applied.push({ property: res.property, steps: res.applied });
    }
  }
  if ((state.properties.length || state.payments.length) && state.settings.meta.lastSnapshotDate !== today) {
    await createSnapshot('Daily automatic snapshot');
    state.settings.meta = { ...state.settings.meta, lastSnapshotDate: today };
    await db.write(settingsOps(['meta']));
  }
  return applied;
}

function exportableData() {
  return {
    properties: state.properties,
    payments: state.payments,
    transfers: state.transfers,
    log: state.log,
    settings: stripDeviceSettings(state.settings),
  };
}

export function getExportData() {
  return exportableData();
}

const MAX_SNAPSHOTS = 10;

export async function createSnapshot(reason) {
  const snap = {
    id: uid(),
    createdAt: nowIso(),
    reason,
    counts: { properties: state.properties.length, payments: state.payments.length, transfers: state.transfers.length },
    data: structuredClone(exportableData()),
  };
  const all = (await db.getAll('snapshots')).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const remove = all.slice(MAX_SNAPSHOTS - 1);
  await db.write([{ store: 'snapshots', type: 'put', value: snap }, ...remove.map((s) => ({ store: 'snapshots', type: 'delete', key: s.id }))]);
  return snap;
}

export async function listSnapshots() {
  return (await db.getAll('snapshots')).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Replace all data with a verified backup (a safety snapshot is taken first). */
export async function replaceAllData(data, { source = 'backup file', snapshotFirst = true } = {}) {
  if (snapshotFirst && (state.properties.length || state.payments.length)) {
    await createSnapshot(`Before restoring from ${source}`);
  }
  const keepDevice = { security: state.settings.security, appearance: state.settings.appearance };
  const settings = mergeSettings({ ...data.settings, ...keepDevice });
  settings.setupComplete = true;
  settings.backup = { ...settings.backup, paymentsSinceBackup: 0, changesSinceBackup: 0 };
  const payments = data.payments.map((p) => {
    if (p.shares) return p;
    const property = data.properties.find((x) => x.id === p.propertyId);
    return { ...p, shares: computeShares(p.amount, property, settings.members) };
  });
  const restoreLog = logEntry('backup.restore', 'backup', source, `Restored ${data.properties.length} properties, ${data.payments.length} payments and ${data.transfers.length} transfers from ${source}`);
  const ops = [
    { store: 'properties', type: 'clear' },
    { store: 'payments', type: 'clear' },
    { store: 'transfers', type: 'clear' },
    { store: 'log', type: 'clear' },
    { store: 'settings', type: 'clear' },
    ...data.properties.map((v) => ({ store: 'properties', type: 'put', value: v })),
    ...payments.map((v) => ({ store: 'payments', type: 'put', value: v })),
    ...data.transfers.map((v) => ({ store: 'transfers', type: 'put', value: v })),
    ...data.log.map((v) => ({ store: 'log', type: 'put', value: v })),
    { store: 'log', type: 'put', value: restoreLog },
    ...Object.entries(settings).map(([key, value]) => ({ store: 'settings', type: 'put', value: { key, value } })),
  ];
  await db.write(ops);
  await init();
  notify({ type: 'restore' });
}

/** Erase everything on this device (used by "Erase all data"). */
export async function eraseAll() {
  await db.write(['properties', 'payments', 'transfers', 'log', 'settings', 'snapshots'].map((s) => ({ store: s, type: 'clear' })));
  state.properties = [];
  state.payments = [];
  state.transfers = [];
  state.log = [];
  state.settings = structuredClone(DEFAULT_SETTINGS);
  state.settings.meta.createdAt = nowIso();
  await db.write(settingsOps(['meta']));
  notify({ type: 'restore' });
}

export function describeIncreaseTerms(p) {
  const inc = p.increase;
  if (!inc || inc.type === 'none') return 'No annual increase';
  return `${inc.type === 'percent' ? formatPercentBp(inc.value) : formatMoney(inc.value)} yearly`;
}
