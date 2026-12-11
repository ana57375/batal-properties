// Rent schedule and annual increase logic for a single property (pure functions).
import { applyBasisPoints, splitByWeights } from './money.js';
import {
  addMonths, addYears, diffDays, dueDateFor, monthOf, isISODate, isMonthKey, monthDiff, monthRange,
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

/* ---------------- Payment frequency ----------------
 * Rent amounts in the history are per payment: per month for monthly tenants,
 * per quarter for quarterly tenants, and so on. Charges are still tracked month by month
 * (the payment amount is split exactly across the months of its period), and every month
 * of a period shares the period's due date.
 */
export const FREQUENCIES = [
  { months: 1, label: 'Monthly', rentLabel: 'Monthly rent', per: '/month', short: 'month' },
  { months: 3, label: 'Quarterly', rentLabel: 'Rent per quarter', per: '/quarter', short: 'quarter' },
  { months: 6, label: 'Every 6 months', rentLabel: 'Rent per 6 months', per: '/6 months', short: '6 months' },
  { months: 12, label: 'Yearly', rentLabel: 'Yearly rent', per: '/year', short: 'year' },
];

export function frequencyOf(property) {
  const f = Number(property?.frequency) || 1;
  return [1, 3, 6, 12].includes(f) ? f : 1;
}

function freqInfo(property) {
  return FREQUENCIES.find((x) => x.months === frequencyOf(property));
}

export function rentLabel(property) {
  return freqInfo(property).rentLabel;
}

export function shortRentLabel(property) {
  return { 1: 'Monthly rent', 3: 'Quarterly rent', 6: '6-month rent', 12: 'Yearly rent' }[frequencyOf(property)];
}

export function perLabel(property) {
  return freqInfo(property).per;
}

export function frequencyLabel(property) {
  return freqInfo(property).label;
}

/** First month of the payment period that contains `month`. */
export function periodStartOf(property, month) {
  const f = frequencyOf(property);
  if (f === 1) return month;
  const anchor = isMonthKey(property.periodStart) ? property.periodStart : property.trackingStart;
  const k = Math.floor(monthDiff(anchor, month) / f);
  return addMonths(anchor, k * f);
}

export function periodMonths(property, month) {
  const start = periodStartOf(property, month);
  return monthRange(start, addMonths(start, frequencyOf(property) - 1));
}

/** Month in which the period's payment is due (start of period = in advance, or its last month). */
export function periodDueMonth(property, month) {
  const start = periodStartOf(property, month);
  return property.dueTiming === 'end' ? addMonths(start, frequencyOf(property) - 1) : start;
}

/** Due date of a rent month (all months of a payment period share one due date). */
export function chargeDueDate(property, month) {
  return dueDateFor(periodDueMonth(property, month), property.dueDay);
}

/** Payment amount (per payment period) effective in a month. Months before the first entry use the first amount. */
export function paymentAmountAt(property, month) {
  const hist = sortedHistory(property);
  if (hist.length === 0) return 0;
  let amount = hist[0].amount;
  for (const h of hist) {
    if (h.effectiveFrom <= month) amount = h.amount;
    else break;
  }
  return amount;
}

/** Rent charged for one month. For non-monthly payments the period amount is split exactly over its months. */
export function rentForMonth(property, month) {
  const f = frequencyOf(property);
  if (f === 1) return paymentAmountAt(property, month);
  const start = periodStartOf(property, month);
  const parts = splitByWeights(paymentAmountAt(property, start), Array(f).fill(1));
  return parts[monthDiff(start, month)];
}

/** Current payment amount (per month, quarter, … depending on the frequency). */
export function currentRent(property, today) {
  return paymentAmountAt(property, periodStartOf(property, monthOf(today)));
}

/** First rent month (period start) whose due date falls on or after the given date. */
export function effectiveMonthForDate(property, iso) {
  const f = frequencyOf(property);
  let m = periodStartOf(property, monthOf(iso));
  for (let i = 0; i < 3; i += 1) {
    if (dueDateFor(periodDueMonth(property, m), property.dueDay) >= iso) return m;
    m = addMonths(m, f);
  }
  return m;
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
  const fromAmount = paymentAmountAt(property, effectiveMonth);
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
  const fromAmount = paymentAmountAt(property, effectiveFrom);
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
    previousAmount: paymentAmountAt(property, effectiveFrom),
    effectiveFrom,
    kind: 'change',
    note,
    createdAt: nowIso,
  };
  return { ...property, rentHistory: [...(property.rentHistory || []), entry], updatedAt: nowIso };
}
