// End-to-end walkthrough of Batal Properties in Chromium with an iPhone-sized viewport.
// Usage: serve the app (e.g. `python3 -m http.server 8080`), then
//   npm i -D playwright && npx playwright install chromium
//   BASE=http://127.0.0.1:8080/ node tests/e2e.mjs
// Screenshots and downloads are written to ./e2e-output/.
import { chromium } from 'playwright';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';

const BASE = process.env.BASE || 'http://127.0.0.1:8080/';
process.chdir(new URL('.', import.meta.url).pathname);
mkdirSync('../e2e-output', { recursive: true });
process.chdir('../e2e-output');
mkdirSync('shots', { recursive: true });
mkdirSync('downloads', { recursive: true });
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] } : {});
const ctx = await browser.newContext({
  viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  colorScheme: 'light', timezoneId: 'Africa/Cairo', acceptDownloads: true,
});
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}\n${e.stack}`));
page.on('dialog', (d) => { errors.push(`unexpected native dialog: ${d.message()}`); d.dismiss(); });

const shot = (n) => page.screenshot({ path: `shots/${n}.png` });
const sleep = (ms) => page.waitForTimeout(ms);
const state = () => page.evaluate(async () => {
  const s = (await import('/js/data/store.js')).getState();
  return JSON.parse(JSON.stringify({ properties: s.properties, payments: s.payments, transfers: s.transfers, adjustments: s.adjustments, months: s.months, settings: s.settings, log: s.log }));
});
const sheet = () => page.locator('.sheet.show').last();
const toastText = async () => (await page.locator('.toast').last().textContent()) || '';
let step = 0;
const ok = (msg) => console.log(`✓ ${++step}. ${msg}`);

await page.goto(BASE);
await sleep(800);

/* ---------- Setup ---------- */
await page.click('text=Get Started');
await page.fill('[data-name="me"]', 'Batal Mahmoud');
await page.fill('[data-name="brother"]', 'Omar Mahmoud');
await page.fill('[data-name="sister1"]', 'Mona Mahmoud');
await page.fill('[data-name="sister2"]', 'Sara Mahmoud');
await shot('01-setup-family');
await page.click('[data-next]');
await sleep(200);
await page.click('[data-next]');
await sleep(200);
assert.match(await toastText(), /confirm the distribution/i, 'confirmation required');
await page.check('[data-confirm]');
await shot('02-setup-confirm');
await page.click('[data-next]');
await sleep(200);
await page.click('text=Not now');
await sleep(200);
await page.click('[data-finish]');
await sleep(700);
let s = await state();
assert.equal(s.settings.setupComplete, true);
assert.equal(s.settings.distribution.confirmed, true);
assert.deepEqual(s.settings.members.map((m) => m.name), ['Batal Mahmoud', 'Omar Mahmoud', 'Mona Mahmoud', 'Sara Mahmoud']);
assert.equal(s.properties.length, 0, 'no fictional data');
await shot('03-home-empty');
ok('Setup with real names + mandatory distribution confirmation; empty production data');

/* ---------- Add properties ---------- */
async function addProperty(p) {
  await page.click('[data-action="add-property"] >> nth=0');
  await sleep(500);
  const sh = sheet();
  await sh.locator('[name="name"]').fill(p.name);
  if (p.type) await sh.locator(`[data-seg="type"] [data-val="${p.type}"]`).click();
  if (p.freq) await sh.locator(`[data-seg="freq"] [data-val="${p.freq}"]`).click();
  await sh.locator('[name="tenantName"]').fill(p.tenant || '');
  await sh.locator('[name="tenantPhone"]').fill(p.phone || '');
  await sh.locator('[name="rent"]').fill(p.rent);
  await sh.locator('[name="dueDay"]').selectOption(String(p.dueDay || 1));
  await sh.locator('[name="contractStart"]').fill(p.contractStart);
  await sh.locator('[name="contractStart"]').dispatchEvent('input');
  await sh.locator('[name="trackingStart"]').fill(p.track);
  if (p.periodStart) await sh.locator('[name="periodStart"]').fill(p.periodStart);
  if (p.opening) await sh.locator('[name="openingBalance"]').fill(p.opening);
  if (p.incType) await sh.locator(`[data-seg="incType"] [data-val="${p.incType}"]`).click();
  if (p.incValue) await sh.locator('[name="incValue"]').fill(p.incValue);
  if (p.incDate) await sh.locator('[name="incDate"]').fill(p.incDate);
  if (p.incMode) await sh.locator(`[data-seg="incMode"] [data-val="${p.incMode}"]`).click();
  if (p.own) await sh.locator('[name="familyPct"]').fill(p.own);
  if (p.shot) await shot(p.shot);
  await sh.locator('[data-save]').click();
  await sleep(700);
}
await addProperty({ name: 'Maadi Flat 3', tenant: 'Ahmed Hassan', phone: '01012345678', rent: '10,000', dueDay: 1, contractStart: '2025-11-01', track: '2026-10', opening: '2500', shot: '04-property-form' });
s = await state();
assert.equal(s.properties.length, 1);
let maadi = s.properties[0];
assert.equal(maadi.rentHistory[0].amount, 1000000);
assert.equal(maadi.increase.nextDate, '2027-11-01', 'default next increase = next contract anniversary');
assert.equal(maadi.openingBalance, 250000);
await shot('05-property-detail');
await page.click('.nav-left a');
await sleep(400);
await addProperty({ name: 'Downtown Shop', type: 'shop', tenant: 'محمد علي', rent: '15000', dueDay: 5, contractStart: '2024-01-05', track: '2026-12', incType: 'fixed', incValue: '1000', incDate: '2027-01-05', own: '50' });
await page.click('.nav-left a');
await sleep(400);
await addProperty({ name: 'Nasr City Office', type: 'office', tenant: 'Delta Co.', rent: '8000', dueDay: 1, contractStart: '2023-12-01', track: '2026-12', incValue: '10', incDate: '2026-12-01' });
s = await state();
assert.equal(s.properties.length, 3);
const shop = s.properties.find((p) => p.name === 'Downtown Shop');
const office = s.properties.find((p) => p.name === 'Nasr City Office');
assert.equal(shop.ownership.familyBp, 5000);
assert.equal(shop.increase.type, 'fixed');
assert.equal(shop.increase.value, 100000);
ok('Added 3 properties (apartment, shop with 50% ownership + fixed increase, office with pending increase)');

/* ---------- Quick receive ---------- */
await page.goto(`${BASE}#home`);
await sleep(600);
await shot('06-home-before-payments');
await page.click('.hero [data-action="open-receive"]');
await sleep(500);
await shot('07-receive-pick');
await sheet().locator(`[data-pick="${maadi.id}"]`).click();
await sleep(300);
// default = previous balance (oldest unpaid); add Oct and Nov
let amount = await sheet().locator('[data-amount]').inputValue();
assert.equal(amount, '2,500', 'expected amount auto-filled with oldest outstanding');
await sheet().locator('[data-key="2026-10"]').click();
await sheet().locator('[data-key="2026-11"]').click();
amount = await sheet().locator('[data-amount]').inputValue();
assert.equal(amount, '22,500', 'multi-month amount auto-summed');
await sheet().locator('[data-ref]').fill('CIB-77812');
await shot('08-receive-form');
await sheet().locator('[data-confirm]').click();
await sleep(600);
assert.equal((await sheet().locator('.success h2').textContent()).trim(), 'EGP 22,500');
assert.equal(await sheet().locator('[data-share-wa]').count(), 1, 'Share on WhatsApp shown after recording');
await shot('08b-receive-success');
await sheet().locator('[data-done]').click();
await sleep(500);
s = await state();
assert.equal(s.payments.length, 1);
assert.deepEqual(s.payments[0].allocations.map(({ key, amount }) => ({ key, amount })), [{ key: 'opening', amount: 250000 }, { key: '2026-10', amount: 1000000 }, { key: '2026-11', amount: 1000000 }]);
const sh0 = s.payments[0].shares;
assert.equal(Object.values(sh0.members).reduce((a, b) => a + b, 0) + sh0.others, 2250000);
assert.deepEqual(sh0.members, { me: 749999, brother: 749999, sister1: 375001, sister2: 375001 }, 'each rental month split separately; totals still reconcile');
ok('Quick Receive: previous balance + 2 late months in one payment, auto amount, exact shares');

// Partial payment for the shop (50% ownership)
await page.click('.hero [data-action="open-receive"]');
await sleep(400);
await sheet().locator(`[data-pick="${shop.id}"]`).click();
await sleep(200);
assert.equal(await sheet().locator('[data-amount]').inputValue(), '15,000');
await sheet().locator('[data-amount]').fill('5000');
await sleep(100);
const preview = await sheet().locator('[data-preview]').textContent();
assert.match(preview, /partial/);
assert.match(preview, /10,000 will remain outstanding/);
await sheet().locator('[data-method="cash"]').click();
await sheet().locator('[data-confirm]').click();
await sleep(600);
await sheet().locator('[data-done]').click();
await sleep(500);
s = await state();
const shopPay = s.payments.find((p) => p.propertyId === shop.id);
assert.equal(shopPay.method, 'cash');
assert.equal(shopPay.shares.others, 250000, '50% to co-owners');
assert.deepEqual(shopPay.shares.members, { me: 83333, brother: 83333, sister1: 41667, sister2: 41667 });
ok('Partial cash payment; 50% co-owner split reconciles to the piaster');

// Duplicate prevention
await page.click('.hero [data-action="open-receive"]');
await sleep(400);
await sheet().locator(`[data-pick="${shop.id}"]`).click();
await sleep(200);
await sheet().locator('[data-amount]').fill('5000');
await sheet().locator('[data-confirm]').click();
await sleep(500);
assert.equal(await page.locator('.dialog-msg h3').textContent(), 'Possible duplicate');
await shot('09-duplicate-warning');
await page.click('[data-cancel]');
await sleep(400);
await sheet().locator('[data-sheet-close]').click();
await sleep(500);
s = await state();
assert.equal(s.payments.filter((p) => p.propertyId === shop.id).length, 1);
ok('Duplicate payment warning blocks accidental double entry');

// Advance payment for Maadi: 25,000 for Dec → spills into Jan & Feb
await page.click('.hero [data-action="open-receive"]');
await sleep(400);
await sheet().locator(`[data-pick="${maadi.id}"]`).click();
await sleep(200);
assert.equal(await sheet().locator('.chip.on .c-top').first().textContent(), 'Dec 2026');
await sheet().locator('[data-amount]').fill('25000');
await sleep(100);
assert.match(await sheet().locator('[data-preview]').textContent(), /Jan 2027 EGP 10,000 \(advance\).*Feb 2027 EGP 5,000/);
await sheet().locator('[data-confirm]').click();
await sleep(600);
// Share on WhatsApp straight from the success screen
await sheet().locator('[data-share-wa]').click();
await page.waitForSelector('.sheet.show img.preview-img', { timeout: 15000 });
await sleep(400);
await shot('08c-share-preview-image');
const [pngDl] = await Promise.all([page.waitForEvent('download'), sheet().locator('[data-alt]').click()]);
await pngDl.saveAs('downloads/statement.png');
await sheet().locator('[data-format="text"]').click();
await sleep(200);
const bubble = await sheet().locator('.wa-bubble').textContent();
assert.match(bubble, /Batal Mahmoud \(33\.33%\): EGP 8,333\.33/);
assert.match(bubble, /Total distributed: EGP 25,000/);
for (const secret of ['Ahmed Hassan', '01012345678', 'CIB-77812']) assert.ok(!bubble.includes(secret), `no ${secret} in shared text`);
await shot('08d-share-preview-text');
await sheet().locator('[data-format="pdf"]').click();
await page.waitForSelector('.sheet.show img.preview-img', { timeout: 15000 });
await sleep(300);
const [pdfShareDl] = await Promise.all([page.waitForEvent('download'), sheet().locator('[data-alt]').click()]);
await pdfShareDl.saveAs('downloads/distribution.pdf');
execSync('pdftoppm -png -r 70 -f 1 -l 1 downloads/distribution.pdf shots/08e-distribution-pdf');
await sheet().locator('[data-sheet-close]').click();
await sleep(500);
s = await state();
const adv = s.payments.find((p) => p.amount === 2500000);
assert.deepEqual(adv.allocations.map(({ key, amount }) => ({ key, amount })), [{ key: '2026-12', amount: 1000000 }, { key: '2027-01', amount: 1000000 }, { key: '2027-02', amount: 500000 }]);
ok('Advance payment spills into Jan–Feb 2027; Share on WhatsApp preview as image (default), text (no private data) and PDF');

// Undo right after recording
await page.click('.hero [data-action="open-receive"]');
await sleep(400);
await sheet().locator(`[data-pick="${office.id}"]`).click();
await sleep(200);
await sheet().locator('[data-confirm]').click();
await sleep(500);
await sheet().locator('[data-undo]').click();
await sleep(600);
s = await state();
assert.equal(s.payments.filter((p) => p.propertyId === office.id).length, 0);
assert.ok(s.log.some((l) => l.action === 'payment.undo'));
ok('Undo removes a just-recorded payment and logs it');

/* ---------- Dashboard ---------- */
await page.goto(`${BASE}#home`);
await sleep(700);
await shot('10-home-dashboard');
const heroAmount = await page.locator('.hero-amount').textContent();
// Dec: Maadi 10,000 + Shop 5,000 collected; expected 10,000 + 15,000 + 8,000 = 33,000
assert.equal(heroAmount.replace(/\s/g, ''), 'EGP15,000');
assert.match(await page.locator('.hero-sub').textContent(), /33,000/);
const statusText = await page.locator('.status-strip').textContent();
assert.match(statusText, /1\s*Paid\s*1\s*Partial\s*1\s*Unpaid/);
await page.click('[data-period="year"]');
await sleep(300);
await shot('11-home-year');
await page.click('[data-period="month"]');
ok('Dashboard: collected 15,000 of 33,000 expected; 1 paid / 1 partial / 1 unpaid');

/* ---------- Increase confirmation ---------- */
await page.goto(`${BASE}#property/${office.id}`);
await sleep(500);
await shot('12-office-increase-pending');
await page.click('[data-apply-inc]');
await sleep(400);
assert.equal(await sheet().locator('#inc-amt').inputValue(), '8800');
await sheet().locator('[data-ok]').click();
await sleep(500);
s = await state();
const off2 = s.properties.find((p) => p.id === office.id);
assert.equal(off2.rentHistory.length, 2);
assert.equal(off2.rentHistory[1].amount, 880000);
assert.equal(off2.rentHistory[1].effectiveFrom, '2026-12');
assert.equal(off2.increase.nextDate, '2027-12-01');
ok('Manual increase confirmation: 8,000 → 8,800 from Dec 2026; next increase moved to 2027');

/* ---------- Shares, transfers, member statement ---------- */
await page.goto(`${BASE}#shares`);
await sleep(500);
await shot('13-shares');
const payable = await page.locator('.hero-amount').textContent();
// Payable now = siblings' and co-owners' shares of rent for rental months up to December (advance rent for Jan/Feb is held)
const props0 = new Map(s.properties.map((p) => [p.id, p]));
let totalSiblings = 0;
for (const p of s.payments.filter((x) => x.status !== 'reversed')) {
  for (const a of p.allocations) {
    const month = a.key === 'opening' ? '2026-09' : a.key;
    if (month > '2026-12') continue;
    totalSiblings += a.shares.members.brother + a.shares.members.sister1 + a.shares.members.sister2 + a.shares.others;
  }
}
void props0;
assert.equal(payable.replace(/\s/g, ''), `EGP${(totalSiblings / 100).toLocaleString('en-US', { minimumFractionDigits: totalSiblings % 100 ? 2 : 0, maximumFractionDigits: 2 })}`);
await page.click('[data-transfer]');
await sleep(400);
await sheet().locator('[data-member="sister1"]').click();
await sleep(150);
const due = await sheet().locator('[data-amount]').inputValue();
// Oldest open rental month is pre-selected; add October and November too
await sheet().locator('[data-month="2026-10"]').click();
await sheet().locator('[data-month="2026-11"]').click();
await sleep(100);
await sheet().locator('[data-amount]').fill('3000');
await sleep(100);
assert.match(await sheet().locator('[data-preview]').textContent(), /Sep 2026 EGP 416\.67.*Oct 2026 EGP 1,666\.67.*Nov 2026 EGP 916\.66/);
await shot('13c-transfer-months');
await sheet().locator('[data-save]').click();
await sleep(500);
s = await state();
assert.equal(s.transfers.length, 3, 'one lump sum split across rental months');
assert.deepEqual(s.transfers.map((t) => t.month).sort(), ['2026-09', '2026-10', '2026-11']);
assert.equal(s.transfers.reduce((a, t) => a + t.amount, 0), 300000);
const incomeAfter = s.payments.reduce((a, p) => a + p.amount, 0);
assert.equal(incomeAfter, 2250000 + 500000 + 2500000, 'transfers are not income');
ok(`Transfer of 3,000 to Mona split across Sep–Nov rental months (oldest month due was ${due}); income unchanged`);

// Consolidated monthly statement from the Shares tab
await page.goto(`${BASE}#shares`);
await sleep(400);
await page.click('[data-share-dist]');
await sleep(400);
await shot('13b-share-picker');
await sheet().locator('[data-preview]').click();
await page.waitForSelector('.sheet.show img.preview-img', { timeout: 15000 });
await sleep(300);
const [monthPng] = await Promise.all([page.waitForEvent('download'), sheet().locator('[data-alt]').click()]);
await monthPng.saveAs('downloads/month-statement.png');
await sheet().locator('[data-format="text"]').click();
await sleep(200);
const monthText = await sheet().locator('.wa-bubble').textContent();
assert.match(monthText, /December 2026/);
assert.match(monthText, /Maadi Flat 3/);
assert.match(monthText, /Downtown Shop/);
await sheet().locator('[data-sheet-close]').click();
await sleep(400);
await sheet().locator('[data-sheet-close]').click();
await sleep(400);
ok('Consolidated monthly distribution statement (per-property breakdown + combined shares)');

await page.goto(`${BASE}#member/sister1`);
await sleep(500);
await shot('14-member-profile');
const memberKv = (await page.locator('.kv-grid').textContent()).replace(/\s+/g, ' ');
const monaBal = await page.evaluate(async () => {
  const st = (await import('/js/data/store.js')).getState();
  const b = (await import('/js/core/settlement.js')).familyBalances(st, st.settings, '2026-12-11').byMember.sister1;
  return { net: b.net, transferred: b.transferred, remaining: b.remaining, held: b.heldAhead || 0, overpaid: b.overpaid };
});
assert.equal(monaBal.transferred, 300000);
assert.ok(monaBal.held > 0, 'advance rent for Jan/Feb is held, not payable yet');
assert.equal(monaBal.remaining, monaBal.net - 300000 - monaBal.held + monaBal.overpaid);
assert.match(memberKv + await page.locator('#view').textContent(), /held from rent paid in advance/);
assert.match(memberKv, /Remaining/);
await page.click('[data-pdf]');
await sleep(300);
await page.locator('.dialog-btn', { hasText: 'All months' }).click();
await page.waitForSelector('[data-download]', { timeout: 15000 });
await sleep(300);
await shot('15-statement-ready');
const [dl] = await Promise.all([page.waitForEvent('download'), sheet().locator('[data-download]').click()]);
const pdfPath = `downloads/${dl.suggestedFilename()}`;
await dl.saveAs(pdfPath);
const info = execSync(`pdfinfo "${pdfPath}"`).toString();
assert.match(info, /Pages:\s+1/);
execSync(`pdftoppm -png -r 70 -f 1 -l 1 "${pdfPath}" shots/16-member-statement-pdf`);
await sheet().locator('[data-sheet-close]').click();
ok(`Member statement PDF generated (${dl.suggestedFilename()}) and readable by pdfinfo`);

/* ---------- Reports ---------- */
await page.goto(`${BASE}#report/monthly`);
await sleep(600);
await shot('17-report-monthly');
const [csvDl] = await Promise.all([
  page.waitForEvent('download'),
  (async () => { await page.click('[data-export="csv"]'); await page.waitForSelector('.sheet.show [data-download]'); await sheet().locator('[data-download]').click(); })(),
]);
await csvDl.saveAs(`downloads/${csvDl.suggestedFilename()}`);
const csv = readFileSync(`downloads/${csvDl.suggestedFilename()}`, 'utf8');
assert.ok(csv.startsWith('﻿'));
assert.match(csv, /Maadi Flat 3,Ahmed Hassan,10000\.00,10000\.00,0\.00,Paid/);
assert.match(csv, /Downtown Shop,محمد علي,15000\.00,5000\.00,10000\.00,Partial/);
await sheet().locator('[data-sheet-close]').click();
await sleep(400);
for (const id of ['annual', 'statement', 'outstanding', 'settlement', 'distribution', 'increases', 'expected', 'growth']) {
  await page.goto(`${BASE}#report/${id}`);
  await sleep(350);
  const title = await page.locator('.report-head h2').textContent();
  assert.ok(title.length > 3, id);
}
await page.goto(`${BASE}#report/statement?property=${maadi.id}`);
await sleep(500);
await shot('18-report-statement');
const [pdf2] = await Promise.all([
  page.waitForEvent('download'),
  (async () => { await page.click('[data-export="pdf"]'); await page.waitForSelector('.sheet.show [data-download]', { timeout: 15000 }); await sheet().locator('[data-download]').click(); })(),
]);
await pdf2.saveAs('downloads/statement.pdf');
execSync('pdftoppm -png -r 70 -f 1 -l 1 downloads/statement.pdf shots/19-property-statement-pdf');
await sheet().locator('[data-sheet-close]').click();
await page.goto(`${BASE}#report/outstanding`);
await sleep(500);
const outTotal = await page.locator('table.rep tr.total').first().textContent();
// Outstanding: shop 10,000 (Dec) + office 8,800 (Dec) = 18,800
assert.match(outTotal.replace(/\s+/g, ' '), /18,800\.00/);
ok('All 9 reports render; CSV (UTF-8 BOM, Arabic) and PDF exports verified; outstanding = 18,800');

/* ---------- Reminders & calendar ---------- */
await page.goto(`${BASE}#reminders`);
await sleep(500);
await shot('20-reminders');
const [icsDl] = await Promise.all([
  page.waitForEvent('download'),
  (async () => { await page.click('[data-calendar]'); await page.waitForSelector('.sheet.show [data-download]'); await sheet().locator('[data-download]').click(); })(),
]);
await icsDl.saveAs('downloads/reminders.ics');
const ics = readFileSync('downloads/reminders.ics', 'utf8');
assert.match(ics, /BEGIN:VCALENDAR/);
assert.ok((ics.match(/BEGIN:VEVENT/g) || []).length >= 8);
await sheet().locator('[data-sheet-close]').click();
ok(`Reminders list + Apple Calendar file with ${(ics.match(/BEGIN:VEVENT/g) || []).length} events`);

/* ---------- Edit & reverse payment ---------- */
await page.goto(`${BASE}#payments`);
await sleep(500);
await shot('21-payments');
await page.locator(`[data-payment="${shopPay.id}"]`).click();
await sleep(400);
await shot('22-payment-detail');
await sheet().locator('[data-edit]').click();
await sleep(700);
await sheet().locator('[data-amount]').fill('6000');
await sheet().locator('[data-confirm]').click();
await sleep(600);
s = await state();
assert.equal(s.payments.find((p) => p.id === shopPay.id).amount, 600000);
assert.ok(s.log.some((l) => l.action === 'payment.update' && l.details.before.amount === 500000));
await page.locator(`[data-payment="${shopPay.id}"]`).click();
await sleep(400);
await sheet().locator('[data-reverse]').click();
await sleep(400);
await page.locator('.dialog-msg input').fill('Recorded in error');
await page.click('[data-ok]');
await sleep(600);
s = await state();
const rev = s.payments.find((p) => p.id === shopPay.id);
assert.equal(rev.status, 'reversed');
assert.equal(rev.reversalReason, 'Recorded in error');
ok('Payment edited (5,000 → 6,000, logged with before/after) then reversed with reason (kept in history)');

/* ---------- Monthly settlement: adjustments, transfers, carry forward, close ---------- */
const settleState = async (month) => page.evaluate(async (mo) => {
  const st = (await import('/js/data/store.js')).getState();
  const x = (await import('/js/core/settlement.js')).monthSettlement(st, st.settings, mo);
  return { status: x.status, collected: x.collected, rows: x.rows.map((r) => ({ id: r.id, original: r.original, net: r.net, transferred: r.transferred, remaining: r.remaining, status: r.status })), others: x.others, reconciles: x.reconciles, canClose: x.canClose };
}, month);
await page.goto(`${BASE}#settlement/2026-12`);
await sleep(600);
let dec = await settleState('2026-12');
assert.equal(dec.collected, 1000000, 'December rent = Maadi December part of the advance payment');
await page.click('[data-add-adj]');
await sleep(400);
await sheet().locator('[data-type]').selectOption('debt');
await sleep(150);
await sheet().locator('[data-from]').selectOption('brother');
await sheet().locator('[data-to]').selectOption('sister1');
await sheet().locator('[data-amount]').fill('2000');
await sheet().locator('[data-reason]').fill('Loan repayment');
await sheet().locator('[data-notes]').fill('private: borrowed in March');
await sleep(100);
await shot('37-adjustment-form');
await sheet().locator('[data-save]').click();
await sleep(500);
await page.click('[data-add-adj]');
await sleep(400);
await sheet().locator('[data-type]').selectOption('credit');
await sleep(150);
await sheet().locator('[data-to]').selectOption('sister2');
await sheet().locator('[data-amount]').fill('500');
await sheet().locator('[data-reason]').fill('Birthday gift');
await sheet().locator('[data-save]').click();
await sleep(500);
dec = await settleState('2026-12');
const r = (id) => dec.rows.find((x) => x.id === id);
assert.equal(r('brother').net, r('brother').original - 200000);
assert.equal(r('sister1').net, r('sister1').original + 200000);
assert.equal(r('sister2').net, r('sister2').original + 50000);
assert.ok(dec.reconciles.shares && dec.reconciles.net);
await shot('38-settlement-adjusted');
// Pay Omar in full for December
await page.click('[data-pay="brother"]');
await sleep(500);
assert.equal(await sheet().locator('.chip.on .c-top').first().textContent(), 'Dec 2026');
await sheet().locator('[data-save]').click();
await sleep(500);
// Carry Mona's December balance to January
const monaDecDue = r('sister1').remaining;
await page.click('[data-settle="sister1"]');
await sleep(400);
await page.locator('.dialog-btn', { hasText: 'Carry forward to another month' }).click();
await sleep(500);
await sheet().locator('[data-ok]').click();
await sleep(500);
// Pay Sara
await page.click('[data-pay="sister2"]');
await sleep(500);
await sheet().locator('[data-save]').click();
await sleep(600);
dec = await settleState('2026-12');
assert.deepEqual(dec.rows.filter((x) => x.id !== 'me').map((x) => x.remaining), [0, 0, 0]);
assert.equal(dec.status, 'settled');
assert.ok(dec.canClose);
const jan = await settleState('2027-01');
assert.equal(jan.rows.find((x) => x.id === 'sister1').net, jan.rows.find((x) => x.id === 'sister1').original + monaDecDue, 'balance brought forward to January keeps its amount');
await shot('39-settlement-settled');
// Share the monthly distribution (image default; descriptions on, notes off)
await page.click('.hero [data-share-month]');
await page.waitForSelector('.sheet.show img.preview-img', { timeout: 15000 });
await sleep(400);
await shot('40-month-share-image');
const [mPng] = await Promise.all([page.waitForEvent('download'), sheet().locator('[data-alt]').click()]);
await mPng.saveAs('downloads/december-distribution.png');
await sheet().locator('[data-format="text"]').click();
await sleep(200);
let mText = await sheet().locator('.wa-bubble').textContent();
assert.match(mText, /Rent for December 2026/);
assert.match(mText, /1\) Ownership shares \(original\)/);
assert.match(mText, /2\) Settlement/);
assert.match(mText, /Debt settlement: Omar Mahmoud → Mona Mahmoud · EGP 2,000 — Loan repayment/);
assert.ok(!mText.includes('borrowed in March'), 'private notes hidden by default');
await sheet().locator('.toggle:has([data-opt="includeNotes"])').click();
await sleep(300);
mText = await sheet().locator('.wa-bubble').textContent();
assert.match(mText, /borrowed in March/);
await sheet().locator('.toggle:has([data-opt="includeAdjustments"])').click();
await sleep(300);
mText = await sheet().locator('.wa-bubble').textContent();
assert.ok(!mText.includes('Loan repayment'), 'descriptions can be hidden');
await sheet().locator('[data-format="pdf"]').click();
await page.waitForSelector('.sheet.show img.preview-img', { timeout: 15000 });
const [mPdf] = await Promise.all([page.waitForEvent('download'), sheet().locator('[data-alt]').click()]);
await mPdf.saveAs('downloads/december-distribution.pdf');
execSync('pdftoppm -png -r 70 -f 1 -l 1 downloads/december-distribution.pdf shots/41-month-distribution-pdf');
await sheet().locator('[data-sheet-close]').click();
await sleep(400);
// Close December, then confirm it is locked for new rent
await page.click('[data-close]');
await sleep(300);
await page.click('[data-ok]');
await sleep(600);
dec = await settleState('2026-12');
assert.equal(dec.status, 'closed');
await shot('42-settlement-closed');
await page.goto(`${BASE}#home`);
await sleep(400);
await page.click('.hero [data-action="open-receive"]');
await sleep(400);
await sheet().locator(`[data-pick="${office.id}"]`).click();
await sleep(300);
assert.equal(await sheet().locator('[data-locked="2026-12"]').count(), 1, 'closed month is locked in Receive');
await sheet().locator('[data-sheet-close]').click();
await sleep(400);
ok('Monthly settlement: debt & extra-payment adjustments, transfers, carry forward to January, WhatsApp month statement (notes/descriptions toggles), close month locks it');

/* ---------- Backup, persistence, restore ---------- */
await page.goto(`${BASE}#backup`);
await sleep(500);
await shot('23-backup');
const [bk] = await Promise.all([
  page.waitForEvent('download'),
  (async () => { await page.click('[data-save]'); await page.waitForSelector('.sheet.show [data-download]'); await shot('24-backup-ready'); await sheet().locator('[data-download]').click(); })(),
]);
const backupName = bk.suggestedFilename();
assert.match(backupName, /^Batal-Properties-Backup_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.json$/);
await bk.saveAs(`downloads/${backupName}`);
await sheet().locator('[data-sheet-close]').click();
await sleep(300);
s = await state();
assert.ok(s.settings.backup.lastConfirmedAt);
assert.equal(s.settings.backup.paymentsSinceBackup, 0);
// encrypted backup
await page.click('[data-save-enc]');
await sleep(300);
await page.locator('.dialog-msg input').fill('Str0ng-pass!');
await page.click('[data-ok]');
await sleep(400);
await page.locator('.dialog-msg input').fill('Str0ng-pass!');
await page.click('[data-ok]');
const [enc] = await Promise.all([page.waitForEvent('download'), (async () => { await page.waitForSelector('.sheet.show [data-download]', { timeout: 20000 }); await sheet().locator('[data-download]').click(); })()]);
await enc.saveAs('downloads/encrypted.json');
const encJson = JSON.parse(readFileSync('downloads/encrypted.json', 'utf8'));
assert.equal(encJson.format, 'batal-properties-encrypted-backup');
assert.ok(!JSON.stringify(encJson).includes('Maadi'));
await sheet().locator('[data-sheet-close]').click();
await sleep(300);
ok(`Backups: ${backupName} + encrypted file (no plaintext); last backup date confirmed`);

const before = await state();
await page.reload();
await sleep(900);
const after = await state();
assert.equal(after.payments.length, before.payments.length);
assert.equal(after.properties.length, 3);
ok('Data persists across reload (IndexedDB)');

// erase then restore the encrypted backup through the Files picker
await page.goto(`${BASE}#settings`);
await sleep(400);
await page.click('[data-action="erase-all"]');
await sleep(300);
await page.locator('.dialog-msg input').fill('ERASE');
await page.click('[data-ok]');
await sleep(800);
s = await state();
assert.equal(s.properties.length, 0);
assert.equal(s.settings.setupComplete, false);
await shot('25-after-erase');
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-restore]')]);
await chooser.setFiles('downloads/encrypted.json');
await sleep(400);
await page.locator('.dialog-msg input').fill('wrong-password');
await page.click('[data-ok]');
await sleep(2500);
assert.match(await page.locator('.dialog-msg h3').textContent(), /Could not open backup/);
await page.click('[data-ok]');
await sleep(400);
const [chooser2] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-restore]')]);
await chooser2.setFiles('downloads/encrypted.json');
await sleep(400);
await page.locator('.dialog-msg input').fill('Str0ng-pass!');
await page.click('[data-ok]');
await page.waitForSelector('.sheet.show [data-restore]', { timeout: 20000 });
await shot('26-restore-verified');
assert.match(await sheet().textContent(), /Integrity check passed/);
await sheet().locator('[data-restore]').click();
await sleep(300);
await page.click('[data-ok]');
await sleep(1200);
s = await state();
assert.equal(s.properties.length, 3);
assert.equal(s.payments.length, before.payments.length);
assert.equal(s.transfers.filter((t) => t.status !== 'reversed').length, 5);
assert.equal(s.adjustments.filter((a) => a.status !== 'deleted').length, 4, 'debt + credit + carry pair restored');
assert.equal(s.months.find((m) => m.month === '2026-12')?.status, 'closed', 'closed month restored');
assert.equal(s.settings.members[2].name, 'Mona Mahmoud');
assert.ok(s.log.some((l) => l.action === 'backup.restore'));
ok('Erase all → restore encrypted backup from file (wrong password rejected, integrity verified)');

// tampered backup is rejected
const tampered = JSON.parse(readFileSync(`downloads/${backupName}`, 'utf8'));
tampered.data.payments[0].amount += 100;
writeFileSync('downloads/tampered.json', JSON.stringify(tampered));
await page.goto(`${BASE}#backup`);
await sleep(400);
const [chooser3] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-restore]')]);
await chooser3.setFiles('downloads/tampered.json');
await page.waitForSelector('.sheet.show', { timeout: 10000 });
await sleep(500);
const tText = await sheet().textContent();
assert.match(tText, /cannot be restored/);
assert.match(tText, /Integrity check failed/);
assert.equal(await sheet().locator('[data-restore]').count(), 0);
await shot('27-tampered-rejected');
await sheet().locator('[data-close]').click();
ok('Tampered backup rejected by checksum before restore');

/* ---------- PIN lock ---------- */
await page.goto(`${BASE}#security`);
await sleep(400);
await page.click('.toggle:has([data-pin])');
await sleep(500);
for (const d of '258014') await sheet().locator(`[data-k="${d}"]`).click();
await sleep(400);
for (const d of '258014') await sheet().locator(`[data-k="${d}"]`).click();
await sleep(1200);
s = await state();
assert.equal(s.settings.security.pinEnabled, true);
assert.ok(!JSON.stringify(s.settings.security).includes('258014'));
await page.reload();
await sleep(900);
assert.ok(await page.locator('#lock-root.show').isVisible());
await shot('28-lock-screen');
for (const d of '111111') await page.locator(`#lock-root [data-k="${d}"]`).click();
await sleep(900);
assert.match(await page.locator('#lock-root [data-msg]').textContent(), /Wrong PIN/);
for (const d of '258014') await page.locator(`#lock-root [data-k="${d}"]`).click();
await sleep(1200);
assert.ok(!(await page.locator('#lock-root.show').isVisible()));
ok('PIN lock: hashed PIN, wrong PIN rejected, correct PIN unlocks after reload');

/* ---------- Dark mode screenshots ---------- */
await page.emulateMedia({ colorScheme: 'dark' });
await page.evaluate(() => localStorage.setItem('bp-theme', 'system'));
await page.goto(`${BASE}#home`);
await sleep(300);
// unlock again if needed
if (await page.locator('#lock-root.show').isVisible()) {
  for (const d of '258014') await page.locator(`#lock-root [data-k="${d}"]`).click();
  await sleep(1200);
}
await shot('29-home-dark');
await page.goto(`${BASE}#properties`);
await sleep(400);
await shot('30-properties-dark');
await page.goto(`${BASE}#shares`);
await sleep(400);
await shot('31-shares-dark');
await page.click('.hero [data-action="open-receive"], [data-action="open-receive"] >> nth=0').catch(() => {});
await page.goto(`${BASE}#home`);
await sleep(300);
await page.click('.hero [data-action="open-receive"]');
await sleep(400);
await sheet().locator(`[data-pick="${office.id}"]`).click();
await sleep(300);
await shot('32-receive-dark');
await sheet().locator('[data-sheet-close]').click();
ok('Dark mode renders');

/* ---------- Reopen a closed month ---------- */
await page.emulateMedia({ colorScheme: 'light' });
await page.goto(`${BASE}#settlement/2026-12`);
await sleep(500);
await page.click('[data-reopen]');
await sleep(300);
await page.locator('.dialog-msg input').fill('Late correction');
await page.click('[data-ok]');
await sleep(600);
s = await state();
assert.equal(s.months.find((m) => m.month === '2026-12').status, 'open');
assert.ok(s.log.some((l) => l.action === 'month.reopen'));
ok('Closed month reopened for corrections (logged)');

/* ---------- Quarterly tenant ---------- */
await page.goto(`${BASE}#properties`);
await sleep(400);
await addProperty({ name: 'Zamalek Villa', tenant: 'Quarterly Tenant', rent: '30,000', dueDay: 1, contractStart: '2025-12-01', track: '2026-12', freq: 3, periodStart: '2026-12', shot: '33-quarterly-form' });
s = await state();
const villa = s.properties.find((p) => p.name === 'Zamalek Villa');
assert.equal(villa.frequency, 3);
assert.equal(villa.periodStart, '2026-12');
assert.equal(villa.rentHistory[0].amount, 3000000);
await shot('34-quarterly-detail');
await page.goto(`${BASE}#home`);
await sleep(400);
await page.click('.hero [data-action="open-receive"]');
await sleep(400);
await sheet().locator(`[data-pick="${villa.id}"]`).click();
await sleep(300);
assert.equal(await sheet().locator('[data-amount]').inputValue(), '30,000', 'quarter amount pre-filled');
assert.equal(await sheet().locator('.chip.on').count(), 3, 'whole quarter selected');
await shot('35-quarterly-receive');
await sheet().locator('[data-confirm]').click();
await sleep(600);
await sheet().locator('[data-done]').click();
await sleep(400);
s = await state();
const vPay = s.payments.find((p) => p.propertyId === villa.id);
assert.deepEqual(vPay.allocations.map((a) => a.key), ['2026-12', '2027-01', '2027-02']);
await page.goto(`${BASE}#properties`);
await sleep(400);
const card = await page.locator('.prop-card', { hasText: 'Zamalek Villa' }).textContent();
assert.match(card, /Quarterly rent/);
assert.match(card, /Paid/);
await shot('36-quarterly-card');
ok('Quarterly tenant: rent per quarter, whole quarter pre-selected in Receive, card shows Paid');

console.log(errors.length ? `\nERRORS:\n${errors.join('\n')}` : '\nNo console/page errors.');
await browser.close();
