// Backup building, integrity verification and (optional) encryption.
import { canonicalJSON, sha256Hex, encryptText, decryptText, ENCRYPTED_FORMAT } from './crypto.js';
import { isISODate, isMonthKey, timestampForFilename } from './dates.js';
import { OPENING } from './ledger.js';

export const BACKUP_FORMAT = 'batal-properties-backup';
export const BACKUP_VERSION = 2;

/** Settings keys that are device-specific and never leave the device. */
const DEVICE_ONLY_SETTINGS = ['security'];

export function stripDeviceSettings(settings) {
  const copy = { ...settings };
  for (const k of DEVICE_ONLY_SETTINGS) delete copy[k];
  return copy;
}

export async function buildBackup({ properties, payments, transfers, adjustments = [], months = [], log, settings }, { appVersion = '1.1.0', now = new Date() } = {}) {
  const data = {
    properties,
    payments,
    transfers,
    adjustments,
    months,
    log,
    settings: stripDeviceSettings(settings),
  };
  const checksum = await sha256Hex(canonicalJSON(data));
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    app: 'Batal Properties',
    appVersion,
    exportedAt: now.toISOString(),
    counts: {
      properties: properties.length,
      payments: payments.length,
      transfers: transfers.length,
      adjustments: adjustments.length,
      closedMonths: months.filter((m) => m.status === 'closed').length,
      log: log.length,
    },
    checksum: { algorithm: 'SHA-256', value: checksum },
    data,
  };
}

export function backupFileName(now = new Date(), encrypted = false) {
  return `Batal-Properties-Backup_${timestampForFilename(now)}${encrypted ? '_encrypted' : ''}.json`;
}

export function isEncryptedBackup(obj) {
  return obj?.format === ENCRYPTED_FORMAT;
}

export async function encryptBackup(backup, password) {
  return encryptText(JSON.stringify(backup), password, {
    app: 'Batal Properties',
    exportedAt: backup.exportedAt,
    note: 'Password-protected backup. Restore it in Batal Properties → More → Backup.',
  });
}

export async function decryptBackup(envelope, password) {
  const text = await decryptText(envelope, password);
  return JSON.parse(text);
}

/**
 * Verify a backup before restoring: format, checksum and record-level consistency.
 * Returns { ok, errors, warnings, counts }.
 */
export async function verifyBackup(obj) {
  const errors = [];
  const warnings = [];
  if (!obj || typeof obj !== 'object') return { ok: false, errors: ['The file is not valid JSON.'], warnings, counts: null };
  if (obj.format !== BACKUP_FORMAT) return { ok: false, errors: ['This file is not a Batal Properties backup.'], warnings, counts: null };
  if (typeof obj.version !== 'number' || obj.version > BACKUP_VERSION) {
    errors.push(`Backup version ${obj.version} is newer than this app supports. Update the app first.`);
  }
  const d = obj.data;
  if (!d || !Array.isArray(d.properties) || !Array.isArray(d.payments) || !Array.isArray(d.transfers) || !Array.isArray(d.log) || typeof d.settings !== 'object') {
    errors.push('The backup is missing required sections.');
    return { ok: false, errors, warnings, counts: null };
  }
  if (obj.version >= 2 && (!Array.isArray(d.adjustments) || !Array.isArray(d.months))) {
    errors.push('The backup is missing the monthly settlement sections.');
    return { ok: false, errors, warnings, counts: null };
  }
  if (obj.version < 2) warnings.push('Older backup format: transfers will be assigned to the month of their date; there are no adjustments.');
  if (!obj.checksum?.value) {
    errors.push('The backup has no integrity checksum.');
  } else {
    const actual = await sha256Hex(canonicalJSON(d));
    if (actual !== obj.checksum.value) errors.push('Integrity check failed: the file was modified or damaged after it was saved.');
  }
  const ids = new Set();
  const dup = (id, what) => {
    if (!id) {
      errors.push(`A ${what} record has no id.`);
      return;
    }
    if (ids.has(id)) errors.push(`Duplicate id found (${what}).`);
    ids.add(id);
  };
  const propIds = new Set();
  for (const p of d.properties) {
    dup(p.id, 'property');
    propIds.add(p.id);
    if (!p.name) errors.push('A property has no name.');
    if (!Array.isArray(p.rentHistory) || p.rentHistory.length === 0) errors.push(`Property "${p.name}" has no rent amount.`);
    else if (p.rentHistory.some((h) => !Number.isInteger(h.amount) || !isMonthKey(h.effectiveFrom))) errors.push(`Property "${p.name}" has an invalid rent history entry.`);
    if (!isMonthKey(p.trackingStart)) errors.push(`Property "${p.name}" has an invalid tracking start month.`);
    if (!(p.dueDay >= 1 && p.dueDay <= 31)) errors.push(`Property "${p.name}" has an invalid due day.`);
  }
  const members = d.settings.members || [];
  const memberIds = new Set(members.map((m) => m.id));
  memberIds.add('others');
  for (const pay of d.payments) {
    dup(pay.id, 'payment');
    if (!propIds.has(pay.propertyId)) errors.push('A payment refers to a property that is not in the backup.');
    if (!Number.isInteger(pay.amount) || pay.amount <= 0) errors.push('A payment has an invalid amount.');
    if (!isISODate(pay.receivedDate)) errors.push('A payment has an invalid date.');
    const allocSum = (pay.allocations || []).reduce((s, a) => s + a.amount, 0);
    if (allocSum !== pay.amount) errors.push(`Payment of ${pay.amount / 100} EGP on ${pay.receivedDate} does not reconcile with its months.`);
    if ((pay.allocations || []).some((a) => a.key !== OPENING && !isMonthKey(a.key))) errors.push('A payment has an invalid month.');
    for (const a of pay.allocations || []) {
      if (a.shares) {
        const t = Object.values(a.shares.members || {}).reduce((x, y) => x + y, 0) + (a.shares.others || 0);
        if (t !== a.amount) errors.push(`Shares of the payment on ${pay.receivedDate} do not add up for ${a.key}.`);
      }
    }
    if (pay.shares) {
      const s = Object.values(pay.shares.members || {}).reduce((a, b) => a + b, 0) + (pay.shares.others || 0);
      if (s !== pay.amount) errors.push(`Shares of the payment on ${pay.receivedDate} do not add up to the amount received.`);
    } else {
      warnings.push('Some payments have no stored shares; they will be recalculated.');
    }
  }
  for (const t of d.transfers) {
    dup(t.id, 'transfer');
    if (!memberIds.has(t.memberId)) errors.push('A transfer refers to an unknown family member.');
    if (!Number.isInteger(t.amount) || t.amount <= 0) errors.push('A transfer has an invalid amount.');
    if (!isISODate(t.date)) errors.push('A transfer has an invalid date.');
    if (t.month !== undefined && !isMonthKey(t.month)) errors.push('A transfer has an invalid rental month.');
  }
  for (const a of d.adjustments || []) {
    dup(a.id, 'adjustment');
    if (!isMonthKey(a.month)) errors.push('An adjustment has an invalid rental month.');
    if (!Number.isInteger(a.amount) || a.amount <= 0) errors.push('An adjustment has an invalid amount.');
    if ((a.fromMemberId && !memberIds.has(a.fromMemberId)) || (a.toMemberId && !memberIds.has(a.toMemberId))) errors.push('An adjustment refers to an unknown family member.');
  }
  for (const m of d.months || []) {
    if (!isMonthKey(m.month)) errors.push('A month record is invalid.');
  }
  if (members.length !== 4) warnings.push('Family members are not fully configured in this backup.');
  const counts = {
    properties: d.properties.length,
    archived: d.properties.filter((p) => p.archived).length,
    payments: d.payments.length,
    transfers: d.transfers.length,
    adjustments: (d.adjustments || []).filter((a) => a.status !== 'deleted').length,
    closedMonths: (d.months || []).filter((m) => m.status === 'closed').length,
    log: d.log.length,
    members: members.map((m) => m.name).filter(Boolean),
    exportedAt: obj.exportedAt,
  };
  return { ok: errors.length === 0, errors: [...new Set(errors)], warnings: [...new Set(warnings)], counts };
}

/** Parse file text into an object; reports friendly errors. */
export function parseBackupText(text) {
  try {
    return JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    throw new Error('The selected file is not a valid backup (JSON could not be read).');
  }
}
