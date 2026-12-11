// Properties: name, tenant, rent and how often it is paid.
// Contract dates and the yearly increase sit in a folded section of the form.
import * as store from '../data/store.js';
import {
  SCHEDULES, rentFor, scheduleOf, isActive, propertyReminders, increasedRent, hasIncrease,
} from '../core/calc.js';
import {
  formatMonth, formatDate, monthOf, todayISO, addMonths,
} from '../core/dates.js';
import { parseMoney, formatPercentBp } from '../core/money.js';
import { propertyCalendar } from '../core/ics.js';
import {
  esc, amount, openSheet, toast, confirmDialog, liveAmount, amountInput, busy,
} from '../ui/ui.js';
import { icon } from '../ui/icons.js';
import { shareFile } from '../ui/share.js';

/** One short line for a reminder: "Rent increase due 1 Jan 2027". */
export function reminderText(r) {
  const when = formatDate(r.date);
  if (r.kind === 'increase') return r.days < 0 ? `Rent increase was due ${when}` : `Rent increase due ${when}`;
  return r.days < 0 ? `Contract ended ${when}` : `Contract ends ${when}`;
}

export function render() {
  const state = store.getState();
  const now = monthOf(todayISO());
  const reminders = propertyReminders(state.properties, todayISO());
  const active = state.properties.filter((p) => !p.endMonth || p.endMonth >= now);
  const stopped = state.properties.filter((p) => p.endMonth && p.endMonth < now);
  const row = (p) => {
    const rent = rentFor(p, now < p.startMonth ? p.startMonth : now);
    const due = reminders.find((r) => r.property.id === p.id);
    let sub = p.tenant || '';
    if (p.endMonth && p.endMonth < now) sub = `Stopped after ${formatMonth(p.endMonth, 'long')}`;
    else if (p.startMonth > now) sub = [p.tenant, `Starts ${formatMonth(p.startMonth, 'long')}`].filter(Boolean).join(', ');
    return `<button class="row" data-act="edit" data-id="${esc(p.id)}">
      <div class="row-main"><div class="row-title">${esc(p.name)}</div>${sub ? `<div class="row-sub">${esc(sub)}</div>` : ''}${due ? `<div class="row-sub due">${esc(reminderText(due))}</div>` : ''}</div>
      <div class="row-end"><div class="row-amount">${esc(amount(rent))}</div><div class="row-sub" style="margin:0">${esc(scheduleOf(p).per)}</div></div>
    </button>`;
  };
  return `
    <header class="page-head"><h1>Properties</h1>${state.properties.length ? `<button class="btn small soft" data-act="add">${icon('plus')}Add</button>` : ''}</header>
    ${state.properties.length ? '' : `
      <div class="empty">
        <h3>No properties yet</h3>
        <p>Add each property with its tenant and rent.</p>
        <button class="btn primary" data-act="add">${icon('plus')}Add property</button>
      </div>`}
    ${active.length ? `<div class="list">${active.map(row).join('')}</div>` : ''}
    ${stopped.length ? `<div class="section-head"><h2>Stopped</h2></div><div class="list">${stopped.map(row).join('')}</div>` : ''}`;
}

export const actions = {
  add: () => openPropertyForm(null),
  edit: (el) => openPropertyForm(el.dataset.id),
};

function contractSummary(p) {
  if (!p) return 'Optional';
  if (p.contractEnd) return `Ends ${formatDate(p.contractEnd)}`;
  if (hasIncrease(p)) return `Increase ${formatDate(p.increase.nextDate)}`;
  if (p.contractStart) return `Started ${formatDate(p.contractStart)}`;
  return 'Optional';
}

/**
 * Add or edit a property.
 * opts.month: the month being viewed (first rent month for new properties); opts.openContract: unfold contract details.
 */
export function openPropertyForm(id, opts = {}) {
  const state = store.getState();
  const p = id ? state.properties.find((x) => x.id === id) : null;
  const now = monthOf(todayISO());
  const start = p ? p.startMonth : (opts.month || now);
  const currentRent = p ? rentFor(p, now < p.startMonth ? p.startMonth : now) : null;
  const stopped = p?.endMonth && p.endMonth < now;
  const paymentCount = p ? state.payments.filter((x) => x.propertyId === p.id).length : 0;
  const inc = p?.increase || null;
  const incDue = p ? propertyReminders([p], todayISO()).find((r) => r.kind === 'increase') : null;
  let incValue = '';
  if (inc?.type === 'percent') incValue = formatPercentBp(inc.value).replace('%', '');
  else if (inc?.type === 'fixed') incValue = amountInput(inc.value);

  openSheet({
    title: p ? p.name : 'New property',
    body: `
      ${incDue ? `<div class="notice" style="margin:0 0 18px;display:flex;align-items:center;justify-content:space-between;gap:12px"><span>${esc(reminderText(incDue))}</span><button class="btn small primary" data-review-increase>Review</button></div>` : ''}
      <label class="field"><span>Name</span>
        <input class="input" data-name value="${esc(p?.name || '')}" placeholder="For example, Ahmed Shop" autocomplete="off" />
      </label>
      <label class="field"><span>Tenant (optional)</span>
        <input class="input" data-tenant value="${esc(p?.tenant || '')}" placeholder="Tenant's name" autocomplete="off" />
      </label>
      <label class="field"><span>Rent</span>
        <div class="money-field"><span class="cur">EGP</span><input class="input" data-rent inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(amountInput(currentRent))}" /></div>
      </label>
      <label class="field" data-from-field hidden><span>New rent starts</span>
        <input class="input" type="month" data-from value="${now}" />
        <span class="hint">Earlier months keep the old rent.</span>
      </label>
      <label class="field"><span>Paid</span>
        <select class="input" data-every>${SCHEDULES.map((s) => `<option value="${s.months}" ${(p?.every || 1) === s.months ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}</select>
      </label>
      <label class="field"><span data-start-label>First rent month</span>
        <input class="input" type="month" data-start value="${esc(start)}" />
        <span class="hint" data-start-hint></span>
      </label>

      <button type="button" class="disclosure" data-toggle-contract aria-expanded="${opts.openContract ? 'true' : 'false'}">
        <span class="disclosure-title">Contract details</span>
        <span class="disclosure-sum">${esc(contractSummary(p))}</span>${icon('down')}
      </button>
      <div class="disclosure-body" data-contract ${opts.openContract ? '' : 'hidden'}>
        <div class="two-col">
          <label class="field"><span>Contract start</span><input class="input" type="date" data-cstart value="${esc(p?.contractStart || '')}" /></label>
          <label class="field"><span>Contract end</span><input class="input" type="date" data-cend value="${esc(p?.contractEnd || '')}" /></label>
        </div>
        <label class="field"><span>Yearly rent increase</span>
          <select class="input" data-inc-type>
            <option value="" ${inc ? '' : 'selected'}>No increase</option>
            <option value="percent" ${inc?.type === 'percent' ? 'selected' : ''}>Percentage</option>
            <option value="fixed" ${inc?.type === 'fixed' ? 'selected' : ''}>Fixed amount</option>
          </select>
        </label>
        <div data-inc-fields ${inc ? '' : 'hidden'}>
          <div class="two-col">
            <label class="field"><span>Increase per year</span>
              <div class="money-field"><span class="cur" data-inc-unit>%</span><input class="input" data-inc-value inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(incValue)}" /></div>
            </label>
            <label class="field"><span>Next increase</span><input class="input" type="date" data-inc-next value="${esc(inc?.nextDate || '')}" /></label>
          </div>
          <p class="foot-note" style="margin:-6px 4px 14px">You'll see a reminder 30 days before, then confirm the new rent. Earlier months keep their rent.</p>
        </div>
        ${p ? `<button type="button" class="btn quiet small" data-ics style="margin:-4px 0 8px">${icon('month')}Add reminders to Calendar</button>` : ''}
      </div>

      <div class="stack" style="margin-top:22px">
        <button class="btn primary block" data-save>${p ? 'Save changes' : 'Add property'}</button>
        ${p ? `<button class="btn quiet block" data-stop>${stopped ? 'Track again' : 'Stop tracking'}</button>
        <button class="btn danger block" data-delete>Delete property</button>` : ''}
      </div>`,
    onMount(api) {
      const rentInput = api.q('[data-rent]');
      const every = api.q('[data-every]');
      const incType = api.q('[data-inc-type]');
      const incValueInput = api.q('[data-inc-value]');
      liveAmount(rentInput);
      liveAmount(incValueInput);
      const sync = () => {
        const n = Number(every.value);
        const sched = SCHEDULES.find((s) => s.months === n);
        api.q('[data-start-label]').textContent = n === 1 ? 'First rent month' : 'First payment month';
        api.q('[data-start-hint]').textContent = n === 1 ? 'The property shows from this month.' : `Rent is due this month, then ${sched.per}.`;
        if (p) {
          const v = parseMoney(rentInput.value);
          api.q('[data-from-field]').hidden = !(Number.isInteger(v) && v !== currentRent);
        }
        const t = incType.value;
        api.q('[data-inc-fields]').hidden = !t;
        api.q('[data-inc-unit]').textContent = t === 'fixed' ? 'EGP' : '%';
        incValueInput.closest('.money-field').classList.toggle('suffix', t !== 'fixed');
      };
      sync();
      every.addEventListener('change', sync);
      rentInput.addEventListener('input', sync);
      incType.addEventListener('change', () => {
        sync();
        if (incType.value && !api.q('[data-inc-next]').value && api.q('[data-cstart]').value) {
          const cs = api.q('[data-cstart]').value;
          let next = `${Number(cs.slice(0, 4)) + 1}${cs.slice(4)}`;
          while (next < todayISO()) next = `${Number(next.slice(0, 4)) + 1}${next.slice(4)}`;
          api.q('[data-inc-next]').value = next;
        }
      });
      api.q('[data-toggle-contract]').addEventListener('click', (e) => {
        const body = api.q('[data-contract]');
        body.hidden = !body.hidden;
        e.currentTarget.setAttribute('aria-expanded', String(!body.hidden));
      });
      if (!p) setTimeout(() => api.q('[data-name]').focus(), 80);

      const formValues = () => ({
        id: p?.id,
        name: api.q('[data-name]').value,
        tenant: api.q('[data-tenant]').value,
        rent: rentInput.value,
        every: Number(every.value),
        startMonth: api.q('[data-start]').value,
        rentFrom: api.q('[data-from]').value,
        contractStart: api.q('[data-cstart]').value,
        contractEnd: api.q('[data-cend]').value,
        increaseType: incType.value,
        increaseValue: incValueInput.value,
        nextIncrease: api.q('[data-inc-next]').value,
      });

      api.q('[data-save]').addEventListener('click', async (e) => {
        busy(e.currentTarget, true);
        try {
          await store.saveProperty(formValues());
          api.close();
          toast(p ? 'Property saved' : 'Property added');
        } catch (err) {
          busy(e.currentTarget, false);
          toast(err.message, { error: true });
        }
      });

      api.q('[data-review-increase]')?.addEventListener('click', () => {
        api.close();
        openIncreaseSheet(p.id);
      });

      api.q('[data-ics]')?.addEventListener('click', async () => {
        const v = formValues();
        const draft = {
          ...p,
          name: v.name.trim() || p.name,
          contractEnd: v.contractEnd || null,
          increase: v.increaseType && v.nextIncrease ? { type: v.increaseType, value: 1, nextDate: v.nextIncrease } : null,
        };
        const ics = propertyCalendar(draft);
        if (!ics) {
          toast('Add a contract end date or a next increase date first.', { error: true });
          return;
        }
        const r = await shareFile(new Blob([ics], { type: 'text/calendar' }), `${draft.name} reminders.ics`);
        if (r === 'downloaded') toast('Calendar file saved. Open it to add the reminders.');
      });

      api.q('[data-stop]')?.addEventListener('click', async () => {
        if (stopped) {
          await store.resumeProperty(p.id);
          api.close();
          toast(`${p.name} is tracked again`);
          return;
        }
        const ok = await confirmDialog({
          title: `Stop tracking ${p.name}?`,
          message: 'It will no longer appear in new months. Its past payments stay.',
          confirmText: 'Stop tracking',
        });
        if (!ok) return;
        const hasThisMonth = state.payments.some((x) => x.propertyId === p.id && x.month === now);
        await store.stopProperty(p.id, hasThisMonth || !isActive(p, now) ? now : undefined);
        api.close();
        toast(`Stopped tracking ${p.name}`);
      });

      api.q('[data-delete]')?.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: `Delete ${p.name}?`,
          message: paymentCount ? `This also deletes its ${paymentCount} ${paymentCount === 1 ? 'payment' : 'payments'}. To keep them, choose Stop tracking instead.` : 'This cannot be undone.',
          confirmText: 'Delete',
          destructive: true,
        });
        if (!ok) return;
        await store.deleteProperty(p.id);
        api.close();
        toast('Property deleted');
      });
    },
  });
}

/** Confirm (or skip) a yearly rent increase. */
export function openIncreaseSheet(id) {
  const p = store.getState().properties.find((x) => x.id === id);
  if (!p || !hasIncrease(p)) return;
  const fromMonth = monthOf(p.increase.nextDate);
  const current = rentFor(p, addMonths(fromMonth, -1));
  const suggested = increasedRent(current, p.increase);
  const incLabel = p.increase.type === 'percent' ? formatPercentBp(p.increase.value) : `EGP ${amount(p.increase.value)}`;
  openSheet({
    title: p.name,
    body: `
      <p class="sheet-lead">Rent increase due on <strong>${esc(formatDate(p.increase.nextDate, 'long'))}</strong></p>
      <div class="list" style="margin-bottom:18px">
        <div class="row"><div class="row-main"><div class="row-title">Current rent</div></div><div class="row-end"><div class="row-amount">${esc(amount(current))}</div></div></div>
        <div class="row"><div class="row-main"><div class="row-title">Yearly increase</div></div><div class="row-end"><div class="row-amount">${esc(incLabel)}</div></div></div>
      </div>
      <label class="field"><span>New rent</span>
        <div class="money-field"><span class="cur">EGP</span><input class="input" data-amount inputmode="decimal" autocomplete="off" value="${esc(amountInput(suggested))}" /></div>
      </label>
      <label class="field"><span>Starts from</span>
        <input class="input" type="month" data-from value="${esc(fromMonth)}" />
        <span class="hint">Earlier months keep EGP ${esc(amount(current))}.</span>
      </label>
      <div class="stack">
        <button class="btn primary block" data-confirm>Confirm new rent</button>
        <button class="btn quiet block" data-skip>Keep the current rent this year</button>
      </div>`,
    onMount(api) {
      liveAmount(api.q('[data-amount]'));
      api.q('[data-confirm]').addEventListener('click', async (e) => {
        busy(e.currentTarget, true);
        const from = api.q('[data-from]').value;
        try {
          await store.applyIncrease(p.id, { amount: api.q('[data-amount]').value, fromMonth: from });
          api.close();
          toast(`New rent confirmed from ${formatMonth(from, 'long')}`);
        } catch (err) {
          busy(e.currentTarget, false);
          toast(err.message, { error: true });
        }
      });
      api.q('[data-skip]').addEventListener('click', async () => {
        await store.skipIncrease(p.id);
        api.close();
        toast('Rent kept. You will be reminded next year.');
      });
    },
  });
}
