// Rent ledger: expected charges, payment allocations, balances, statuses and period metrics.
import {
  addMonths, addDays, diffDays, dueDateFor, monthOf, monthRange, monthsOfYear, yearOf, isMonthKey,
} from './dates.js';
import {
  rentForMonth, lastChargeMonth, chargeDueDate, frequencyOf, periodMonths,
} from './rent.js';

export const OPENING = 'opening';

export function isActivePayment(p) {
  return p && p.status !== 'reversed';
}

export function paymentsFor(propertyId, payments, excludePaymentId = null) {
  return payments.filter((p) => p.propertyId === propertyId && isActivePayment(p) && p.id !== excludePaymentId);
}

export function allocationTotals(payments) {
  const map = new Map();
  for (const p of payments) {
    for (const a of p.allocations || []) {
      map.set(a.key, (map.get(a.key) || 0) + a.amount);
    }
  }
  return map;
}

function openingCharge(property) {
  if (!(property.openingBalance > 0)) return null;
  const month = addMonths(property.trackingStart, -1);
  return {
    key: OPENING,
    month: null,
    label: 'Previous balance',
    due: dueDateFor(month, property.dueDay),
    expected: property.openingBalance,
  };
}

/** Months for which rent is charged, from tracking start up to `throughMonth` (inclusive). */
export function chargeMonths(property, throughMonth) {
  const last = lastChargeMonth(property);
  const end = last && last < throughMonth ? last : throughMonth;
  return monthRange(property.trackingStart, end);
}

export function chargesForProperty(property, throughMonth, { includeOpening = true } = {}) {
  const list = [];
  const opening = includeOpening ? openingCharge(property) : null;
  if (opening) list.push(opening);
  for (const month of chargeMonths(property, throughMonth)) {
    list.push({
      key: month,
      month,
      label: month,
      due: chargeDueDate(property, month),
      expected: rentForMonth(property, month),
    });
  }
  return list;
}

export function chargeStatus(expected, paid) {
  if (expected <= 0) return paid > 0 ? 'paid' : 'none';
  if (paid >= expected) return 'paid';
  if (paid > 0) return 'partial';
  return 'unpaid';
}

/**
 * Full ledger for one property.
 * options.throughMonth - include rent months up to this month (by rent month)
 * options.dueThrough   - include everything due up to the end of this month (default: today's month)
 * options.graceDays    - days after due date before a charge counts as overdue
 * options.excludePaymentId - ignore one payment (used when editing it)
 */
export function propertyLedger(property, allPayments, today, options = {}) {
  const { throughMonth = null, dueThrough = null, graceDays = 0, excludePaymentId = null } = options;
  let generateThrough = throughMonth;
  let dueLimit = null;
  if (!throughMonth) {
    dueLimit = dueThrough || monthOf(today);
    generateThrough = addMonths(dueLimit, frequencyOf(property) - 1);
  }
  const payments = paymentsFor(property.id, allPayments, excludePaymentId);
  const alloc = allocationTotals(payments);
  const raw = chargesForProperty(property, generateThrough);
  const inScope = dueLimit ? raw.filter((c) => c.key === OPENING || monthOf(c.due) <= dueLimit) : raw;
  const charges = inScope.map((c) => {
    const paid = alloc.get(c.key) || 0;
    const outstanding = Math.max(0, c.expected - paid);
    const overdueDate = addDays(c.due, graceDays);
    const overdue = outstanding > 0 && today > overdueDate;
    return {
      ...c,
      paid,
      outstanding,
      overpaid: Math.max(0, paid - c.expected),
      status: chargeStatus(c.expected, paid),
      overdue,
      daysOverdue: overdue ? diffDays(c.due, today) : 0,
    };
  });
  const chargeKeys = new Set(charges.map((c) => c.key));
  const advances = [];
  for (const [key, amount] of alloc.entries()) {
    if (!chargeKeys.has(key) && amount !== 0) advances.push({ key, month: isMonthKey(key) ? key : null, amount });
  }
  advances.sort((a, b) => String(a.key).localeCompare(String(b.key)));
  const totals = charges.reduce(
    (t, c) => {
      t.expected += c.expected;
      t.paid += Math.min(c.paid, c.expected);
      t.outstanding += c.outstanding;
      t.overpaid += c.overpaid;
      if (c.overdue) t.overdue += c.outstanding;
      return t;
    },
    { expected: 0, paid: 0, outstanding: 0, overdue: 0, overpaid: 0 },
  );
  totals.advance = advances.reduce((s, a) => s + a.amount, 0);
  totals.credit = totals.advance + totals.overpaid;
  totals.received = payments.reduce((s, p) => s + p.amount, 0);
  return { property, charges, advances, totals, payments };
}

/** Outstanding (unpaid) amount of a key, used by the allocator for months beyond the ledger. */
function outstandingOf(property, alloc, key) {
  if (key === OPENING) return Math.max(0, (property.openingBalance || 0) - (alloc.get(OPENING) || 0));
  return Math.max(0, rentForMonth(property, key) - (alloc.get(key) || 0));
}

/**
 * Months offered when recording a payment: unpaid past months (and opening balance),
 * the current month and a few future months for advance payments.
 */
export function monthOptions(property, allPayments, today, { excludePaymentId = null, futureMonths = 3, graceDays = 0 } = {}) {
  const current = monthOf(today);
  const ledger = propertyLedger(property, allPayments, today, {
    throughMonth: addMonths(current, futureMonths),
    graceDays,
    excludePaymentId,
  });
  return ledger.charges.filter((c) => c.outstanding > 0 || (c.month && c.month >= current));
}

/** Oldest unpaid charge — together with every other unpaid month due the same day (a whole quarter, for example). */
export function defaultSelection(options) {
  const first = options.find((o) => o.outstanding > 0);
  if (!first) return options.length ? [options[0].key] : [];
  if (first.key === OPENING) return [OPENING];
  return options.filter((o) => o.outstanding > 0 && o.key !== OPENING && o.due === first.due).map((o) => o.key);
}

function keySort(a, b) {
  if (a === b) return 0;
  if (a === OPENING) return -1;
  if (b === OPENING) return 1;
  return a < b ? -1 : 1;
}

/**
 * Allocate an amount to the selected months (oldest first). Any excess flows to the
 * following unpaid months (advance payment). If the contract has ended and money is
 * still left, it stays on the last selected month as an overpayment (credit).
 */
export function allocatePayment(property, allPayments, amount, selectedKeys, today, { excludePaymentId = null } = {}) {
  if (!Number.isInteger(amount) || amount <= 0) return { allocations: [], overpaid: 0, spill: [] };
  const payments = paymentsFor(property.id, allPayments, excludePaymentId);
  const alloc = allocationTotals(payments);
  const last = lastChargeMonth(property);
  const keys = [...new Set(selectedKeys)].sort(keySort);
  if (keys.length === 0) keys.push(monthOf(today) < property.trackingStart ? property.trackingStart : monthOf(today));
  const result = new Map();
  let remaining = amount;
  const take = (key, value) => {
    result.set(key, (result.get(key) || 0) + value);
    remaining -= value;
  };
  for (const key of keys) {
    if (remaining <= 0) break;
    const out = outstandingOf(property, alloc, key);
    const t = Math.min(remaining, out);
    if (t > 0) take(key, t);
  }
  const spill = [];
  if (remaining > 0) {
    const lastSelectedMonth = [...keys].reverse().find((k) => k !== OPENING) || property.trackingStart;
    let m = keys.includes(lastSelectedMonth) ? addMonths(lastSelectedMonth, 1) : lastSelectedMonth;
    let guard = 0;
    while (remaining > 0 && guard < 600 && (!last || m <= last)) {
      const out = outstandingOf(property, alloc, m) - (result.get(m) || 0);
      const t = Math.min(remaining, Math.max(0, out));
      if (t > 0) {
        take(m, t);
        spill.push(m);
      }
      m = addMonths(m, 1);
      guard += 1;
    }
  }
  let overpaid = 0;
  if (remaining > 0) {
    overpaid = remaining;
    const target = keys[keys.length - 1];
    take(target, remaining);
  }
  const allocations = [...result.entries()]
    .map(([key, value]) => ({ key, amount: value }))
    .sort((a, b) => keySort(a.key, b.key));
  return { allocations, overpaid, spill };
}

/** Possible duplicates of a new/edited payment. */
export function findPossibleDuplicates(allPayments, candidate, { excludeId = null, windowDays = 3 } = {}) {
  const ref = (candidate.reference || '').trim().toLowerCase();
  const out = [];
  for (const p of allPayments) {
    if (!isActivePayment(p) || p.id === excludeId || p.propertyId !== candidate.propertyId) continue;
    const pref = (p.reference || '').trim().toLowerCase();
    if (ref && pref && ref === pref) {
      out.push({ payment: p, reason: 'Same transaction reference' });
      continue;
    }
    if (p.amount === candidate.amount && Math.abs(diffDays(p.receivedDate, candidate.receivedDate)) <= windowDays) {
      out.push({ payment: p, reason: `Same amount within ${windowDays} days` });
      continue;
    }
    const months = new Set((candidate.allocations || []).map((a) => a.key));
    const overlap = (p.allocations || []).some((a) => months.has(a.key));
    if (overlap && p.receivedDate === candidate.receivedDate) {
      out.push({ payment: p, reason: 'Same month recorded on the same day' });
    }
  }
  return out;
}

/** Lateness of a payment: the largest number of days after a covered month's due date (+grace). */
export function paymentLateness(payment, property, graceDays = 0) {
  if (!property) return 0;
  let worst = 0;
  for (const a of payment.allocations || []) {
    let due;
    if (a.key === OPENING) due = dueDateFor(addMonths(property.trackingStart, -1), property.dueDay);
    else if (isMonthKey(a.key)) due = chargeDueDate(property, a.key);
    else continue;
    const late = diffDays(due, payment.receivedDate);
    if (late > graceDays && late > worst) worst = late;
  }
  return worst;
}

export function isAdvancePayment(payment, property) {
  if (!property) return false;
  const recvMonth = monthOf(payment.receivedDate);
  return (payment.allocations || []).some((a) => isMonthKey(a.key) && a.key > recvMonth);
}

/* ------------------------------------------------------------------ */
/* Period metrics                                                       */
/* ------------------------------------------------------------------ */

export function periodLabel(period) {
  if (period.type === 'month') return period.month;
  if (period.type === 'year') return String(period.year);
  return 'All time';
}

/** Months used for "expected" in a period (current year is capped at the current month). */
export function periodChargeMonths(period, today, earliestMonth) {
  const current = monthOf(today);
  if (period.type === 'month') return { months: [period.month], includeOpening: false };
  if (period.type === 'year') {
    const all = monthsOfYear(period.year);
    if (period.year === yearOf(today)) return { months: all.filter((m) => m <= current), includeOpening: false, toDate: true };
    return { months: all, includeOpening: false };
  }
  return { months: monthRange(earliestMonth || current, current), includeOpening: true, toDate: true };
}

export function inPeriod(iso, period) {
  if (!iso) return false;
  if (period.type === 'month') return monthOf(iso) === period.month;
  if (period.type === 'year') return yearOf(iso) === period.year;
  return true;
}

/**
 * Dashboard metrics for a period.
 * expected/collected belong to RENTAL months (rent for the period's months and what was paid
 * toward them, whenever it was received); `received` is cash by receipt date, shown separately.
 */
export function computePeriodMetrics(state, period, today, { graceDays = 0, meId = null } = {}) {
  const { properties, payments } = state;
  const earliest = properties.reduce((m, p) => (!m || p.trackingStart < m ? p.trackingStart : m), null);
  const { months, includeOpening } = periodChargeMonths(period, today, earliest);
  const monthSet = new Set(months);
  const maxMonth = months.length ? months[months.length - 1] : monthOf(today);
  const perProperty = [];
  let expected = 0;
  let collected = 0;
  for (const property of properties) {
    const ledger = propertyLedger(property, payments, today, { throughMonth: maxMonth, graceDays });
    // Charges count in their own rental month (never by receipt or due date).
    const charges = ledger.charges.filter((c) => (c.key === OPENING ? includeOpening : monthSet.has(c.key)));
    if (charges.length === 0) continue;
    if (property.archived && !charges.some((c) => c.expected > 0)) continue;
    const pe = charges.reduce((s, c) => s + c.expected, 0);
    const pc = charges.reduce((s, c) => s + Math.min(c.paid, c.expected), 0);
    const overdue = charges.some((c) => c.overdue);
    expected += pe;
    collected += pc;
    perProperty.push({
      property,
      expected: pe,
      collected: pc,
      remaining: pe - pc,
      status: chargeStatus(pe, pc),
      overdue,
    });
  }
  const periodPayments = payments.filter((p) => isActivePayment(p) && inPeriod(p.receivedDate, period));
  const received = periodPayments.reduce((s, p) => s + p.amount, 0);
  const myShare = meId ? periodPayments.reduce((s, p) => s + (p.shares?.members?.[meId] || 0), 0) : 0;
  const statusCounts = { paid: 0, partial: 0, unpaid: 0, overdue: 0 };
  for (const pp of perProperty) {
    if (pp.status === 'paid') statusCounts.paid += 1;
    else if (pp.status === 'partial') statusCounts.partial += 1;
    else if (pp.status === 'unpaid') statusCounts.unpaid += 1;
    if (pp.overdue) statusCounts.overdue += 1;
  }
  return {
    period,
    months,
    expected,
    collected,
    remaining: expected - collected,
    received,
    myShare,
    paymentsCount: periodPayments.length,
    perProperty,
    statusCounts,
  };
}

/** Outstanding across active properties as of today (all months through the current month). */
export function outstandingSummary(state, today, { graceDays = 0 } = {}) {
  let outstanding = 0;
  let overdue = 0;
  const rows = [];
  for (const property of state.properties) {
    if (property.archived) continue;
    const ledger = propertyLedger(property, state.payments, today, { graceDays });
    outstanding += ledger.totals.outstanding;
    overdue += ledger.totals.overdue;
    for (const c of ledger.charges) {
      if (c.outstanding > 0) rows.push({ property, charge: c });
    }
  }
  return { outstanding, overdue, rows };
}

/** Monthly series for one year by rental month: expected and collected; plus cash received by receipt month. */
export function monthlySeries(state, year, today, { graceDays = 0 } = {}) {
  const months = monthsOfYear(year);
  const rows = months.map((m) => ({ month: m, expected: 0, collected: 0, received: 0 }));
  const idx = new Map(months.map((m, i) => [m, i]));
  for (const property of state.properties) {
    const ledger = propertyLedger(property, state.payments, today, { throughMonth: `${year}-12`, graceDays });
    for (const c of ledger.charges) {
      if (c.key === OPENING || !idx.has(c.key)) continue;
      const r = rows[idx.get(c.key)];
      r.expected += c.expected;
      r.collected += Math.min(c.paid, c.expected);
    }
  }
  for (const p of state.payments) {
    if (!isActivePayment(p)) continue;
    const m = monthOf(p.receivedDate);
    if (idx.has(m)) rows[idx.get(m)].received += p.amount;
  }
  return rows;
}

/** Rent collected per RENTAL year (all years with collections, plus the current year). */
export function yearlySeries(state, today) {
  const map = new Map();
  map.set(yearOf(today), 0);
  const props = new Map(state.properties.map((p) => [p.id, p]));
  for (const p of state.payments) {
    if (!isActivePayment(p)) continue;
    const prop = props.get(p.propertyId);
    for (const a of p.allocations || []) {
      const month = a.key === OPENING ? (prop ? addMonths(prop.trackingStart, -1) : monthOf(p.receivedDate)) : a.key;
      const y = yearOf(month);
      map.set(y, (map.get(y) || 0) + a.amount);
    }
  }
  return [...map.entries()].sort((a, b) => a[0] - b[0]).map(([year, received]) => ({ year, received }));
}

/** Summary used on property cards. */
export function propertySnapshot(property, payments, today, { graceDays = 0 } = {}) {
  const ledger = propertyLedger(property, payments, today, { graceDays });
  const current = monthOf(today);
  // Status of the current payment period (the current month for monthly tenants).
  const periodKeys = new Set(periodMonths(property, current));
  const periodLedger = propertyLedger(property, payments, today, { throughMonth: addMonths(current, frequencyOf(property) - 1), graceDays });
  const periodCharges = periodLedger.charges.filter((c) => periodKeys.has(c.key));
  const pe = periodCharges.reduce((s, c) => s + c.expected, 0);
  const pp = periodCharges.reduce((s, c) => s + Math.min(c.paid, c.expected), 0);
  const currentCharge = periodCharges.length
    ? { ...periodCharges[0], expected: pe, paid: pp, outstanding: pe - pp, status: chargeStatus(pe, pp), overdue: periodCharges.some((c) => c.overdue) }
    : null;
  let nextDue = null;
  const unpaid = ledger.charges.find((c) => c.outstanding > 0);
  if (unpaid) nextDue = unpaid;
  return {
    ledger,
    currentCharge,
    status: currentCharge ? currentCharge.status : 'none',
    outstanding: ledger.totals.outstanding,
    overdue: ledger.totals.overdue,
    credit: ledger.totals.credit,
    nextDue,
  };
}
