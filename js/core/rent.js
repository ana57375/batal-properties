// Rent schedule and annual increase logic for a single property (pure functions).
import { applyBasisPoints } from './money.js';
import {
  addMonths, addYears, diffDays, dueDateFor, monthOf, isISODate, isMonthKey,
} from './dates.js';

export const PROPERTY_TYPES = [
  { id: 'apartment', label: 'Apartment' },
  { id: 'shop', label: 'Shop' },
  { id: 'office', label: 'Office' },
  { id: 'other', label: 'Other' },
];

export function typeLabel(type) {
  return PROPERTY_TYPES.find((t) => t.id === type)?.label || 'Other';
}

/** Rent history sorted by effective month, then by creation time (later wins). */
export function sortedHistory(property) {
  return [...(property.rentHistory || [])].sort((a, b) => {
    if (a.effectiveFrom !== b.effectiveFrom) return a.effectiveFrom < b.effectiveFrom ? -1 : 1;
    return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
  });
}

/** Monthly rent applicable to a given month. Months before the first entry use the first amount. */
export function rentForMonth(property, month) {
  const hist = sortedHistory(property);
  if (hist.length === 0) return 0;
  let amount = hist[0].amount;
  for (const h of hist) {
    if (h.effectiveFrom <= month) amount = h.amount;
    else break;
  }
  return amount;
}

export function currentRent(property, today) {
  return rentForMonth(property, monthOf(today));
}

/** First rent month whose due date falls on or after the given date. */
export function effectiveMonthForDate(property, iso) {
  const m = monthOf(iso);
  return dueDateFor(m, property.dueDay) >= iso ? m : addMonths(m, 1);
}

/** Amount after one contractual increase step. */
export function increasedAmount(amount, increase) {
  if (!increase || increase.type === 'none') return amount;
  if (increase.type === 'percent') return amount + applyBasisPoints(amount, increase.value || 0);
  if (increase.type === 'fixed') return amount + (increase.value || 0);
  return amount;
}

export function hasIncrease(property) {
  const inc = property.increase;
  return !!(inc && inc.type !== 'none' && inc.value > 0 && isISODate(inc.nextDate));
}

/**
 * Details of the next scheduled increase (pending when the date is today or past).
 */
export function upcomingIncrease(property, today) {
  if (!hasIncrease(property)) return null;
  const date = property.increase.nextDate;
  const effectiveMonth = effectiveMonthForDate(property, date);
  const fromAmount = rentForMonth(property, effectiveMonth);
  const toAmount = increasedAmount(fromAmount, property.increase);
  return {
    date,
    effectiveMonth,
    fromAmount,
    toAmount,
    delta: toAmount - fromAmount,
    daysUntil: diffDays(today, date),
    pending: date <= today,
    mode: property.increase.mode || 'manual',
  };
}

/** Last month for which rent is charged (contract end / archive date), or null when open-ended. */
export function lastChargeMonth(property) {
  let limit = null;
  const candidates = [];
  if (isISODate(property.contractEnd)) candidates.push(property.contractEnd);
  if (property.archived && isISODate(property.archivedAt)) candidates.push(property.archivedAt);
  if (candidates.length === 0) return null;
  const endDate = candidates.sort()[0];
  const m = monthOf(endDate);
  limit = dueDateFor(m, property.dueDay) <= endDate ? m : addMonths(m, -1);
  return limit;
}

export function firstChargeMonth(property) {
  return property.trackingStart;
}

/** Default next increase date: first contract anniversary that is today or later. */
export function defaultNextIncreaseDate(contractStart, today) {
  if (!isISODate(contractStart)) return null;
  let d = addYears(contractStart, 1);
  let guard = 0;
  while (d < today && guard < 200) {
    guard += 1;
    d = addYears(contractStart, 1 + guard);
  }
  return d;
}

function newId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Apply one increase step. Returns a new property object; never mutates the input.
 * `newAmount` may override the computed amount (manual confirmation with rounding).
 */
export function applyIncrease(property, { date, newAmount, note = '', nowIso = new Date().toISOString(), automatic = false } = {}) {
  const inc = upcomingIncrease(property, date || property.increase?.nextDate);
  const effDate = date || property.increase.nextDate;
  const effectiveFrom = effectiveMonthForDate(property, effDate);
  const fromAmount = rentForMonth(property, effectiveFrom);
  const toAmount = Number.isInteger(newAmount) ? newAmount : (inc ? increasedAmount(fromAmount, property.increase) : fromAmount);
  const entry = {
    id: newId(),
    amount: toAmount,
    previousAmount: fromAmount,
    effectiveFrom,
    effectiveDate: effDate,
    kind: 'increase',
    automatic,
    note,
    createdAt: nowIso,
  };
  return {
    ...property,
    rentHistory: [...(property.rentHistory || []), entry],
    increase: { ...property.increase, nextDate: addYears(property.increase.nextDate || effDate, 1) },
    updatedAt: nowIso,
  };
}

/** Skip this year's increase (no rent change); moves the next increase date one year ahead. */
export function skipIncrease(property, nowIso = new Date().toISOString()) {
  return {
    ...property,
    increase: { ...property.increase, nextDate: addYears(property.increase.nextDate, 1) },
    updatedAt: nowIso,
  };
}

/**
 * Apply every due increase for properties set to automatic mode
 * (handles several missed years by compounding one step per year).
 */
export function autoApplyIncreases(property, today, nowIso = new Date().toISOString()) {
  const applied = [];
  let p = property;
  let guard = 0;
  while (
    !p.archived
    && hasIncrease(p)
    && p.increase.mode === 'auto'
    && p.increase.nextDate <= today
    && guard < 50
  ) {
    const info = upcomingIncrease(p, today);
    p = applyIncrease(p, { date: info.date, newAmount: info.toAmount, nowIso, automatic: true, note: 'Applied automatically (approved contractual increase)' });
    applied.push(info);
    guard += 1;
  }
  return { property: p, applied };
}

/** Add a manual rent change effective from a month (kept in history; past payments untouched). */
export function addRentChange(property, { amount, effectiveFrom, note = '', nowIso = new Date().toISOString() }) {
  if (!Number.isInteger(amount) || amount < 0) throw new Error('Invalid rent amount');
  if (!isMonthKey(effectiveFrom)) throw new Error('Invalid effective month');
  const entry = {
    id: newId(),
    amount,
    previousAmount: rentForMonth(property, effectiveFrom),
    effectiveFrom,
    kind: 'change',
    note,
    createdAt: nowIso,
  };
  return { ...property, rentHistory: [...(property.rentHistory || []), entry], updatedAt: nowIso };
}
