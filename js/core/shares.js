// Beneficiary distribution: exact share calculation, entitlements, transfers and statements.
import { applyBasisPoints, splitByWeights, formatParts } from './money.js';
import { isActivePayment, OPENING } from './ledger.js';
import { yearOf, isMonthKey, formatMonthSpan } from './dates.js';

export const OTHERS_ID = 'others';

export const DEFAULT_MEMBERS = [
  { id: 'me', name: '', relation: 'self', gender: 'male', weight: 200, isMe: true },
  { id: 'brother', name: '', relation: 'brother', gender: 'male', weight: 200 },
  { id: 'sister1', name: '', relation: 'sister', gender: 'female', weight: 100 },
  { id: 'sister2', name: '', relation: 'sister', gender: 'female', weight: 100 },
];

export const RELATION_LABELS = {
  self: 'You',
  brother: 'Brother',
  sister: 'Sister',
};

export function memberLabel(member) {
  if (!member) return 'Unknown';
  if (member.id === OTHERS_ID) return 'Other co-owners';
  return member.name?.trim() || (member.isMe ? 'Me' : RELATION_LABELS[member.relation] || 'Member');
}

export function meMember(members) {
  return members.find((m) => m.isMe) || members[0];
}

export function totalWeight(members) {
  return members.reduce((s, m) => s + (m.weight || 0), 0);
}

/** Share label such as "2/6" plus percentage. */
export function shareFraction(member, members) {
  return `${formatParts(member.weight)}/${formatParts(totalWeight(members))}`;
}

export function sharePercent(member, members) {
  const t = totalWeight(members);
  if (!t) return '0%';
  const v = (member.weight / t) * 100;
  return `${(Math.round(v * 100) / 100).toString()}%`;
}

/** Weights used for a property (default family shares or the property's custom weights). */
export function weightsForProperty(property, members) {
  const custom = property?.ownership?.scheme === 'custom' ? property.ownership.weights || {} : null;
  return members.map((m) => (custom ? Number(custom[m.id]) || 0 : m.weight || 0));
}

export function familyBasisPoints(property) {
  const bp = property?.ownership?.familyBp;
  return Number.isInteger(bp) ? Math.min(10000, Math.max(0, bp)) : 10000;
}

/**
 * Split one received amount. The family portion (ownership %) is split among members by
 * their weights using the largest-remainder method; the rest belongs to other co-owners.
 * The parts always add up exactly to the amount.
 */
export function computeShares(amount, property, members) {
  const familyBp = familyBasisPoints(property);
  const family = familyBp === 10000 ? amount : applyBasisPoints(amount, familyBp);
  const others = amount - family;
  const weights = weightsForProperty(property, members);
  const sumW = weights.reduce((a, b) => a + b, 0);
  const parts = sumW > 0 ? splitByWeights(family, weights) : members.map(() => 0);
  const result = { family, others: sumW > 0 ? others : others + family, members: {} };
  members.forEach((m, i) => {
    result.members[m.id] = parts[i];
  });
  return result;
}

/** Add several share objects together (used to total allocation-level shares). */
export function sumShares(list, members) {
  const out = { family: 0, others: 0, members: Object.fromEntries(members.map((m) => [m.id, 0])) };
  for (const s of list) {
    if (!s) continue;
    out.family += s.family || 0;
    out.others += s.others || 0;
    for (const m of members) out.members[m.id] += s.members?.[m.id] || 0;
  }
  return out;
}

/**
 * Split each allocation (the part of a payment applied to one rental month) separately,
 * so every rental month has its own exact shares. The payment's total shares are the sum.
 */
export function allocationsWithShares(allocations, property, members) {
  return allocations.map((a) => ({ key: a.key, amount: a.amount, shares: computeShares(a.amount, property, members) }));
}

/** Standalone calculator: amount + ownership % + weights. */
export function calculateSplit(amount, members, familyBp = 10000) {
  return computeShares(amount, { ownership: { familyBp, scheme: 'default' } }, members);
}

export function sharesReconcile(amount, shares) {
  const sumMembers = Object.values(shares.members).reduce((a, b) => a + b, 0);
  return sumMembers + shares.others === amount;
}

function activeTransfers(transfers) {
  return transfers.filter((t) => t.status !== 'reversed');
}

/** Totals of member shares over payments matching a filter. */
export function shareTotals(payments, members, filter = () => true) {
  const totals = { members: Object.fromEntries(members.map((m) => [m.id, 0])), others: 0, total: 0, count: 0 };
  for (const p of payments) {
    if (!isActivePayment(p) || !filter(p)) continue;
    totals.total += p.amount;
    totals.count += 1;
    totals.others += p.shares?.others || 0;
    for (const m of members) totals.members[m.id] += p.shares?.members?.[m.id] || 0;
  }
  return totals;
}

/** Entitlement, transfers and remaining balance for every member (and other co-owners). */
export function memberBalances(payments, transfers, members, { until = null } = {}) {
  const pFilter = (p) => !until || p.receivedDate <= until;
  const tot = shareTotals(payments, members, pFilter);
  const tr = activeTransfers(transfers).filter((t) => !until || t.date <= until);
  const byMember = {};
  for (const m of [...members, { id: OTHERS_ID }]) {
    const entitled = m.id === OTHERS_ID ? tot.others : tot.members[m.id] || 0;
    const transferred = tr.filter((t) => t.memberId === m.id).reduce((s, t) => s + t.amount, 0);
    byMember[m.id] = { entitled, transferred, remaining: entitled - transferred };
  }
  const payable = Object.entries(byMember)
    .filter(([id]) => !members.find((m) => m.id === id)?.isMe)
    .reduce((s, [, v]) => s + Math.max(0, v.remaining), 0);
  return { byMember, payable, totals: tot };
}

/** Member share per month (cash basis) for a year. */
export function memberMonthly(memberId, payments, year) {
  const rows = Array.from({ length: 12 }, (_, i) => ({ month: `${year}-${String(i + 1).padStart(2, '0')}`, amount: 0, received: 0 }));
  for (const p of payments) {
    if (!isActivePayment(p) || yearOf(p.receivedDate) !== year) continue;
    const i = Number(p.receivedDate.slice(5, 7)) - 1;
    rows[i].amount += sharesOf(p, memberId);
    rows[i].received += p.amount;
  }
  return rows;
}

export function sharesOf(payment, memberId) {
  if (memberId === OTHERS_ID) return payment.shares?.others || 0;
  return payment.shares?.members?.[memberId] || 0;
}

/** Member share per year (cash basis). */
export function memberYearly(memberId, payments) {
  const map = new Map();
  for (const p of payments) {
    if (!isActivePayment(p)) continue;
    const y = yearOf(p.receivedDate);
    map.set(y, (map.get(y) || 0) + sharesOf(p, memberId));
  }
  return [...map.entries()].sort((a, b) => a[0] - b[0]).map(([year, amount]) => ({ year, amount }));
}

/** Member share per property within an optional date range. */
export function memberByProperty(memberId, payments, properties, { from = null, to = null } = {}) {
  const map = new Map();
  for (const p of payments) {
    if (!isActivePayment(p)) continue;
    if (from && p.receivedDate < from) continue;
    if (to && p.receivedDate > to) continue;
    const cur = map.get(p.propertyId) || { amount: 0, received: 0, count: 0 };
    cur.amount += sharesOf(p, memberId);
    cur.received += p.amount;
    cur.count += 1;
    map.set(p.propertyId, cur);
  }
  return [...map.entries()]
    .map(([propertyId, v]) => ({ property: properties.find((x) => x.id === propertyId) || null, propertyId, ...v }))
    .sort((a, b) => b.amount - a.amount);
}

function describeAllocations(payment) {
  const months = (payment.allocations || []).map((a) => a.key);
  const parts = [];
  if (months.includes(OPENING)) parts.push('Previous balance');
  const ms = months.filter(isMonthKey);
  if (ms.length) parts.push(formatMonthSpan(ms));
  return parts.join(' + ');
}

/**
 * Statement for one member: share credits from rent received and transfers made,
 * with an opening balance before `from` and a running balance.
 */
export function memberStatement(memberId, payments, transfers, properties, { from = null, to = null } = {}) {
  const entries = [];
  let opening = 0;
  for (const p of payments) {
    if (!isActivePayment(p)) continue;
    const amount = sharesOf(p, memberId);
    if (from && p.receivedDate < from) {
      opening += amount;
      continue;
    }
    if (to && p.receivedDate > to) continue;
    const property = properties.find((x) => x.id === p.propertyId);
    entries.push({
      date: p.receivedDate,
      kind: 'share',
      description: `Share of rent · ${property?.name || 'Property'}`,
      months: describeAllocations(p),
      gross: p.amount,
      credit: amount,
      debit: 0,
      ref: p.id,
      createdAt: p.createdAt,
    });
  }
  for (const t of activeTransfers(transfers)) {
    if (t.memberId !== memberId) continue;
    if (from && t.date < from) {
      opening -= t.amount;
      continue;
    }
    if (to && t.date > to) continue;
    entries.push({
      date: t.date,
      kind: 'transfer',
      description: `Transfer ${t.method === 'cash' ? '(cash)' : '(bank)'}${t.reference ? ` · Ref ${t.reference}` : ''}`,
      months: '',
      gross: 0,
      credit: 0,
      debit: t.amount,
      ref: t.id,
      note: t.note,
      createdAt: t.createdAt,
    });
  }
  entries.sort((a, b) => (a.date === b.date ? String(a.createdAt).localeCompare(String(b.createdAt)) : a.date < b.date ? -1 : 1));
  let balance = opening;
  for (const e of entries) {
    balance += e.credit - e.debit;
    e.balance = balance;
  }
  const credits = entries.reduce((s, e) => s + e.credit, 0);
  const debits = entries.reduce((s, e) => s + e.debit, 0);
  return { opening, entries, credits, debits, closing: balance };
}

/** Validate member weights (used by setup and settings). */
export function validateMembers(members) {
  const errors = [];
  if (members.length !== 4) errors.push('Exactly four family members are required.');
  members.forEach((m) => {
    if (!m.name || !m.name.trim()) errors.push(`Enter a name for ${RELATION_LABELS[m.relation] || 'each member'}.`);
    if (!Number.isInteger(m.weight) || m.weight < 0) errors.push(`Invalid share for ${memberLabel(m)}.`);
  });
  if (totalWeight(members) <= 0) errors.push('At least one member must have a share.');
  return errors;
}

