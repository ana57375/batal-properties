// Shareable distribution statements, always organised by RENTAL month.
// A month statement shows (1) the original ownership-based shares and (2) the settlement:
// adjustments, net payable, transfers and remaining balances. Months are only combined when a
// consolidated statement (year / range of months) is explicitly requested.
// Tenant details, phone numbers and bank references are never included; adjustment
// descriptions and private notes are optional.
import { formatMoney } from './money.js';
import {
  formatDate, formatMonth, formatMonthSpan, monthRange, isMonthKey, nowStamp,
} from './dates.js';
import { isActivePayment, OPENING } from './ledger.js';
import { memberLabel, shareFraction, sharePercent, OTHERS_ID } from './shares.js';
import {
  monthCollections, monthSettlement, allocationShare, rentalMonthOf, adjustmentTypeLabel, describeAdjustment, statusLabel, settlementMonths,
} from './settlement.js';

function memberMeta(members) {
  return new Map(members.map((m) => [m.id, { name: memberLabel(m), percent: sharePercent(m, members), fraction: shareFraction(m, members), isMe: !!m.isMe }]));
}

function settleView(r, meta) {
  const info = meta.get(r.id) || { name: r.name, percent: '', fraction: '', isMe: false };
  return {
    id: r.id,
    name: info.name || r.name,
    percent: info.percent,
    fraction: info.fraction,
    isMe: info.isMe,
    original: r.original,
    deductions: r.deductions,
    credits: r.credits,
    carriedIn: r.carriedIn || 0,
    carriedOut: r.carriedOut || 0,
    net: r.net,
    transferred: r.transferred,
    remaining: r.remaining,
    status: r.status,
  };
}

function adjustmentView(a, members, includeNotes) {
  return {
    type: adjustmentTypeLabel(a.type),
    parties: describeAdjustment(a, members),
    amount: a.amount,
    reason: a.reason || '',
    notes: includeNotes ? (a.notes || '') : '',
    month: a.month,
  };
}

/** Build a statement model. See the file header for the scopes. */
export function buildDistributionStatement(state, settings, scope, today) {
  const members = settings.members || [];
  const meta = memberMeta(members);
  const includeAdjustments = scope.includeAdjustments !== false;
  const includeNotes = !!scope.includeNotes;
  const props = new Map(state.properties.map((p) => [p.id, p]));
  const base = {
    generatedOn: today,
    generatedAt: nowStamp(),
    includeAdjustments,
    includeNotes,
    notes: [],
    propertyScope: null,
  };

  if (scope.type === 'payment') {
    const pay = state.payments.find((p) => p.id === scope.paymentId && isActivePayment(p));
    const prop = pay ? props.get(pay.propertyId) : null;
    const original = Object.fromEntries(members.map((m) => [m.id, 0]));
    let others = 0;
    const months = [];
    for (const a of pay?.allocations || []) {
      const sh = allocationShare(a, prop, members);
      for (const m of members) original[m.id] += sh.members?.[m.id] || 0;
      others += sh.others || 0;
      months.push(a.key === OPENING ? 'Previous balance' : a.key);
    }
    const rentFor = [months.includes('Previous balance') ? 'Previous balance' : '', formatMonthSpan(months.filter(isMonthKey))].filter(Boolean).join(' + ');
    const total = pay?.amount || 0;
    const sum = Object.values(original).reduce((a, b) => a + b, 0) + others;
    return {
      ...base,
      kind: 'payment',
      title: 'Rent Payment Distribution',
      periodLabel: pay ? `${prop?.name || 'Property'} · rent for ${rentFor}` : 'Payment',
      receivedDate: pay ? formatDate(pay.receivedDate, 'long') : null,
      lines: pay ? [{ property: prop?.name || 'Property', rentFor, received: formatDate(pay.receivedDate), amount: total }] : [],
      total,
      paymentsCount: pay ? 1 : 0,
      showSettlement: false,
      members: members.map((m) => ({ ...settleView({ id: m.id, name: memberLabel(m), original: original[m.id], deductions: 0, credits: 0, net: original[m.id], transferred: 0, remaining: 0, status: 'none' }, meta) })),
      others: others ? { id: OTHERS_ID, name: memberLabel({ id: OTHERS_ID }), original: others, deductions: 0, credits: 0, net: others, transferred: 0, remaining: 0 } : null,
      adjustments: [],
      totals: { original: sum, net: sum, transferred: 0, remaining: 0 },
      reconciles: sum === total,
      status: null,
      notes: months.length > 1 ? ['This payment covers more than one rental month; each month is settled separately in Monthly Settlement.'] : [],
    };
  }

  if (scope.type === 'month') {
    const month = scope.month;
    const filtered = scope.propertyIds && scope.propertyIds.length;
    const col = monthCollections(state, settings, month, { propertyIds: filtered ? scope.propertyIds : null });
    const lines = col.byProperty.map((x) => ({
      property: x.property.name,
      rentFor: formatMonth(month),
      received: x.receipts.length === 0 ? 'Not yet received' : x.receipts.length === 1 ? formatDate(x.receipts[0].receivedDate) : `${x.receipts.length} payments`,
      amount: x.collected,
      expected: x.expected,
    })).filter((l) => l.amount > 0 || l.expected > 0);
    if (filtered) {
      const sum = Object.values(col.original).reduce((a, b) => a + b, 0) + col.others;
      return {
        ...base,
        kind: 'month',
        title: 'Rental Income Distribution',
        periodLabel: `Rent for ${formatMonth(month, 'long')}`,
        propertyScope: scope.propertyIds.map((id) => props.get(id)?.name).filter(Boolean),
        lines: lines.filter((l) => l.amount > 0),
        total: col.collected,
        paymentsCount: col.byProperty.reduce((a, x) => a + x.receipts.length, 0),
        showSettlement: false,
        members: members.map((m) => settleView({ id: m.id, name: memberLabel(m), original: col.original[m.id] || 0, deductions: 0, credits: 0, net: col.original[m.id] || 0, transferred: 0, remaining: 0, status: 'none' }, meta)),
        others: col.others ? { id: OTHERS_ID, name: memberLabel({ id: OTHERS_ID }), original: col.others, deductions: 0, credits: 0, net: col.others, transferred: 0, remaining: 0 } : null,
        adjustments: [],
        totals: { original: sum, net: sum, transferred: 0, remaining: 0 },
        reconciles: sum === col.collected,
        status: null,
        notes: ['Original shares for the selected properties only. Adjustments and transfers apply to the whole month and appear in the full monthly statement.'],
      };
    }
    const s = monthSettlement(state, settings, month, today);
    const rows = s.rows.map((r) => settleView(r, meta));
    return {
      ...base,
      kind: 'month',
      title: 'Rental Income Distribution',
      periodLabel: `Rent for ${formatMonth(month, 'long')}`,
      lines: lines.filter((l) => l.amount > 0),
      total: s.collected,
      expected: s.expected,
      outstandingRent: s.outstanding,
      paymentsCount: s.byProperty.reduce((a, x) => a + x.receipts.length, 0),
      showSettlement: true,
      members: rows,
      others: s.others ? settleView(s.others, meta) : null,
      adjustments: includeAdjustments ? s.adjustments.map((a) => adjustmentView(a, members, includeNotes)) : [],
      adjustmentsCount: s.adjustments.length,
      totals: {
        original: s.totals.original + (s.others?.original || 0),
        net: s.totals.net + (s.others?.net || 0),
        transferred: s.totals.transferred,
        remaining: s.totals.remaining,
        externalCredits: s.totals.externalCredits,
        externalDeductions: s.totals.externalDeductions,
      },
      reconciles: s.reconciles.shares && s.reconciles.net,
      status: statusLabel(s.status),
      notes: [
        ...(s.totals.externalCredits ? [`Additional payments funded separately (not from rent): ${formatMoney(s.totals.externalCredits)}.`] : []),
        ...(s.totals.externalDeductions ? [`Deductions not passed to another member: ${formatMoney(s.totals.externalDeductions)}.`] : []),
        ...(s.outstanding ? [`Rent still to be collected for this month: ${formatMoney(s.outstanding)}. Shares will be added when it is received.`] : []),
      ],
    };
  }

  // Consolidated: several rental months, explicitly requested.
  let months;
  if (scope.type === 'year') months = monthRange(`${scope.year}-01`, `${scope.year}-12`);
  else months = monthRange(scope.fromMonth, scope.toMonth);
  const known = new Set(settlementMonths(state, today));
  months = months.filter((m) => known.has(m));
  const agg = new Map();
  const lines = [];
  const adjustments = [];
  let total = 0;
  for (const m of months) {
    const s = monthSettlement(state, settings, m, today);
    if (s.collected === 0 && s.adjustments.length === 0 && s.transfers.length === 0) continue;
    total += s.collected;
    lines.push({ property: formatMonth(m, 'long'), rentFor: `${s.byProperty.filter((x) => x.collected > 0).length} propert${s.byProperty.filter((x) => x.collected > 0).length === 1 ? 'y' : 'ies'}`, received: statusLabel(s.status), amount: s.collected, month: m });
    for (const r of [...s.rows, ...(s.others ? [s.others] : [])]) {
      const cur = agg.get(r.id) || { ...r, original: 0, deductions: 0, credits: 0, carriedIn: 0, carriedOut: 0, net: 0, transferred: 0, remaining: 0 };
      for (const k of ['original', 'deductions', 'credits', 'carriedIn', 'carriedOut', 'net', 'transferred', 'remaining']) cur[k] += r[k] || 0;
      agg.set(r.id, cur);
    }
    if (includeAdjustments) adjustments.push(...s.adjustments.map((a) => adjustmentView(a, members, includeNotes)));
  }
  const memberRows = members.map((m) => agg.get(m.id)).filter(Boolean).map((r) => settleView(r, meta));
  const othersRow = agg.get(OTHERS_ID) ? settleView(agg.get(OTHERS_ID), meta) : null;
  const all = [...memberRows, ...(othersRow ? [othersRow] : [])];
  return {
    ...base,
    kind: 'range',
    title: 'Consolidated Rental Distribution',
    periodLabel: scope.type === 'year' ? `Rental months of ${scope.year}` : `Rental months ${formatMonth(scope.fromMonth)} – ${formatMonth(scope.toMonth)}`,
    lines,
    total,
    paymentsCount: null,
    showSettlement: true,
    members: memberRows,
    others: othersRow,
    adjustments,
    totals: {
      original: all.reduce((a, r) => a + r.original, 0),
      net: all.reduce((a, r) => a + r.net, 0),
      transferred: all.filter((r) => !r.isMe).reduce((a, r) => a + r.transferred, 0),
      remaining: all.filter((r) => !r.isMe).reduce((a, r) => a + Math.max(0, r.remaining), 0),
    },
    reconciles: all.reduce((a, r) => a + r.original, 0) === total,
    status: null,
    notes: ['Consolidated view of several rental months. Each month is still settled separately; remaining balances stay with their own month.'],
  };
}

const m$ = (v) => formatMoney(v);
const n$ = (v) => formatMoney(v, { currency: false });

/** WhatsApp-formatted text (uses *bold* and _italic_). */
export function statementText(model) {
  const L = [];
  L.push('*🏢 Batal Properties*');
  L.push(`*${model.title}*`);
  L.push(model.periodLabel + (model.status ? ` · ${model.status}` : ''));
  if (model.propertyScope) L.push(`_Properties: ${model.propertyScope.join(', ')}_`);
  L.push('');
  if (model.lines.length === 0) {
    L.push('No rent was collected for this period yet.');
  } else {
    L.push(model.kind === 'range' ? '*Rent collected by rental month*' : '*Rent collected*');
    for (const l of model.lines) {
      if (model.kind === 'range') L.push(`• ${l.property}: *${m$(l.amount)}* (${l.received})`);
      else L.push(`• ${l.property}: *${m$(l.amount)}*${model.kind === 'payment' ? `\n   Rent for: ${l.rentFor}` : ''}${l.received ? ` _(received ${l.received})_` : ''}`);
    }
    L.push(`*Total collected: ${m$(model.total)}*`);
  }
  L.push('');
  L.push(model.showSettlement ? '*1) Ownership shares (original)*' : '*Family shares*');
  for (const r of model.members) L.push(`• ${r.name} (${r.percent}): ${m$(r.original)}`);
  if (model.others) L.push(`• ${model.others.name}: ${m$(model.others.original)}`);
  if (model.showSettlement) {
    L.push('');
    L.push('*2) Settlement*');
    for (const r of [...model.members, ...(model.others ? [model.others] : [])]) {
      L.push(`• *${r.name}*${r.isMe ? ' (collector — kept)' : ''}`);
      const adj = [];
      const ded = r.deductions - (r.carriedOut || 0);
      const cred = r.credits - (r.carriedIn || 0);
      if (ded) adj.push(`Deductions −${n$(ded)}`);
      if (cred) adj.push(`Credits +${n$(cred)}`);
      if (r.carriedIn) adj.push(`Brought forward +${n$(r.carriedIn)}`);
      if (r.carriedOut) adj.push(`Carried to next month −${n$(r.carriedOut)}`);
      L.push(`   Share ${n$(r.original)}${adj.length ? ` · ${adj.join(' · ')}` : ''}`);
      if (r.isMe) L.push(`   Net *${m$(r.net)}*`);
      else L.push(`   Net payable *${m$(r.net)}* · Transferred ${n$(r.transferred)} · ${r.remaining > 0 ? `*Remaining ${m$(r.remaining)}*` : r.remaining < 0 ? `Overpaid ${m$(-r.remaining)}` : 'Settled ✅'}`);
    }
    if (model.adjustments.length) {
      L.push('');
      L.push('*Adjustments*');
      for (const a of model.adjustments) {
        L.push(`• ${a.type}: ${a.parties} · ${m$(a.amount)}${a.reason ? ` — ${a.reason}` : ''}${model.kind === 'range' ? ` (${formatMonth(a.month)})` : ''}`);
        if (a.notes) L.push(`   _Note: ${a.notes}_`);
      }
    }
    L.push('');
    L.push(`*Net payable: ${m$(model.totals.net)}* · Transferred: ${m$(model.totals.transferred)} · *Remaining: ${m$(model.totals.remaining)}*${model.reconciles ? ' ✅' : ''}`);
  } else {
    L.push('');
    L.push(`*Total distributed: ${m$(model.totals.original)}*${model.reconciles ? ' ✅' : ''}`);
  }
  for (const n of model.notes) L.push(`_${n}_`);
  L.push(`_Generated ${formatDate(model.generatedOn)} · Batal Properties_`);
  return L.join('\n');
}

/** Convert to the report model used by the PDF renderer. */
export function statementToReport(model) {
  const col = (key, label, type = 'text', extra = {}) => ({ key, label, type, align: type === 'money' ? 'right' : 'left', ...extra });
  const rowsAll = [...model.members, ...(model.others ? [model.others] : [])];
  const sections = [
    {
      title: model.kind === 'range' ? 'Rent collected by rental month' : 'Rent collected',
      columns: model.kind === 'range'
        ? [col('property', 'Rental month'), col('rentFor', 'Properties'), col('received', 'Status'), col('amount', 'Collected', 'money')]
        : [col('property', 'Property'), col('rentFor', 'Rent for'), col('received', 'Received'), col('amount', 'Amount', 'money')],
      rows: model.lines,
      total: { property: 'Total collected', amount: model.total },
    },
    {
      title: model.showSettlement ? '1. Original ownership-based shares' : 'Family distribution',
      columns: [col('name', 'Family member'), col('share', 'Ownership share'), col('original', 'Original share', 'money')],
      rows: rowsAll.map((r) => ({ name: r.name, share: r.fraction ? `${r.fraction} · ${r.percent}` : 'Outside family', original: r.original })),
      total: { name: 'Total', original: model.totals.original },
    },
  ];
  if (model.showSettlement) {
    sections.push({
      title: '2. Settlement after adjustments',
      columns: [col('name', 'Member'), col('original', 'Original', 'money'), col('deductions', 'Deductions', 'money'), col('credits', 'Credits', 'money'), col('net', 'Net payable', 'money'), col('transferred', 'Transferred', 'money'), col('remaining', 'Remaining', 'money')],
      rows: rowsAll.map((r) => ({
        name: r.name + (r.isMe ? ' (kept)' : ''), original: r.original, deductions: r.deductions ? -r.deductions : null, credits: r.credits || null, net: r.net, transferred: r.isMe ? null : r.transferred, remaining: r.isMe ? null : r.remaining,
      })),
      total: { name: 'Total', original: model.totals.original, net: model.totals.net, transferred: model.totals.transferred, remaining: model.totals.remaining },
    });
    if (model.adjustments.length) {
      sections.push({
        title: 'Adjustments',
        columns: [col('type', 'Type'), col('parties', 'Members'), col('reason', model.includeNotes ? 'Reason / note' : 'Reason', 'text', { wide: true }), col('amount', 'Amount', 'money')],
        rows: model.adjustments.map((a) => ({ type: a.type + (model.kind === 'range' ? ` (${formatMonth(a.month)})` : ''), parties: a.parties, reason: [a.reason, a.notes].filter(Boolean).join(' — '), amount: a.amount })),
      });
    }
  }
  return {
    id: 'share',
    title: model.title,
    subtitle: model.periodLabel + (model.status ? ` · ${model.status}` : '') + (model.propertyScope ? ` · ${model.propertyScope.join(', ')}` : ''),
    generatedAt: model.generatedAt,
    summary: model.showSettlement ? [
      { label: 'Total rent collected', value: model.total, type: 'money' },
      { label: 'Net payable', value: model.totals.net, type: 'money' },
      { label: 'Transferred', value: model.totals.transferred, type: 'money' },
      { label: 'Remaining', value: model.totals.remaining, type: 'money' },
    ] : [
      { label: 'Total rent collected', value: model.total, type: 'money' },
      { label: 'Total distributed', value: model.totals.original, type: 'money' },
      ...(model.receivedDate ? [{ label: 'Received on', value: model.receivedDate, type: 'text' }] : []),
    ],
    sections,
    notes: [
      ...model.notes,
      'Original shares are calculated on rent actually collected for the rental month and add up exactly to the total (largest-remainder rounding to the piaster). Net payable = original + credits − deductions; Remaining = net payable − transfers.',
    ],
  };
}

export { rentalMonthOf };
