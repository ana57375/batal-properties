// Converts data saved by the earlier, more detailed version of the app (backups v1/v2 and the
// old on-device database) into the simple model: one payment per property per rental month,
// and per-person added / deducted amounts.
import {
  addMonths, monthDiff, monthOf, isMonthKey, isISODate,
} from './dates.js';
import { DEFAULT_MEMBERS, paymentId } from './calc.js';

/** Contract dates and the annual increase, in the same format the earlier version used. */
export function legacyContract(p) {
  const inc = p?.increase;
  const increase = inc && (inc.type === 'percent' || inc.type === 'fixed') && Number.isInteger(inc.value) && inc.value > 0
    ? { type: inc.type, value: inc.value, nextDate: isISODate(inc.nextDate) ? inc.nextDate : null }
    : null;
  return {
    contractStart: isISODate(p?.contractStart) ? p.contractStart : null,
    contractEnd: isISODate(p?.contractEnd) ? p.contractEnd : null,
    increase,
  };
}

export function convertLegacy(old, today) {
  const currentMonth = monthOf(today);
  const warnings = [];
  const oldMembers = Array.isArray(old?.settings?.members) && old.settings.members.length ? old.settings.members : DEFAULT_MEMBERS;
  const members = oldMembers.map((m, i) => ({
    id: String(m.id || `member${i + 1}`),
    name: String(m.name || '').trim(),
    role: m.isMe ? 'You' : m.relation === 'sister' ? 'Sister' : m.relation === 'brother' ? 'Brother' : 'Family member',
    weight: Number.isInteger(m.weight) && m.weight > 0 ? m.weight : 100,
    ...(m.isMe ? { isMe: true } : {}),
  }));
  if (!members.some((m) => m.isMe)) members[0].isMe = true;
  const memberIds = new Set(members.map((m) => m.id));

  const helpers = new Map();
  const properties = [];
  for (const p of old?.properties || []) {
    if (!p?.id) continue;
    const every = [1, 3, 6, 12].includes(Number(p.frequency)) ? Number(p.frequency) : 1;
    const first = isMonthKey(p.trackingStart) ? p.trackingStart : monthOf(String(p.createdAt || today).slice(0, 10));
    const anchor = isMonthKey(p.periodStart) ? p.periodStart : first;
    const dueMonthOf = (month) => {
      if (every === 1) return month;
      const start = addMonths(anchor, Math.floor(monthDiff(anchor, month) / every) * every);
      return p.dueTiming === 'end' ? addMonths(start, every - 1) : start;
    };
    const rents = [];
    for (const h of [...(p.rentHistory || [])].sort((a, b) => String(a.effectiveFrom).localeCompare(String(b.effectiveFrom)))) {
      if (!isMonthKey(h.effectiveFrom) || !Number.isInteger(h.amount) || h.amount <= 0) continue;
      const from = dueMonthOf(h.effectiveFrom);
      const existing = rents.find((r) => r.from === from);
      if (existing) existing.amount = h.amount;
      else rents.push({ from, amount: h.amount });
    }
    if (p.ownership && Number(p.ownership.familyBp) < 10000) {
      warnings.push(`${p.name} was partly owned outside the family. The new version shares all rent between family members.`);
    }
    const property = {
      id: String(p.id),
      name: String(p.name || 'Property').trim(),
      tenant: String(p.tenant?.name || '').trim(),
      every,
      startMonth: dueMonthOf(first),
      rents: rents.length ? rents : [{ from: dueMonthOf(first), amount: 0 }],
      endMonth: null,
      ...legacyContract(p),
      createdAt: p.createdAt || new Date().toISOString(),
      updatedAt: p.updatedAt || p.createdAt || new Date().toISOString(),
    };
    helpers.set(property.id, { dueMonthOf, opening: addMonths(first, -1), archived: !!p.archived, archivedMonth: monthOf(String(p.updatedAt || today).slice(0, 10)) });
    properties.push(property);
  }

  const byKey = new Map();
  for (const pay of old?.payments || []) {
    if (!pay || pay.status === 'reversed') continue;
    const h = helpers.get(String(pay.propertyId));
    if (!h) continue;
    for (const a of pay.allocations || []) {
      if (!Number.isInteger(a.amount) || a.amount <= 0) continue;
      const rentMonth = a.key === 'opening' ? h.opening : a.key;
      if (!isMonthKey(rentMonth)) continue;
      const month = h.dueMonthOf(rentMonth);
      const id = paymentId(String(pay.propertyId), month);
      const date = isISODate(pay.receivedDate) ? pay.receivedDate : today;
      const cur = byKey.get(id);
      if (cur) {
        cur.amount += a.amount;
        if (date > cur.date) cur.date = date;
      } else {
        byKey.set(id, {
          id, propertyId: String(pay.propertyId), month, amount: a.amount, date, createdAt: pay.createdAt || new Date().toISOString(), updatedAt: pay.updatedAt || pay.createdAt || new Date().toISOString(),
        });
      }
    }
  }
  const payments = [...byKey.values()];

  // Stopped (archived) properties end at their last paid month, or the month before they were archived.
  for (const property of properties) {
    const h = helpers.get(property.id);
    const months = payments.filter((p) => p.propertyId === property.id).map((p) => p.month);
    if (months.length) {
      const earliest = months.reduce((a, b) => (a < b ? a : b));
      if (earliest < property.startMonth && property.every === 1) property.startMonth = earliest;
    }
    if (!h.archived) continue;
    const lastPaid = months.length ? months.reduce((a, b) => (a > b ? a : b)) : null;
    let end = addMonths(h.archivedMonth > currentMonth ? currentMonth : h.archivedMonth, -1);
    if (lastPaid && lastPaid > end) end = lastPaid;
    property.endMonth = end < property.startMonth ? property.startMonth : end;
  }

  const adjustments = [];
  for (const a of old?.adjustments || []) {
    if (!a || a.status === 'deleted' || !isMonthKey(a.month) || !Number.isInteger(a.amount) || a.amount <= 0) continue;
    const note = String(a.reason || '').trim();
    const createdAt = a.createdAt || new Date().toISOString();
    if (memberIds.has(a.fromMemberId)) adjustments.push({ id: `${a.id}-from`, month: a.month, memberId: a.fromMemberId, amount: -a.amount, note, createdAt });
    if (memberIds.has(a.toMemberId)) adjustments.push({ id: `${a.id}-to`, month: a.month, memberId: a.toMemberId, amount: a.amount, note, createdAt });
  }

  return {
    settings: { members },
    properties,
    payments,
    adjustments,
    warnings,
    transfersDropped: (old?.transfers || []).filter((t) => t.status !== 'reversed').length,
  };
}
