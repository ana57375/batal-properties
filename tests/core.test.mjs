// Unit tests for the calculations, the upgrade from the earlier version and backups.
// Run: node --test tests/core.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import {
  monthSummary, isDue, rentFor, nextDueMonth, monthSpan, partsLabel, DEFAULT_MEMBERS, increasedRent, propertyReminders, hasIncrease,
} from '../js/core/calc.js';
import { propertyCalendar } from '../js/core/ics.js';
import { shareText } from '../js/views/calculator.js';
import { convertLegacy } from '../js/core/legacy.js';
import {
  buildBackup, readBackup, validateData, BACKUP_VERSION,
} from '../js/core/backup.js';
import { encryptText, sha256Hex, canonicalJSON } from '../js/core/crypto.js';
import { parseMoney, formatMoney } from '../js/core/money.js';

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const members = [
  { id: 'me', name: 'Batal', weight: 200, isMe: true },
  { id: 'brother', name: 'Omar', weight: 200 },
  { id: 'sister1', name: 'Mona', weight: 100 },
  { id: 'sister2', name: 'Sara', weight: 100 },
];
const prop = (id, name, rent, extra = {}) => ({
  id, name, tenant: '', every: 1, startMonth: '2026-09', rents: [{ from: '2026-09', amount: rent }], endMonth: null, createdAt: `2026-09-0${id.length}T00:00:00Z`, ...extra,
});
const pay = (propertyId, month, amount, date = '2026-11-05') => ({ id: `${propertyId}|${month}`, propertyId, month, amount, date });

test('month summary: collected, expected, statuses and exact shares', () => {
  const data = {
    settings: { members },
    properties: [prop('a', 'Ahmed Shop', 1000000), prop('bb', 'Mostafa Apartment', 800000), prop('ccc', 'Karim Shop', 1200000)],
    payments: [pay('a', '2026-11', 1000000), pay('bb', '2026-11', 500000), pay('a', '2026-10', 1000000)],
    adjustments: [],
  };
  const s = monthSummary(data, '2026-11');
  assert.equal(s.collected, 1500000);
  assert.equal(s.expected, 3000000);
  assert.equal(s.left, 1500000);
  assert.equal(s.dueCount, 3);
  assert.equal(s.paidCount, 1);
  assert.deepEqual(s.tenants.map((t) => t.status), ['paid', 'partial', 'unpaid']);
  assert.deepEqual(s.paidTenants.map((t) => t.property.name), ['Ahmed Shop', 'Mostafa Apartment']);
  assert.deepEqual(s.family.map((f) => f.share), [500000, 500000, 250000, 250000]);
  assert.equal(s.difference, 0);
});

test('shares always add up to the piaster', () => {
  const data = {
    settings: { members }, properties: [prop('a', 'A', 1000000)], payments: [pay('a', '2026-11', 1000001)], adjustments: [],
  };
  const s = monthSummary(data, '2026-11');
  assert.equal(s.family.reduce((x, f) => x + f.share, 0), 1000001);
  assert.deepEqual(s.family.map((f) => f.share), [333334, 333333, 166667, 166667]);
});

test('add and deduct amounts change only that person', () => {
  const data = {
    settings: { members },
    properties: [prop('a', 'A', 3000000)],
    payments: [pay('a', '2026-11', 3000000)],
    adjustments: [
      { id: '1', month: '2026-11', memberId: 'brother', amount: -200000, note: 'Loan' },
      { id: '2', month: '2026-11', memberId: 'sister1', amount: 200000, note: 'Loan' },
      { id: '3', month: '2026-11', memberId: 'sister2', amount: 50000, note: '' },
      { id: '4', month: '2026-10', memberId: 'me', amount: 999900, note: 'other month' },
    ],
  };
  const s = monthSummary(data, '2026-11');
  const by = Object.fromEntries(s.family.map((f) => [f.member.id, f]));
  assert.equal(by.me.final, 1000000);
  assert.equal(by.brother.final, 800000);
  assert.equal(by.brother.deducted, 200000);
  assert.equal(by.sister1.final, 700000);
  assert.equal(by.sister2.final, 550000);
  assert.equal(s.difference, 50000);
});

test('rental month is independent of the payment date', () => {
  const data = {
    settings: { members }, properties: [prop('a', 'A', 1000000)], payments: [pay('a', '2026-10', 1000000, '2026-12-03')], adjustments: [],
  };
  assert.equal(monthSummary(data, '2026-10').collected, 1000000);
  assert.equal(monthSummary(data, '2026-12').collected, 0);
});

test('rent changes apply from their month; quarterly tenants are due every 3 months', () => {
  const p = prop('a', 'A', 800000, { rents: [{ from: '2026-09', amount: 800000 }, { from: '2027-01', amount: 880000 }] });
  assert.equal(rentFor(p, '2026-12'), 800000);
  assert.equal(rentFor(p, '2027-02'), 880000);
  const q = prop('q', 'Q', 3000000, { every: 3, startMonth: '2026-12', rents: [{ from: '2026-12', amount: 3000000 }] });
  assert.deepEqual(['2026-11', '2026-12', '2027-01', '2027-02', '2027-03'].map((m) => isDue(q, m)), [false, true, false, false, true]);
  assert.equal(nextDueMonth(q, '2027-01'), '2027-03');
  const data = {
    settings: { members }, properties: [q], payments: [], adjustments: [],
  };
  assert.equal(monthSummary(data, '2027-01').notDue[0].next, '2027-03');
  assert.equal(monthSummary(data, '2027-03').expected, 3000000);
});

test('stopped properties disappear after their last month', () => {
  const p = prop('a', 'A', 100000, { endMonth: '2026-10' });
  assert.equal(isDue(p, '2026-10'), true);
  assert.equal(isDue(p, '2026-11'), false);
  const data = {
    settings: { members }, properties: [p], payments: [], adjustments: [],
  };
  assert.equal(monthSummary(data, '2026-11').tenants.length, 0);
  assert.equal(monthSummary(data, '2026-11').notDue.length, 0);
});

test('month span and labels', () => {
  const data = { properties: [prop('a', 'A', 1)], payments: [pay('a', '2027-02', 1)], adjustments: [] };
  assert.deepEqual(monthSpan(data, '2026-12-11'), { first: '2026-09', last: '2027-02' });
  assert.equal(partsLabel(members[2], members), '1 of 6 parts');
  assert.equal(DEFAULT_MEMBERS.length, 4);
  assert.equal(parseMoney('١٠٬٠٠٠'), 1000000);
  assert.equal(formatMoney(1000050), 'EGP 10,000.50');
});

test('extra income and shared expenses come before shares; individual amounts after', () => {
  const data = {
    settings: { members },
    properties: [prop('a', 'A', 3000000)],
    payments: [pay('a', '2026-11', 3000000)],
    adjustments: [
      { id: '1', month: '2026-11', memberId: 'brother', amount: -100000, note: '' },
      { id: '2', month: '2026-11', memberId: 'sister2', amount: 100000, note: '' },
    ],
    items: [
      { id: 'i1', month: '2026-11', kind: 'income', amount: 300000, description: 'Parking' },
      { id: 'e1', month: '2026-11', kind: 'expense', amount: 150000, description: 'Electricity' },
      { id: 'e2', month: '2026-11', kind: 'expense', amount: 50000, description: 'Repairs' },
      { id: 'e3', month: '2026-10', kind: 'expense', amount: 999900, description: 'Other month' },
    ],
  };
  const s = monthSummary(data, '2026-11');
  assert.equal(s.collected, 3000000);
  assert.equal(s.income, 300000);
  assert.equal(s.expenses, 200000);
  assert.equal(s.net, 3100000);
  assert.equal(s.family.reduce((x, f) => x + f.share, 0), s.net, 'shares reconcile to the net to the piaster');
  assert.deepEqual(s.family.map((f) => f.share), [1033333, 1033333, 516667, 516667]);
  assert.deepEqual(s.family.map((f) => f.final), [1033333, 933333, 516667, 616667]);
  assert.equal(s.difference, 0);
  assert.equal(monthSummary(data, '2026-10').net, -999900);
  const unbalanced = monthSummary({ ...data, adjustments: [data.adjustments[0]] }, '2026-11');
  assert.equal(unbalanced.difference, -100000);
});

test('rent increase: percent or fixed, rounded to the pound; reminders 30 days ahead', () => {
  assert.equal(increasedRent(1000000, { type: 'percent', value: 1000 }), 1100000);
  assert.equal(increasedRent(855000, { type: 'percent', value: 750 }), 919100);
  assert.equal(increasedRent(800000, { type: 'fixed', value: 50000 }), 850000);
  const p = prop('a', 'Ahmed Shop', 1000000, { contractStart: '2026-01-01', contractEnd: '2027-01-05', increase: { type: 'percent', value: 1000, nextDate: '2027-01-01' } });
  const q = prop('b', 'Far', 1000000, { contractEnd: '2028-01-01', increase: { type: 'fixed', value: 10000, nextDate: '2027-06-01' } });
  const old = prop('c', 'Stopped', 1000000, { endMonth: '2026-10', contractEnd: '2026-11-01' });
  assert.ok(hasIncrease(p));
  const r = propertyReminders([p, q, old], '2026-12-11');
  assert.deepEqual(r.map((x) => [x.kind, x.property.id, x.days]), [['increase', 'a', 21], ['contract', 'a', 25]]);
  assert.deepEqual(propertyReminders([p], '2026-11-20').length, 0);
  assert.deepEqual(propertyReminders([p], '2027-01-10').map((x) => x.days), [-9, -5]);
  const ics = propertyCalendar(p, new Date('2026-12-11T10:00:00Z'));
  assert.match(ics, /DTSTART;VALUE=DATE:20270105/);
  assert.match(ics, /RRULE:FREQ=YEARLY;UNTIL=20270105/);
  assert.equal((ics.match(/BEGIN:VALARM/g) || []).length, 4);
  assert.equal(propertyCalendar(prop('d', 'None', 1)), null);
});

test('inheritance calculator text uses the family names and parts', () => {
  assert.equal(shareText(members, 10000000), [
    'Inheritance calculation', 'Amount: EGP 100,000', '',
    'Batal (2/6): EGP 33,333.33', 'Omar (2/6): EGP 33,333.33', 'Mona (1/6): EGP 16,666.67', 'Sara (1/6): EGP 16,666.67',
  ].join('\n'));
});

const oldData = () => ({
  settings: {
    setupComplete: true,
    members: [
      { id: 'me', name: 'Batal', relation: 'self', weight: 200, isMe: true },
      { id: 'brother', name: 'Omar', relation: 'brother', weight: 200 },
      { id: 'sister1', name: 'Mona', relation: 'sister', weight: 100 },
      { id: 'sister2', name: 'Sara', relation: 'sister', weight: 100 },
    ],
  },
  properties: [
    {
      id: 'p1', name: 'Maadi Flat', tenant: { name: 'Mr Adel', phone: '0100' }, trackingStart: '2026-10', rentHistory: [{ effectiveFrom: '2026-10', amount: 1000000 }, { effectiveFrom: '2027-01', amount: 1100000 }], createdAt: '2026-10-01T00:00:00Z',
      contractStart: '2025-10-01', contractEnd: '2027-09-30', increase: { type: 'percent', value: 1000, nextDate: '2027-10-01', mode: 'manual' },
    },
    {
      id: 'p2', name: 'Shop', frequency: 3, periodStart: '2026-12', trackingStart: '2026-12', dueTiming: 'start', rentHistory: [{ effectiveFrom: '2026-12', amount: 3000000 }], createdAt: '2026-10-02T00:00:00Z',
    },
    {
      id: 'p3', name: 'Old Office', archived: true, trackingStart: '2026-09', rentHistory: [{ effectiveFrom: '2026-09', amount: 500000 }], createdAt: '2026-09-01T00:00:00Z', updatedAt: '2026-11-20T00:00:00Z',
    },
  ],
  payments: [
    { id: 'x1', propertyId: 'p1', receivedDate: '2026-11-03', allocations: [{ key: '2026-10', amount: 1000000 }, { key: '2026-11', amount: 400000 }] },
    { id: 'x2', propertyId: 'p1', receivedDate: '2026-11-20', allocations: [{ key: '2026-11', amount: 600000 }] },
    { id: 'x3', propertyId: 'p1', receivedDate: '2026-11-21', status: 'reversed', allocations: [{ key: '2026-12', amount: 1000000 }] },
    { id: 'x4', propertyId: 'p2', receivedDate: '2026-12-02', allocations: [{ key: '2026-12', amount: 1000000 }, { key: '2027-01', amount: 1000000 }, { key: '2027-02', amount: 1000000 }] },
    { id: 'x5', propertyId: 'p3', receivedDate: '2026-09-05', allocations: [{ key: '2026-09', amount: 500000 }] },
  ],
  transfers: [{ id: 't1', memberId: 'sister1', amount: 100000 }],
  adjustments: [
    { id: 'a1', type: 'debt_settlement', month: '2026-11', fromMemberId: 'brother', toMemberId: 'sister1', amount: 200000, reason: 'Loan' },
    { id: 'a2', type: 'deduction', month: '2026-11', fromMemberId: 'sister2', toMemberId: null, amount: 50000, reason: '' },
    { id: 'a3', type: 'deduction', month: '2026-11', fromMemberId: 'me', amount: 1, status: 'deleted' },
  ],
});

test('upgrade from the earlier version keeps properties, payments and adjustments', () => {
  const c = convertLegacy(oldData(), '2026-12-11');
  assert.equal(c.properties.length, 3);
  const p1 = c.properties.find((p) => p.id === 'p1');
  assert.equal(p1.tenant, 'Mr Adel');
  assert.equal(p1.every, 1);
  assert.equal(rentFor(p1, '2027-01'), 1100000);
  assert.equal(p1.contractEnd, '2027-09-30');
  assert.deepEqual(p1.increase, { type: 'percent', value: 1000, nextDate: '2027-10-01' });
  const p2 = c.properties.find((p) => p.id === 'p2');
  assert.equal(p2.every, 3);
  assert.equal(p2.startMonth, '2026-12');
  const p3 = c.properties.find((p) => p.id === 'p3');
  assert.equal(p3.endMonth, '2026-10');
  const byId = Object.fromEntries(c.payments.map((p) => [p.id, p]));
  assert.equal(byId['p1|2026-10'].amount, 1000000);
  assert.equal(byId['p1|2026-11'].amount, 1000000);
  assert.equal(byId['p1|2026-11'].date, '2026-11-20');
  assert.equal(byId['p1|2026-12'], undefined, 'reversed payments are not carried over');
  assert.equal(byId['p2|2026-12'].amount, 3000000, 'a quarterly payment is one payment in its month');
  assert.equal(c.payments.length, 4);
  assert.deepEqual(c.adjustments.map((a) => [a.memberId, a.amount]), [['brother', -200000], ['sister1', 200000], ['sister2', -50000]]);
  assert.equal(c.transfersDropped, 1);
  const data = {
    settings: c.settings, properties: c.properties, payments: c.payments, adjustments: c.adjustments,
  };
  assert.deepEqual(validateData(data), []);
  const nov = monthSummary(data, '2026-11');
  assert.equal(nov.collected, 1000000);
  assert.deepEqual(nov.family.map((f) => f.final), [333333, 133333, 366667, 116667]);
});

test('backups: round trip, tamper detection, password, and earlier-version files', async () => {
  const state = {
    settings: { members }, properties: [prop('a', 'A', 1000000)], payments: [pay('a', '2026-11', 1000000)], adjustments: [],
  };
  const backup = await buildBackup(state, new Date('2026-12-11T10:00:00Z'));
  assert.equal(backup.version, BACKUP_VERSION);
  const text = JSON.stringify(backup);
  const back = await readBackup(text, { today: '2026-12-11' });
  assert.deepEqual(back.data.payments, state.payments);
  assert.deepEqual(back.data.items, []);

  const withItems = await buildBackup({ ...state, items: [{ id: 'e1', month: '2026-11', kind: 'expense', amount: 5000, description: 'Bulbs' }] });
  assert.equal((await readBackup(JSON.stringify(withItems), { today: '2026-12-11' })).data.items.length, 1);
  const v3data = { settings: { members }, properties: state.properties, payments: state.payments, adjustments: [] };
  const v3 = { format: 'batal-properties-backup', version: 3, data: v3data, checksum: { value: await sha256Hex(canonicalJSON(v3data)) } };
  assert.deepEqual((await readBackup(JSON.stringify(v3), { today: '2026-12-11' })).data.items, [], 'backups from version 2.0 still restore');

  const tampered = JSON.parse(text);
  tampered.data.payments[0].amount = 1;
  await assert.rejects(readBackup(JSON.stringify(tampered), { today: '2026-12-11' }), /changed or damaged/);

  const enc = JSON.stringify(await encryptText(text, 'secret pass'));
  await assert.rejects(readBackup(enc, { today: '2026-12-11' }), (e) => e.needsPassword === true);
  await assert.rejects(readBackup(enc, { password: 'wrong', today: '2026-12-11' }), /Wrong password/);
  assert.equal((await readBackup(enc, { password: 'secret pass', today: '2026-12-11' })).data.properties.length, 1);

  const old = oldData();
  const oldFile = {
    format: 'batal-properties-backup', version: 2, data: old, checksum: { value: await sha256Hex(canonicalJSON(old)) },
  };
  const conv = await readBackup(JSON.stringify(oldFile), { today: '2026-12-11' });
  assert.equal(conv.converted, true);
  assert.equal(conv.data.payments.length, 4);
});
