// Shareable distribution statements (payment, month, year, custom range; one or many properties).
// Only what the family needs is included: no tenant details, phone numbers, notes or bank references.
import { formatMoney } from './money.js';
import {
  formatDate, formatMonth, formatMonthSpan, monthOf, yearOf, isMonthKey, daysInMonth, nowStamp,
} from './dates.js';
import { isActivePayment, OPENING } from './ledger.js';
import {
  memberLabel, shareFraction, sharePercent, familyBasisPoints,
} from './shares.js';

function rentForText(allocations) {
  const keys = allocations.map((a) => a.key);
  const parts = [];
  if (keys.includes(OPENING)) parts.push('Previous balance');
  const ms = [...new Set(keys.filter(isMonthKey))];
  if (ms.length) parts.push(formatMonthSpan(ms));
  return parts.join(' + ');
}

function scopeFilter(scope) {
  if (scope.type === 'month') return (p) => monthOf(p.receivedDate) === scope.month;
  if (scope.type === 'year') return (p) => yearOf(p.receivedDate) === Number(scope.year);
  if (scope.type === 'range') return (p) => p.receivedDate >= scope.from && p.receivedDate <= scope.to;
  if (scope.type === 'payments') return (p) => scope.paymentIds.includes(p.id);
  return () => false;
}

export function scopeLabel(scope) {
  if (scope.type === 'month') return formatMonth(scope.month, 'long');
  if (scope.type === 'year') return `Year ${scope.year}`;
  if (scope.type === 'range') return `${formatDate(scope.from)} – ${formatDate(scope.to)}`;
  return '';
}

export function monthRangeDates(fromMonth, toMonth) {
  const [y, m] = toMonth.split('-').map(Number);
  return { from: `${fromMonth}-01`, to: `${toMonth}-${String(daysInMonth(y, m)).padStart(2, '0')}` };
}

/**
 * Build a statement model.
 * scope: { type: 'payment', paymentId } | { type: 'payments', paymentIds } |
 *        { type: 'month', month } | { type: 'year', year } | { type: 'range', from, to }
 *        plus optional propertyIds (empty/undefined = all properties).
 */
export function buildDistributionStatement(state, settings, scope, today) {
  const members = settings.members || [];
  const props = new Map(state.properties.map((p) => [p.id, p]));
  const sel = scope.propertyIds && scope.propertyIds.length ? new Set(scope.propertyIds) : null;
  const isSingle = scope.type === 'payment';
  const filter = isSingle ? (p) => p.id === scope.paymentId : scopeFilter(scope);
  const payments = state.payments
    .filter((p) => isActivePayment(p) && filter(p) && (!sel || sel.has(p.propertyId)))
    .sort((a, b) => (a.receivedDate === b.receivedDate ? String(a.createdAt).localeCompare(String(b.createdAt)) : a.receivedDate.localeCompare(b.receivedDate)));

  let lines;
  if (isSingle || scope.type === 'payments') {
    lines = payments.map((p) => ({
      property: props.get(p.propertyId)?.name || 'Property',
      rentFor: rentForText(p.allocations),
      received: formatDate(p.receivedDate),
      amount: p.amount,
    }));
  } else {
    const byProp = new Map();
    for (const p of payments) {
      const cur = byProp.get(p.propertyId) || { allocations: [], dates: [], amount: 0 };
      cur.allocations.push(...p.allocations);
      cur.dates.push(p.receivedDate);
      cur.amount += p.amount;
      byProp.set(p.propertyId, cur);
    }
    lines = [...byProp.entries()].map(([id, v]) => ({
      property: props.get(id)?.name || 'Property',
      rentFor: rentForText(v.allocations),
      received: v.dates.length === 1 ? formatDate(v.dates[0]) : `${v.dates.length} payments`,
      amount: v.amount,
    })).sort((a, b) => b.amount - a.amount || a.property.localeCompare(b.property));
  }

  const total = payments.reduce((s, p) => s + p.amount, 0);
  const memberAmounts = members.map((m) => payments.reduce((s, p) => s + (p.shares?.members?.[m.id] || 0), 0));
  const others = payments.reduce((s, p) => s + (p.shares?.others || 0), 0);
  const distributed = memberAmounts.reduce((a, b) => a + b, 0) + others;
  const mixedOwnership = payments.some((p) => {
    const prop = props.get(p.propertyId);
    return prop && (familyBasisPoints(prop) !== 10000 || prop.ownership?.scheme === 'custom');
  });

  let periodLabel;
  let title = 'Rental Income Distribution';
  if (isSingle) {
    const p = payments[0];
    periodLabel = p ? `${props.get(p.propertyId)?.name || 'Property'} · ${rentForText(p.allocations)}` : 'Payment';
    title = 'Rent Payment Distribution';
  } else if (scope.type === 'payments') {
    periodLabel = `${payments.length} payment${payments.length === 1 ? '' : 's'}`;
  } else {
    periodLabel = scopeLabel(scope);
  }
  const propertyScope = sel ? [...sel].map((id) => props.get(id)?.name).filter(Boolean) : null;
  const notes = [];
  if (others > 0) notes.push(`${formatMoney(others)} belongs to co-owners outside the family under the property ownership settings.`);
  if (mixedOwnership && others === 0) notes.push('Some properties use their own confirmed shares, so combined percentages can differ slightly from the standard shares.');

  return {
    scopeType: scope.type,
    title,
    periodLabel,
    propertyScope,
    generatedOn: today,
    generatedAt: nowStamp(),
    receivedDate: isSingle && payments[0] ? formatDate(payments[0].receivedDate, 'long') : null,
    lineMode: isSingle || scope.type === 'payments' ? 'payment' : 'property',
    lines,
    total,
    paymentsCount: payments.length,
    members: members.map((m, i) => ({
      id: m.id,
      name: memberLabel(m),
      fraction: shareFraction(m, members),
      percent: sharePercent(m, members),
      amount: memberAmounts[i],
    })),
    others,
    distributed,
    reconciles: distributed === total,
    notes,
  };
}

/** WhatsApp-formatted text (uses *bold* and _italic_). */
export function statementText(model) {
  const L = [];
  L.push('*🏢 Batal Properties*');
  L.push(`*${model.title}*`);
  L.push(model.periodLabel);
  if (model.propertyScope) L.push(`_Properties: ${model.propertyScope.join(', ')}_`);
  L.push('');
  if (model.lines.length === 0) {
    L.push('No rent was received in this period.');
  } else {
    L.push('*Rent collected*');
    for (const l of model.lines) {
      L.push(`• *${l.property}*`);
      L.push(`   Rent for: ${l.rentFor}`);
      L.push(`   Received: ${l.received}`);
      L.push(`   Amount: *${formatMoney(l.amount)}*`);
    }
    L.push('');
    L.push(`*Total received: ${formatMoney(model.total)}*`);
    L.push('');
    L.push('*Family shares*');
    for (const m of model.members) L.push(`• ${m.name} (${m.percent}): *${formatMoney(m.amount)}*`);
    if (model.others) L.push(`• Co-owners outside the family: *${formatMoney(model.others)}*`);
    L.push('');
    L.push(`*Total distributed: ${formatMoney(model.distributed)}*${model.reconciles ? ' ✅' : ''}`);
  }
  for (const n of model.notes) L.push(`_${n}_`);
  L.push(`_Generated ${formatDate(model.generatedOn)} · Batal Properties_`);
  return L.join('\n');
}

/** Convert to the report model used by the PDF renderer. */
export function statementToReport(model) {
  return {
    id: 'share',
    title: model.title,
    subtitle: model.periodLabel + (model.propertyScope ? ` · ${model.propertyScope.join(', ')}` : ''),
    generatedAt: model.generatedAt,
    summary: [
      { label: 'Total rent received', value: model.total, type: 'money' },
      { label: 'Total distributed', value: model.distributed, type: 'money' },
      { label: model.receivedDate ? 'Received on' : 'Payments', value: model.receivedDate || String(model.paymentsCount), type: 'text' },
    ],
    sections: [
      {
        title: 'Rent collected',
        columns: [
          { key: 'property', label: 'Property', type: 'text', align: 'left' },
          { key: 'rentFor', label: 'Rent for', type: 'text', align: 'left' },
          { key: 'received', label: 'Received', type: 'text', align: 'left' },
          { key: 'amount', label: 'Amount', type: 'money', align: 'right' },
        ],
        rows: model.lines,
        total: { property: 'Total received', amount: model.total },
      },
      {
        title: 'Family distribution',
        columns: [
          { key: 'name', label: 'Family member', type: 'text', align: 'left' },
          { key: 'share', label: 'Ownership share', type: 'text', align: 'left' },
          { key: 'amount', label: 'Share (EGP)', type: 'money', align: 'right' },
        ],
        rows: [
          ...model.members.map((m) => ({ name: m.name, share: `${m.fraction} · ${m.percent}`, amount: m.amount })),
          ...(model.others ? [{ name: 'Co-owners outside the family', share: 'Per property ownership', amount: model.others }] : []),
        ],
        total: { name: 'Total distributed', amount: model.distributed },
      },
    ],
    notes: [
      ...model.notes,
      'Shares are calculated on rent actually received and add up exactly to the total (largest-remainder rounding to the piaster).',
    ],
  };
}
