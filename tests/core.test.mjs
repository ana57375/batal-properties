// Unit tests for the financial core. Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseMoney, formatMoney, splitByWeights, applyBasisPoints, parsePercent, formatPercentBp, mulDivRound, parseParts, toDecimalString,
} from '../js/core/money.js';
import {
  addMonths, dueDateFor, addYears, monthRange, diffDays, formatMonthSpan, daysInMonth,
} from '../js/core/dates.js';
import {
  rentForMonth, upcomingIncrease, applyIncrease, autoApplyIncreases, skipIncrease, effectiveMonthForDate, defaultNextIncreaseDate, addRentChange, lastChargeMonth,
} from '../js/core/rent.js';
import {
  propertyLedger, allocatePayment, monthOptions, defaultSelection, findPossibleDuplicates, computePeriodMetrics, outstandingSummary, OPENING, paymentLateness, monthlySeries,
} from '../js/core/ledger.js';
import {
  computeShares, DEFAULT_MEMBERS, memberBalances, memberStatement, sharesReconcile, calculateSplit, shareFraction, memberByProperty, allocationsWithShares, sumShares,
} from '../js/core/shares.js';
import { computeReminders } from '../js/core/reminders.js';
import { buildCalendar, foldLine, monthlyRule } from '../js/core/ics.js';
import { toCSV, csvCell, reportToCSV } from '../js/core/csv.js';
import { hashPin, verifyPin } from '../js/core/crypto.js';
import {
  buildBackup, verifyBackup, encryptBackup, decryptBackup, isEncryptedBackup, backupFileName,
} from '../js/core/backup.js';
import { buildReport, REPORTS } from '../js/core/reports.js';

const members = DEFAULT_MEMBERS.map((m, i) => ({ ...m, name: ['Batal', 'Omar', 'Mona', 'Sara'][i] }));
const settings = { members, reminders: { graceDays: 0, dueSoonDays: 3, backupIntervalDays: 7 }, backup: {} };

let seq = 0;
function makeProperty(over = {}) {
  seq += 1;
  return {
    id: `p${seq}`,
    name: `Flat ${seq}`,
    type: 'apartment',
    dueDay: 1,
    trackingStart: '2026-01',
    openingBalance: 0,
    contractStart: '2025-01-01',
    contractEnd: null,
    rentHistory: [{ id: 'h1', amount: 1000000, effectiveFrom: '2026-01', kind: 'initial', createdAt: '2026-01-01T00:00:00Z' }],
    increase: { type: 'percent', value: 1000, nextDate: '2027-01-01', mode: 'manual' },
    ownership: { familyBp: 10000, scheme: 'default', weights: {} },
    archived: false,
    ...over,
  };
}

function makePayment(property, payments, amount, keys, receivedDate, today, extra = {}) {
  const { allocations: raw } = allocatePayment(property, payments, amount, keys, today);
  const allocations = allocationsWithShares(raw, property, members);
  return {
    id: `pay${++seq}`,
    propertyId: property.id,
    amount,
    receivedDate,
    method: 'bank',
    reference: '',
    allocations,
    shares: sumShares(allocations.map((a) => a.shares), members),
    status: 'active',
    createdAt: new Date().toISOString(),
    ...extra,
  };
}

/* ---------------- money ---------------- */
test('parseMoney handles separators, decimals, Arabic digits and rejects junk', () => {
  assert.equal(parseMoney('10,000'), 1000000);
  assert.equal(parseMoney('EGP 1,234.5'), 123450);
  assert.equal(parseMoney('0.07'), 7);
  assert.equal(parseMoney('١٠٠٠٠'), 1000000);
  assert.equal(parseMoney('12.345'), null);
  assert.equal(parseMoney('abc'), null);
  assert.equal(parseMoney(''), null);
});

test('formatMoney formats with grouping and auto decimals', () => {
  assert.equal(formatMoney(1000000), 'EGP 10,000');
  assert.equal(formatMoney(333333), 'EGP 3,333.33');
  assert.equal(formatMoney(-150000), '−EGP 1,500');
  assert.equal(formatMoney(5, { currency: false }), '0.05');
  assert.equal(toDecimalString(-5), '-0.05');
});

test('splitByWeights always reconciles exactly (fuzz 20,000 cases)', () => {
  for (let i = 0; i < 20000; i += 1) {
    const total = Math.floor(Math.random() * 1e9);
    const weights = Array.from({ length: 1 + Math.floor(Math.random() * 5) }, () => Math.floor(Math.random() * 1000));
    if (weights.every((w) => w === 0)) weights[0] = 1;
    const parts = splitByWeights(total, weights);
    assert.equal(parts.reduce((a, b) => a + b, 0), total);
    const W = weights.reduce((a, b) => a + b, 0);
    parts.forEach((p, k) => {
      const exact = (total * weights[k]) / W;
      assert.ok(Math.abs(p - exact) < 1.000001, `part within one piaster of exact (${p} vs ${exact})`);
    });
  }
});

test('2:2:1:1 split of EGP 10,000 reconciles to the piaster', () => {
  const parts = splitByWeights(1000000, [200, 200, 100, 100]);
  assert.deepEqual(parts, [333333, 333333, 166667, 166667]);
  assert.equal(parts.reduce((a, b) => a + b, 0), 1000000);
  assert.deepEqual(splitByWeights(1200000, [2, 2, 1, 1]), [400000, 400000, 200000, 200000]);
});

test('percent helpers', () => {
  assert.equal(parsePercent('10'), 1000);
  assert.equal(parsePercent('7.5%'), 750);
  assert.equal(formatPercentBp(1250), '12.5%');
  assert.equal(applyBasisPoints(1000000, 1000), 100000);
  assert.equal(mulDivRound(5, 1, 2), 3); // half up
  assert.equal(parseParts('2'), 200);
  assert.equal(parseParts('33.5'), 3350);
});

/* ---------------- dates ---------------- */
test('date helpers clamp correctly', () => {
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(addMonths('2026-01', -1), '2025-12');
  assert.equal(dueDateFor('2027-02', 31), '2027-02-28');
  assert.equal(dueDateFor('2028-02', 30), '2028-02-29');
  assert.equal(addYears('2024-02-29', 1), '2025-02-28');
  assert.equal(monthRange('2026-11', '2027-02').length, 4);
  assert.equal(diffDays('2026-12-01', '2026-12-11'), 10);
  assert.equal(daysInMonth(2026, 2), 28);
  assert.equal(formatMonthSpan(['2026-11', '2026-12']), 'Nov – Dec 2026');
});

/* ---------------- rent & increases ---------------- */
test('10% increase on EGP 10,000 gives EGP 11,000 and keeps history', () => {
  const p = makeProperty();
  const inc = upcomingIncrease(p, '2026-12-11');
  assert.equal(inc.fromAmount, 1000000);
  assert.equal(inc.toAmount, 1100000);
  assert.equal(inc.delta, 100000);
  assert.equal(inc.daysUntil, 21);
  const applied = applyIncrease(p, { date: inc.date });
  assert.equal(rentForMonth(applied, '2026-12'), 1000000, 'previous months keep old rent');
  assert.equal(rentForMonth(applied, '2027-01'), 1100000);
  assert.equal(applied.increase.nextDate, '2028-01-01');
  assert.equal(applied.rentHistory.length, 2);
  assert.equal(p.rentHistory.length, 1, 'input not mutated');
});

test('fixed increase and effective month respects due day', () => {
  const p = makeProperty({ dueDay: 5, increase: { type: 'fixed', value: 50000, nextDate: '2027-01-10', mode: 'manual' } });
  assert.equal(effectiveMonthForDate(p, '2027-01-10'), '2027-02');
  assert.equal(effectiveMonthForDate(p, '2027-01-05'), '2027-01');
  const inc = upcomingIncrease(p, '2027-01-01');
  assert.equal(inc.toAmount, 1050000);
});

test('automatic increases compound for missed years; manual ones wait', () => {
  const p = makeProperty({ increase: { type: 'percent', value: 1000, nextDate: '2025-01-01', mode: 'auto' }, trackingStart: '2024-01', rentHistory: [{ id: 'h', amount: 1000000, effectiveFrom: '2024-01', kind: 'initial', createdAt: 'x' }] });
  const { property, applied } = autoApplyIncreases(p, '2026-12-11');
  assert.equal(applied.length, 2);
  assert.equal(rentForMonth(property, '2025-01'), 1100000);
  assert.equal(rentForMonth(property, '2026-01'), 1210000);
  assert.equal(property.increase.nextDate, '2027-01-01');
  const manual = makeProperty({ increase: { type: 'percent', value: 1000, nextDate: '2026-12-01', mode: 'manual' } });
  assert.equal(autoApplyIncreases(manual, '2026-12-11').applied.length, 0);
  assert.equal(upcomingIncrease(manual, '2026-12-11').pending, true);
  const skipped = skipIncrease(manual);
  assert.equal(skipped.increase.nextDate, '2027-12-01');
});

test('manual rent change and default next increase date', () => {
  const p = addRentChange(makeProperty(), { amount: 1200000, effectiveFrom: '2026-06' });
  assert.equal(rentForMonth(p, '2026-05'), 1000000);
  assert.equal(rentForMonth(p, '2026-06'), 1200000);
  assert.equal(defaultNextIncreaseDate('2024-03-15', '2026-12-11'), '2027-03-15');
  assert.equal(defaultNextIncreaseDate('2024-12-11', '2026-12-11'), '2026-12-11');
});

test('contract end and archive stop charges', () => {
  const p = makeProperty({ contractEnd: '2026-06-30' });
  assert.equal(lastChargeMonth(p), '2026-06');
  const ledger = propertyLedger(p, [], '2026-12-11');
  assert.equal(ledger.charges.length, 6);
  const a = makeProperty({ archived: true, archivedAt: '2026-03-15' });
  assert.equal(lastChargeMonth(a), '2026-03');
});

/* ---------------- ledger & payments ---------------- */
test('quick receive: full payment of the selected month', () => {
  const today = '2026-12-11';
  const p = makeProperty({ trackingStart: '2026-12' });
  const opts = monthOptions(p, [], today);
  const sel = defaultSelection(opts);
  assert.deepEqual(sel, ['2026-12']);
  const pay = makePayment(p, [], 1000000, sel, today, today);
  assert.deepEqual(pay.allocations.map(({ key, amount }) => ({ key, amount })), [{ key: '2026-12', amount: 1000000 }]);
  const l = propertyLedger(p, [pay], today);
  assert.equal(l.totals.outstanding, 0);
  assert.equal(l.charges[0].status, 'paid');
});

test('partial payments then completion', () => {
  const today = '2026-12-11';
  const p = makeProperty({ trackingStart: '2026-12' });
  const pays = [];
  pays.push(makePayment(p, pays, 400000, ['2026-12'], '2026-12-02', today));
  let l = propertyLedger(p, pays, today);
  assert.equal(l.charges[0].status, 'partial');
  assert.equal(l.totals.outstanding, 600000);
  pays.push(makePayment(p, pays, 600000, ['2026-12'], '2026-12-09', today));
  l = propertyLedger(p, pays, today);
  assert.equal(l.totals.outstanding, 0);
});

test('advance payment spills into following months', () => {
  const today = '2026-12-11';
  const p = makeProperty({ trackingStart: '2026-12' });
  const res = allocatePayment(p, [], 3500000, ['2026-12'], today);
  assert.deepEqual(res.allocations, [
    { key: '2026-12', amount: 1000000 },
    { key: '2027-01', amount: 1000000 },
    { key: '2027-02', amount: 1000000 },
    { key: '2027-03', amount: 500000 },
  ]);
  const pay = makePayment(p, [], 3500000, ['2026-12'], today, today);
  const l = propertyLedger(p, [pay], today);
  assert.equal(l.totals.advance, 2500000);
  assert.equal(l.totals.credit, 2500000);
});

test('multi-month payment with previous outstanding balance (oldest first)', () => {
  const today = '2026-12-11';
  const p = makeProperty({ trackingStart: '2026-11', openingBalance: 250000 });
  const opts = monthOptions(p, [], today);
  assert.equal(opts[0].key, OPENING);
  assert.deepEqual(defaultSelection(opts), [OPENING]);
  const res = allocatePayment(p, [], 2250000, ['2026-12', OPENING, '2026-11'], today);
  assert.deepEqual(res.allocations, [
    { key: OPENING, amount: 250000 },
    { key: '2026-11', amount: 1000000 },
    { key: '2026-12', amount: 1000000 },
  ]);
});

test('late payment detection and overdue status', () => {
  const today = '2026-12-11';
  const p = makeProperty({ trackingStart: '2026-10' });
  const late = makePayment(p, [], 1000000, ['2026-10'], '2026-10-20', today);
  assert.equal(paymentLateness(late, p, 0), 19);
  assert.equal(paymentLateness(late, p, 30), 0);
  const l = propertyLedger(p, [late], today);
  const nov = l.charges.find((c) => c.key === '2026-11');
  assert.equal(nov.overdue, true);
  assert.equal(nov.daysOverdue, 40);
  assert.equal(l.totals.overdue, 2000000);
});

test('rent increase after an advance leaves the difference outstanding; past payments untouched', () => {
  const today = '2026-12-11';
  let p = makeProperty({ trackingStart: '2026-12' });
  const pay = makePayment(p, [], 2000000, ['2026-12', '2027-01'], today, today);
  p = applyIncrease(p, { date: '2027-01-01' });
  const l = propertyLedger(p, [pay], '2027-01-05');
  const jan = l.charges.find((c) => c.key === '2027-01');
  assert.equal(jan.expected, 1100000);
  assert.equal(jan.paid, 1000000);
  assert.equal(jan.outstanding, 100000);
  assert.equal(pay.amount, 2000000);
});

test('duplicate payment detection', () => {
  const today = '2026-12-11';
  const p = makeProperty({ trackingStart: '2026-12' });
  const a = makePayment(p, [], 1000000, ['2026-12'], '2026-12-10', today, { reference: 'TRX-1' });
  const dupAmount = findPossibleDuplicates([a], { propertyId: p.id, amount: 1000000, receivedDate: '2026-12-11', allocations: [] });
  assert.equal(dupAmount.length, 1);
  const dupRef = findPossibleDuplicates([a], { propertyId: p.id, amount: 5, receivedDate: '2026-12-30', reference: 'trx-1 ', allocations: [] });
  assert.equal(dupRef[0].reason, 'Same transaction reference');
  const none = findPossibleDuplicates([{ ...a, status: 'reversed' }], { propertyId: p.id, amount: 1000000, receivedDate: '2026-12-11', allocations: [] });
  assert.equal(none.length, 0, 'reversed payments are ignored');
});

test('reversed payments are excluded from balances and shares', () => {
  const today = '2026-12-11';
  const p = makeProperty({ trackingStart: '2026-12' });
  const pay = makePayment(p, [], 1000000, ['2026-12'], today, today);
  const rev = { ...pay, status: 'reversed' };
  assert.equal(propertyLedger(p, [rev], today).totals.outstanding, 1000000);
  assert.equal(memberBalances([rev], [], members).byMember.brother.entitled, 0);
});

test('period metrics: expected vs collected vs received and statuses', () => {
  const today = '2026-12-11';
  const a = makeProperty({ trackingStart: '2026-11' });
  const b = makeProperty({ trackingStart: '2026-12', rentHistory: [{ id: 'x', amount: 500000, effectiveFrom: '2026-12', kind: 'initial', createdAt: 'x' }] });
  const c = makeProperty({ trackingStart: '2026-12', rentHistory: [{ id: 'y', amount: 800000, effectiveFrom: '2026-12', kind: 'initial', createdAt: 'x' }] });
  const pays = [];
  pays.push(makePayment(a, pays, 2000000, ['2026-11', '2026-12'], '2026-12-03', today)); // arrears + current
  pays.push(makePayment(b, pays, 200000, ['2026-12'], '2026-12-05', today));
  const state = { properties: [a, b, c], payments: pays, transfers: [] };
  const m = computePeriodMetrics(state, { type: 'month', month: '2026-12' }, today, { meId: 'me' });
  assert.equal(m.expected, 2300000);
  assert.equal(m.collected, 1200000);
  assert.equal(m.remaining, 1100000);
  assert.equal(m.received, 2200000);
  assert.deepEqual({ ...m.statusCounts, overdue: undefined }, { paid: 1, partial: 1, unpaid: 1, overdue: undefined });
  const myShare = pays.reduce((s, p) => s + p.shares.members.me, 0);
  assert.equal(m.myShare, myShare);
  const out = outstandingSummary(state, today);
  assert.equal(out.outstanding, 1100000);
  const y = computePeriodMetrics(state, { type: 'year', year: 2026 }, today, { meId: 'me' });
  assert.equal(y.expected, 3300000);
  const series = monthlySeries(state, 2026, today);
  assert.equal(series[11].received, 2200000);
  assert.equal(series[10].collected, 1000000);
});

/* ---------------- distribution ---------------- */
test('shares per payment reconcile and respect ownership & custom weights', () => {
  const p = makeProperty();
  const s = computeShares(1000000, p, members);
  assert.deepEqual(s.members, { me: 333333, brother: 333333, sister1: 166667, sister2: 166667 });
  assert.ok(sharesReconcile(1000000, s));
  const half = computeShares(1000001, makeProperty({ ownership: { familyBp: 5000, scheme: 'default' } }), members);
  assert.equal(half.family + half.others, 1000001);
  assert.ok(sharesReconcile(1000001, half));
  const custom = computeShares(900000, makeProperty({ ownership: { familyBp: 10000, scheme: 'custom', weights: { me: 100, brother: 0, sister1: 0, sister2: 0 } } }), members);
  assert.equal(custom.members.me, 900000);
  assert.equal(shareFraction(members[0], members), '2/6');
  for (let i = 0; i < 5000; i += 1) {
    const amt = Math.floor(Math.random() * 5e8) + 1;
    const bp = Math.floor(Math.random() * 10001);
    assert.ok(sharesReconcile(amt, calculateSplit(amt, members, bp)));
  }
});

test('transfers reduce payable without counting as income; statements reconcile', () => {
  const today = '2026-12-11';
  const p = makeProperty({ trackingStart: '2026-10' });
  const pays = [];
  pays.push(makePayment(p, pays, 1000000, ['2026-10'], '2026-10-02', today));
  pays.push(makePayment(p, pays, 1000000, ['2026-11'], '2026-11-02', today));
  pays.push(makePayment(p, pays, 1000000, ['2026-12'], '2026-12-02', today));
  const transfers = [
    { id: 't1', memberId: 'sister1', amount: 166667, date: '2026-10-05', status: 'active' },
    { id: 't2', memberId: 'sister1', amount: 100000, date: '2026-11-05', status: 'active' },
    { id: 't3', memberId: 'sister1', amount: 999999, date: '2026-11-06', status: 'reversed' },
  ];
  const bal = memberBalances(pays, transfers, members);
  assert.equal(bal.byMember.sister1.entitled, 500001);
  assert.equal(bal.byMember.sister1.transferred, 266667);
  assert.equal(bal.byMember.sister1.remaining, 233334);
  const total = Object.values(bal.totals.members).reduce((a, b) => a + b, 0) + bal.totals.others;
  assert.equal(total, 3000000, 'income total unaffected by transfers');
  const st = memberStatement('sister1', pays, transfers, [p], { from: '2026-11-01', to: '2026-12-31' });
  assert.equal(st.opening, 166667 - 166667);
  assert.equal(st.closing, 233334);
  assert.equal(st.entries.length, 3);
  const byProp = memberByProperty('me', pays, [p]);
  assert.equal(byProp[0].amount, 999999);
});

/* ---------------- reminders ---------------- */
test('reminders cover overdue, due soon, increases (30/7/0), contract end, payable and backup', () => {
  const today = '2026-12-11';
  const overdue = makeProperty({ name: 'Overdue', trackingStart: '2026-11' });
  const dueSoon = makeProperty({ name: 'Soon', dueDay: 13, trackingStart: '2026-12', increase: { type: 'percent', value: 1000, nextDate: '2026-12-18', mode: 'manual' } });
  const inc30 = makeProperty({ name: 'Inc30', trackingStart: '2027-01', increase: { type: 'fixed', value: 1000, nextDate: '2027-01-05', mode: 'manual' }, contractEnd: '2027-01-20' });
  const pay = makePayment(overdue, [], 100, ['2026-11'], '2026-11-02', today);
  const rem = computeReminders({ properties: [overdue, dueSoon, inc30], payments: [pay], transfers: [] }, today, settings);
  const types = rem.map((r) => r.id);
  assert.ok(types.includes(`overdue-${overdue.id}`));
  assert.ok(types.includes(`due-${dueSoon.id}-2026-12`));
  assert.ok(types.includes(`increase-7-${dueSoon.id}`));
  assert.ok(types.includes(`increase-30-${inc30.id}`));
  assert.ok(types.includes(`contract-${inc30.id}`));
  assert.ok(types.includes('payable-brother'));
  assert.ok(types.includes('backup-none'));
  assert.equal(rem[0].severity, 'danger');
});

/* ---------------- calendar ---------------- */
test('ics calendar is well-formed with alarms and clamped monthly rules', () => {
  const p = makeProperty({ name: 'Shop, Downtown; A', dueDay: 31, increase: { type: 'percent', value: 1000, nextDate: '2027-01-01', mode: 'manual' }, contractEnd: '2027-06-30' });
  const { text, count } = buildCalendar({ properties: [p], settings, today: '2026-12-11', now: new Date('2026-12-11T10:00:00Z') });
  assert.ok(text.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(text.trimEnd().endsWith('END:VCALENDAR'));
  assert.equal((text.match(/BEGIN:VEVENT/g) || []).length, count);
  assert.equal((text.match(/BEGIN:VEVENT/g) || []).length, (text.match(/END:VEVENT/g) || []).length);
  assert.ok(text.includes('SUMMARY:Rent due · Shop\\, Downtown\\; A'));
  assert.ok(text.includes('BYMONTHDAY=28,29,30,31;BYSETPOS=-1;UNTIL=20270630'));
  assert.ok(text.includes('TRIGGER:-P29DT15H'));
  assert.ok(text.includes('TRIGGER:-P6DT15H'));
  assert.equal(monthlyRule(15), 'RRULE:FREQ=MONTHLY;BYMONTHDAY=15');
  const long = foldLine(`DESCRIPTION:${'ع'.repeat(80)}`);
  for (const line of long.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75);
});

/* ---------------- csv ---------------- */
test('csv escapes and neutralises formulas', () => {
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(csvCell('-500.00'), '-500.00');
  const csv = toCSV([{ key: 'n', label: 'Name' }, { key: 'a', label: 'Amount', type: 'money' }], [{ n: 'محمد', a: 123456 }]);
  assert.ok(csv.startsWith('﻿Name,Amount (EGP)\r\nمحمد,1234.56'));
});

/* ---------------- crypto & backup ---------------- */
test('PIN hashing verifies correct PIN only', async () => {
  const rec = await hashPin('123456', null, 2000);
  assert.ok(await verifyPin('123456', rec));
  assert.ok(!(await verifyPin('123457', rec)));
});

test('backup round-trip, integrity check, tamper detection and encryption', async () => {
  const today = '2026-12-11';
  const p = makeProperty({ trackingStart: '2026-12', name: 'شقة المعادي' });
  const pay = makePayment(p, [], 1000000, ['2026-12'], today, today);
  const data = { properties: [p], payments: [pay], transfers: [{ id: 't', memberId: 'brother', amount: 1000, date: today, status: 'active' }], log: [{ id: 'l1', ts: 'x', action: 'payment.create' }], settings: { ...settings, security: { pin: 'secret' } } };
  const backup = await buildBackup(data, { now: new Date('2026-12-11T00:00:00Z') });
  assert.equal(backup.data.settings.security, undefined, 'device security settings are not exported');
  const v = await verifyBackup(JSON.parse(JSON.stringify(backup)));
  assert.ok(v.ok, v.errors.join('; '));
  assert.equal(v.counts.payments, 1);
  const tampered = JSON.parse(JSON.stringify(backup));
  tampered.data.payments[0].amount = 2000000;
  const tv = await verifyBackup(tampered);
  assert.ok(!tv.ok);
  assert.ok(tv.errors.some((e) => e.includes('Integrity check failed')));
  const enc = await encryptBackup(backup, 'correct horse');
  assert.ok(isEncryptedBackup(enc));
  assert.ok(!JSON.stringify(enc).includes('شقة'), 'no plaintext in encrypted file');
  const dec = await decryptBackup(enc, 'correct horse');
  assert.deepEqual(dec, backup);
  await assert.rejects(() => decryptBackup(enc, 'wrong'), /Wrong password/);
  assert.match(backupFileName(new Date(2026, 11, 11, 1, 37, 5)), /^Batal-Properties-Backup_2026-12-11_01-37-05\.json$/);
  assert.match(backupFileName(new Date(2026, 11, 11, 1, 37, 5), true), /_encrypted\.json$/);
});

/* ---------------- reports ---------------- */
test('every report builds and totals reconcile', () => {
  const today = '2026-12-11';
  const a = makeProperty({ trackingStart: '2026-01', openingBalance: 300000 });
  const b = makeProperty({ trackingStart: '2026-06', ownership: { familyBp: 7500, scheme: 'default' } });
  const pays = [];
  for (const m of ['2026-01', '2026-02', '2026-03', '2026-04']) pays.push(makePayment(a, pays, 1000000, [m], `${m}-03`, today));
  pays.push(makePayment(b, pays, 2500000, ['2026-06'], '2026-06-02', today));
  const state = { properties: [a, b], payments: pays, transfers: [{ id: 'tt', memberId: 'sister2', amount: 50000, date: '2026-05-01', month: '2026-04', status: 'active' }], adjustments: [], months: [] };
  for (const r of REPORTS) {
    const rep = buildReport(r.id, state, settings, { propertyId: r.id === 'statement' ? a.id : 'all', memberId: 'all', month: '2026-04', year: 2026, from: '2026-01', to: '2026-12' }, today);
    assert.ok(rep.title && rep.sections.length >= 1, r.id);
    assert.ok(reportToCSV(rep).length > 10);
  }
  const annual = buildReport('annual', state, settings, { year: 2026, propertyId: 'all' }, today);
  assert.equal(annual.sections[0].total.collected, 6500000);
  const st = buildReport('statement', state, settings, { propertyId: a.id, from: '2026-01', to: '2026-12' }, today);
  // 12 months rent + opening 3,000 minus 4 payments
  assert.equal(st.sections[0].total.balance, 12 * 1000000 + 300000 - 4000000);
  const dist = buildReport('distribution', state, settings, { memberId: 'all', from: '2026-01', to: '2026-12', propertyId: 'all' }, today);
  const sec = dist.sections[0];
  const othersRow = sec.rows.find((x) => x.member === 'Other co-owners');
  assert.equal(othersRow.original, 625000);
  assert.equal(sec.rows.reduce((t, x) => t + x.original, 0), 6500000 + 300000 * 0, 'members + co-owners = rent collected');
  const mem = buildReport('distribution', state, settings, { memberId: 'sister2', to: '2026-12' }, today);
  assert.equal(mem.title, 'Statement · Sara');
  const memTotal = mem.sections[0].total;
  assert.equal(memTotal.net - memTotal.transferred, memTotal.remaining);
  assert.equal(memTotal.transferred, 50000);
  const out = buildReport('outstanding', state, settings, { propertyId: 'all' }, today);
  const ledgerA = propertyLedger(a, pays, today);
  const ledgerB = propertyLedger(b, pays, today);
  assert.equal(out.sections[0].total.outstanding, ledgerA.totals.outstanding + ledgerB.totals.outstanding);
});

/* ---------------- rental-month settlement & adjustments ---------------- */
import {
  monthSettlement, familyBalances, memberMonthRows, settlementMonths, allocateTransfer, validateAdjustment, monthCollections,
} from '../js/core/settlement.js';
import { buildDistributionStatement, statementText, statementToReport } from '../js/core/distribution.js';

function settlementFixture() {
  const today = '2026-12-11';
  const a = makeProperty({ name: 'Maadi Flat 3', trackingStart: '2026-11', tenantName: 'Ahmed', tenantPhone: '01012345678', notes: 'secret note' });
  const b = makeProperty({ name: 'Downtown Shop', trackingStart: '2026-12', ownership: { familyBp: 5000, scheme: 'default' }, rentHistory: [{ id: 'b', amount: 600000, effectiveFrom: '2026-12', kind: 'initial', createdAt: 'x' }] });
  const pays = [];
  pays.push(makePayment(a, pays, 1000000, ['2026-11'], '2026-12-03', today, { reference: 'CIB-123', note: 'private' })); // November rent received in December
  pays.push(makePayment(a, pays, 1000000, ['2026-12'], '2026-12-05', today));
  pays.push(makePayment(b, pays, 600000, ['2026-12'], '2026-12-06', today));
  const adjustments = [
    { id: 'a1', month: '2026-11', type: 'debt', fromMemberId: 'brother', toMemberId: 'sister1', amount: 200000, reason: 'Loan repayment', notes: 'family loan from March', date: '2026-12-07', status: 'active' },
    { id: 'a2', month: '2026-12', type: 'credit', toMemberId: 'sister2', amount: 50000, reason: 'Birthday gift', date: '2026-12-07', status: 'active' },
    { id: 'a3', month: '2026-12', type: 'deduction', fromMemberId: 'brother', amount: 30000, reason: 'Phone bill', date: '2026-12-07', status: 'active' },
    { id: 'a4', month: '2026-12', type: 'deduction', fromMemberId: 'brother', amount: 99999, reason: 'Deleted one', date: '2026-12-07', status: 'deleted' },
  ];
  const transfers = [
    { id: 't1', memberId: 'sister1', month: '2026-11', amount: 300000, date: '2026-12-08', status: 'active' }, // paid in December for November
    { id: 't2', memberId: 'brother', month: '2026-11', amount: 133333, date: '2026-12-08', status: 'active' },
  ];
  return { today, a, b, state: { properties: [a, b], payments: pays, transfers, adjustments, months: [] } };
}

test('monthly settlement: rental month independent of receipt/transfer dates, adjustments, net, remaining, reconciliation', () => {
  const { today, state } = settlementFixture();
  const nov = monthSettlement(state, settings, '2026-11');
  assert.equal(nov.collected, 1000000, 'November rent stays in November even though received in December');
  assert.equal(nov.expected, 1000000);
  const row = (s, id) => s.rows.find((r) => r.id === id);
  assert.deepEqual(['me', 'brother', 'sister1', 'sister2'].map((id) => row(nov, id).original), [333333, 333333, 166667, 166667]);
  assert.equal(row(nov, 'brother').deductions, 200000);
  assert.equal(row(nov, 'brother').net, 133333);
  assert.equal(row(nov, 'brother').remaining, 0);
  assert.equal(row(nov, 'brother').status, 'settled');
  assert.equal(row(nov, 'sister1').credits, 200000);
  assert.equal(row(nov, 'sister1').net, 366667);
  assert.equal(row(nov, 'sister1').transferred, 300000);
  assert.equal(row(nov, 'sister1').remaining, 66667);
  assert.equal(row(nov, 'sister1').status, 'partial');
  assert.equal(row(nov, 'sister2').status, 'unpaid');
  assert.ok(nov.reconciles.shares && nov.reconciles.net);
  assert.equal(nov.totals.internal, 200000);
  assert.equal(nov.status, 'open');
  assert.equal(nov.allSettled, false);

  const dec = monthSettlement(state, settings, '2026-12');
  assert.equal(dec.collected, 1600000);
  assert.equal(dec.others.original, 300000);
  assert.equal(row(dec, 'brother').original, 433333);
  assert.equal(row(dec, 'brother').net, 403333, 'external deduction; deleted adjustment ignored');
  assert.equal(row(dec, 'sister2').net, 216667 + 50000);
  assert.equal(dec.totals.externalCredits, 50000);
  assert.equal(dec.totals.externalDeductions, 30000);
  assert.equal(dec.totals.net, dec.totals.original + 50000 - 30000);
  assert.ok(dec.reconciles.shares && dec.reconciles.net);
  assert.equal(dec.transfers.length, 0, 'December transfers recorded for November stay with November');

  const fam = familyBalances(state, settings, today);
  assert.deepEqual(fam.byMember.sister1.monthsDue.map((x) => x.month), ['2026-11', '2026-12']);
  assert.equal(fam.byMember.sister1.remaining, 66667 + 216667);
  assert.equal(fam.payable, [nov, dec].reduce((t, s0) => t + s0.totals.remaining, 0));
  const rows = memberMonthRows(state, settings, 'sister1', today);
  assert.deepEqual(rows.map((r) => r.month), ['2026-12', '2026-11']);
  assert.deepEqual(settlementMonths(state, today).slice(0, 2), ['2026-12', '2026-11']);
});

test('carry forward keeps the original month reference; closing a month; transfer allocation; validation', () => {
  const { today, state } = settlementFixture();
  state.adjustments.push(
    { id: 'c1', month: '2026-11', type: 'carry_out', fromMemberId: 'sister2', amount: 166667, reason: 'Carried forward to Dec 2026', linkId: 'L', date: today, status: 'active' },
    { id: 'c2', month: '2026-12', type: 'carry_in', toMemberId: 'sister2', amount: 166667, reason: 'Brought forward from Nov 2026', linkId: 'L', date: today, status: 'active' },
  );
  state.transfers.push({ id: 't3', memberId: 'sister1', month: '2026-11', amount: 66667, date: today, status: 'active' });
  state.transfers.push({ id: 't4', memberId: 'others', month: '2026-11', amount: 0 + 1, date: today, status: 'reversed' });
  const nov = monthSettlement(state, settings, '2026-11');
  assert.equal(nov.rows.find((r) => r.id === 'sister2').remaining, 0);
  assert.ok(nov.allSettled);
  assert.equal(nov.status, 'settled');
  assert.ok(nov.canClose);
  assert.ok(nov.reconciles.net, 'carry-out reconciles');
  const dec = monthSettlement(state, settings, '2026-12');
  assert.equal(dec.rows.find((r) => r.id === 'sister2').net, 216667 + 50000 + 166667);
  assert.ok(dec.reconciles.net, 'carry-in reconciles');
  state.months.push({ month: '2026-11', status: 'closed', closedAt: today });
  assert.equal(monthSettlement(state, settings, '2026-11').status, 'closed');
  assert.equal(monthSettlement(state, settings, '2026-11').canClose, false);

  assert.deepEqual(allocateTransfer(500000, [{ month: '2026-11', amount: 66667 }, { month: '2026-12', amount: 216667 }], ['2026-12', '2026-11']), [
    { month: '2026-11', amount: 66667 }, { month: '2026-12', amount: 433333 },
  ]);
  assert.deepEqual(validateAdjustment({ type: 'debt', month: '2026-11', amount: 100, fromMemberId: 'brother', toMemberId: 'brother', reason: 'x' }, members), ['Choose two different members.']);
  assert.ok(validateAdjustment({ type: 'credit', month: '2026-11', amount: 100, fromMemberId: 'brother', toMemberId: 'sister1', reason: 'x' }, members).length > 0);
  assert.deepEqual(validateAdjustment({ type: 'expense', month: '2026-11', amount: 100, fromMemberId: 'sister1', reason: 'Doctor bill' }, members), []);
  assert.ok(validateAdjustment({ type: 'deduction', month: '2026-11', amount: 100, fromMemberId: 'sister1', reason: '' }, members).includes('Enter a reason or description.'));
});

test('distribution statements: rental month with settlement, payment, consolidated range, property filter, privacy toggles', () => {
  const { today, a, b, state } = settlementFixture();
  const nov = buildDistributionStatement(state, settings, { type: 'month', month: '2026-11' }, today);
  assert.equal(nov.periodLabel, 'Rent for November 2026');
  assert.equal(nov.total, 1000000);
  assert.equal(nov.lines[0].received, '3 Dec 2026', 'receipt date shown, month stays November');
  assert.ok(nov.showSettlement);
  const omar = nov.members.find((m) => m.id === 'brother');
  assert.deepEqual([omar.original, omar.deductions, omar.net, omar.transferred, omar.remaining], [333333, 200000, 133333, 133333, 0]);
  assert.equal(nov.adjustments[0].reason, 'Loan repayment');
  assert.equal(nov.adjustments[0].notes, '', 'private notes hidden by default');
  let text = statementText(nov);
  for (const secret of ['Ahmed', '01012345678', 'secret note', 'CIB-123', 'private', 'family loan from March']) assert.ok(!text.includes(secret), `no ${secret}`);
  for (const name of ['Batal', 'Omar', 'Mona', 'Sara']) assert.ok(text.includes(name));
  assert.match(text, /1\) Ownership shares \(original\)/);
  assert.match(text, /2\) Settlement/);
  assert.match(text, /Debt settlement: Omar → Mona · EGP 2,000 — Loan repayment/);
  const withNotes = buildDistributionStatement(state, settings, { type: 'month', month: '2026-11', includeNotes: true }, today);
  assert.match(statementText(withNotes), /family loan from March/);
  const noDesc = buildDistributionStatement(state, settings, { type: 'month', month: '2026-11', includeAdjustments: false }, today);
  assert.equal(noDesc.adjustments.length, 0);
  assert.ok(!statementText(noDesc).includes('Loan repayment'));
  assert.equal(noDesc.members.find((m) => m.id === 'brother').deductions, 200000, 'amounts still shown without descriptions');

  const dec = buildDistributionStatement(state, settings, { type: 'month', month: '2026-12' }, today);
  assert.equal(dec.total, 1600000);
  assert.equal(dec.lines.length, 2);
  assert.ok(dec.reconciles);
  const rep = statementToReport(dec);
  assert.equal(rep.sections[2].title, '2. Settlement after adjustments');
  assert.ok(!JSON.stringify(rep).includes('01012345678'));

  const one = buildDistributionStatement(state, settings, { type: 'payment', paymentId: state.payments[0].id }, today);
  assert.equal(one.kind, 'payment');
  assert.equal(one.showSettlement, false);
  assert.match(one.periodLabel, /rent for Nov 2026/);
  assert.equal(one.totals.original, 1000000);

  const range = buildDistributionStatement(state, settings, { type: 'range', fromMonth: '2026-11', toMonth: '2026-12' }, today);
  assert.equal(range.kind, 'range');
  assert.equal(range.lines.length, 2);
  assert.equal(range.total, 2600000);
  assert.ok(range.reconciles);
  const filtered = buildDistributionStatement(state, settings, { type: 'month', month: '2026-12', propertyIds: [b.id] }, today);
  assert.equal(filtered.total, 600000);
  assert.equal(filtered.showSettlement, false);
  assert.deepEqual(filtered.propertyScope, ['Downtown Shop']);
  const empty = buildDistributionStatement(state, settings, { type: 'month', month: '2025-01' }, today);
  assert.equal(empty.total, 0);
  assert.match(statementText(empty), /No rent was collected/);
  assert.equal(monthCollections(state, settings, '2026-12', { propertyIds: [a.id] }).collected, 1000000);
});

/* ---------------- quarterly / non-monthly payment schedules ---------------- */
import {
  periodStartOf, chargeDueDate, currentRent as currentPayment, frequencyOf, rentLabel,
} from '../js/core/rent.js';
import { propertySnapshot } from '../js/core/ledger.js';

test('quarterly tenant: exact monthly split, shared due date, full-quarter default, metrics by rental month', () => {
  const today = '2026-12-11';
  const q = makeProperty({
    name: 'Quarterly Villa', frequency: 3, periodStart: '2026-12', dueTiming: 'start', trackingStart: '2026-12', dueDay: 1,
    rentHistory: [{ id: 'q', amount: 3000000, effectiveFrom: '2026-12', kind: 'initial', createdAt: 'x' }],
    increase: { type: 'percent', value: 1000, nextDate: '2027-03-01', mode: 'manual' },
  });
  assert.equal(frequencyOf(q), 3);
  assert.equal(rentLabel(q), 'Rent per quarter');
  assert.equal(currentPayment(q, today), 3000000);
  assert.equal(periodStartOf(q, '2027-02'), '2026-12');
  assert.equal(periodStartOf(q, '2026-11'), '2026-09');
  assert.equal(chargeDueDate(q, '2027-01'), '2026-12-01');
  assert.equal(chargeDueDate(q, '2027-03'), '2027-03-01');
  assert.deepEqual(['2026-12', '2027-01', '2027-02'].map((m) => rentForMonth(q, m)), [1000000, 1000000, 1000000]);
  const odd = { ...q, rentHistory: [{ id: 'o', amount: 2500000, effectiveFrom: '2026-12', kind: 'initial', createdAt: 'x' }] };
  const parts = ['2026-12', '2027-01', '2027-02'].map((m) => rentForMonth(odd, m));
  assert.deepEqual(parts, [833334, 833333, 833333]);
  assert.equal(parts.reduce((a, b) => a + b, 0), 2500000, 'quarter amount reconciles exactly');

  // Whole quarter is due (and overdue) on 1 Dec; Receive pre-selects all three months
  const before = propertyLedger(q, [], today);
  assert.equal(before.totals.outstanding, 3000000);
  assert.equal(before.totals.overdue, 3000000);
  const opts = monthOptions(q, [], today, { futureMonths: 6 });
  const sel = defaultSelection(opts);
  assert.deepEqual(sel, ['2026-12', '2027-01', '2027-02']);
  assert.equal(opts.filter((o) => sel.includes(o.key)).reduce((s, o) => s + o.outstanding, 0), 3000000);
  let snap = propertySnapshot(q, [], today);
  assert.equal(snap.status, 'unpaid');

  const state0 = { properties: [q], payments: [], transfers: [] };
  // Each rental month keeps its own third of the quarter (never grouped by due or receipt date)
  assert.equal(computePeriodMetrics(state0, { type: 'month', month: '2026-12' }, today).expected, 1000000);
  assert.equal(computePeriodMetrics(state0, { type: 'month', month: '2027-01' }, today).expected, 1000000);
  assert.equal(computePeriodMetrics(state0, { type: 'month', month: '2027-03' }, today).expected, 1000000);

  const pay = makePayment(q, [], 3000000, sel, today, today);
  assert.equal(paymentLateness(pay, q, 0), 10);
  const after = propertyLedger(q, [pay], today);
  assert.equal(after.totals.outstanding, 0);
  snap = propertySnapshot(q, [pay], '2027-01-20');
  assert.equal(snap.status, 'paid', 'still shows paid in the middle of the quarter');
  assert.equal(propertyLedger(q, [pay], '2027-01-20').totals.overdue, 0, 'no false overdue months');
  const year = computePeriodMetrics({ properties: [q], payments: [pay], transfers: [] }, { type: 'year', year: 2026 }, today);
  assert.equal(year.expected, 1000000, 'only December rent belongs to 2026');
  assert.equal(year.collected, 1000000);
  const jan = computePeriodMetrics({ properties: [q], payments: [pay], transfers: [] }, { type: 'month', month: '2027-01' }, '2027-01-20');
  assert.equal(jan.collected, 1000000, 'January rent paid in December stays in January');

  // Increase applies per payment, from the first period due on/after the increase date
  const inc = upcomingIncrease(q, today);
  assert.equal(inc.effectiveMonth, '2027-03');
  assert.equal(inc.fromAmount, 3000000);
  assert.equal(inc.toAmount, 3300000);
  const midInc = upcomingIncrease({ ...q, increase: { ...q.increase, nextDate: '2027-01-15' } }, today);
  assert.equal(midInc.effectiveMonth, '2027-03', 'mid-quarter increase starts with the next quarter');
  const raised = applyIncrease(q, { date: '2027-03-01' });
  assert.equal(rentForMonth(raised, '2027-02'), 1000000);
  assert.equal(rentForMonth(raised, '2027-03'), 1100000);

  // Paid at the end of the period: nothing due in December
  const endQ = { ...q, dueTiming: 'end' };
  assert.equal(chargeDueDate(endQ, '2026-12'), '2027-02-01');
  assert.equal(propertyLedger(endQ, [], today).totals.outstanding, 0);
  assert.equal(propertyLedger(endQ, [], '2027-02-10').totals.overdue, 3000000, 'whole quarter overdue after its due date');

  // One reminder for the next quarterly payment, calendar repeats every 3 months
  const rem = computeReminders({ properties: [q], payments: [pay], transfers: [] }, '2027-02-27', settings);
  const due = rem.filter((r) => r.type === 'due');
  assert.equal(due.length, 1);
  assert.equal(due[0].amount, 3000000);
  assert.match(due[0].detail, /Mar – May 2027/);
  const { text } = buildCalendar({ properties: [q], settings, today, now: new Date('2026-12-11T10:00:00Z') });
  assert.ok(text.includes('RRULE:FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=1'));
  assert.ok(text.includes('DTSTART;VALUE=DATE:20270301'));
  assert.ok(text.includes('Rent per quarter'));

  // Monthly report shows the whole quarter in its due month
  const rep = buildReport('monthly', { properties: [q], payments: [pay], transfers: [] }, settings, { month: '2026-12', propertyId: 'all' }, today);
  assert.equal(rep.sections[0].rows[0].expected, 1000000);
  assert.equal(rep.sections[0].rows[0].collected, 1000000);
  assert.equal(rep.sections[0].rows[0].status, 'Paid');
});

test('rent received in advance is held for its future month, not counted as payable now', () => {
  const { today, a, state } = settlementFixture();
  state.payments.push(makePayment(a, state.payments, 1000000, ['2027-01'], '2026-12-09', today));
  const fam = familyBalances(state, settings, today);
  assert.ok(!fam.byMember.sister1.monthsDue.some((x) => x.month === '2027-01'));
  assert.equal(fam.byMember.sister1.heldAhead, 166667);
  assert.equal(fam.heldAhead, 333333 + 166667 + 166667);
  assert.equal(monthSettlement(state, settings, '2027-01', today).status, 'ahead');
  assert.equal(monthSettlement(state, settings, '2027-01', '2027-01-05').status, 'open', 'becomes payable when the month arrives');
});
