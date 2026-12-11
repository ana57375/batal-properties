// Report models. Each builder returns a renderer-neutral model used for screen, CSV and PDF.
import { formatMoney, formatRatio, formatPercentBp } from './money.js';
import {
  daysInMonth, formatDate, formatMonth, formatMonthSpan, monthOf, monthRange, yearOf, isMonthKey, diffDays, nowStamp,
} from './dates.js';
import {
  propertyLedger, OPENING, monthlySeries, yearlySeries,
} from './ledger.js';
import {
  sortedHistory, upcomingIncrease, typeLabel, currentRent, rentLabel, frequencyLabel,
} from './rent.js';
import {
  memberLabel, shareFraction, sharePercent, OTHERS_ID,
} from './shares.js';
import {
  monthCollections, monthSettlement, familyBalances, memberMonthRows, settlementMonths, adjustmentTypeLabel, describeAdjustment, statusLabel,
} from './settlement.js';

export const REPORTS = [
  { id: 'monthly', title: 'Monthly collection', description: 'Expected, collected and outstanding rent for one month.', filters: ['month', 'property'] },
  { id: 'annual', title: 'Annual rental income', description: 'Month-by-month income for a year.', filters: ['year', 'property'] },
  { id: 'statement', title: 'Property statement', description: 'Charges, payments and running balance for one property.', filters: ['propertyRequired', 'range'] },
  { id: 'outstanding', title: 'Outstanding rent', description: 'Unpaid rent with ageing, as of today.', filters: ['property'] },
  { id: 'settlement', title: 'Monthly settlement', description: 'One rental month: collections, original shares, adjustments, net payable, transfers and balances.', filters: ['month'] },
  { id: 'distribution', title: 'Family distribution statement', description: 'Original shares, adjustments, net payable, transfers and balances by rental month.', filters: ['member', 'range'] },
  { id: 'increases', title: 'Rent increase history', description: 'Every rent change and upcoming increases.', filters: ['property'] },
  { id: 'expected', title: 'Expected vs actual', description: 'Collection rate and variance by month.', filters: ['range', 'property'] },
  { id: 'growth', title: 'Year-over-year growth', description: 'Annual rental income and growth.', filters: ['property'] },
];

const monthsOfYearList = (year) => Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
const col_ = (key, label, type = 'text', extra = {}) => ({ key, label, type, align: type === 'money' || type === 'number' || type === 'percent' ? 'right' : 'left', ...extra });

function rangeDates(from, to) {
  const [ty, tm] = to.split('-').map(Number);
  return { fromDate: `${from}-01`, toDate: `${to}-${String(daysInMonth(ty, tm)).padStart(2, '0')}` };
}

function selectProperties(state, propertyId) {
  if (!propertyId || propertyId === 'all') return state.properties;
  return state.properties.filter((p) => p.id === propertyId);
}

function propertyFilterLabel(state, propertyId) {
  if (!propertyId || propertyId === 'all') return 'All properties';
  return state.properties.find((p) => p.id === propertyId)?.name || 'Property';
}

function base(id, subtitle) {
  const meta = REPORTS.find((r) => r.id === id);
  return { id, title: meta?.title || 'Report', subtitle, generatedAt: nowStamp(), summary: [], sections: [], notes: [] };
}

function statusText(s) {
  return { paid: 'Paid', partial: 'Partial', unpaid: 'Unpaid', none: '—' }[s] || s;
}

function monthsCovered(payment) {
  const keys = (payment.allocations || []).map((a) => a.key);
  const parts = [];
  if (keys.includes(OPENING)) parts.push('Prev. balance');
  const ms = keys.filter(isMonthKey);
  if (ms.length) parts.push(formatMonthSpan(ms));
  return parts.join(' + ');
}

/* ---------------- Monthly collection (by rental month) ---------------- */
function monthlyReport(state, settings, f, today) {
  const month = f.month || monthOf(today);
  const propIds = !f.propertyId || f.propertyId === 'all' ? null : [f.propertyId];
  const col = monthCollections(state, settings, month, { propertyIds: propIds });
  const rows = col.byProperty.map((x) => ({
    property: x.property.name + (x.property.archived ? ' (archived)' : ''),
    tenant: x.property.tenantName || '',
    expected: x.expected,
    collected: x.collected,
    outstanding: x.outstanding,
    status: statusText(x.collected >= x.expected && x.expected > 0 ? 'paid' : x.collected > 0 ? 'partial' : 'unpaid'),
  }));
  const r = base('monthly', `Rent for ${formatMonth(month, 'long')} · ${propertyFilterLabel(state, f.propertyId)}`);
  r.summary = [
    { label: 'Expected rent', value: col.expected, type: 'money' },
    { label: 'Collected for the month', value: col.collected, type: 'money' },
    { label: 'Outstanding for the month', value: col.outstanding, type: 'money' },
    { label: 'Collection rate', value: formatRatio(col.collected, col.expected, 1), type: 'text' },
  ];
  r.sections.push({
    title: 'By property',
    columns: [col_('property', 'Property'), col_('tenant', 'Tenant'), col_('expected', 'Expected', 'money'), col_('collected', 'Collected', 'money'), col_('outstanding', 'Outstanding', 'money'), col_('status', 'Status')],
    rows,
    total: { property: 'Total', expected: col.expected, collected: col.collected, outstanding: col.outstanding },
  });
  const receipts = col.byProperty.flatMap((x) => x.receipts.map((rc) => ({ ...rc, property: x.property.name })))
    .sort((a, b) => a.receivedDate.localeCompare(b.receivedDate));
  r.sections.push({
    title: `Payments applied to ${formatMonth(month)} rent`,
    note: 'Shows the part of each payment that belongs to this rental month, with the date it was actually received.',
    columns: [col_('date', 'Received on'), col_('property', 'Property'), col_('method', 'Method'), col_('amount', 'Applied to month', 'money')],
    rows: receipts.map((x) => ({ date: formatDate(x.receivedDate), property: x.property + (x.isPreviousBalance ? ' (previous balance)' : ''), method: x.method === 'cash' ? 'Cash' : 'Bank transfer', amount: x.amount })),
    total: { date: 'Total', amount: col.collected },
  });
  return r;
}

/* ---------------- Annual income (by rental month) ---------------- */
function annualReport(state, settings, f, today) {
  const year = Number(f.year) || yearOf(today);
  const props = selectProperties(state, f.propertyId);
  const propIds = props.map((p) => p.id);
  const me = (settings.members || []).find((m) => m.isMe);
  const rows = monthsOfYearList(year).map((m) => {
    const c = monthCollections(state, settings, m, { propertyIds: propIds });
    return { month: formatMonth(m), expected: c.expected, collected: c.collected, outstanding: c.outstanding, myShare: me ? c.original[me.id] || 0 : 0 };
  });
  const sum = (k) => rows.reduce((a, r0) => a + r0[k], 0);
  const r = base('annual', `Rent for ${year} · ${propertyFilterLabel(state, f.propertyId)}`);
  r.summary = [
    { label: 'Rent collected for the year', value: sum('collected'), type: 'money' },
    { label: 'Expected rent', value: sum('expected'), type: 'money' },
    { label: 'Outstanding for the year', value: sum('outstanding'), type: 'money' },
    ...(me ? [{ label: `${memberLabel(me)}'s original share`, value: sum('myShare'), type: 'money' }] : []),
  ];
  r.sections.push({
    title: 'By rental month',
    columns: [col_('month', 'Month'), col_('expected', 'Expected', 'money'), col_('collected', 'Collected', 'money'), col_('outstanding', 'Outstanding', 'money'), ...(me ? [col_('myShare', `${memberLabel(me)}'s share`, 'money')] : [])],
    rows,
    total: { month: 'Total', expected: sum('expected'), collected: sum('collected'), outstanding: sum('outstanding'), myShare: sum('myShare') },
  });
  const byProp = props.map((p) => {
    let e = 0;
    let c = 0;
    for (const m of monthsOfYearList(year)) {
      const x = monthCollections(state, settings, m, { propertyIds: [p.id] });
      e += x.expected;
      c += x.collected;
    }
    return { property: p.name + (p.archived ? ' (archived)' : ''), expected: e, collected: c, outstanding: Math.max(0, e - c) };
  }).filter((x) => x.expected || x.collected);
  r.sections.push({
    title: 'By property',
    columns: [col_('property', 'Property'), col_('expected', 'Expected', 'money'), col_('collected', 'Collected', 'money'), col_('outstanding', 'Outstanding', 'money')],
    rows: byProp,
    total: { property: 'Total', expected: byProp.reduce((a, x) => a + x.expected, 0), collected: byProp.reduce((a, x) => a + x.collected, 0), outstanding: byProp.reduce((a, x) => a + x.outstanding, 0) },
  });
  r.notes.push('Every amount belongs to the rental month it pays for, regardless of when it was received.');
  return r;
}

/* ---------------- Property statement ---------------- */
function statementReport(state, settings, f, today) {
  const p = state.properties.find((x) => x.id === f.propertyId) || state.properties[0];
  if (!p) {
    const r = base('statement', 'No property selected');
    r.notes.push('Add a property first.');
    return r;
  }
  const from = f.from || p.trackingStart;
  const to = f.to || monthOf(today);
  const { fromDate, toDate } = rangeDates(from, to);
  const ledger = propertyLedger(p, state.payments, today, { dueThrough: to > monthOf(today) ? to : monthOf(today) });
  const lines = [];
  for (const c of ledger.charges) {
    lines.push({ date: c.due, sort: 0, description: c.key === OPENING ? 'Previous outstanding balance' : `Rent ${formatMonth(c.month)}`, charge: c.expected, payment: 0 });
  }
  for (const pay of ledger.payments) {
    lines.push({
      date: pay.receivedDate,
      sort: 1,
      description: `Payment (${pay.method === 'cash' ? 'cash' : 'bank transfer'}) · ${monthsCovered(pay)}${pay.reference ? ` · Ref ${pay.reference}` : ''}`,
      charge: 0,
      payment: pay.amount,
    });
  }
  lines.sort((a, b) => (a.date === b.date ? a.sort - b.sort : a.date < b.date ? -1 : 1));
  let opening = 0;
  const rows = [];
  let balance = 0;
  for (const l of lines) {
    if (l.date < fromDate) {
      opening += l.charge - l.payment;
      continue;
    }
    if (l.date > toDate) continue;
    if (rows.length === 0) balance = opening;
    balance += l.charge - l.payment;
    rows.push({ date: formatDate(l.date), description: l.description, charge: l.charge || null, payment: l.payment || null, balance });
  }
  if (rows.length === 0) balance = opening;
  const charges = rows.reduce((a, x) => a + (x.charge || 0), 0);
  const paymentsSum = rows.reduce((a, x) => a + (x.payment || 0), 0);
  const r = base('statement', `${p.name} · ${formatMonth(from)} – ${formatMonth(to)}`);
  r.summary = [
    { label: 'Tenant', value: p.tenantName || '—', type: 'text' },
    { label: 'Type', value: typeLabel(p.type), type: 'text' },
    { label: `Current ${rentLabel(p).toLowerCase()}`, value: currentRent(p, today), type: 'money' },
    { label: 'Paid', value: frequencyLabel(p), type: 'text' },
    { label: 'Opening balance', value: opening, type: 'money' },
    { label: 'Rent charged', value: charges, type: 'money' },
    { label: 'Payments received', value: paymentsSum, type: 'money' },
    { label: balance >= 0 ? 'Closing balance owed' : 'Closing credit (paid in advance)', value: Math.abs(balance), type: 'money' },
  ];
  r.sections.push({
    title: 'Statement',
    columns: [col_('date', 'Date'), col_('description', 'Description', 'text', { wide: true }), col_('charge', 'Rent due', 'money'), col_('payment', 'Paid', 'money'), col_('balance', 'Balance', 'money')],
    rows: [{ date: formatDate(fromDate), description: 'Opening balance', charge: null, payment: null, balance: opening }, ...rows],
    total: { date: 'Closing', charge: charges, payment: paymentsSum, balance },
  });
  r.notes.push('Balance = rent due minus payments received. A negative balance means the tenant has paid in advance.');
  return r;
}

/* ---------------- Outstanding ---------------- */
function outstandingReport(state, settings, f, today) {
  const props = selectProperties(state, f.propertyId).filter((p) => !p.archived || f.propertyId === p.id);
  const grace = settings.reminders?.graceDays || 0;
  const rows = [];
  const aging = { current: 0, d30: 0, d60: 0, d90: 0, older: 0 };
  let total = 0;
  for (const p of props) {
    const ledger = propertyLedger(p, state.payments, today, { graceDays: grace });
    for (const c of ledger.charges) {
      if (c.outstanding <= 0) continue;
      const days = Math.max(0, diffDays(c.due, today));
      rows.push({
        property: p.name,
        tenant: p.tenantName || '',
        month: c.key === OPENING ? 'Previous balance' : formatMonth(c.month),
        due: formatDate(c.due),
        expected: c.expected,
        paid: c.paid,
        outstanding: c.outstanding,
        days: c.overdue ? days : 0,
      });
      total += c.outstanding;
      if (!c.overdue) aging.current += c.outstanding;
      else if (days <= 30) aging.d30 += c.outstanding;
      else if (days <= 60) aging.d60 += c.outstanding;
      else if (days <= 90) aging.d90 += c.outstanding;
      else aging.older += c.outstanding;
    }
  }
  const r = base('outstanding', `As of ${formatDate(today)} · ${propertyFilterLabel(state, f.propertyId)}`);
  r.summary = [
    { label: 'Total outstanding', value: total, type: 'money' },
    { label: 'Not yet overdue', value: aging.current, type: 'money' },
    { label: 'Overdue 1–30 days', value: aging.d30, type: 'money' },
    { label: 'Overdue 31–60 days', value: aging.d60, type: 'money' },
    { label: 'Overdue 61–90 days', value: aging.d90, type: 'money' },
    { label: 'Overdue 90+ days', value: aging.older, type: 'money' },
  ];
  r.sections.push({
    title: 'Unpaid rent',
    columns: [col_('property', 'Property'), col_('tenant', 'Tenant'), col_('month', 'Month'), col_('due', 'Due'), col_('expected', 'Rent', 'money'), col_('paid', 'Paid', 'money'), col_('outstanding', 'Outstanding', 'money'), col_('days', 'Days late', 'number')],
    rows,
    total: { property: 'Total', outstanding: total },
  });
  return r;
}

/* ---------------- Settlement & distribution (by rental month) ---------------- */
const SETTLE_COLS = () => [
  col_('member', 'Member'), col_('original', 'Original share', 'money'), col_('deductions', 'Deductions', 'money'), col_('credits', 'Credits', 'money'),
  col_('net', 'Net payable', 'money'), col_('transferred', 'Transferred', 'money'), col_('remaining', 'Remaining', 'money'),
];

function settleRow(r) {
  return {
    member: r.name + (r.isMe ? ' (kept)' : ''),
    original: r.original,
    deductions: r.deductions ? -r.deductions : null,
    credits: r.credits || null,
    net: r.net,
    transferred: r.isMe ? null : r.transferred,
    remaining: r.isMe ? null : r.remaining,
  };
}

function adjustmentRows(list, members) {
  return list.map((a) => ({
    month: formatMonth(a.month),
    date: a.date ? formatDate(a.date) : '',
    type: adjustmentTypeLabel(a.type),
    parties: describeAdjustment(a, members),
    reason: a.reason || '',
    amount: a.amount,
  }));
}

function settlementReport(state, settings, f, today) {
  const month = f.month || monthOf(today);
  const members = settings.members || [];
  const s0 = monthSettlement(state, settings, month, today);
  const r = base('settlement', `Rental month ${formatMonth(month, 'long')} · ${statusLabel(s0.status)}`);
  r.summary = [
    { label: 'Rent collected for the month', value: s0.collected, type: 'money' },
    { label: 'Expected rent', value: s0.expected, type: 'money' },
    { label: 'Still to collect', value: s0.outstanding, type: 'money' },
    { label: 'Net payable to family', value: s0.rows.filter((x) => !x.isMe).reduce((a, x) => a + x.net, 0) + (s0.others?.net || 0), type: 'money' },
    { label: 'Transferred', value: s0.totals.transferred, type: 'money' },
    { label: 'Remaining to pay', value: s0.totals.remaining, type: 'money' },
  ];
  r.sections.push({
    title: 'Rent collected by property',
    columns: [col_('property', 'Property'), col_('expected', 'Expected', 'money'), col_('collected', 'Collected', 'money'), col_('outstanding', 'Outstanding', 'money')],
    rows: s0.byProperty.map((x) => ({ property: x.property.name, expected: x.expected, collected: x.collected, outstanding: x.outstanding })),
    total: { property: 'Total', expected: s0.expected, collected: s0.collected, outstanding: s0.outstanding },
  });
  r.sections.push({
    title: 'Original ownership-based shares',
    columns: [col_('member', 'Member'), col_('share', 'Share'), col_('original', 'Original share', 'money')],
    rows: [...s0.rows.map((x) => ({ member: x.name, share: `${shareFraction(x.member, members)} · ${sharePercent(x.member, members)}`, original: x.original })),
      ...(s0.others ? [{ member: s0.others.name, share: 'Outside family', original: s0.others.original }] : [])],
    total: { member: 'Total', original: s0.totals.original + (s0.others?.original || 0) },
  });
  r.sections.push({
    title: 'Settlement after adjustments',
    columns: SETTLE_COLS(),
    rows: [...s0.rows.map(settleRow), ...(s0.others ? [settleRow(s0.others)] : [])],
    total: { member: 'Total', original: s0.totals.original + (s0.others?.original || 0), net: s0.totals.net + (s0.others?.net || 0), transferred: s0.totals.transferred, remaining: s0.totals.remaining },
  });
  r.sections.push({
    title: 'Adjustments',
    columns: [col_('date', 'Date'), col_('type', 'Type'), col_('parties', 'Members'), col_('reason', 'Reason', 'text', { wide: true }), col_('amount', 'Amount', 'money')],
    rows: adjustmentRows(s0.adjustments, members),
  });
  r.sections.push({
    title: 'Transfers for this month',
    columns: [col_('date', 'Date'), col_('member', 'Paid to'), col_('method', 'Method'), col_('amount', 'Amount', 'money')],
    rows: s0.transfers.map((t) => ({ date: formatDate(t.date), member: memberLabel(t.memberId === OTHERS_ID ? { id: OTHERS_ID } : members.find((m) => m.id === t.memberId)), method: t.method === 'cash' ? 'Cash' : 'Bank transfer', amount: t.amount })),
    total: { date: 'Total', amount: s0.totals.transferred },
  });
  r.notes.push('Net payable = original share + credits − deductions. Remaining = net payable − transfers made for this rental month.');
  if (!s0.reconciles.shares || !s0.reconciles.net) r.notes.push('Warning: totals do not reconcile — please review adjustments.');
  return r;
}

function distributionReport(state, settings, f, today) {
  const members = settings.members || [];
  if (f.memberId && f.memberId !== 'all') return memberReport(state, settings, f, today);
  const from = f.from || `${yearOf(today)}-01`;
  const to = f.to || monthOf(today);
  const months = settlementMonths(state, today).filter((m) => m >= from && m <= to).sort();
  const totals = {};
  const add = (row) => {
    const t = totals[row.id] || (totals[row.id] = { ...row, original: 0, credits: 0, deductions: 0, net: 0, transferred: 0, remaining: 0 });
    for (const k of ['original', 'credits', 'deductions', 'net', 'transferred', 'remaining']) t[k] += row[k];
  };
  const monthRows = [];
  const adjustments = [];
  for (const m of months) {
    const s0 = monthSettlement(state, settings, m, today);
    s0.rows.forEach(add);
    if (s0.others) add(s0.others);
    adjustments.push(...s0.adjustments);
    monthRows.push({ month: formatMonth(m), collected: s0.collected, net: s0.totals.net + (s0.others?.net || 0), transferred: s0.totals.transferred, remaining: s0.totals.remaining, status: statusLabel(s0.status) });
  }
  const list = [...members.map((m) => totals[m.id]).filter(Boolean), ...(totals[OTHERS_ID] ? [totals[OTHERS_ID]] : [])];
  const r = base('distribution', `Rental months ${formatMonth(from)} – ${formatMonth(to)} (consolidated)`);
  const fam = familyBalances(state, settings, today);
  r.summary = [
    { label: 'Rent collected for these months', value: monthRows.reduce((a, x) => a + x.collected, 0), type: 'money' },
    { label: 'Remaining for these months', value: monthRows.reduce((a, x) => a + x.remaining, 0), type: 'money' },
    { label: 'Payable to family (all months)', value: fam.payable, type: 'money' },
  ];
  r.sections.push({
    title: 'Family members',
    columns: SETTLE_COLS(),
    rows: list.map(settleRow),
  });
  r.sections.push({
    title: 'By rental month',
    columns: [col_('month', 'Month'), col_('collected', 'Collected', 'money'), col_('net', 'Net payable', 'money'), col_('transferred', 'Transferred', 'money'), col_('remaining', 'Remaining', 'money'), col_('status', 'Status')],
    rows: monthRows,
    total: { month: 'Total', collected: monthRows.reduce((a, x) => a + x.collected, 0), net: monthRows.reduce((a, x) => a + x.net, 0), transferred: monthRows.reduce((a, x) => a + x.transferred, 0), remaining: monthRows.reduce((a, x) => a + x.remaining, 0) },
  });
  r.sections.push({
    title: 'Adjustments',
    columns: [col_('month', 'Month'), col_('type', 'Type'), col_('parties', 'Members'), col_('reason', 'Reason', 'text', { wide: true }), col_('amount', 'Amount', 'money')],
    rows: adjustmentRows(adjustments, members),
  });
  r.notes.push('Each rental month is settled separately. Original shares are calculated on rent actually collected for that month; adjustments and transfers are recorded against the month they settle.');
  if (settings.distribution?.confirmedAt) r.notes.push(`Distribution arrangement confirmed on ${formatDate(settings.distribution.confirmedAt.slice(0, 10))}.`);
  return r;
}

/** Individual statement for one family member by rental month (shareable PDF). */
function memberReport(state, settings, f, today) {
  const members = settings.members || [];
  const m = f.memberId === OTHERS_ID ? { id: OTHERS_ID, name: 'Other co-owners', weight: 0 } : members.find((x) => x.id === f.memberId);
  const from = f.from || null;
  const to = f.to || monthOf(today);
  const rows = memberMonthRows(state, settings, m.id, today).filter((x) => (!from || x.month >= from) && x.month <= to).sort((a, b) => a.month.localeCompare(b.month));
  const name = memberLabel(m);
  const sum = (k) => rows.reduce((a, x) => a + x[k], 0);
  const r = base('distribution', `${name} · ${from ? `${formatMonth(from)} – ` : 'up to '}${formatMonth(to)}`);
  r.title = `Statement · ${name}`;
  r.summary = [
    ...(m.id !== OTHERS_ID ? [{ label: 'Confirmed share', value: `${shareFraction(m, members)} (${sharePercent(m, members)})`, type: 'text' }] : []),
    { label: 'Original shares', value: sum('original'), type: 'money' },
    { label: 'Adjustments (net)', value: sum('credits') - sum('deductions'), type: 'money' },
    { label: 'Net payable', value: sum('net'), type: 'money' },
    ...(m.isMe ? [] : [{ label: 'Transferred', value: sum('transferred'), type: 'money' }, { label: 'Remaining', value: sum('remaining'), type: 'money' }]),
  ];
  r.sections.push({
    title: 'By rental month',
    columns: [col_('month', 'Rental month'), col_('original', 'Original share', 'money'), col_('deductions', 'Deductions', 'money'), col_('credits', 'Credits', 'money'), col_('net', 'Net payable', 'money'), ...(m.isMe ? [] : [col_('transferred', 'Transferred', 'money'), col_('remaining', 'Remaining', 'money')]), col_('status', 'Status')],
    rows: rows.map((x) => ({ month: formatMonth(x.month), original: x.original, deductions: x.deductions ? -x.deductions : null, credits: x.credits || null, net: x.net, transferred: x.transferred, remaining: x.remaining, status: statusLabel(x.status) })),
    total: { month: 'Total', original: sum('original'), deductions: sum('deductions') ? -sum('deductions') : null, credits: sum('credits') || null, net: sum('net'), transferred: sum('transferred'), remaining: sum('remaining') },
  });
  const adj = rows.flatMap((x) => x.adjustments);
  if (adj.length) {
    r.sections.push({
      title: 'Adjustments',
      columns: [col_('month', 'Month'), col_('type', 'Type'), col_('parties', 'Members'), col_('reason', 'Reason', 'text', { wide: true }), col_('amount', 'Amount', 'money')],
      rows: adjustmentRows(adj, members).map((a, i) => ({ ...a, amount: adj[i].fromMemberId === m.id ? -adj[i].amount : adj[i].amount })),
    });
  }
  const tr = rows.flatMap((x) => x.transfers.map((t) => ({ ...t, month: x.month })));
  if (tr.length && !m.isMe) {
    r.sections.push({
      title: 'Transfers',
      columns: [col_('date', 'Transfer date'), col_('month', 'For rental month'), col_('method', 'Method'), col_('amount', 'Amount', 'money')],
      rows: tr.sort((a, b) => a.date.localeCompare(b.date)).map((t) => ({ date: formatDate(t.date), month: formatMonth(t.month), method: t.method === 'cash' ? 'Cash' : 'Bank transfer', amount: t.amount })),
      total: { date: 'Total', amount: tr.reduce((a, t) => a + t.amount, 0) },
    });
  }
  r.notes.push('Original shares come from rent actually collected for each rental month. Adjustments and transfers are recorded against the month they belong to.');
  r.memberId = m.id;
  return r;
}

/* ---------------- Rent increase history ---------------- */
function increasesReport(state, settings, f, today) {
  const props = selectProperties(state, f.propertyId);
  const rows = [];
  for (const p of props) {
    for (const h of sortedHistory(p)) {
      const prev = h.kind === 'initial' ? null : h.previousAmount;
      rows.push({
        property: p.name,
        effective: formatMonth(h.effectiveFrom),
        kind: h.kind === 'initial' ? 'Starting rent' : h.kind === 'increase' ? (h.automatic ? 'Annual increase (auto)' : 'Annual increase') : 'Rent change',
        previous: prev,
        amount: h.amount,
        change: prev === null || prev === undefined ? null : h.amount - prev,
        pct: prev ? formatRatio(h.amount - prev, prev, 2) : '',
      });
    }
  }
  const upcoming = props
    .filter((p) => !p.archived)
    .map((p) => ({ p, inc: upcomingIncrease(p, today) }))
    .filter((x) => x.inc)
    .map(({ p, inc }) => ({
      property: p.name,
      date: formatDate(inc.date),
      terms: p.increase.type === 'percent' ? formatPercentBp(p.increase.value) : formatMoney(p.increase.value),
      current: inc.fromAmount,
      next: inc.toAmount,
      change: inc.delta,
      mode: inc.pending ? 'Awaiting confirmation' : inc.mode === 'auto' ? 'Automatic' : 'Manual confirmation',
    }));
  const r = base('increases', propertyFilterLabel(state, f.propertyId));
  r.sections.push({
    title: 'Rent history',
    columns: [col_('property', 'Property'), col_('effective', 'Effective'), col_('kind', 'Type'), col_('previous', 'Previous', 'money'), col_('amount', 'New rent', 'money'), col_('change', 'Change', 'money'), col_('pct', 'Change %', 'percent')],
    rows,
  });
  r.sections.push({
    title: 'Upcoming increases',
    columns: [col_('property', 'Property'), col_('date', 'Date'), col_('terms', 'Terms'), col_('current', 'Current', 'money'), col_('next', 'New', 'money'), col_('change', 'Increase', 'money'), col_('mode', 'Mode')],
    rows: upcoming,
  });
  r.notes.push('Past payments are never changed when rent changes; each month keeps the rent that applied to it.');
  return r;
}

/* ---------------- Expected vs actual ---------------- */
function expectedReport(state, settings, f, today) {
  const from = f.from || `${yearOf(today)}-01`;
  const to = f.to || monthOf(today);
  const props = selectProperties(state, f.propertyId);
  const months = monthRange(from, to);
  const rows = months.map((m) => ({ month: m, expected: 0, collected: 0 }));
  const idx = new Map(months.map((m, i) => [m, i]));
  for (const p of props) {
    const ledger = propertyLedger(p, state.payments, today, { throughMonth: to });
    for (const c of ledger.charges) {
      if (c.key === OPENING || !idx.has(c.key)) continue;
      const row = rows[idx.get(c.key)];
      row.expected += c.expected;
      row.collected += Math.min(c.paid, c.expected);
    }
  }
  const out = rows.map((x) => ({
    month: formatMonth(x.month),
    expected: x.expected,
    collected: x.collected,
    variance: x.collected - x.expected,
    rate: x.expected ? formatRatio(x.collected, x.expected, 1) : '—',
  }));
  const e = rows.reduce((a, x) => a + x.expected, 0);
  const c = rows.reduce((a, x) => a + x.collected, 0);
  const r = base('expected', `${formatMonth(from)} – ${formatMonth(to)} · ${propertyFilterLabel(state, f.propertyId)}`);
  r.summary = [
    { label: 'Expected', value: e, type: 'money' },
    { label: 'Collected', value: c, type: 'money' },
    { label: 'Variance', value: c - e, type: 'money' },
    { label: 'Collection rate', value: formatRatio(c, e, 1), type: 'text' },
  ];
  r.sections.push({
    title: 'By month',
    columns: [col_('month', 'Month'), col_('expected', 'Expected', 'money'), col_('collected', 'Collected', 'money'), col_('variance', 'Variance', 'money'), col_('rate', 'Rate', 'percent')],
    rows: out,
    total: { month: 'Total', expected: e, collected: c, variance: c - e, rate: formatRatio(c, e, 1) },
  });
  const byProp = props.map((p) => {
    const ledger = propertyLedger(p, state.payments, today, { throughMonth: to });
    const ch = ledger.charges.filter((x) => x.key !== OPENING && idx.has(x.key));
    const pe = ch.reduce((a, x) => a + x.expected, 0);
    const pc = ch.reduce((a, x) => a + Math.min(x.paid, x.expected), 0);
    return { property: p.name, expected: pe, collected: pc, variance: pc - pe, rate: pe ? formatRatio(pc, pe, 1) : '—' };
  }).filter((x) => x.expected);
  r.sections.push({
    title: 'By property',
    columns: [col_('property', 'Property'), col_('expected', 'Expected', 'money'), col_('collected', 'Collected', 'money'), col_('variance', 'Variance', 'money'), col_('rate', 'Rate', 'percent')],
    rows: byProp,
  });
  return r;
}

/* ---------------- Year-over-year ---------------- */
function growthReport(state, settings, f, today) {
  const props = selectProperties(state, f.propertyId);
  const sub = { ...state, properties: props, payments: state.payments.filter((x) => props.some((p) => p.id === x.propertyId)) };
  const years = yearlySeries(sub, today);
  const rows = years.map((y, i) => {
    const prev = i > 0 ? years[i - 1].received : null;
    const exp = monthlySeries(sub, y.year, today).reduce((a, m) => a + (m.month <= monthOf(today) ? m.expected : 0), 0);
    return {
      year: String(y.year) + (y.year === yearOf(today) ? ' (to date)' : ''),
      received: y.received,
      expected: exp,
      growth: prev === null ? null : y.received - prev,
      growthPct: prev ? formatRatio(y.received - prev, prev, 1) : '—',
    };
  });
  const r = base('growth', propertyFilterLabel(state, f.propertyId));
  r.sections.push({
    title: 'Rental income by year',
    columns: [col_('year', 'Year'), col_('expected', 'Expected', 'money'), col_('received', 'Received', 'money'), col_('growth', 'Change vs prior year', 'money'), col_('growthPct', 'Growth', 'percent')],
    rows,
  });
  r.notes.push('The current year is year-to-date, so growth against a full prior year is understated until December.');
  return r;
}

const BUILDERS = {
  monthly: monthlyReport,
  annual: annualReport,
  statement: statementReport,
  outstanding: outstandingReport,
  settlement: settlementReport,
  distribution: distributionReport,
  increases: increasesReport,
  expected: expectedReport,
  growth: growthReport,
  member: memberReport,
};

export function buildReport(id, state, settings, filters, today) {
  const fn = BUILDERS[id];
  if (!fn) throw new Error(`Unknown report ${id}`);
  return fn(state, settings, filters || {}, today);
}

export function defaultFilters(today) {
  return {
    propertyId: 'all',
    memberId: 'all',
    month: monthOf(today),
    year: yearOf(today),
    from: `${yearOf(today)}-01`,
    to: monthOf(today),
  };
}

