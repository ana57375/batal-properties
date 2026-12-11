// Add / edit property sheet.
import * as store from '../data/store.js';
import {
  openSheet, esc, toast, actionSheet,
} from '../ui/dom.js';
import {
  parseMoney, toInputString, parsePercent, parseParts, formatParts, formatMoney, splitByWeights,
} from '../core/money.js';
import {
  todayISO, monthOf, addMonths, formatMonthName,
} from '../core/dates.js';
import {
  PROPERTY_TYPES, FREQUENCIES, defaultNextIncreaseDate, sortedHistory, increasedAmount, frequencyOf, rentLabel, periodDueMonth,
} from '../core/rent.js';
import { memberLabel } from '../core/shares.js';
import { isActivePayment } from '../core/ledger.js';

function bpToInput(bp) {
  if (bp === null || bp === undefined) return '';
  const v = bp / 100;
  return Number.isInteger(v) ? String(v) : String(v);
}

export function openPropertyForm(existing = null) {
  const today = todayISO();
  const settings = store.getSettings();
  const members = settings.members;
  const hasPayments = existing ? store.getState().payments.some((p) => p.propertyId === existing.id && isActivePayment(p)) : false;
  const rentLocked = existing && (hasPayments || (existing.rentHistory || []).length > 1);
  const p = existing ? structuredClone(existing) : {
    name: '',
    type: 'apartment',
    address: '',
    tenantName: '',
    tenantPhone: '',
    dueDay: 1,
    frequency: 1,
    periodStart: null,
    dueTiming: 'start',
    trackingStart: monthOf(today),
    openingBalance: 0,
    contractStart: '',
    contractEnd: '',
    rentHistory: [],
    increase: { type: 'percent', value: 1000, nextDate: '', mode: 'manual' },
    ownership: { familyBp: 10000, scheme: 'default', weights: Object.fromEntries(members.map((m) => [m.id, m.weight])) },
    notes: '',
  };
  if (!p.ownership.weights || Object.keys(p.ownership.weights).length === 0) p.ownership.weights = Object.fromEntries(members.map((m) => [m.id, m.weight]));
  const initialRent = sortedHistory(p)[0]?.amount ?? null;
  const f = {
    rent: initialRent,
    nextTouched: !!existing,
  };

  const body = () => `
    <p class="form-caption">Property</p>
    <div class="form-group">
      <div class="field"><label for="pf-name">Name</label><input id="pf-name" name="name" placeholder="e.g. Maadi Flat 3" value="${esc(p.name)}" autocomplete="off" /></div>
      <div class="field" style="padding-top:8px;padding-bottom:8px"><div class="seg full lg" data-seg="type">
        ${PROPERTY_TYPES.map((t) => `<button type="button" class="${p.type === t.id ? 'on' : ''}" data-val="${t.id}">${t.label}</button>`).join('')}
      </div></div>
      <div class="field"><label for="pf-address">Address</label><input id="pf-address" name="address" placeholder="Optional" value="${esc(p.address || '')}" /></div>
    </div>

    <p class="form-caption">Tenant</p>
    <div class="form-group">
      <div class="field"><label for="pf-tenant">Name</label><input id="pf-tenant" name="tenantName" placeholder="Optional" value="${esc(p.tenantName || '')}" /></div>
      <div class="field"><label for="pf-phone">Phone</label><input id="pf-phone" name="tenantPhone" type="tel" inputmode="tel" placeholder="Optional" value="${esc(p.tenantPhone || '')}" /></div>
    </div>

    <p class="form-caption">Rent</p>
    <div class="form-group">
      <div class="field" style="padding-top:8px;padding-bottom:8px">${rentLocked
    ? `<span class="f-label">Paid</span><span class="row-value strong" style="max-width:none">${esc(FREQUENCIES.find((x) => x.months === frequencyOf(p)).label)}</span>`
    : `<div class="seg full lg" data-seg="freq">${FREQUENCIES.map((x) => `<button type="button" class="${frequencyOf(p) === x.months ? 'on' : ''}" data-val="${x.months}">${x.months === 6 ? '6 months' : x.label}</button>`).join('')}</div>`}
      </div>
      <div class="field"><label for="pf-rent" data-rent-label>${esc(rentLabel(p))}</label>
        ${rentLocked
    ? `<span class="row-value strong" style="max-width:none">${esc(formatMoney(sortedHistory(p).slice(-1)[0].amount))}</span>`
    : `<input id="pf-rent" name="rent" inputmode="decimal" placeholder="0" value="${esc(toInputString(f.rent))}" /><span class="suffix">EGP</span>`}
      </div>
      <div class="field"><label for="pf-due">Due day</label>
        <select id="pf-due" name="dueDay">${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}" ${p.dueDay === i + 1 ? 'selected' : ''}>${i + 1}${i + 1 > 28 ? ' (or last day)' : ''}</option>`).join('')}</select>
      </div>
      <div data-period-fields class="${frequencyOf(p) === 1 ? 'hidden' : ''}">
        <div class="field"><label for="pf-ps">First payment month</label><input id="pf-ps" name="periodStart" type="month" value="${esc(p.periodStart || p.trackingStart)}" ${rentLocked ? 'disabled' : ''} /></div>
        <div class="field" style="padding-top:8px;padding-bottom:8px"><div class="seg full lg" data-seg="timing">
          <button type="button" class="${p.dueTiming !== 'end' ? 'on' : ''}" data-val="start" ${rentLocked ? 'disabled' : ''}>Paid in advance</button>
          <button type="button" class="${p.dueTiming === 'end' ? 'on' : ''}" data-val="end" ${rentLocked ? 'disabled' : ''}>Paid at period end</button>
        </div></div>
      </div>
      <div class="field"><label for="pf-track">Track from</label><input id="pf-track" name="trackingStart" type="month" value="${esc(p.trackingStart)}" /></div>
      <div class="field"><label for="pf-open">Previous balance</label><input id="pf-open" name="openingBalance" inputmode="decimal" placeholder="0" value="${p.openingBalance ? esc(toInputString(p.openingBalance)) : ''}" /><span class="suffix">EGP</span></div>
    </div>
    <p class="form-foot" data-freq-preview></p>
    <p class="form-foot">${rentLocked ? 'To change the rent, use “Change rent” on the property page so past months keep their original amount. The payment frequency can only be changed before any payment is recorded. ' : ''}“Track from” is the first month this app expects rent. Unpaid rent from before that month goes in “Previous balance”.</p>

    <p class="form-caption">Contract</p>
    <div class="form-group">
      <div class="field"><label for="pf-cs">Start date</label><input id="pf-cs" name="contractStart" type="date" value="${esc(p.contractStart || '')}" /></div>
      <div class="field"><label for="pf-ce">End date</label><input id="pf-ce" name="contractEnd" type="date" value="${esc(p.contractEnd || '')}" /></div>
    </div>
    <p class="form-foot">Leave the end date empty for open-ended contracts.</p>

    <p class="form-caption">Annual increase</p>
    <div class="form-group">
      <div class="field" style="padding-top:8px;padding-bottom:8px"><div class="seg full lg" data-seg="incType">
        <button type="button" class="${p.increase.type === 'none' ? 'on' : ''}" data-val="none">None</button>
        <button type="button" class="${p.increase.type === 'percent' ? 'on' : ''}" data-val="percent">Percentage</button>
        <button type="button" class="${p.increase.type === 'fixed' ? 'on' : ''}" data-val="fixed">Fixed amount</button>
      </div></div>
      <div data-inc-fields class="${p.increase.type === 'none' ? 'hidden' : ''}">
        <div class="field"><label for="pf-incv">Increase</label><input id="pf-incv" name="incValue" inputmode="decimal" value="${esc(p.increase.type === 'percent' ? bpToInput(p.increase.value) : toInputString(p.increase.value))}" /><span class="suffix" data-inc-suffix>${p.increase.type === 'percent' ? '%' : 'EGP'}</span></div>
        <div class="field"><label for="pf-incd">Next increase</label><input id="pf-incd" name="incDate" type="date" value="${esc(p.increase.nextDate || '')}" /></div>
        <div class="field" style="padding-top:8px;padding-bottom:8px"><div class="seg full lg" data-seg="incMode">
          <button type="button" class="${p.increase.mode !== 'auto' ? 'on' : ''}" data-val="manual">Confirm manually</button>
          <button type="button" class="${p.increase.mode === 'auto' ? 'on' : ''}" data-val="auto">Apply automatically</button>
        </div></div>
      </div>
    </div>
    <p class="form-foot" data-inc-preview></p>

    <p class="form-caption">Ownership & distribution</p>
    <div class="form-group">
      <div class="field"><label for="pf-own">Family ownership</label><input id="pf-own" name="familyPct" inputmode="decimal" value="${esc(bpToInput(p.ownership.familyBp))}" /><span class="suffix">%</span></div>
      <div class="field" style="padding-top:8px;padding-bottom:8px"><div class="seg full lg" data-seg="scheme">
        <button type="button" class="${p.ownership.scheme !== 'custom' ? 'on' : ''}" data-val="default">Confirmed family shares</button>
        <button type="button" class="${p.ownership.scheme === 'custom' ? 'on' : ''}" data-val="custom">Custom</button>
      </div></div>
      <div data-custom class="${p.ownership.scheme === 'custom' ? '' : 'hidden'}">
        ${members.map((m) => `<div class="field"><label for="pf-w-${m.id}">${esc(memberLabel(m))}</label><input id="pf-w-${m.id}" data-weight="${m.id}" inputmode="decimal" value="${esc(formatParts(p.ownership.weights?.[m.id] ?? m.weight))}" /><span class="suffix">parts</span></div>`).join('')}
      </div>
    </div>
    <p class="form-foot" data-own-preview></p>

    <p class="form-caption">Notes</p>
    <div class="form-group"><div class="field-block"><textarea name="notes" rows="3" placeholder="Optional">${esc(p.notes || '')}</textarea></div></div>
    <div class="spacer"></div>`;

  const sheet = openSheet({
    title: existing ? 'Edit Property' : 'New Property',
    full: true,
    rightLabel: 'Save',
    body: body(),
    foot: `<button class="btn" data-save>${existing ? 'Save changes' : 'Add property'}</button>`,
    onRight: () => save(),
    onMount(api) {
      api.q('[data-save]').addEventListener('click', () => save());
      api.el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-seg] [data-val]');
        if (!b) return;
        const seg = b.closest('[data-seg]');
        seg.querySelectorAll('[data-val]').forEach((x) => x.classList.toggle('on', x === b));
        const v = b.dataset.val;
        const which = seg.dataset.seg;
        if (which === 'type') p.type = v;
        if (which === 'freq') {
          p.frequency = Number(v);
          api.q('[data-period-fields]').classList.toggle('hidden', p.frequency === 1);
          api.q('[data-rent-label]').textContent = rentLabel(p);
          if (!api.q('[name="periodStart"]').value) api.q('[name="periodStart"]').value = api.q('[name="trackingStart"]').value;
        }
        if (which === 'timing') p.dueTiming = v;
        if (which === 'incType') {
          const prevType = p.increase.type;
          p.increase.type = v;
          api.q('[data-inc-fields]').classList.toggle('hidden', v === 'none');
          api.q('[data-inc-suffix]').textContent = v === 'percent' ? '%' : 'EGP';
          if (prevType !== v) api.q('[name="incValue"]').value = v === 'percent' ? '10' : '';
        }
        if (which === 'incMode') p.increase.mode = v;
        if (which === 'scheme') {
          p.ownership.scheme = v;
          api.q('[data-custom]').classList.toggle('hidden', v !== 'custom');
        }
        preview();
      });
      api.el.addEventListener('input', (e) => {
        if (e.target.name === 'contractStart' && !f.nextTouched) {
          const d = defaultNextIncreaseDate(e.target.value, today);
          if (d) api.q('[name="incDate"]').value = d;
          if (!existing && e.target.value && monthOf(e.target.value) > monthOf(today)) api.q('[name="trackingStart"]').value = monthOf(e.target.value);
        }
        if (e.target.name === 'incDate') f.nextTouched = true;
        preview();
      });
      preview();
      if (!existing) setTimeout(() => api.q('[name="name"]').focus(), 450);
    },
  });

  function read() {
    const q = (n) => sheet.q(`[name="${n}"]`);
    const out = structuredClone(p);
    out.name = q('name').value;
    out.address = q('address').value.trim();
    out.tenantName = q('tenantName').value.trim();
    out.tenantPhone = q('tenantPhone').value.trim();
    out.dueDay = Number(q('dueDay').value);
    out.trackingStart = q('trackingStart').value;
    out.frequency = frequencyOf(p);
    out.periodStart = out.frequency > 1 ? (q('periodStart').value || out.trackingStart) : null;
    out.dueTiming = out.frequency > 1 && p.dueTiming === 'end' ? 'end' : 'start';
    const ob = q('openingBalance').value.trim();
    out.openingBalance = ob ? parseMoney(ob) : 0;
    out.contractStart = q('contractStart').value;
    out.contractEnd = q('contractEnd').value || null;
    out.notes = q('notes').value.trim();
    const incRaw = q('incValue').value;
    out.increase = {
      type: p.increase.type,
      value: p.increase.type === 'percent' ? parsePercent(incRaw) : p.increase.type === 'fixed' ? parseMoney(incRaw) : 0,
      nextDate: p.increase.type === 'none' ? null : (q('incDate').value || null),
      mode: p.increase.mode || 'manual',
    };
    const own = parsePercent(q('familyPct').value);
    out.ownership = {
      familyBp: own,
      scheme: p.ownership.scheme,
      weights: Object.fromEntries(members.map((m) => [m.id, parseParts(sheet.q(`[data-weight="${m.id}"]`).value) ?? 0])),
    };
    if (!rentLocked) {
      const rent = parseMoney(q('rent').value);
      const effective = out.trackingStart && /^\d{4}-\d{2}$/.test(out.trackingStart) ? out.trackingStart : monthOf(today);
      const first = sortedHistory(p)[0];
      out.rentHistory = [{
        id: first?.id || store.uid(),
        amount: rent,
        effectiveFrom: effective,
        kind: 'initial',
        createdAt: first?.createdAt || new Date().toISOString(),
      }];
    }
    return out;
  }

  function preview() {
    const d = read();
    const fEl = sheet.q('[data-freq-preview]');
    const amount = rentLocked ? sortedHistory(d).slice(-1)[0].amount : d.rentHistory[0]?.amount;
    const freq = frequencyOf(d);
    if (freq === 1) {
      fEl.textContent = `Rent is due on day ${d.dueDay} of every month.`;
    } else {
      const anchor = /^\d{4}-\d{2}$/.test(d.periodStart || '') ? d.periodStart : d.trackingStart;
      const dueMonths = [];
      if (/^\d{4}-\d{2}$/.test(anchor || '')) {
        for (let i = 0; i < 12; i += freq) dueMonths.push(formatMonthName(periodDueMonth(d, addMonths(anchor, i))));
      }
      const monthly = Number.isInteger(amount) && amount > 0 ? splitByWeights(amount, Array(freq).fill(1)) : null;
      fEl.textContent = `One payment every ${freq === 12 ? 'year' : `${freq} months`}${dueMonths.length ? `, due on day ${d.dueDay} of ${dueMonths.join(', ')}` : ''}${d.dueTiming === 'end' ? ' (at the end of each period)' : ' (in advance)'}.${monthly ? ` ${formatMoney(amount)} per payment ≈ ${formatMoney(monthly[0])} a month.` : ''}`;
    }
    const incEl = sheet.q('[data-inc-preview]');
    const rent = amount;
    if (d.increase.type !== 'none' && Number.isInteger(rent) && rent > 0 && d.increase.value > 0) {
      const next = increasedAmount(rent, d.increase);
      incEl.textContent = `${formatMoney(rent)} → ${formatMoney(next)} (+${formatMoney(next - rent)}) on the next increase date. ${d.increase.mode === 'auto' ? 'Applied automatically on that date — choose this only if the increase is explicitly agreed in the contract.' : 'You will be asked to confirm it.'} Reminders 30 and 7 days before and on the day.`;
    } else incEl.textContent = d.increase.type === 'none' ? 'No contractual annual increase.' : '';
    const ownEl = sheet.q('[data-own-preview]');
    const fam = d.ownership.familyBp;
    if (!Number.isInteger(fam)) {
      ownEl.textContent = 'Enter the family ownership percentage (100 if the family owns the whole property).';
      return;
    }
    const scheme = d.ownership.scheme === 'custom' ? 'custom shares for this property' : 'the confirmed family shares';
    ownEl.textContent = fam === 10000
      ? `All rent received is split among the family using ${scheme}.`
      : `${fam / 100}% of rent received is split among the family using ${scheme}; ${(10000 - fam) / 100}% belongs to other co-owners.`;
  }

  async function save() {
    const data = read();
    const fieldMap = { name: 'name', rent: 'rent', dueDay: 'dueDay', contractStart: 'contractStart', contractEnd: 'contractEnd', trackingStart: 'trackingStart', openingBalance: 'openingBalance', increaseValue: 'incValue', increaseDate: 'incDate', familyBp: 'familyPct', periodStart: 'periodStart' };
    sheet.qa('.field.invalid').forEach((x) => x.classList.remove('invalid'));
    if (data.openingBalance === null) {
      toast('Previous balance is not a valid amount.', { type: 'error' });
      return;
    }
    const errors = store.validateProperty(data);
    if (Object.keys(errors).length) {
      for (const k of Object.keys(errors)) {
        const n = fieldMap[k];
        if (n) sheet.q(`[name="${n}"]`)?.closest('.field')?.classList.add('invalid');
      }
      toast(Object.values(errors)[0], { type: 'error' });
      return;
    }
    try {
      const ownershipChanged = existing && JSON.stringify(existing.ownership) !== JSON.stringify(data.ownership);
      const saved = await store.saveProperty(data);
      if (ownershipChanged && hasPayments) {
        const choice = await actionSheet({
          title: 'Ownership changed',
          message: 'Should past payments of this property be re-split with the new settings? Past statements will change.',
          actions: [{ label: 'Keep past shares (future only)', value: 'keep' }, { label: 'Recalculate past payments', value: 'recalc', destructive: true }],
        });
        if (choice === 'recalc') {
          const n = await store.recalculateShares(saved.id);
          toast(`Recalculated ${n} payment${n === 1 ? '' : 's'}`);
        }
      }
      sheet.close();
      toast(existing ? 'Property updated' : `${saved.name} added`);
      if (!existing) location.hash = `property/${saved.id}`;
    } catch (e) {
      toast(e.message, { type: 'error' });
    }
  }

  return sheet;
}

