// Properties: name, tenant, rent and how often it is paid.
import * as store from '../data/store.js';
import {
  SCHEDULES, rentFor, scheduleOf, isActive,
} from '../core/calc.js';
import { formatMonth, monthOf, todayISO } from '../core/dates.js';
import { parseMoney } from '../core/money.js';
import {
  esc, amount, openSheet, toast, confirmDialog, liveAmount, amountInput, busy,
} from '../ui/ui.js';
import { icon } from '../ui/icons.js';

export function render() {
  const state = store.getState();
  const now = monthOf(todayISO());
  const active = state.properties.filter((p) => !p.endMonth || p.endMonth >= now);
  const stopped = state.properties.filter((p) => p.endMonth && p.endMonth < now);
  const row = (p) => {
    const rent = rentFor(p, now < p.startMonth ? p.startMonth : now);
    let sub = p.tenant || '';
    if (p.endMonth && p.endMonth < now) sub = `Stopped after ${formatMonth(p.endMonth, 'long')}`;
    else if (p.startMonth > now) sub = [p.tenant, `Starts ${formatMonth(p.startMonth, 'long')}`].filter(Boolean).join(', ');
    return `<button class="row" data-act="edit" data-id="${esc(p.id)}">
      <div class="row-main"><div class="row-title">${esc(p.name)}</div>${sub ? `<div class="row-sub">${esc(sub)}</div>` : ''}</div>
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

/** Add or edit a property. opts.month: the month being viewed (default first rent month for new properties). */
export function openPropertyForm(id, opts = {}) {
  const state = store.getState();
  const p = id ? state.properties.find((x) => x.id === id) : null;
  const now = monthOf(todayISO());
  const start = p ? p.startMonth : (opts.month || now);
  const currentRent = p ? rentFor(p, now < p.startMonth ? p.startMonth : now) : null;
  const stopped = p?.endMonth && p.endMonth < now;
  const paymentCount = p ? state.payments.filter((x) => x.propertyId === p.id).length : 0;

  openSheet({
    title: p ? p.name : 'New property',
    body: `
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
      <div class="stack" style="margin-top:22px">
        <button class="btn primary block" data-save>${p ? 'Save changes' : 'Add property'}</button>
        ${p ? `<button class="btn quiet block" data-stop>${stopped ? 'Track again' : 'Stop tracking'}</button>
        <button class="btn danger block" data-delete>Delete property</button>` : ''}
      </div>`,
    onMount(api) {
      const rentInput = api.q('[data-rent]');
      const every = api.q('[data-every]');
      liveAmount(rentInput);
      const sync = () => {
        const n = Number(every.value);
        const sched = SCHEDULES.find((s) => s.months === n);
        api.q('[data-start-label]').textContent = n === 1 ? 'First rent month' : 'First payment month';
        api.q('[data-start-hint]').textContent = n === 1 ? 'The property shows from this month.' : `Rent is due this month, then ${sched.per}.`;
        if (p) {
          const v = parseMoney(rentInput.value);
          api.q('[data-from-field]').hidden = !(Number.isInteger(v) && v !== currentRent);
        }
      };
      sync();
      every.addEventListener('change', sync);
      rentInput.addEventListener('input', sync);
      if (!p) setTimeout(() => api.q('[data-name]').focus(), 80);

      api.q('[data-save]').addEventListener('click', async (e) => {
        busy(e.currentTarget, true);
        try {
          await store.saveProperty({
            id: p?.id,
            name: api.q('[data-name]').value,
            tenant: api.q('[data-tenant]').value,
            rent: rentInput.value,
            every: Number(every.value),
            startMonth: api.q('[data-start]').value,
            rentFrom: api.q('[data-from]').value,
          });
          api.close();
          toast(p ? 'Property saved' : 'Property added');
        } catch (err) {
          busy(e.currentTarget, false);
          toast(err.message, { error: true });
        }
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
