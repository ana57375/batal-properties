// Report models. Each builder returns a renderer-neutral model used for screen, CSV and PDF.
import { formatMoney, formatRatio, formatPercentBp } from './money.js';
import {
  daysInMonth, formatDate, formatMonth, formatMonthSpan, monthOf, monthRange, yearOf, isMonthKey, diffDays, nowStamp,
} from './dates.js';
import {
  propertyLedger, isActivePayment, OPENING, monthlySeries, yearlySeries,
} from './ledger.js';
import {
  sortedHistory, upcomingIncrease, typeLabel, currentRent, rentLabel, frequencyLabel,
} from './rent.js';
import {
  memberBalances, memberLabel, memberStatement, memberByProperty, memberMonthly, shareFraction, sharePercent, sharesOf, OTHERS_ID,
} from './shares.js';

export const REPORTS = [
  { id: 'monthly', title: 'Monthly collection', description: 'Expected, collected and outstanding rent for one month.', filters: ['month', 'property'] },
  { id: 'annual', title: 'Annual rental income', description: 'Month-by-month income for a year.', filters: ['year', 'property'] },
  { id: 'statement', title: 'Property statement', description: 'Charges, payments and running balance for one property.', filters: ['propertyRequired', 'range'] },
  { id: 'outstanding', title: 'Outstanding rent', description: 'Unpaid rent with ageing, as of today.', filters: ['property'] },
  { id: 'distribution', title: 'Family distribution statement', description: 'Shares, transfers and balances per family member.', filters: ['member', 'range', 'property'] },
  { id: 'increases', title: 'Rent increase history', description: 'Every rent change and upcoming increases.', filters: ['property'] },
  { id: 'expected', title: 'Expected vs actual', description: 'Collection rate and variance by month.', filters: ['range', 'property'] },
  { id: 'growth', title: 'Year-over-year growth', description: 'Annual rental income and growth.', filters: ['property'] },
];

const col = (key, label, type = 'text', extra = {}) => ({ key, label, type, align: type === 'money' || type === 'number' || type === 'percent' ? 'right' : 'left', ...extra });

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

/* ---------------- Monthly collection ---------------- */
function monthlyReport(state, settings, f, today) {
  const month = f.month || monthOf(today);
  const props = selectProperties(state, f.propertyId);
  const grace = settings.reminders?.graceDays || 0;
  const rows = [];
  const tot = { expected: 0, collected: 0, outstanding: 0, received: 0 };
  for (const p of props) {
    const ledger = propertyLedger(p, state.payments, today, { dueThrough: month, graceDays: grace });
    // Everything due in this month (several months for a quarterly payment).
    const due = ledger.charges.filter((x) => x.key !== OPENING && monthOf(x.due) === month);
    const c = due.length ? {
      due: due[0].due,
      expected: due.reduce((s, x) => s + x.expected, 0),
      paid: due.reduce((s, x) => s + Math.min(x.paid, x.expected), 0),
      outstanding: due.reduce((s, x) => s + x.outstanding, 0),
    } : null;
    if (c) c.status = c.paid >= c.expected ? 'paid' : c.paid > 0 ? 'partial' : 'unpaid';
    const received = state.payments
      .filter((x) => isActivePayment(x) && x.propertyId === p.id && monthOf(x.receivedDate) === month)
      .reduce((s, x) => s + x.amount, 0);
    if (!c && received === 0) continue;
    const expected = c?.expected || 0;
    const collected = c ? Math.min(c.paid, c.expected) : 0;
    const outstanding = c?.outstanding || 0;
    rows.push({
      property: p.name + (p.archived ? ' (archived)' : ''),
      tenant: p.tenantName || '',
      due: c ? formatDate(c.due) : '',
      expected,
      collected,
      outstanding,
      status: c ? statusText(c.status) : '—',
      received,
    });
    tot.expected += expected;
    tot.collected += collected;
    tot.outstanding += outstanding;
    tot.received += received;
  }
  const r = base('monthly', `${formatMonth(month, 'long')} · ${propertyFilterLabel(state, f.propertyId)}`);
  r.summary = [
    { label: 'Expected rent', value: tot.expected, type: 'money' },
    { label: 'Collected for the month', value: tot.collected, type: 'money' },
    { label: 'Outstanding for the month', value: tot.outstanding, type: 'money' },
    { label: 'Collection rate', value: formatRatio(tot.collected, tot.expected, 1), type: 'text' },
    { label: 'Cash received in the month', value: tot.received, type: 'money' },
  ];
  r.sections.push({
    title: 'By property',
    columns: [col('property', 'Property'), col('tenant', 'Tenant'), col('due', 'Due'), col('expected', 'Expected', 'money'), col('collected', 'Collected', 'money'), col('outstanding', 'Outstanding', 'money'), col('status', 'Status')],
    rows,
    total: { property: 'Total', expected: tot.expected, collected: tot.collected, outstanding: tot.outstanding },
  });
  const pays = state.payments
    .filter((x) => isActivePayment(x) && monthOf(x.receivedDate) === month && props.some((p) => p.id === x.propertyId))
    .sort((a, b) => a.receivedDate.localeCompare(b.receivedDate));
  r.sections.push({
    title: 'Payments received in the month',
    note: 'Includes arrears and advance payments received during the month.',
    columns: [col('date', 'Date'), col('property', 'Property'), col('months', 'For'), col('method', 'Method'), col('reference', 'Reference'), col('amount', 'Amount', 'money')],
    rows: pays.map((x) => ({
      date: formatDate(x.receivedDate),
      property: state.properties.find((p) => p.id === x.propertyId)?.name || '',
      months: monthsCovered(x),
      method: x.method === 'cash' ? 'Cash' : 'Bank transfer',
      reference: x.reference || '',
      amount: x.amount,
    })),
    total: { date: 'Total', amount: tot.received },
  });
  return r;
}

/* ---------------- Annual income ---------------- */
function annualReport(state, settings, f, today) {
  const year = Number(f.year) || yearOf(today);
  const props = selectProperties(state, f.propertyId);
  const sub = { ...state, properties: props, payments: state.payments.filter((x) => props.some((p) => p.id === x.propertyId)) };
  const series = monthlySeries(sub, year, today, { graceDays: settings.reminders?.graceDays || 0 });
  const me = (settings.members || []).find((m) => m.isMe);
  const myByMonth = me ? memberMonthly(me.id, sub.payments, year) : [];
  const rows = series.map((s, i) => ({
    month: formatMonth(s.month),
    expected: s.expected,
    collected: s.collected,
    outstanding: s.expected - s.collected,
    received: s.received,
    myShare: myByMonth[i]?.amount || 0,
  }));
  const sum = (k) => rows.reduce((a, r0) => a + r0[k], 0);
  const r = base('annual', `${year} · ${propertyFilterLabel(state, f.propertyId)}`);
  r.summary = [
    { label: 'Rental income received', value: sum('received'), type: 'money' },
    { label: 'Expected rent', value: sum('expected'), type: 'money' },
    { label: 'Collected toward the year', value: sum('collected'), type: 'money' },
    { label: 'Outstanding for the year', value: sum('outstanding'), type: 'money' },
    ...(me ? [{ label: `${memberLabel(me)}'s share`, value: sum('myShare'), type: 'money' }] : []),
  ];
  r.sections.push({
    title: 'By month',
    columns: [col('month', 'Month'), col('expected', 'Expected', 'money'), col('collected', 'Collected', 'money'), col('outstanding', 'Outstanding', 'money'), col('received', 'Received', 'money'), ...(me ? [col('myShare', `${memberLabel(me)}'s share`, 'money')] : [])],
    rows,
    total: { month: 'Total', expected: sum('expected'), collected: sum('collected'), outstanding: sum('outstanding'), received: sum('received'), myShare: sum('myShare') },
  });
  const byProp = props.map((p) => {
    const one = monthlySeries({ ...state, properties: [p], payments: state.payments.filter((x) => x.propertyId === p.id) }, year, today);
    return {
      property: p.name + (p.archived ? ' (archived)' : ''),
      expected: one.reduce((a, x) => a + x.expected, 0),
      collected: one.reduce((a, x) => a + x.collected, 0),
      received: one.reduce((a, x) => a + x.received, 0),
    };
  }).filter((x) => x.expected || x.received);
  r.sections.push({
    title: 'By property',
    columns: [col('property', 'Property'), col('expected', 'Expected', 'money'), col('collected', 'Collected', 'money'), col('received', 'Received', 'money')],
    rows: byProp,
    total: { property: 'Total', expected: byProp.reduce((a, x) => a + x.expected, 0), collected: byProp.reduce((a, x) => a + x.collected, 0), received: byProp.reduce((a, x) => a + x.received, 0) },
  });
  r.notes.push('Received = cash received during the period (by payment date). Collected = amounts applied to the period\'s rent, whenever received.');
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
    columns: [col('date', 'Date'), col('description', 'Description', 'text', { wide: true }), col('charge', 'Rent due', 'money'), col('payment', 'Paid', 'money'), col('balance', 'Balance', 'money')],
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
    columns: [col('property', 'Property'), col('tenant', 'Tenant'), col('month', 'Month'), col('due', 'Due'), col('expected', 'Rent', 'money'), col('paid', 'Paid', 'money'), col('outstanding', 'Outstanding', 'money'), col('days', 'Days late', 'number')],
    rows,
    total: { property: 'Total', outstanding: total },
  });
  return r;
}

/* ---------------- Distribution ---------------- */
function distributionReport(state, settings, f, today) {
  const members = settings.members || [];
  if (f.memberId && f.memberId !== 'all') return memberReport(state, settings, f, today);
  const from = f.from || `${yearOf(today)}-01`;
  const to = f.to || monthOf(today);
  const { fromDate, toDate } = rangeDates(from, to);
  const props = selectProperties(state, f.propertyId);
  const propIds = new Set(props.map((p) => p.id));
  const payments = state.payments.filter((p) => isActivePayment(p) && propIds.has(p.propertyId));
  const inRange = payments.filter((p) => p.receivedDate >= fromDate && p.receivedDate <= toDate);
  const allBal = memberBalances(state.payments, state.transfers, members);
  const transfersInRange = state.transfers.filter((t) => t.status !== 'reversed' && t.date >= fromDate && t.date <= toDate);
  const list = [...members];
  const hasOthers = state.payments.some((p) => isActivePayment(p) && (p.shares?.others || 0) > 0);
  if (hasOthers) list.push({ id: OTHERS_ID, name: 'Other co-owners', weight: 0 });
  const rows = list.map((m) => {
    const share = inRange.reduce((s, p) => s + sharesOf(p, m.id), 0);
    const transferred = transfersInRange.filter((t) => t.memberId === m.id).reduce((s, t) => s + t.amount, 0);
    const b = allBal.byMember[m.id] || { entitled: 0, transferred: 0, remaining: 0 };
    return {
      member: memberLabel(m),
      share: m.id === OTHERS_ID ? 'Outside family' : `${shareFraction(m, members)} (${sharePercent(m, members)})`,
      entitled: share,
      transferred: m.isMe ? null : transferred,
      allEntitled: b.entitled,
      allTransferred: m.isMe ? null : b.transferred,
      balance: m.isMe ? null : b.remaining,
    };
  });
  const received = inRange.reduce((s, p) => s + p.amount, 0);
  const r = base('distribution', `${formatMonth(from)} – ${formatMonth(to)} · ${propertyFilterLabel(state, f.propertyId)}`);
  r.summary = [
    { label: 'Rent received in period', value: received, type: 'money' },
    { label: 'Payable to family (all time)', value: allBal.payable, type: 'money' },
  ];
  r.sections.push({
    title: 'Family members',
    columns: [col('member', 'Member'), col('share', 'Share'), col('entitled', 'Share in period', 'money'), col('transferred', 'Transferred in period', 'money'), col('allEntitled', 'Total entitlement', 'money'), col('allTransferred', 'Total transferred', 'money'), col('balance', 'Balance due', 'money')],
    rows,
    total: { member: 'Total', entitled: rows.reduce((a, x) => a + x.entitled, 0), transferred: rows.reduce((a, x) => a + (x.transferred || 0), 0) },
  });
  const monthKeys = monthRange(from, to);
  const monthRows = monthKeys.map((mk) => {
    const ps = inRange.filter((p) => monthOf(p.receivedDate) === mk);
    const row = { month: formatMonth(mk), received: ps.reduce((s, p) => s + p.amount, 0) };
    for (const m of list) row[m.id] = ps.reduce((s, p) => s + sharesOf(p, m.id), 0);
    return row;
  }).filter((x) => x.received);
  const totRow = { month: 'Total', received };
  for (const m of list) totRow[m.id] = monthRows.reduce((s, x) => s + x[m.id], 0);
  r.sections.push({
    title: 'Shares by month (rent received)',
    columns: [col('month', 'Month'), col('received', 'Received', 'money'), ...list.map((m) => col(m.id, memberLabel(m), 'money'))],
    rows: monthRows,
    total: totRow,
  });
  r.notes.push('Shares are calculated on rent actually received, never on expected or unpaid rent. Each payment is split exactly; any one-piaster rounding difference is assigned by the largest-remainder method so totals always reconcile.');
  if (settings.distribution?.confirmedAt) r.notes.push(`Distribution arrangement confirmed on ${formatDate(settings.distribution.confirmedAt.slice(0, 10))}.`);
  return r;
}

/** Individual statement for one family member (shareable PDF). */
function memberReport(state, settings, f, today) {
  const members = settings.members || [];
  const m = f.memberId === OTHERS_ID ? { id: OTHERS_ID, name: 'Other co-owners', weight: 0 } : members.find((x) => x.id === f.memberId);
  const from = f.from || null;
  const to = f.to || monthOf(today);
  const { fromDate, toDate } = from ? rangeDates(from, to) : { fromDate: null, toDate: rangeDates(to, to).toDate };
  const st = memberStatement(m.id, state.payments, state.transfers, state.properties, { from: fromDate, to: toDate });
  const name = memberLabel(m);
  const r = base('distribution', `${name} · ${from ? `${formatMonth(from)} – ` : 'Up to '}${formatMonth(to)}`);
  r.title = `Statement · ${name}`;
  r.summary = [
    ...(m.id !== OTHERS_ID ? [{ label: 'Confirmed share', value: `${shareFraction(m, members)} (${sharePercent(m, members)})`, type: 'text' }] : []),
    ...(from ? [{ label: 'Opening balance', value: st.opening, type: 'money' }] : []),
    { label: 'Share of rent received', value: st.credits, type: 'money' },
    ...(m.isMe ? [] : [{ label: 'Transferred', value: st.debits, type: 'money' }]),
    { label: m.isMe ? 'Your share (kept)' : 'Balance due', value: st.closing, type: 'money' },
  ];
  r.sections.push({
    title: 'Transactions',
    columns: [col('date', 'Date'), col('description', 'Description', 'text', { wide: true }), col('months', 'For'), col('gross', 'Rent received', 'money'), col('credit', 'Share', 'money'), ...(m.isMe ? [] : [col('debit', 'Transferred', 'money')]), col('balance', 'Balance', 'money')],
    rows: st.entries.map((e) => ({
      date: formatDate(e.date),
      description: e.description,
      months: e.months || '',
      gross: e.gross || null,
      credit: e.credit || null,
      debit: e.debit || null,
      balance: e.balance,
    })),
    total: { date: 'Total', credit: st.credits, debit: st.debits, balance: st.closing },
  });
  const byProp = memberByProperty(m.id, state.payments, state.properties, { from: fromDate, to: toDate });
  r.sections.push({
    title: 'By property',
    columns: [col('property', 'Property'), col('count', 'Payments', 'number'), col('received', 'Rent received', 'money'), col('amount', 'Share', 'money')],
    rows: byProp.map((x) => ({ property: x.property?.name || 'Deleted property', count: x.count, received: x.received, amount: x.amount })),
    total: { property: 'Total', count: byProp.reduce((a, x) => a + x.count, 0), received: byProp.reduce((a, x) => a + x.received, 0), amount: byProp.reduce((a, x) => a + x.amount, 0) },
  });
  r.notes.push('Shares are calculated on rent actually received. Transfers are recorded separately and are not rental income.');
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
    columns: [col('property', 'Property'), col('effective', 'Effective'), col('kind', 'Type'), col('previous', 'Previous', 'money'), col('amount', 'New rent', 'money'), col('change', 'Change', 'money'), col('pct', 'Change %', 'percent')],
    rows,
  });
  r.sections.push({
    title: 'Upcoming increases',
    columns: [col('property', 'Property'), col('date', 'Date'), col('terms', 'Terms'), col('current', 'Current', 'money'), col('next', 'New', 'money'), col('change', 'Increase', 'money'), col('mode', 'Mode')],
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
    const ledger = propertyLedger(p, state.payments, today, { dueThrough: to });
    for (const c of ledger.charges) {
      const dm = monthOf(c.due);
      if (c.key === OPENING || !idx.has(dm)) continue;
      const row = rows[idx.get(dm)];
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
    columns: [col('month', 'Month'), col('expected', 'Expected', 'money'), col('collected', 'Collected', 'money'), col('variance', 'Variance', 'money'), col('rate', 'Rate', 'percent')],
    rows: out,
    total: { month: 'Total', expected: e, collected: c, variance: c - e, rate: formatRatio(c, e, 1) },
  });
  const byProp = props.map((p) => {
    const ledger = propertyLedger(p, state.payments, today, { dueThrough: to });
    const ch = ledger.charges.filter((x) => x.key !== OPENING && idx.has(monthOf(x.due)));
    const pe = ch.reduce((a, x) => a + x.expected, 0);
    const pc = ch.reduce((a, x) => a + Math.min(x.paid, x.expected), 0);
    return { property: p.name, expected: pe, collected: pc, variance: pc - pe, rate: pe ? formatRatio(pc, pe, 1) : '—' };
  }).filter((x) => x.expected);
  r.sections.push({
    title: 'By property',
    columns: [col('property', 'Property'), col('expected', 'Expected', 'money'), col('collected', 'Collected', 'money'), col('variance', 'Variance', 'money'), col('rate', 'Rate', 'percent')],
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
    columns: [col('year', 'Year'), col('expected', 'Expected', 'money'), col('received', 'Received', 'money'), col('growth', 'Change vs prior year', 'money'), col('growthPct', 'Growth', 'percent')],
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

