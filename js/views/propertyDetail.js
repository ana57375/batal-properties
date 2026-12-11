// Property detail page.
import * as store from '../data/store.js';
import {
  esc, toast, confirmDialog, openSheet, actionSheet,
} from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import {
  formatMoney, parseMoney, toInputString, formatPercentBp, formatParts,
} from '../core/money.js';
import {
  formatDate, formatMonth, monthOf, addMonths, todayISO,
} from '../core/dates.js';
import {
  propertyLedger, OPENING, paymentLateness, propertySnapshot,
} from '../core/ledger.js';
import {
  currentRent, upcomingIncrease, sortedHistory, typeLabel, frequencyOf, frequencyLabel, shortRentLabel, rentLabel,
} from '../core/rent.js';
import { memberLabel } from '../core/shares.js';
import {
  page, statusPill, propAvatar, rerenderView,
} from './components.js';
import { openReceive } from './receive.js';
import { openPropertyForm } from './propertyForm.js';
import { openPaymentSheet } from './paymentSheet.js';

const ui = { showAllMonths: false, showAllPayments: false };

export function whatsappNumber(phone) {
  let d = String(phone || '').replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0') && d.length === 11) d = `20${d.slice(1)}`;
  return d;
}

function render({ id }, { state, settings, today }) {
  const p = state.properties.find((x) => x.id === id);
  if (!p) return page({ title: 'Not found', back: { href: 'properties', label: 'Properties' }, body: '<p class="muted center">This property no longer exists.</p>' });
  const grace = settings.reminders?.graceDays || 0;
  const freq = frequencyOf(p);
  const ledger = propertyLedger(p, state.payments, today, { throughMonth: addMonths(monthOf(today), Math.max(3, freq + 2)), graceDays: grace });
  // Everything due up to the end of this month (a quarter paid in advance is due at its start).
  const upto = ledger.charges.filter((c) => c.key === OPENING || monthOf(c.due) <= monthOf(today));
  const outstanding = upto.reduce((s, c) => s + c.outstanding, 0);
  const overdue = upto.filter((c) => c.overdue).reduce((s, c) => s + c.outstanding, 0);
  const advance = ledger.charges.filter((c) => c.key !== OPENING && c.key > monthOf(today)).reduce((s, c) => s + c.paid, 0) + ledger.totals.advance;
  const thisMonth = propertySnapshot(p, state.payments, today, { graceDays: grace }).currentCharge;
  const periodName = { 1: formatMonth(monthOf(today)), 3: 'This quarter', 6: 'This 6-month period', 12: 'This year’s rent' }[freq];
  const inc = upcomingIncrease(p, today);
  const allPayments = state.payments.filter((x) => x.propertyId === p.id);
  // Current and past months (newest first); months paid ahead are summarised below the list.
  const months = [...upto].reverse();
  const paidAhead = ledger.charges.filter((c) => c.key !== OPENING && monthOf(c.due) > monthOf(today) && c.paid > 0);
  const shownMonths = ui.showAllMonths ? months : months.slice(0, 8);
  const shownPays = ui.showAllPayments ? allPayments : allPayments.slice(0, 6);
  const members = settings.members;
  const wa = whatsappNumber(p.tenantPhone);
  const right = `<button class="nav-btn" data-edit>Edit</button>`;
  const body = `
    <div class="detail-hero">
      ${propAvatar(p.type)}
      <h1>${esc(p.name)}</h1>
      <p>${esc(p.tenantName || 'No tenant name')} · ${esc(typeLabel(p.type))}${p.archived ? ' · <b>Archived</b>' : ''}</p>
      ${p.address ? `<p class="small">${esc(p.address)}</p>` : ''}
    </div>
    <div class="kv-grid">
      <div class="kv"><div class="k">${esc(shortRentLabel(p))}</div><div class="v">${esc(formatMoney(currentRent(p, today)))}</div></div>
      <div class="kv"><div class="k">${esc(periodName)}</div><div class="v" style="font-size:16px;padding-top:3px">${thisMonth ? statusPill(thisMonth.status, thisMonth.overdue) : '<span class="pill neutral">Not charged</span>'}</div></div>
      <div class="kv"><div class="k">Outstanding</div><div class="v ${overdue ? 'red' : outstanding ? '' : 'green'}">${esc(formatMoney(outstanding))}</div></div>
      <div class="kv"><div class="k">Paid in advance</div><div class="v ${advance ? 'accent' : ''}">${esc(formatMoney(advance))}</div></div>
    </div>
    <div class="quick-actions">
      ${!p.archived || outstanding ? `<button class="qa" data-receive>${icon('plusCircle')}Receive</button>` : ''}
      ${p.tenantPhone ? `<a class="qa" href="tel:${esc(p.tenantPhone.replace(/\s/g, ''))}">${icon('phone')}Call</a>` : ''}
      ${wa ? `<a class="qa" href="https://wa.me/${esc(wa)}" target="_blank" rel="noopener">${icon('message')}WhatsApp</a>` : ''}
      <button class="qa" data-href="report/statement?property=${esc(p.id)}">${icon('doc')}Statement</button>
    </div>

    ${inc ? `
      <div class="section">
        <div class="card increase-card">
          <div class="section-head" style="margin:0"><div class="chart-title">${inc.pending ? 'Rent increase due' : 'Next rent increase'}</div>${inc.pending ? '<span class="pill partial">Needs confirmation</span>' : `<span class="pill info">${inc.daysUntil === 0 ? 'Today' : `In ${inc.daysUntil} days`}</span>`}</div>
          <div class="inc-flow"><span>${esc(formatMoney(inc.fromAmount))}</span>${icon('arrowRight')}<span class="to">${esc(formatMoney(inc.toAmount))}</span></div>
          <div class="muted small">+${esc(formatMoney(inc.delta))} (${p.increase.type === 'percent' ? esc(formatPercentBp(p.increase.value)) : 'fixed'}) · effective ${esc(formatDate(inc.date, 'long'))} · from ${esc(formatMonth(inc.effectiveMonth))} rent · ${inc.mode === 'auto' ? 'applies automatically' : 'manual confirmation'}</div>
          ${inc.pending ? `<div class="btn-row mt12"><button class="btn" data-apply-inc>Apply increase</button><button class="btn gray" data-skip-inc>Skip this year</button></div>` : ''}
        </div>
      </div>` : ''}

    <div class="section">
      <div class="section-head"><h2 class="section-title">Months</h2>${months.length > 8 ? `<button class="section-link" data-toggle-months>${ui.showAllMonths ? 'Show less' : `Show all ${months.length}`}</button>` : ''}</div>
      <div class="list">
        ${shownMonths.length ? shownMonths.map((c) => {
    const pct = c.expected ? Math.min(100, Math.round((c.paid / c.expected) * 100)) : 0;
    return `<button class="row month-row" data-month="${esc(c.key)}">
            <div class="row-main">
              <div class="row-title">${esc(c.key === OPENING ? 'Previous balance' : formatMonth(c.month, 'long'))}</div>
              <div class="row-sub">${c.key === OPENING ? 'Before tracking started' : `Due ${esc(formatDate(c.due))}`} · ${esc(formatMoney(c.paid))} of ${esc(formatMoney(c.expected))}</div>
              <div class="mini-progress ${c.status === 'partial' ? 'partial' : ''}"><span style="width:${pct}%"></span></div>
            </div>
            <div class="row-value">${statusPill(c.status, c.overdue)}</div>
          </button>`;
  }).join('') : '<div class="row"><div class="row-main"><div class="row-sub">Rent tracking starts ' + esc(formatMonth(p.trackingStart)) + '.</div></div></div>'}
      </div>
      ${paidAhead.length || ledger.advances.length ? `<p class="section-foot">Paid in advance: ${[...paidAhead.map((c) => `${esc(formatMonth(c.month))} ${esc(formatMoney(c.paid))}${c.paid < c.expected ? ' (part)' : ''}`), ...ledger.advances.map((a) => `${esc(a.month ? formatMonth(a.month) : a.key)} ${esc(formatMoney(a.amount))}`)].join(' · ')}</p>` : ''}
    </div>

    <div class="section">
      <div class="section-head"><h2 class="section-title">Payments</h2>${allPayments.length > 6 ? `<button class="section-link" data-toggle-pays>${ui.showAllPayments ? 'Show less' : `Show all ${allPayments.length}`}</button>` : ''}</div>
      <div class="list">
        ${shownPays.length ? shownPays.map((x) => {
    const late = paymentLateness(x, p, grace);
    return `<button class="row pay-row ${x.status === 'reversed' ? 'reversed' : ''}" data-payment="${esc(x.id)}">
            <div class="row-main"><div class="row-title">${esc(formatDate(x.receivedDate))}</div>
            <div class="row-sub">${x.allocations.map((a) => esc(a.key === OPENING ? 'Prev. balance' : formatMonth(a.key))).join(', ')} · ${x.method === 'cash' ? 'Cash' : 'Bank'}${late ? ` · <span class="red">${late}d late</span>` : ''}${x.status === 'reversed' ? ' · Reversed' : ''}</div></div>
            <div class="amt">${esc(formatMoney(x.amount))}</div><span class="row-chev">${icon('chevronRight')}</span>
          </button>`;
  }).join('') : '<div class="row"><div class="row-main"><div class="row-sub">No payments recorded yet.</div></div></div>'}
      </div>
    </div>

    <div class="section">
      <div class="section-head"><h2 class="section-title">Rent history</h2><button class="section-link" data-change-rent>Change rent</button></div>
      <div class="list">
        ${[...sortedHistory(p)].reverse().map((h) => `
          <button class="row" data-rent-entry="${esc(h.id)}">
            <div class="row-main"><div class="row-title">${esc(formatMoney(h.amount))}</div>
            <div class="row-sub">From ${esc(formatMonth(h.effectiveFrom))} · ${h.kind === 'initial' ? 'Starting rent' : h.kind === 'increase' ? `Annual increase${h.automatic ? ' (automatic)' : ''}` : 'Rent change'}${h.previousAmount && h.kind !== 'initial' ? ` · was ${esc(formatMoney(h.previousAmount))}` : ''}</div></div>
          </button>`).join('')}
      </div>
      <p class="section-foot">Changing the rent never alters months that were already charged or paid.</p>
    </div>

    <div class="section">
      <p class="section-caption">Details</p>
      <div class="list">
        ${detailRow('Payment schedule', freq === 1 ? `Monthly · day ${p.dueDay}` : `${frequencyLabel(p)} · day ${p.dueDay} · ${p.dueTiming === 'end' ? 'at period end' : 'in advance'}`)}
        ${freq > 1 ? detailRow('Payment cycle starts', formatMonth(p.periodStart || p.trackingStart)) : ''}
        ${detailRow('Contract', `${formatDate(p.contractStart)} – ${p.contractEnd ? formatDate(p.contractEnd) : 'open-ended'}`)}
        ${detailRow('Tracking since', formatMonth(p.trackingStart))}
        ${p.openingBalance ? detailRow('Previous balance', formatMoney(p.openingBalance)) : ''}
        ${detailRow('Annual increase', store.describeIncreaseTerms(p) + (p.increase?.type !== 'none' ? ` · ${p.increase.mode === 'auto' ? 'automatic' : 'manual'}` : ''))}
        ${detailRow('Family ownership', `${(p.ownership?.familyBp ?? 10000) / 100}%`)}
        ${detailRow('Distribution', p.ownership?.scheme === 'custom' ? members.map((m) => `${memberLabel(m)} ${formatParts(p.ownership.weights?.[m.id] || 0)}`).join(' · ') : 'Confirmed family shares')}
        ${p.tenantPhone ? detailRow('Tenant phone', p.tenantPhone) : ''}
        ${p.notes ? `<div class="row"><div class="row-main"><div class="row-title">Notes</div><div class="row-sub" style="white-space:pre-wrap">${esc(p.notes)}</div></div></div>` : ''}
      </div>
    </div>

    <div class="section">
      <div class="list">
        <button class="row accent" data-archive><div class="row-main"><div class="row-title">${p.archived ? 'Restore to active' : 'Archive property'}</div></div></button>
        <button class="row destructive" data-delete><div class="row-main"><div class="row-title">Delete property</div></div></button>
      </div>
      <p class="section-foot">Archiving stops new rent charges and keeps the full payment history. Deleting is only possible when no active payments exist.</p>
    </div>`;
  return page({ title: p.name, back: { href: 'properties', label: 'Properties' }, right, body, largeTitle: false });
}

function detailRow(k, v) {
  return `<div class="row"><div class="row-main"><div class="row-title">${esc(k)}</div></div><div class="row-value">${esc(v)}</div></div>`;
}

function openIncreaseSheet(p) {
  const today = todayISO();
  const inc = upcomingIncrease(p, today);
  if (!inc) return;
  openSheet({
    title: 'Apply Increase',
    body: `
      <div class="card increase-card mt8">
        <div class="chart-title">${esc(p.name)}</div>
        <div class="inc-flow"><span>${esc(formatMoney(inc.fromAmount))}</span>${icon('arrowRight')}<span class="to">${esc(formatMoney(inc.toAmount))}</span></div>
        <div class="muted small">Effective ${esc(formatDate(inc.date, 'long'))} · applies to ${esc(formatMonth(inc.effectiveMonth))} rent onward</div>
      </div>
      <p class="form-caption">New ${esc(rentLabel(p).toLowerCase())}</p>
      <div class="form-group"><div class="field"><label for="inc-amt">Amount</label><input id="inc-amt" inputmode="decimal" value="${esc(toInputString(inc.toAmount))}" /><span class="suffix">EGP</span></div></div>
      <p class="form-foot">Adjust only if the agreed amount differs (for example, rounded). Previous months and payments are not changed.</p>`,
    foot: '<button class="btn" data-ok>Apply increase</button>',
    onMount(api) {
      api.q('[data-ok]').addEventListener('click', async () => {
        const amt = parseMoney(api.q('#inc-amt').value);
        if (!Number.isInteger(amt) || amt <= 0) {
          toast('Enter a valid amount', { type: 'error' });
          return;
        }
        await store.confirmIncrease(p.id, { newAmount: amt });
        api.close();
        toast(`New rent ${formatMoney(amt)} from ${formatMonth(inc.effectiveMonth)}`);
      });
    },
  });
}

function openRentChangeSheet(p) {
  const today = todayISO();
  openSheet({
    title: 'Change Rent',
    body: `
      <p class="form-caption">New rent</p>
      <div class="form-group">
        <div class="field"><label for="rc-amt">${esc(rentLabel(p))}</label><input id="rc-amt" inputmode="decimal" value="${esc(toInputString(currentRent(p, today)))}" /><span class="suffix">EGP</span></div>
        <div class="field"><label for="rc-from">Effective from</label><input id="rc-from" type="month" value="${esc(monthOf(today))}" /></div>
        <div class="field"><label for="rc-note">Note</label><input id="rc-note" placeholder="Optional" /></div>
      </div>
      <p class="form-foot">Use this for renegotiated rent. Scheduled annual increases are applied from the increase card instead.${frequencyOf(p) > 1 ? ' For rent paid every few months, a change takes effect from the payment period that starts on or after the chosen month.' : ''}</p>`,
    foot: '<button class="btn" data-ok>Save new rent</button>',
    onMount(api) {
      api.q('[data-ok]').addEventListener('click', async () => {
        const amount = parseMoney(api.q('#rc-amt').value);
        const from = api.q('#rc-from').value;
        if (!Number.isInteger(amount) || amount <= 0) {
          toast('Enter a valid amount', { type: 'error' });
          return;
        }
        if (!/^\d{4}-\d{2}$/.test(from)) {
          toast('Choose the effective month', { type: 'error' });
          return;
        }
        await store.changeRent(p.id, { amount, effectiveFrom: from, note: api.q('#rc-note').value });
        api.close();
        toast('Rent updated');
      });
    },
  });
}

function mount(root, { id }, c) {
  const p = c.state.properties.find((x) => x.id === id);
  if (!p) return;
  const on = (sel, fn) => root.querySelector(sel)?.addEventListener('click', fn);
  on('[data-edit]', () => openPropertyForm(p));
  on('[data-receive]', () => openReceive({ propertyId: p.id }));
  on('[data-apply-inc]', () => openIncreaseSheet(p));
  on('[data-skip-inc]', async () => {
    const ok = await confirmDialog({ title: 'Skip this year’s increase?', message: 'The rent stays the same and the next increase moves one year ahead.', confirmText: 'Skip' });
    if (ok) {
      await store.skipIncreaseOnce(p.id);
      toast('Increase skipped');
    }
  });
  on('[data-change-rent]', () => openRentChangeSheet(p));
  on('[data-toggle-months]', () => {
    ui.showAllMonths = !ui.showAllMonths;
    rerenderView(root, view, { id }, c);
  });
  on('[data-toggle-pays]', () => {
    ui.showAllPayments = !ui.showAllPayments;
    rerenderView(root, view, { id }, c);
  });
  root.querySelectorAll('[data-month]').forEach((b) => b.addEventListener('click', () => {
    openReceive({ propertyId: p.id, keys: [b.dataset.month] });
  }));
  root.querySelectorAll('[data-payment]').forEach((b) => b.addEventListener('click', () => openPaymentSheet(b.dataset.payment)));
  root.querySelectorAll('[data-rent-entry]').forEach((b) => b.addEventListener('click', async () => {
    const entry = p.rentHistory.find((h) => h.id === b.dataset.rentEntry);
    if (!entry || entry.kind === 'initial') return;
    const choice = await actionSheet({
      title: `${formatMoney(entry.amount)} from ${formatMonth(entry.effectiveFrom)}`,
      message: 'Remove this rent entry if it was added by mistake. Months will be recalculated with the previous rent.',
      actions: [{ label: 'Remove entry', value: 'remove', destructive: true }],
    });
    if (choice === 'remove') {
      await store.removeRentEntry(p.id, entry.id);
      toast('Rent entry removed');
    }
  }));
  on('[data-archive]', async () => {
    const ok = await confirmDialog({
      title: p.archived ? 'Restore property?' : 'Archive property?',
      message: p.archived ? 'Rent will be expected again from now on.' : 'No new rent will be expected. All payments and history are kept.',
      confirmText: p.archived ? 'Restore' : 'Archive',
    });
    if (ok) {
      await store.setArchived(p.id, !p.archived);
      toast(p.archived ? 'Property restored' : 'Property archived');
    }
  });
  on('[data-delete]', async () => {
    if (!store.canDeleteProperty(p.id)) {
      await confirmDialog({ title: 'Cannot delete', message: 'This property has recorded payments. Archive it instead so its history stays in your records, or reverse its payments first.', confirmText: 'OK', cancelText: 'Close' });
      return;
    }
    const ok = await confirmDialog({
      title: 'Delete permanently?',
      message: `Type the property name to confirm:\n${p.name}`,
      confirmText: 'Delete',
      destructive: true,
      requireText: p.name,
    });
    if (ok) {
      await store.deleteProperty(p.id);
      location.hash = 'properties';
      toast('Property deleted');
    }
  });
}

const view = { render, mount };
export default view;
