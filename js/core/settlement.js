// Month-by-month distribution accounting.
// Every figure here belongs to a RENTAL month (the month the rent is for), never to the
// date rent was received or transferred. For each rental month:
//   Original entitlement  = shares of rent collected for that month (ownership-based)
//   Net payable           = Original + Credits − Deductions   (adjustments of that month)
//   Remaining             = Net payable − Transfers made for that month
import { addMonths, monthOf, monthRange } from './dates.js';
import { isActivePayment, OPENING, chargesForProperty } from './ledger.js';
import {
  computeShares, memberLabel, OTHERS_ID,
} from './shares.js';

export const ADJUSTMENT_TYPES = [
  { id: 'transfer', label: 'Transfer between members', from: 'required', to: 'required', hint: 'Move an amount from one member’s entitlement to another (e.g. a debt between siblings).' },
  { id: 'debt', label: 'Debt settlement', from: 'required', to: 'required', hint: 'The debtor’s share is reduced and the creditor’s share increased by the same amount.' },
  { id: 'deduction', label: 'Deduction', from: 'required', to: 'none', hint: 'Reduce a member’s payable amount (e.g. money they owe you or a shared cost).' },
  { id: 'credit', label: 'Additional payment', from: 'none', to: 'required', hint: 'Pay a member more than their share, funded separately (not from rent).' },
  { id: 'expense', label: 'Expense paid on behalf', from: 'required', to: 'optional', hint: 'An expense paid for a member is deducted from their share. If another member paid it, credit that member.' },
  { id: 'reimbursement', label: 'Reimbursement', from: 'optional', to: 'required', hint: 'Repay a member for money they spent. Choose who it is charged to, or leave empty if funded separately.' },
  { id: 'other', label: 'Other adjustment', from: 'optional', to: 'optional', hint: 'Any other manual change. Choose at least one member.' },
];

export const SYSTEM_ADJUSTMENT_LABELS = {
  carry_out: 'Carried forward',
  carry_in: 'Brought forward',
};

export function adjustmentTypeLabel(type) {
  return ADJUSTMENT_TYPES.find((t) => t.id === type)?.label || SYSTEM_ADJUSTMENT_LABELS[type] || 'Adjustment';
}

export function validateAdjustment(adj, members) {
  const t = ADJUSTMENT_TYPES.find((x) => x.id === adj.type);
  const ids = new Set(members.map((m) => m.id));
  const errors = [];
  if (!t && !SYSTEM_ADJUSTMENT_LABELS[adj.type]) errors.push('Choose an adjustment type.');
  if (!/^\d{4}-\d{2}$/.test(adj.month || '')) errors.push('Choose the rental month.');
  if (!Number.isInteger(adj.amount) || adj.amount <= 0) errors.push('Enter an amount.');
  if (adj.fromMemberId && !ids.has(adj.fromMemberId)) errors.push('Unknown family member.');
  if (adj.toMemberId && !ids.has(adj.toMemberId)) errors.push('Unknown family member.');
  if (adj.fromMemberId && adj.toMemberId && adj.fromMemberId === adj.toMemberId) errors.push('Choose two different members.');
  if (t) {
    if (t.from === 'required' && !adj.fromMemberId) errors.push('Choose the member to deduct from.');
    if (t.to === 'required' && !adj.toMemberId) errors.push('Choose the member to credit.');
    if (t.from === 'none' && adj.fromMemberId) errors.push('This type has no member to deduct from.');
    if (t.to === 'none' && adj.toMemberId) errors.push('This type has no member to credit.');
    if (!adj.fromMemberId && !adj.toMemberId) errors.push('Choose at least one family member.');
  }
  if (!String(adj.reason || '').trim()) errors.push('Enter a reason or description.');
  return errors;
}

/** Rental month of an allocation key (the previous balance belongs to the month before tracking began). */
export function rentalMonthOf(key, property) {
  if (key === OPENING) return addMonths(property.trackingStart, -1);
  return key;
}

export function isPreviousBalanceMonth(month, properties) {
  return properties.some((p) => p.openingBalance > 0 && addMonths(p.trackingStart, -1) === month);
}

/** Shares of one allocation, using stored shares when present. */
export function allocationShare(alloc, property, members) {
  return alloc.shares || computeShares(alloc.amount, property, members);
}

const isActive = (x) => x && x.status !== 'reversed' && x.status !== 'deleted';

/** Every rental month that has rent, collections, adjustments, transfers or a closing record. */
export function settlementMonths(state, today, { includeFuture = true } = {}) {
  const set = new Set();
  const current = monthOf(today);
  for (const p of state.properties) {
    const start = p.openingBalance > 0 ? addMonths(p.trackingStart, -1) : p.trackingStart;
    for (const m of monthRange(start, current)) set.add(m);
  }
  const props = new Map(state.properties.map((p) => [p.id, p]));
  for (const pay of state.payments) {
    if (!isActivePayment(pay)) continue;
    const prop = props.get(pay.propertyId);
    if (!prop) continue;
    for (const a of pay.allocations || []) {
      const m = rentalMonthOf(a.key, prop);
      if (includeFuture || m <= current) set.add(m);
    }
  }
  for (const a of state.adjustments || []) if (isActive(a)) set.add(a.month);
  for (const t of state.transfers || []) if (isActive(t) && t.month) set.add(t.month);
  for (const r of state.months || []) set.add(r.month);
  return [...set].sort().reverse();
}

/** Rent expected and collected for one rental month, by property. */
export function monthCollections(state, settings, month, { propertyIds = null } = {}) {
  const members = settings.members || [];
  const sel = propertyIds && propertyIds.length ? new Set(propertyIds) : null;
  const props = state.properties.filter((p) => !sel || sel.has(p.id));
  const byProperty = [];
  const original = Object.fromEntries(members.map((m) => [m.id, 0]));
  let others = 0;
  let expected = 0;
  let collected = 0;
  for (const p of props) {
    let pe = 0;
    // Expected rent of the month (or the previous balance when this is the month before tracking began)
    if (p.openingBalance > 0 && addMonths(p.trackingStart, -1) === month) pe += p.openingBalance;
    const charge = chargesForProperty(p, month, { includeOpening: false }).find((c) => c.key === month);
    if (charge) pe += charge.expected;
    let pc = 0;
    const receipts = [];
    for (const pay of state.payments) {
      if (!isActivePayment(pay) || pay.propertyId !== p.id) continue;
      for (const a of pay.allocations || []) {
        if (rentalMonthOf(a.key, p) !== month) continue;
        const sh = allocationShare(a, p, members);
        pc += a.amount;
        others += sh.others || 0;
        for (const m of members) original[m.id] += sh.members?.[m.id] || 0;
        receipts.push({ paymentId: pay.id, receivedDate: pay.receivedDate, amount: a.amount, method: pay.method, isPreviousBalance: a.key === OPENING });
      }
    }
    if (pe === 0 && pc === 0) continue;
    expected += pe;
    collected += pc;
    receipts.sort((x, y) => x.receivedDate.localeCompare(y.receivedDate));
    byProperty.push({ property: p, expected: pe, collected: pc, outstanding: Math.max(0, pe - pc), receipts });
  }
  return { month, expected, collected, outstanding: Math.max(0, expected - collected), byProperty, original, others };
}

function monthRecord(state, month) {
  return (state.months || []).find((r) => r.month === month) || null;
}

export function isMonthClosed(state, month) {
  return monthRecord(state, month)?.status === 'closed';
}

/** Full settlement of one rental month. `today` marks future months (rent received in advance). */
export function monthSettlement(state, settings, month, today = null) {
  const members = settings.members || [];
  const col = monthCollections(state, settings, month);
  const adjustments = (state.adjustments || []).filter((a) => isActive(a) && a.month === month)
    .sort((a, b) => String(a.date || a.createdAt).localeCompare(String(b.date || b.createdAt)));
  const transfers = (state.transfers || []).filter((t) => isActive(t) && t.month === month)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const credits = Object.fromEntries(members.map((m) => [m.id, 0]));
  const deductions = Object.fromEntries(members.map((m) => [m.id, 0]));
  const carriedIn = Object.fromEntries(members.map((m) => [m.id, 0]));
  const carriedOut = Object.fromEntries(members.map((m) => [m.id, 0]));
  const totals = { externalCredits: 0, externalDeductions: 0, carryIn: 0, carryOut: 0, internal: 0 };
  for (const a of adjustments) {
    if (a.fromMemberId) deductions[a.fromMemberId] = (deductions[a.fromMemberId] || 0) + a.amount;
    if (a.toMemberId) credits[a.toMemberId] = (credits[a.toMemberId] || 0) + a.amount;
    if (a.type === 'carry_out') {
      totals.carryOut += a.amount;
      if (a.fromMemberId) carriedOut[a.fromMemberId] += a.amount;
    } else if (a.type === 'carry_in') {
      totals.carryIn += a.amount;
      if (a.toMemberId) carriedIn[a.toMemberId] += a.amount;
    }
    else if (a.fromMemberId && a.toMemberId) totals.internal += a.amount;
    else if (a.fromMemberId) totals.externalDeductions += a.amount;
    else if (a.toMemberId) totals.externalCredits += a.amount;
  }
  const transferred = {};
  for (const t of transfers) transferred[t.memberId] = (transferred[t.memberId] || 0) + t.amount;
  const rows = members.map((m) => {
    const original = col.original[m.id] || 0;
    const net = original + (credits[m.id] || 0) - (deductions[m.id] || 0);
    const paid = transferred[m.id] || 0;
    const remaining = m.isMe ? 0 : net - paid;
    let status;
    const touched = original || credits[m.id] || deductions[m.id] || paid;
    if (m.isMe) status = 'kept';
    else if (!touched) status = 'none';
    else if (remaining === 0) status = 'settled';
    else if (remaining < 0) status = 'overpaid';
    else if (paid > 0) status = 'partial';
    else status = 'unpaid';
    return {
      id: m.id, member: m, name: memberLabel(m), isMe: !!m.isMe, original, credits: credits[m.id] || 0, deductions: deductions[m.id] || 0, carriedIn: carriedIn[m.id], carriedOut: carriedOut[m.id], net, transferred: paid, remaining, status,
    };
  });
  let others = null;
  if (col.others > 0 || transferred[OTHERS_ID]) {
    const paid = transferred[OTHERS_ID] || 0;
    const remaining = col.others - paid;
    others = {
      id: OTHERS_ID, name: memberLabel({ id: OTHERS_ID }), original: col.others, credits: 0, deductions: 0, net: col.others, transferred: paid, remaining,
      status: col.others === 0 && paid === 0 ? 'none' : remaining === 0 ? 'settled' : remaining < 0 ? 'overpaid' : paid > 0 ? 'partial' : 'unpaid',
    };
  }
  const payableRows = [...rows.filter((r) => !r.isMe), ...(others ? [others] : [])];
  const sumOriginal = rows.reduce((s, r) => s + r.original, 0);
  const sumNet = rows.reduce((s, r) => s + r.net, 0);
  const allSettled = payableRows.every((r) => r.remaining === 0);
  const record = monthRecord(state, month);
  const hasActivity = col.collected > 0 || adjustments.length > 0 || transfers.length > 0;
  let status = 'open';
  if (record?.status === 'closed') status = 'closed';
  else if (!hasActivity) status = col.expected > 0 ? 'awaiting' : 'empty';
  else if (allSettled) status = 'settled';
  else if (today && month > monthOf(today)) status = 'ahead';
  return {
    month,
    status,
    record,
    ...col,
    rows,
    others,
    adjustments,
    transfers,
    totals: {
      ...totals,
      original: sumOriginal,
      net: sumNet,
      transferred: payableRows.reduce((s, r) => s + r.transferred, 0),
      remaining: payableRows.reduce((s, r) => s + Math.max(0, r.remaining), 0),
      overpaid: payableRows.reduce((s, r) => s + Math.max(0, -r.remaining), 0),
    },
    reconciles: {
      shares: sumOriginal + col.others === col.collected,
      net: sumNet === sumOriginal + totals.externalCredits - totals.externalDeductions + totals.carryIn - totals.carryOut,
    },
    allSettled,
    canClose: allSettled && record?.status !== 'closed',
  };
}

/** Balances of every member across all rental months (each month kept separately). */
export function familyBalances(state, settings, today) {
  const members = settings.members || [];
  const months = settlementMonths(state, today);
  const byMember = {};
  for (const m of [...members, { id: OTHERS_ID }]) {
    byMember[m.id] = { original: 0, credits: 0, deductions: 0, net: 0, transferred: 0, remaining: 0, overpaid: 0, monthsDue: [] };
  }
  const perMonth = [];
  const current = monthOf(today);
  for (const month of months) {
    const s = monthSettlement(state, settings, month, today);
    perMonth.push(s);
    for (const r of [...s.rows, ...(s.others ? [s.others] : [])]) {
      const b = byMember[r.id];
      b.original += r.original;
      b.credits += r.credits;
      b.deductions += r.deductions;
      b.net += r.net;
      b.transferred += r.transferred;
      if (r.remaining > 0 && month > current) {
        // Rent received in advance for a future month: held until that month is distributed.
        b.heldAhead = (b.heldAhead || 0) + r.remaining;
      } else if (r.remaining > 0) {
        b.remaining += r.remaining;
        b.monthsDue.push({ month, amount: r.remaining });
      } else if (r.remaining < 0) b.overpaid += -r.remaining;
    }
  }
  for (const b of Object.values(byMember)) b.monthsDue.sort((a, c) => a.month.localeCompare(c.month));
  const payable = Object.entries(byMember)
    .filter(([id]) => !members.find((m) => m.id === id)?.isMe)
    .reduce((s, [, v]) => s + v.remaining, 0);
  const heldAhead = Object.entries(byMember)
    .filter(([id]) => !members.find((m) => m.id === id)?.isMe)
    .reduce((s, [, v]) => s + (v.heldAhead || 0), 0);
  return { byMember, payable, heldAhead, perMonth };
}

/** Month-by-month rows for one member. */
export function memberMonthRows(state, settings, memberId, today) {
  const rows = [];
  for (const month of settlementMonths(state, today)) {
    const s = monthSettlement(state, settings, month, today);
    const r = memberId === OTHERS_ID ? s.others : s.rows.find((x) => x.id === memberId);
    if (!r) continue;
    if (r.original === 0 && r.credits === 0 && r.deductions === 0 && r.transferred === 0) continue;
    rows.push({ month, monthStatus: s.status, ...r, adjustments: s.adjustments.filter((a) => a.fromMemberId === memberId || a.toMemberId === memberId), transfers: s.transfers.filter((t) => t.memberId === memberId) });
  }
  return rows;
}

/** Remaining balances of a member by month (oldest first) — used to pre-fill transfers. */
export function memberOpenMonths(state, settings, memberId, today) {
  return familyBalances(state, settings, today).byMember[memberId]?.monthsDue || [];
}

/** Allocate a lump-sum transfer to selected months, oldest first, up to each month's remaining balance. */
export function allocateTransfer(amount, monthsDue, selectedMonths) {
  const sel = [...new Set(selectedMonths)].sort();
  const out = [];
  let left = amount;
  for (const m of sel) {
    if (left <= 0) break;
    const due = monthsDue.find((x) => x.month === m)?.amount || 0;
    const take = Math.min(left, due);
    if (take > 0) {
      out.push({ month: m, amount: take });
      left -= take;
    }
  }
  if (left > 0) {
    const last = sel[sel.length - 1];
    const existing = out.find((x) => x.month === last);
    if (existing) existing.amount += left;
    else out.push({ month: last, amount: left });
  }
  return out;
}

export function statusLabel(status) {
  return {
    open: 'Open', settled: 'Settled', closed: 'Closed', awaiting: 'Awaiting rent', empty: 'No activity', ahead: 'Paid ahead',
    kept: 'Kept', none: '—', unpaid: 'Unpaid', partial: 'Partly paid', overpaid: 'Overpaid',
  }[status] || status;
}

export function describeAdjustment(a, members) {
  const name = (id) => memberLabel(members.find((m) => m.id === id) || { id });
  if (a.fromMemberId && a.toMemberId) return `${name(a.fromMemberId)} → ${name(a.toMemberId)}`;
  if (a.fromMemberId) return `From ${name(a.fromMemberId)}`;
  if (a.toMemberId) return `To ${name(a.toMemberId)}`;
  return '';
}

