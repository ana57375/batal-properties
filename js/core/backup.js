// Backup files: plain JSON with a SHA-256 checksum, optionally encrypted with a password.
// Restoring checks the checksum and every record before anything is replaced.
// Backups from the earlier version of the app are converted automatically.
import { sha256Hex, canonicalJSON, ENCRYPTED_FORMAT, decryptText } from './crypto.js';
import { isMonthKey, isISODate, timestampForFilename } from './dates.js';
import { convertLegacy } from './legacy.js';

export const BACKUP_FORMAT = 'batal-properties-backup';
export const BACKUP_VERSION = 3;

export function backupData(state) {
  return {
    settings: { members: state.settings.members },
    properties: state.properties,
    payments: state.payments,
    adjustments: state.adjustments,
  };
}

export async function buildBackup(state, now = new Date()) {
  const data = backupData(state);
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    app: 'Batal Properties',
    exportedAt: now.toISOString(),
    counts: { properties: data.properties.length, payments: data.payments.length, adjustments: data.adjustments.length },
    checksum: { algorithm: 'SHA-256', value: await sha256Hex(canonicalJSON(data)) },
    data,
  };
}

export function backupFileName(now = new Date(), encrypted = false) {
  return `Batal-Properties-Backup_${timestampForFilename(now)}${encrypted ? '_protected' : ''}.json`;
}

export function isEncrypted(obj) {
  return obj?.format === ENCRYPTED_FORMAT;
}

/** Parse a backup file. Returns { data, exportedAt, converted, warnings }. Throws a readable error. */
export async function readBackup(text, { password = null, today }) {
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    throw new Error('This file is not a Batal Properties backup.');
  }
  if (isEncrypted(obj)) {
    if (!password) {
      const err = new Error('This backup is protected with a password.');
      err.needsPassword = true;
      throw err;
    }
    try {
      obj = JSON.parse(await decryptText(obj, password));
    } catch (e) {
      throw new Error(e.message.startsWith('Wrong password') ? e.message : 'This backup could not be opened.');
    }
  }
  if (obj?.format !== BACKUP_FORMAT || !obj.data || !obj.checksum?.value) throw new Error('This file is not a Batal Properties backup.');
  const sum = await sha256Hex(canonicalJSON(obj.data));
  if (sum !== obj.checksum.value) throw new Error('This backup has been changed or damaged, so it was not restored.');

  if (obj.version === BACKUP_VERSION) {
    const errors = validateData(obj.data);
    if (errors.length) throw new Error(`This backup has invalid records: ${errors[0]}`);
    return { data: obj.data, exportedAt: obj.exportedAt, converted: false, warnings: [] };
  }
  if (obj.version === 1 || obj.version === 2) {
    const converted = convertLegacy(obj.data, today);
    const data = {
      settings: converted.settings, properties: converted.properties, payments: converted.payments, adjustments: converted.adjustments,
    };
    const errors = validateData(data);
    if (errors.length) throw new Error(`This backup has invalid records: ${errors[0]}`);
    return { data, exportedAt: obj.exportedAt, converted: true, warnings: converted.warnings };
  }
  throw new Error('This backup was made by a newer version of the app. Update the app first.');
}

export function validateData(data) {
  const errors = [];
  const members = data?.settings?.members;
  if (!Array.isArray(members) || !members.length) errors.push('family members are missing');
  else if (members.some((m) => !m.id || !Number.isInteger(m.weight) || m.weight < 0)) errors.push('a family member is invalid');
  const memberIds = new Set((members || []).map((m) => m.id));
  if (!Array.isArray(data?.properties) || !Array.isArray(data?.payments) || !Array.isArray(data?.adjustments)) {
    errors.push('records are missing');
    return errors;
  }
  const propIds = new Set();
  for (const p of data.properties) {
    if (!p.id || !p.name || !isMonthKey(p.startMonth) || ![1, 3, 6, 12].includes(p.every) || !Array.isArray(p.rents)
      || p.rents.some((r) => !isMonthKey(r.from) || !Number.isInteger(r.amount) || r.amount < 0)
      || (p.endMonth && !isMonthKey(p.endMonth))) {
      errors.push(`property "${p.name || p.id}"`);
    }
    propIds.add(p.id);
  }
  const seen = new Set();
  for (const pay of data.payments) {
    if (!propIds.has(pay.propertyId) || !isMonthKey(pay.month) || !isISODate(pay.date) || !Number.isInteger(pay.amount) || pay.amount <= 0) {
      errors.push(`payment ${pay.id}`);
    }
    const key = `${pay.propertyId}|${pay.month}`;
    if (seen.has(key)) errors.push(`duplicate payment ${key}`);
    seen.add(key);
  }
  for (const a of data.adjustments) {
    if (!a.id || !memberIds.has(a.memberId) || !isMonthKey(a.month) || !Number.isInteger(a.amount) || a.amount === 0) errors.push(`adjustment ${a.id}`);
  }
  return errors;
}
