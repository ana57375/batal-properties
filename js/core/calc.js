// Pure calculations for the monthly view. No storage, no DOM.
// Money is always in integer piasters (1 EGP = 100), so totals and shares add up exactly.
import { splitByWeights, formatParts, applyBasisPoints } from './money.js';
import {
  addMonths, monthDiff, monthOf, isMonthKey, isISODate, diffDays,
} from './dates.js';

export const SCHEDULES = [
  { months: 1, label: 'Every month', per: 'a month' },
  { months: 3, label: 'Every 3 months', per: 'every 3 months' },
  { months: 6, label: 'Every 6 months', per: 'every 6 months' },
  { months: 12, label: 'Once a year', per: 'a year' },
];

export const DEFAULT_MEMBERS = [
  { id: 'me', name: '', role: 'You', weight: 200, isMe: true },
  { id: 'brother', name: '', role: 'Brother', weight: 200 },
  { id: 'sister1', name: '', role: 'Sister', weight: 100 },
  { id: 'sister2', name: '', role: 'Sister', weight: 100 },
];

export function everyOf(property) {
  const n = Number(property?.every) || 1;
  return [1, 3, 6, 12].includes(n) ? n : 1;
}

export function scheduleOf(property) {
  return SCHEDULES.find((s) => s.months === everyOf(property));
}

/** Rent in effect for a month (the latest change that started on or before it). */
export function rentFor(property, month) {
  const list = sortedRents(property);
  if (!list.length) return 0;
  let amount = list[0].amount;
  for (const r of list) if (r.from <= month) amount = r.amount;
  return amount;
}

export function sortedRents(property) {
  return [...(property?.rents || [])].sort((a, b) => a.from.localeCompare(b.from));
}

export function isActive(property, month) {
  if (!isMonthKey(property.startMonth) || month < property.startMonth) return false;
  return !(property.endMonth && month > property.endMonth);
}

/** Rent is due this month (monthly tenants every month; others every 3, 6 or 12 months from their first month). */
export function isDue(property, month) {
  if (!isActive(property, month)) return false;
  return monthDiff(property.startMonth, month) % everyOf(property) === 0;
}

/** The next month (on or after `month`) in which rent is due, or null if the property has stopped. */
export function nextDueMonth(property, month) {
  if (!isMonthKey(property.startMonth)) return null;
  let m = month < property.startMonth ? property.startMonth : month;
  const every = everyOf(property);
  const off = monthDiff(property.startMonth, m) % every;
  if (off) m = addMonths(m, every - off);
  if (property.endMonth && m > property.endMonth) return null;
  return m;
}

export const paymentId = (propertyId, month) => `${propertyId}|${month}`;

/** Total parts of the family, e.g. 6 for 2 : 2 : 1 : 1. */
export function totalParts(members) {
  return members.reduce((s, m) => s + (m.weight || 0), 0);
}

/** "2 of 6 parts" */
export function partsLabel(member, members) {
  return `${formatParts(member.weight)} of ${formatParts(totalParts(members))} parts`;
}

export function memberName(member) {
  return (member?.name || '').trim() || member?.role || 'Family member';
}

/**
 * Everything shown for one rental month, in this order:
 *   rent received + extra income − shared expenses = net distributable income
 *   each person's share = net × their parts (exact to the piaster)
 *   each person's amount = share + added − deducted
 */
export function monthSummary(data, month) {
  const {
    properties = [], payments = [], adjustments = [], items = [], settings,
  } = data;
  const members = settings?.members || [];
  const monthPayments = new Map(payments.filter((p) => p.month === month).map((p) => [p.propertyId, p]));

  const tenants = [];
  const notDue = [];
  for (const property of properties) {
    const payment = monthPayments.get(property.id) || null;
    const due = isDue(property, month);
    if (!due && !payment) {
      if (isActive(property, month)) notDue.push({ property, next: nextDueMonth(property, month) });
      continue;
    }
    const expected = due ? rentFor(property, month) : 0;
    let status = 'unpaid';
    if (payment) status = due && payment.amount < expected ? 'partial' : 'paid';
    tenants.push({ property, due, expected, payment, status, left: due ? Math.max(0, expected - (payment?.amount || 0)) : 0 });
  }

  const collected = tenants.reduce((s, t) => s + (t.payment?.amount || 0), 0);
  const expected = tenants.reduce((s, t) => s + t.expected, 0);
  const left = tenants.reduce((s, t) => s + t.left, 0);
  const dueTenants = tenants.filter((t) => t.due);
  const monthItems = items.filter((i) => i.month === month);
  const incomeItems = monthItems.filter((i) => i.kind === 'income');
  const expenseItems = monthItems.filter((i) => i.kind === 'expense');
  const income = incomeItems.reduce((s, i) => s + i.amount, 0);
  const expenses = expenseItems.reduce((s, i) => s + i.amount, 0);
  const net = collected + income - expenses;
  const shares = splitByWeights(net, members.map((m) => m.weight || 0));
  const monthAdjustments = adjustments.filter((a) => a.month === month);

  const family = members.map((member, i) => {
    const list = monthAdjustments.filter((a) => a.memberId === member.id);
    const added = list.filter((a) => a.amount > 0).reduce((s, a) => s + a.amount, 0);
    const deducted = list.filter((a) => a.amount < 0).reduce((s, a) => s - a.amount, 0);
    return {
      member, share: shares[i] || 0, added, deducted, adjustments: list, final: (shares[i] || 0) + added - deducted,
    };
  });
  const familyTotal = family.reduce((s, f) => s + f.final, 0);

  return {
    month,
    tenants,
    paidTenants: tenants.filter((t) => t.payment),
    notDue,
    collected,
    incomeItems,
    expenseItems,
    income,
    expenses,
    net,
    expected,
    left,
    dueCount: dueTenants.length,
    paidCount: dueTenants.filter((t) => t.status === 'paid').length,
    family,
    familyTotal,
    // Positive: more was added than deducted; negative: deducted money not given to anyone.
    difference: familyTotal - net,
  };
}

/** Months to list in the month picker: from the first property or payment to the latest of today and any payment. */
export function monthSpan(data, today) {
  const current = monthOf(today);
  const starts = [
    ...(data.properties || []).map((p) => p.startMonth),
    ...(data.payments || []).map((p) => p.month),
    ...(data.adjustments || []).map((a) => a.month),
    ...(data.items || []).map((i) => i.month),
  ].filter(isMonthKey);
  const first = starts.length ? starts.reduce((a, b) => (a < b ? a : b)) : current;
  const lastData = starts.length ? starts.reduce((a, b) => (a > b ? a : b)) : current;
  const last = lastData > current ? lastData : current;
  return { first: first < current ? first : current, last };
}

/* ---------------- Contract and rent increases ---------------- */

/** New rent after an increase, rounded to the nearest pound. */
export function increasedRent(rent, increase) {
  if (!increase || !increase.value) return rent;
  const raw = increase.type === 'percent' ? rent + applyBasisPoints(rent, increase.value) : rent + increase.value;
  return Math.round(raw / 100) * 100;
}

export function hasIncrease(property) {
  const inc = property?.increase;
  return !!(inc && (inc.type === 'percent' || inc.type === 'fixed') && inc.value > 0 && isISODate(inc.nextDate));
}

export const REMINDER_DAYS = 30;

/**
 * Reminders for the properties still being tracked:
 * rent increases due within 30 days (or overdue) and contracts ending within 30 days (or ended).
 */
export function propertyReminders(properties, today) {
  const current = monthOf(today);
  const out = [];
  for (const p of properties) {
    if (p.endMonth && p.endMonth < current) continue;
    if (hasIncrease(p)) {
      const days = diffDays(today, p.increase.nextDate);
      if (days <= REMINDER_DAYS) out.push({ kind: 'increase', property: p, date: p.increase.nextDate, days });
    }
    if (isISODate(p.contractEnd)) {
      const days = diffDays(today, p.contractEnd);
      if (days <= REMINDER_DAYS) out.push({ kind: 'contract', property: p, date: p.contractEnd, days });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
