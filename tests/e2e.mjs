// End-to-end test in a real browser (iPhone-sized). Serve the app folder, then:
//   BASE=http://127.0.0.1:8080/ CHROME=/path/to/chrome node tests/e2e.mjs
// Screenshots and downloads go to ./e2e-output.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';

const BASE = process.env.BASE || 'http://127.0.0.1:8080/';
const OUT = 'e2e-output';
mkdirSync(`${OUT}/shots`, { recursive: true });
mkdirSync(`${OUT}/downloads`, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] });
const context = await browser.newContext({
  permissions: ['clipboard-read', 'clipboard-write'],
  viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, timezoneId: 'Africa/Cairo', serviceWorkers: 'block', acceptDownloads: true,
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text()}`);
});
const sleep = (ms) => page.waitForTimeout(ms);
const shot = (n, full = false) => page.screenshot({ path: `${OUT}/shots/${n}.png`, fullPage: full });
const sheet = () => page.locator('.sheet.show').last();
const ok = (n, msg) => console.log(`✓ ${n}. ${msg}`);
const text = async (sel) => (await page.locator(sel).first().textContent()).replace(/\s+/g, ' ').trim();
const state = () => page.evaluate(async () => {
  const s = (await import('./js/data/store.js')).getState();
  return JSON.parse(JSON.stringify({
    settings: s.settings, properties: s.properties, payments: s.payments, adjustments: s.adjustments, lock: !!s.lock,
  }));
});
const summary = (month) => page.evaluate(async (m) => {
  const s = (await import('./js/data/store.js')).getState();
  const r = (await import('./js/core/calc.js')).monthSummary(s, m);
  return {
    collected: r.collected, expected: r.expected, paid: r.paidCount, due: r.dueCount, finals: r.family.map((f) => f.final), shares: r.family.map((f) => f.share),
  };
}, month);

async function addProperty({
  name, tenant = '', rent, every = '1', start,
}) {
  await page.locator('[data-act="add"], [data-act="addProperty"]').first().click();
  await sleep(350);
  const s = sheet();
  await s.locator('[data-name]').fill(name);
  if (tenant) await s.locator('[data-tenant]').fill(tenant);
  await s.locator('[data-rent]').fill(rent);
  await s.locator('[data-every]').selectOption(every);
  await s.locator('[data-start]').fill(start);
  await s.locator('[data-save]').click();
  await sleep(450);
}

async function pay(name, { amount = null, date = null } = {}) {
  await page.locator('#view button.row', { hasText: name }).first().click();
  await sleep(350);
  const s = sheet();
  if (amount !== null) await s.locator('[data-amount]').fill(amount);
  if (date) await s.locator('[data-date]').fill(date);
  await s.locator('[data-save]').click();
  await sleep(450);
}

/* 1. Setup */
await page.goto(BASE);
await page.waitForSelector('.setup');
await shot('01-setup');
const names = ['Batal', 'Omar', 'Mona', 'Sara'];
const rows = page.locator('[data-member]');
for (let i = 0; i < 4; i += 1) await rows.nth(i).locator('[data-name]').fill(names[i]);
await page.click('[data-act="start"]');
await page.waitForSelector('.month-head');
await shot('02-month-empty');
ok(1, 'Setup with four family members (2 : 2 : 1 : 1)');

/* 2. Properties */
await page.click('[data-act="addProperty"]');
await sleep(350);
await shot('03-property-form');
await sheet().locator('[data-close]').click();
await sleep(350);
await page.goto(`${BASE}#properties`);
await sleep(300);
await addProperty({
  name: 'Ahmed Shop', tenant: 'Ahmed', rent: '10000', start: '2026-09',
});
await addProperty({ name: 'Mostafa Apartment', rent: '8000', start: '2026-09' });
await addProperty({ name: 'Karim Shop', rent: '12000', start: '2026-10' });
await addProperty({
  name: 'Nile Office', rent: '30000', every: '3', start: '2026-12',
});
await shot('04-properties');
let st = await state();
assert.equal(st.properties.length, 4);
assert.equal(st.properties[3].every, 3);
ok(2, 'Added 4 properties (one paid every 3 months)');

/* 3. November: choose month, mark payments with separate payment dates */
await page.goto(`${BASE}#month/2026-11`);
await page.waitForSelector('.month-head');
assert.match(await text('.month-title'), /November 2026/);
await pay('Ahmed Shop', { date: '2026-11-03' });
await pay('Mostafa Apartment', { date: '2026-12-02' });
await page.locator('#view button.row', { hasText: 'Karim Shop' }).click();
await sleep(350);
await shot('05-payment-sheet');
await sheet().locator('[data-date]').fill('2026-11-10');
await sheet().locator('[data-save]').click();
await sleep(450);
let nov = await summary('2026-11');
assert.equal(nov.collected, 3000000);
assert.equal(nov.paid, 3);
assert.deepEqual(nov.shares, [1000000, 1000000, 500000, 500000]);
st = await state();
assert.equal(st.payments.find((p) => p.propertyId === st.properties[1].id).date, '2026-12-02');
assert.equal(st.payments.find((p) => p.propertyId === st.properties[1].id).month, '2026-11');
assert.equal((await summary('2026-12')).collected, 0, 'a payment received in December for November stays in November');
assert.match(await text('.collected'), /30,000/);
ok(3, 'November: 3 tenants paid, EGP 30,000 collected, shares 10,000 / 10,000 / 5,000 / 5,000; rental month kept apart from payment date');

/* 4. Deduct and add */
await page.locator('#view button.row', { hasText: 'Omar' }).click();
await sleep(350);
await shot('06-member-sheet');
await sheet().locator('[data-mode="deduct"]').click();
await sleep(200);
await sheet().locator('[data-amount]').fill('2000');
await sheet().locator('[data-note]').fill('Loan repayment');
await shot('07-deduct-form');
await sheet().locator('[data-save]').click();
await sleep(400);
assert.match(await sheet().locator('.big-figure').textContent(), /8,000/);
await sheet().locator('[data-close]').click();
await sleep(350);
await page.locator('#view button.row', { hasText: 'Mona' }).click();
await sleep(350);
await sheet().locator('[data-mode="add"]').click();
await sleep(200);
await sheet().locator('[data-amount]').fill('2000');
await sheet().locator('[data-save]').click();
await sleep(400);
await sheet().locator('[data-close]').click();
await sleep(350);
nov = await summary('2026-11');
assert.deepEqual(nov.finals, [1000000, 800000, 700000, 500000]);
assert.equal(await page.locator('.notice').count(), 0, 'balanced adjustments show no notice');
await shot('08-month-november', true);
ok(4, 'Deducted 2,000 from Omar and added 2,000 to Mona: 10,000 / 8,000 / 7,000 / 5,000');

/* 5. WhatsApp image */
await page.click('[data-act="share"]');
await page.waitForSelector('.sheet.show img.preview-img');
await sleep(400);
await shot('09-share-preview');
const [img] = await Promise.all([page.waitForEvent('download'), sheet().locator('[data-save]').click()]);
assert.equal(img.suggestedFilename(), 'Rent November 2026.png');
await img.saveAs(`${OUT}/downloads/november.png`);
const png = readFileSync(`${OUT}/downloads/november.png`);
assert.equal(png.readUInt32BE(16), 1080);
await sheet().locator('[data-close]').click();
await sleep(350);
ok(5, `WhatsApp image created (1080 × ${png.readUInt32BE(20)} PNG)`);

/* 6. Unbalanced adjustment shows a gentle notice; removing it clears it */
await page.locator('#view button.row', { hasText: 'Sara' }).click();
await sleep(350);
await sheet().locator('[data-mode="deduct"]').click();
await sheet().locator('[data-amount]').fill('500');
await sheet().locator('[data-save]').click();
await sleep(400);
await sheet().locator('[data-close]').click();
await sleep(350);
assert.match(await text('.notice'), /500 less than the rent collected/);
await page.locator('#view button.row', { hasText: 'Sara' }).click();
await sleep(350);
page.once('dialog', () => {});
await sheet().locator('[data-remove]').click();
await sleep(250);
await page.locator('.dialog [data-yes]').click();
await sleep(400);
await sheet().locator('[data-close]').click();
await sleep(350);
assert.equal(await page.locator('.notice').count(), 0);
ok(6, 'Unbalanced deduction shows a note; removing it works');

/* 6b. Shared expense and extra income before sharing */
await page.click('[data-act="addItem"][data-kind="expense"]');
await sleep(350);
await sheet().locator('[data-amount]').fill('1500');
await sheet().locator('[data-desc]').fill('Electricity');
await shot('09b-expense-form');
await sheet().locator('[data-save]').click();
await sleep(400);
await page.click('[data-act="addItem"][data-kind="income"]');
await sleep(350);
await sheet().locator('[data-amount]').fill('2000');
await sheet().locator('[data-desc]').fill('Parking fees');
await sheet().locator('[data-save]').click();
await sleep(400);
nov = await page.evaluate(async () => {
  const s = (await import('./js/data/store.js')).getState();
  const r = (await import('./js/core/calc.js')).monthSummary(s, '2026-11');
  return { net: r.net, shares: r.family.map((f) => f.share), finals: r.family.map((f) => f.final), difference: r.difference };
});
assert.equal(nov.net, 3050000);
assert.deepEqual(nov.shares, [1016667, 1016667, 508333, 508333]);
assert.equal(nov.shares.reduce((a, b) => a + b, 0), nov.net);
assert.deepEqual(nov.finals, [1016667, 816667, 708333, 508333]);
assert.equal(nov.difference, 0);
assert.match(await text('.section-sub'), /Net distributable income EGP 30,500/);
await page.locator('#view button.row', { hasText: 'Electricity' }).click();
await sleep(350);
await sheet().locator('[data-amount]').fill('1,200');
await sheet().locator('[data-save]').click();
await sleep(400);
assert.match(await text('.section-sub'), /30,800/);
await page.locator('#view button.row', { hasText: 'Electricity' }).click();
await sleep(350);
await sheet().locator('[data-amount]').fill('1500');
await sheet().locator('[data-save]').click();
await sleep(400);
await shot('09c-month-with-items', true);
await page.click('[data-act="share"]');
await page.waitForSelector('.sheet.show img.preview-img');
await sleep(300);
const [img2] = await Promise.all([page.waitForEvent('download'), sheet().locator('[data-save]').click()]);
await img2.saveAs(`${OUT}/downloads/november-with-items.png`);
await sheet().locator('[data-close]').click();
await sleep(350);
ok('6b', 'Expense 1,500 and extra income 2,000: net 30,500 shared exactly, then individual amounts; image updated');

/* 7. December: partial payment, quarterly tenant due */
await page.click('.month-head [aria-label="Next month"]');
await sleep(400);
assert.match(await text('.month-title'), /December 2026/);
await pay('Ahmed Shop', { amount: '4000' });
await pay('Nile Office');
const dec = await summary('2026-12');
assert.equal(dec.collected, 3400000);
assert.equal(dec.expected, 6000000);
assert.match(await text('#view button.row:has-text("Ahmed Shop")'), /6,000 left/);
await shot('10-month-december', true);
ok(7, 'December: partial payment shows what is left; the quarterly tenant is due');

/* 8. Month picker */
await page.click('[data-act="pick"]');
await sleep(400);
await shot('11-month-picker');
await sheet().locator('[data-month="2026-10"]').click();
await sleep(400);
assert.match(await text('.month-title'), /October 2026/);
ok(8, 'Month picker lists months with totals');

/* 9. Rent change from a month keeps earlier months */
await page.goto(`${BASE}#properties`);
await sleep(300);
await page.locator('#view button.row', { hasText: 'Ahmed Shop' }).click();
await sleep(350);
assert.equal(await sheet().locator('[data-from-field]').isHidden(), true, 'no rent start month until the rent changes');
await sheet().locator('[data-rent]').fill('11000');
await sleep(100);
assert.equal(await sheet().locator('[data-from-field]').isHidden(), false);
await sheet().locator('[data-from]').fill('2027-01');
await shot('12-property-edit');
await sheet().locator('[data-save]').click();
await sleep(400);
assert.equal((await summary('2026-12')).expected, 6000000);
assert.equal((await summary('2027-01')).expected, 3100000);
await page.goto(`${BASE}#month/2027-01`);
await sleep(400);
assert.match(await text('.quiet-list'), /Nile Office \(next in March 2027\)/);
ok(9, 'Rent raised from January 2027; December keeps the old rent');

/* 9b. Contract details, increase reminder and confirmation */
await page.goto(`${BASE}#properties`);
await sleep(300);
await page.locator('#view button.row', { hasText: 'Mostafa Apartment' }).click();
await sleep(350);
assert.equal(await sheet().locator('[data-contract]').isHidden(), true, 'contract details stay folded');
await sheet().locator('[data-toggle-contract]').click();
await sheet().locator('[data-cstart]').fill('2025-12-20');
await sheet().locator('[data-cend]').fill('2027-12-19');
await sheet().locator('[data-inc-type]').selectOption('fixed');
await sheet().locator('[data-inc-value]').fill('500');
await sheet().locator('[data-inc-next]').fill('2026-12-20');
await shot('12b-contract-section');
await sheet().locator('[data-save]').click();
await sleep(400);
await page.locator('#view button.row', { hasText: 'Ahmed Shop' }).click();
await sleep(350);
await sheet().locator('[data-toggle-contract]').click();
await sheet().locator('[data-cstart]').fill('2026-01-06');
await sheet().locator('[data-cend]').fill('2027-01-05');
await sheet().locator('[data-inc-type]').selectOption('percent');
await sheet().locator('[data-inc-value]').fill('10');
assert.equal(await sheet().locator('[data-inc-next]').inputValue(), '2027-01-06', 'next increase defaults to the contract anniversary');
const [ics] = await Promise.all([page.waitForEvent('download'), sheet().locator('[data-ics]').click()]);
await ics.saveAs(`${OUT}/downloads/ahmed.ics`);
const icsText = readFileSync(`${OUT}/downloads/ahmed.ics`, 'utf8');
assert.match(icsText, /SUMMARY:Ahmed Shop: contract ends/);
assert.match(icsText, /TRIGGER:-P30D/);
await sheet().locator('[data-save]').click();
await sleep(400);
st = await state();
const ahmed = st.properties.find((p) => p.name === 'Ahmed Shop');
assert.deepEqual(ahmed.increase, { type: 'percent', value: 1000, nextDate: '2027-01-06' });
assert.equal(ahmed.contractEnd, '2027-01-05');
assert.equal(await page.locator('.tabbar a[href="#properties"] .dot').count(), 1, 'Properties tab shows a reminder dot');
await shot('12c-properties-reminders');

await page.goto(`${BASE}#month/2026-12`);
await sleep(400);
const reminderTexts = (await page.locator('.reminder').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
assert.deepEqual(reminderTexts, ['Mostafa Apartment Rent increase due 20 Dec 2026', 'Ahmed Shop Contract ends 5 Jan 2027', 'Ahmed Shop Rent increase due 6 Jan 2027']);
await shot('12d-month-reminders');
await page.locator('.reminder', { hasText: 'Mostafa Apartment' }).click();
await sleep(350);
assert.equal(await sheet().locator('[data-amount]').inputValue(), '8,500');
await shot('12e-increase-sheet');
await sheet().locator('[data-from]').fill('2027-01');
await sheet().locator('[data-confirm]').click();
await sleep(400);
st = await state();
const mostafa = st.properties.find((p) => p.name === 'Mostafa Apartment');
assert.equal(mostafa.increase.nextDate, '2027-12-20');
assert.equal((await summary('2026-12')).expected, 6000000, 'December keeps the old rent');
assert.equal((await summary('2027-01')).expected, 3150000, 'January: 11,000 + 8,500 + 12,000');
assert.equal(await page.locator('.reminder', { hasText: 'Mostafa' }).count(), 0);
await page.locator('.reminder', { hasText: 'Contract ends' }).click();
await sleep(350);
assert.equal(await sheet().locator('[data-contract]').isHidden(), false, 'contract reminder opens the contract details');
await sheet().locator('[data-close]').click();
await sleep(300);
await page.goto(`${BASE}#month/2026-11`);
await sleep(300);
assert.equal(await page.locator('.reminder').count(), 0, 'reminders only on the current month');
ok('9b', 'Contract details folded in property settings; reminders; increase confirmed from January (December unchanged); calendar file');

/* 9c. Inheritance calculator */
await page.click('.tabbar a[href="#calculator"]');
await sleep(300);
await page.fill('[data-calc]', '100000');
await sleep(150);
const calcRows = (await page.locator('[data-results] .row').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
assert.deepEqual(calcRows, ['B Batal (you) 2 of 6 parts 33,333.33', 'O Omar 2 of 6 parts 33,333.33', 'M Mona 1 of 6 parts 16,666.67', 'S Sara 1 of 6 parts 16,666.67']);
await shot('12f-calculator');
const before = JSON.stringify(await state());
await page.click('[data-act="share"]');
await sleep(400);
const clip = await page.evaluate(() => navigator.clipboard.readText());
assert.match(clip, /Batal \(2\/6\): EGP 33,333.33/);
await page.click('[data-act="reset"]');
await sleep(150);
assert.equal(await page.inputValue('[data-calc]'), '');
assert.equal(JSON.stringify(await state()), before, 'the calculator saves nothing');
ok('9c', 'Calculator: 100,000 split by family names and parts; share text; reset; nothing saved');

/* 10. Settings, backups */
await page.goto(`${BASE}#settings`);
await sleep(300);
await shot('13-settings', true);
await page.click('[data-act="backup"]');
await sleep(350);
await sheet().locator('[data-make]').click();
await sheet().locator('[data-save-file]').waitFor();
const [bk] = await Promise.all([page.waitForEvent('download'), sheet().locator('[data-save-file]').click()]);
const backupPath = `${OUT}/downloads/${bk.suggestedFilename()}`;
await bk.saveAs(backupPath);
assert.match(bk.suggestedFilename(), /^Batal-Properties-Backup_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.json$/);
const backup = JSON.parse(readFileSync(backupPath, 'utf8'));
assert.equal(backup.data.payments.length, 5);
assert.equal(backup.version, 4);
assert.equal(backup.data.items.length, 2);
await sleep(400);
assert.match(await text('#view'), /Last saved/);

await page.click('[data-act="backup"]');
await sleep(350);
await sheet().locator('[data-pw="1"]').click();
await sheet().locator('[data-p1]').fill('family-2026');
await sheet().locator('[data-p2]').fill('family-2026');
await sheet().locator('[data-make]').click();
await sheet().locator('[data-save-file]').waitFor({ timeout: 15000 });
const [enc] = await Promise.all([page.waitForEvent('download'), sheet().locator('[data-save-file]').click()]);
const encPath = `${OUT}/downloads/${enc.suggestedFilename()}`;
await enc.saveAs(encPath);
const encText = readFileSync(encPath, 'utf8');
assert.ok(!encText.includes('Ahmed'), 'protected backup has no readable data');
ok(10, 'Backups saved: plain and password-protected');

/* 11. Erase, then restore the protected backup */
await sleep(400);
await page.click('[data-act="erase"]');
await page.locator('.dialog [data-yes]').click();
await page.waitForSelector('.setup');
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-act="restore"]')]);
await chooser.setFiles(encPath);
const dlg = () => page.locator('.dialog-wrap').last();
await page.waitForSelector('.dialog input[type="password"]');
await dlg().locator('input').fill('wrong-pass');
await dlg().locator('[data-yes]').click();
await page.waitForSelector('.dialog h3:has-text("Wrong password")', { timeout: 15000 });
await sleep(300);
await dlg().locator('input').fill('family-2026');
await dlg().locator('[data-yes]').click();
await page.waitForSelector('.dialog h3:has-text("Restore this backup?")', { timeout: 15000 });
await sleep(300);
await shot('13b-restore-confirm');
await dlg().locator('[data-yes]').click();
await page.waitForSelector('.month-head');
st = await state();
assert.equal(st.properties.length, 4);
assert.equal(st.payments.length, 5);
assert.equal(st.adjustments.length, 2);
assert.deepEqual(st.settings.members.map((m) => m.name), names);
assert.equal((await page.evaluate(async () => (await import('./js/data/store.js')).getState().items.length)), 2);
assert.equal(st.properties.find((p) => p.name === 'Ahmed Shop').contractEnd, '2027-01-05');
ok(11, 'Erased everything, then restored the protected backup (wrong password rejected)');

/* 12. Tampered backup is rejected */
await page.goto(`${BASE}#settings`);
await sleep(300);
const bad = JSON.parse(readFileSync(backupPath, 'utf8'));
bad.data.payments[0].amount = 1;
const { writeFileSync } = await import('node:fs');
writeFileSync(`${OUT}/downloads/tampered.json`, JSON.stringify(bad));
const [ch2] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-act="restore"]')]);
await ch2.setFiles(`${OUT}/downloads/tampered.json`);
await page.waitForSelector('.toast.error');
assert.match(await text('.toast.error'), /changed or damaged/);
ok(12, 'A changed backup file is rejected');

/* 13. Passcode */
await sleep(500);
await page.click('[data-act="passcode"]');
await sleep(350);
for (const k of '123456') await sheet().locator(`[data-key="${k}"]`).click();
await sleep(200);
for (const k of '123456') await sheet().locator(`[data-key="${k}"]`).click();
await sleep(800);
st = await state();
assert.equal(st.lock, true);
await page.reload();
await page.waitForSelector('.lock');
await shot('14-lock');
for (const k of '111111') await page.click(`.lock [data-key="${k}"]`);
await page.waitForSelector('.lock p:has-text("Wrong passcode")');
for (const k of '123456') await page.click(`.lock [data-key="${k}"]`);
await page.waitForSelector('.page-head h1:has-text("Settings")');
ok(13, 'Passcode: wrong code rejected, correct code unlocks');

/* 14. Dark mode */
await page.emulateMedia({ colorScheme: 'dark' });
await page.goto(`${BASE}#month/2026-11`);
await sleep(500);
await shot('15-dark-month', true);
await page.emulateMedia({ colorScheme: 'light' });
ok(14, 'Dark mode renders');

await browser.close();
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log('\nNo console or page errors.');
