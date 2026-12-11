// Payments history.
import { esc } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { formatMoney } from '../core/money.js';
import {
  formatDate, formatMonth, formatMonthSpan, monthOf, isMonthKey,
} from '../core/dates.js';
import { OPENING, paymentLateness, isActivePayment } from '../core/ledger.js';
import { page, emptyState, rerenderView } from './components.js';
import { rentalMonthOf } from '../core/settlement.js';
import { openPaymentSheet } from './paymentSheet.js';

const ui = { filter: 'all', query: '', limit: 80, group: 'received' };

export function coveredText(pay) {
  const keys = pay.allocations.map((a) => a.key);
  const parts = [];
  if (keys.includes(OPENING)) parts.push('Prev. balance');
  const ms = keys.filter(isMonthKey);
  if (ms.length) parts.push(formatMonthSpan(ms));
  return parts.join(' + ');
}

function render(params, { state, settings }) {
  const grace = settings.reminders?.graceDays || 0;
  const right = `<button class="nav-btn round" data-action="open-receive" aria-label="Receive rent">${icon('plus')}</button>`;
  if (state.payments.length === 0) {
    return page({
      title: 'Payments',
      right,
      body: `<div class="card mt8">${emptyState({
        iconName: 'payments',
        title: 'No payments yet',
        text: 'When rent arrives, tap Receive Rent, pick the property and confirm. The amount and month are filled in for you.',
        button: state.properties.length ? `<button class="btn inline" data-action="open-receive">${icon('plusCircle')} Receive Rent</button>` : '',
      })}</div>`,
    });
  }
  const props = new Map(state.properties.map((p) => [p.id, p]));
  const q = ui.query.trim().toLowerCase();
  let list = state.payments.filter((pay) => {
    const p = props.get(pay.propertyId);
    if (ui.filter === 'bank' && (pay.method !== 'bank' || !isActivePayment(pay))) return false;
    if (ui.filter === 'cash' && (pay.method !== 'cash' || !isActivePayment(pay))) return false;
    if (ui.filter === 'late' && (!isActivePayment(pay) || paymentLateness(pay, p, grace) === 0)) return false;
    if (ui.filter === 'reversed' && pay.status !== 'reversed') return false;
    if (q && ![p?.name, p?.tenantName, pay.reference, pay.note, String(pay.amount / 100)].some((x) => (x || '').toLowerCase().includes(q))) return false;
    return true;
  });
  const total = list.length;
  list = list.slice(0, ui.limit);
  // Group by receipt date (cash history) or by the rental month each part of a payment belongs to.
  const groups = new Map();
  for (const pay of list) {
    const p = props.get(pay.propertyId);
    if (ui.group === 'rental') {
      for (const a of pay.allocations) {
        const m = p ? rentalMonthOf(a.key, p) : monthOf(pay.receivedDate);
        if (!groups.has(m)) groups.set(m, []);
        groups.get(m).push({ pay, part: a.amount, key: a.key });
      }
    } else {
      const m = monthOf(pay.receivedDate);
      if (!groups.has(m)) groups.set(m, []);
      groups.get(m).push({ pay, part: pay.amount, key: null });
    }
  }
  const ordered = [...groups.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  const unbacked = settings.backup?.paymentsSinceBackup || 0;
  const body = `
    ${unbacked ? `<button class="banner info" data-href="backup" style="width:100%;text-align:left;margin-bottom:12px">${icon('backup')}<div><b>${unbacked} payment${unbacked === 1 ? '' : 's'} not backed up yet.</b> Tap to save a backup to Files.</div></button>` : ''}
    <div class="form-group" style="margin-bottom:12px"><div class="field">${icon('search')}<input type="search" placeholder="Property, tenant, reference or amount" value="${esc(ui.query)}" data-search style="text-align:left" /></div></div>
    <div class="seg full" style="margin-bottom:12px"><button class="${ui.group !== 'rental' ? 'on' : ''}" data-group="received">By date received</button><button class="${ui.group === 'rental' ? 'on' : ''}" data-group="rental">By rental month</button></div>
    <div class="filter-chips">
      ${[['all', 'All'], ['bank', 'Bank'], ['cash', 'Cash'], ['late', 'Late'], ['reversed', 'Reversed']].map(([k, l]) => `<button class="fchip ${ui.filter === k ? 'on' : ''}" data-filter="${k}">${l}</button>`).join('')}
    </div>
    ${list.length === 0 ? '<p class="center muted mt24">No matching payments.</p>' : ''}
    ${ordered.map(([m, items]) => {
    const sum = items.filter((x) => isActivePayment(x.pay)).reduce((t, x) => t + x.part, 0);
    return `
      <div class="group-head"><span>${ui.group === 'rental' ? `Rent for ${esc(formatMonth(m, 'long'))}` : `Received ${esc(formatMonth(m, 'long'))}`}</span><span>${esc(formatMoney(sum))}</span></div>
      <div class="list">
        ${items.map(({ pay, part, key }) => {
    const p = props.get(pay.propertyId);
    const late = isActivePayment(pay) ? paymentLateness(pay, p, grace) : 0;
    const reversed = pay.status === 'reversed';
    const sub = ui.group === 'rental'
      ? `${key === OPENING ? 'Previous balance · ' : ''}received ${formatDate(pay.receivedDate)}${part !== pay.amount ? ` · part of ${formatMoney(pay.amount)}` : ''}`
      : `Rent for ${coveredText(pay)}${pay.reference ? ` · ${pay.reference}` : ''}`;
    return `<button class="row with-icon pay-row ${reversed ? 'reversed' : ''}" data-payment="${esc(pay.id)}">
            <div class="row-icon ${pay.method === 'cash' ? 'cash' : ''}">${icon(pay.method === 'cash' ? 'cash' : 'bank')}</div>
            <div class="row-main">
              <div class="row-title">${esc(p?.name || 'Deleted property')}</div>
              <div class="row-sub">${esc(sub)}${late ? ` · <span class="red">${late}d late</span>` : ''}${reversed ? ' · Reversed' : ''}</div>
            </div>
            <div class="row-value"><div class="amt">${esc(formatMoney(part))}</div><div class="small muted">${esc(formatDate(pay.receivedDate, 'short'))}</div></div>
          </button>`;
  }).join('')}
      </div>`;
  }).join('')}
    ${total > list.length ? `<button class="btn gray mt16" data-more>Show more (${total - list.length})</button>` : ''}
    <button class="fab" data-action="open-receive">${icon('plus')} Receive</button>`;
  return page({ title: 'Payments', right, body });
}

function mount(root, params, c) {
  root.querySelectorAll('[data-group]').forEach((b) => b.addEventListener('click', () => {
    ui.group = b.dataset.group;
    rerenderView(root, view, params, c);
  }));
  root.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => {
    ui.filter = b.dataset.filter;
    rerenderView(root, view, params, c);
  }));
  root.querySelectorAll('[data-payment]').forEach((b) => b.addEventListener('click', () => openPaymentSheet(b.dataset.payment)));
  root.querySelector('[data-more]')?.addEventListener('click', () => {
    ui.limit += 100;
    rerenderView(root, view, params, c);
  });
  const search = root.querySelector('[data-search]');
  search?.addEventListener('input', () => {
    ui.query = search.value;
    const pos = search.selectionStart;
    rerenderView(root, view, params, c);
    const s2 = root.querySelector('[data-search]');
    s2.focus();
    s2.setSelectionRange(pos, pos);
  });
}

const view = { render, mount };
export default view;
