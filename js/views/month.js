// The main screen: one rental month — tenants, what they paid, and each family member's amount.
import * as store from '../data/store.js';
import {
  monthSummary, monthSpan, memberName, partsLabel, rentFor, paymentId, scheduleOf, propertyReminders,
} from '../core/calc.js';
import {
  formatMonth, formatDate, addMonths, monthOf, monthRange, todayISO, isMonthKey,
} from '../core/dates.js';
import { parseMoney } from '../core/money.js';
import {
  esc, amount, openSheet, toast, confirmDialog, liveAmount, amountInput, busy,
} from '../ui/ui.js';
import { icon } from '../ui/icons.js';
import { renderMonthImage, imageFileName } from '../ui/image.js';
import { shareFile, downloadBlob } from '../ui/share.js';
import { openPropertyForm, openIncreaseSheet, reminderText } from './properties.js';

const bigMoney = (p) => `<span class="cur">EGP</span>${esc(amount(p))}`;
const initial = (name) => (String(name).trim()[0] || '?').toUpperCase();

export function currentMonth() {
  return monthOf(todayISO());
}

export function render({ month }) {
  const state = store.getState();
  const s = monthSummary(state, month);
  const [mName, mYear] = formatMonth(month, 'long').split(' ');
  const note = state.settings.upgradeNote && !state.settings.upgradeNote.seen ? state.settings.upgradeNote : null;

  const head = `
    <header class="month-head">
      <button class="round-btn" data-act="go" data-month="${addMonths(month, -1)}" aria-label="Previous month">${icon('left')}</button>
      <button class="month-title" data-act="pick" aria-label="Choose month"><span>${esc(mName)}</span> <span class="y">${esc(mYear)}</span>${icon('down')}</button>
      <button class="round-btn" data-act="go" data-month="${addMonths(month, 1)}" aria-label="Next month">${icon('right')}</button>
    </header>`;

  const reminders = month === currentMonth() ? propertyReminders(state.properties, todayISO()) : [];
  const reminderHtml = reminders.length ? `<div class="reminders">${reminders.map((r) => `
    <button class="reminder" data-act="reminder" data-kind="${r.kind}" data-id="${esc(r.property.id)}">
      <span><strong>${esc(r.property.name)}</strong><br>${esc(reminderText(r))}</span>${icon('right')}
    </button>`).join('')}</div>` : '';

  const upgrade = note ? `
    <div class="notice calm" style="margin:0 0 22px">
      The app is now simpler. Your ${note.properties} ${note.properties === 1 ? 'property' : 'properties'} and their payments were carried over.
      ${note.transfersDropped ? ' Records of money already sent to family are not part of this version.' : ''}
      ${note.warnings.map((w) => `<br>${esc(w)}`).join('')}
      <div style="margin-top:10px"><button class="btn small primary" data-act="dismissNote">OK</button></div>
    </div>` : '';

  if (!state.properties.length) {
    return `${head}${upgrade}${reminderHtml}
      <div class="empty">
        <h3>Add your first property</h3>
        <p>Add each property with its rent. Then record payments here, month by month.</p>
        <button class="btn primary" data-act="addProperty">${icon('plus')}Add property</button>
      </div>`;
  }

  const pct = s.expected ? Math.min(100, Math.round(((s.expected - s.left) / s.expected) * 100)) : 0;
  let progress;
  if (s.dueCount) {
    progress = `<span>${s.paidCount} of ${s.dueCount} paid</span><span>${s.left ? `EGP ${esc(amount(s.left))} to collect` : 'All collected'}</span>`;
  } else {
    progress = '<span>No rent due this month</span>';
  }

  const tenantRows = s.tenants.map((t) => {
    let end;
    if (t.payment) {
      const partial = t.status === 'partial';
      end = `<div class="row-amount">${esc(amount(t.payment.amount))}</div>
        <div class="row-status ${partial ? 'partial' : 'paid'}">${partial ? `${esc(amount(t.left))} left` : `Paid ${esc(formatDate(t.payment.date, 'short'))}`}</div>`;
    } else {
      end = `<div class="row-amount muted">${esc(amount(t.expected))}</div><div class="row-status unpaid">Not paid</div>`;
    }
    const sub = [t.property.tenant, t.property.every > 1 ? scheduleOf(t.property).label.toLowerCase() : ''].filter(Boolean).join(', ');
    return `<button class="row" data-act="pay" data-id="${esc(t.property.id)}">
      <div class="row-main"><div class="row-title">${esc(t.property.name)}</div>${sub ? `<div class="row-sub">${esc(sub[0].toUpperCase() + sub.slice(1))}</div>` : ''}</div>
      <div class="row-end">${end}</div>
    </button>`;
  }).join('');

  const notDue = s.notDue.length ? `<p class="quiet-list">Not due this month: ${s.notDue.map((n) => `<button data-act="pay" data-id="${esc(n.property.id)}">${esc(n.property.name)}</button>${n.next ? ` (next in ${esc(formatMonth(n.next, 'long'))})` : ''}`).join(', ')}</p>` : '';

  const familyRows = s.family.map((f) => {
    const adjusted = f.added || f.deducted;
    const subParts = [];
    if (adjusted) {
      subParts.push(`Share ${amount(f.share)}`);
      if (f.deducted) subParts.push(`less ${amount(f.deducted)}`);
      if (f.added) subParts.push(`plus ${amount(f.added)}`);
    }
    return `<button class="row" data-act="member" data-id="${esc(f.member.id)}">
      <span class="avatar">${esc(initial(memberName(f.member)))}</span>
      <div class="row-main"><div class="row-title">${esc(memberName(f.member))}${f.member.isMe ? ' <span style="color:var(--ink-3);font-weight:500">(you)</span>' : ''}</div>${adjusted ? `<div class="row-sub">${esc(subParts.join(', '))}</div>` : ''}</div>
      <div class="row-end"><div class="row-amount">${esc(amount(f.final))}</div></div>
    </button>`;
  }).join('');

  const hasItems = s.incomeItems.length + s.expenseItems.length > 0;
  const itemRows = [...s.incomeItems, ...s.expenseItems].map((i) => `
    <button class="row" data-act="editItem" data-id="${esc(i.id)}">
      <div class="row-main"><div class="row-title">${esc(i.description)}</div><div class="row-sub">${i.kind === 'income' ? 'Extra income' : 'Shared expense'}</div></div>
      <div class="row-end"><div class="row-amount">${i.kind === 'income' ? '+' : '−'}${esc(amount(i.amount))}</div></div>
    </button>`).join('');

  let diffNote = '';
  const base = hasItems ? 'the net distributable income' : 'the rent collected';
  if (s.difference < 0) diffNote = `<p class="notice">The family total is EGP ${esc(amount(-s.difference))} less than ${base}. An amount was deducted from someone without being added to anyone else.</p>`;
  else if (s.difference > 0) diffNote = `<p class="notice">The family total is EGP ${esc(amount(s.difference))} more than ${base}, because of amounts added to family members.</p>`;
  const canShare = s.paidTenants.length > 0 || hasItems;

  return `${head}${upgrade}${reminderHtml}
    <section class="collected">
      <div class="label">Collected</div>
      <div class="big">${bigMoney(s.collected)}</div>
      ${s.dueCount ? `<div class="meter" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>` : ''}
      <div class="note">${progress}</div>
    </section>

    <div class="section-head"><h2>Tenants</h2></div>
    ${s.tenants.length ? `<div class="list">${tenantRows}</div>` : '<div class="empty" style="padding:22px"><p style="margin:0">No rent is due this month.</p></div>'}
    ${notDue}
    ${hasItems ? `<div class="section-head"><h2>Extra income and expenses</h2></div><div class="list">${itemRows}</div>` : ''}
    <div class="inline-actions">
      <button class="btn small soft" data-act="addItem" data-kind="expense">${icon('plus')}Add expense</button>
      <button class="btn small soft" data-act="addItem" data-kind="income">${icon('plus')}Add extra income</button>
    </div>

    <div class="section-head"><h2>Family</h2></div>
    ${hasItems ? `<p class="section-sub">Net distributable income <strong>EGP ${esc(amount(s.net))}</strong></p>` : ''}
    <div class="list">${familyRows}</div>
    ${diffNote}

    <button class="btn primary block share-btn" data-act="share" ${canShare ? '' : 'disabled'}>${icon('share')}Share on WhatsApp</button>
    ${canShare ? '' : '<p class="foot-note" style="text-align:center">Record a payment to share this month.</p>'}`;
}

export const actions = {
  go: (el) => {
    location.hash = `month/${el.dataset.month}`;
  },
  pick: (el, ctx) => openMonthPicker(ctx.params.month),
  pay: (el, ctx) => openPayment(el.dataset.id, ctx.params.month),
  member: (el, ctx) => openMember(el.dataset.id, ctx.params.month),
  share: (el, ctx) => openShare(ctx.params.month),
  addProperty: (el, ctx) => openPropertyForm(null, { month: ctx.params.month }),
  addItem: (el, ctx) => openItem(ctx.params.month, el.dataset.kind, null),
  editItem: (el, ctx) => {
    const item = store.getState().items.find((i) => i.id === el.dataset.id);
    if (item) openItem(ctx.params.month, item.kind, item);
  },
  reminder: (el) => {
    if (el.dataset.kind === 'increase') openIncreaseSheet(el.dataset.id);
    else openPropertyForm(el.dataset.id, { openContract: true });
  },
  dismissNote: () => store.dismissUpgradeNote(),
};

/* ---------------- Month picker ---------------- */
function openMonthPicker(selected) {
  const state = store.getState();
  const { first, last } = monthSpan(state, todayISO());
  const months = monthRange(addMonths(first, 0), addMonths(last, 1)).reverse();
  const now = currentMonth();
  const rows = months.map((m) => {
    const s = monthSummary(state, m);
    const sub = s.dueCount ? `${s.paidCount} of ${s.dueCount} paid` : 'Nothing due';
    return `<button class="row" data-month="${m}" ${m === selected ? 'aria-current="true" style="background:var(--accent-soft)"' : ''}>
      <div class="row-main"><div class="row-title">${esc(formatMonth(m, 'long'))}${m === now ? ' <span style="color:var(--ink-3);font-weight:500">(this month)</span>' : ''}</div><div class="row-sub">${esc(sub)}</div></div>
      <div class="row-end"><div class="row-amount${s.collected ? '' : ' muted'}">${esc(amount(s.collected))}</div></div>
    </button>`;
  }).join('');
  openSheet({
    title: 'Choose a month',
    body: `<div class="list">${rows}</div>`,
    onMount(api) {
      api.el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-month]');
        if (!b) return;
        api.close();
        location.hash = `month/${b.dataset.month}`;
      });
      api.q('[aria-current]')?.scrollIntoView({ block: 'center' });
    },
  });
}

/* ---------------- Record a payment ---------------- */
export function openPayment(propertyId, month) {
  const state = store.getState();
  const property = state.properties.find((p) => p.id === propertyId);
  if (!property) return;
  const existing = state.payments.find((p) => p.id === paymentId(propertyId, month));
  const rent = rentFor(property, month);
  const todayStr = todayISO();

  openSheet({
    title: property.name,
    body: `
      <p class="sheet-lead">Rent for <strong>${esc(formatMonth(month, 'long'))}</strong>${property.tenant ? `, from ${esc(property.tenant)}` : ''}</p>
      <label class="field"><span>Amount paid</span>
        <div class="money-field"><span class="cur">EGP</span><input class="input" data-amount inputmode="decimal" autocomplete="off" value="${esc(amountInput(existing ? existing.amount : rent))}" /></div>
        <span class="hint" data-hint></span>
      </label>
      <label class="field"><span>Date paid</span>
        <input class="input" type="date" data-date value="${esc(existing ? existing.date : todayStr)}" max="${todayStr}" />
      </label>
      <div class="stack">
        <button class="btn primary block" data-save>${existing ? 'Save changes' : 'Save payment'}</button>
        ${existing ? '<button class="btn danger block" data-remove>Remove payment</button>' : ''}
      </div>`,
    onMount(api) {
      const amt = api.q('[data-amount]');
      const hint = api.q('[data-hint]');
      liveAmount(amt);
      const updateHint = () => {
        const v = parseMoney(amt.value);
        if (Number.isInteger(v) && v > 0 && v < rent) hint.textContent = `Rent is EGP ${amount(rent)}. EGP ${amount(rent - v)} will show as still to pay.`;
        else hint.textContent = `Rent is EGP ${amount(rent)}${property.every > 1 ? `, paid ${scheduleOf(property).per}` : ''}.`;
      };
      updateHint();
      amt.addEventListener('input', updateHint);
      api.q('[data-save]').addEventListener('click', async (e) => {
        busy(e.currentTarget, true);
        try {
          await store.savePayment({
            propertyId, month, amount: amt.value, date: api.q('[data-date]').value,
          });
          api.close();
          toast(existing ? 'Payment updated' : `Payment saved for ${formatMonth(month, 'long')}`);
        } catch (err) {
          busy(e.currentTarget, false);
          toast(err.message, { error: true });
        }
      });
      api.q('[data-remove]')?.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'Remove this payment?', message: `${property.name}, ${formatMonth(month, 'long')}: EGP ${amount(existing.amount)}.`, confirmText: 'Remove', destructive: true,
        });
        if (!ok) return;
        await store.removePayment(existing.id);
        api.close();
        toast('Payment removed', {
          actionLabel: 'Undo',
          onAction: () => store.savePayment({
            propertyId, month, amount: existing.amount, date: existing.date,
          }),
        });
      });
    },
  });
}

/* ---------------- Family member: add / deduct ---------------- */
function openMember(memberId, month) {
  const member = store.getState().settings.members.find((m) => m.id === memberId);
  if (!member) return;
  openSheet({
    title: memberName(member),
    onMount(api) {
      const main = () => {
        const state = store.getState();
        const f = monthSummary(state, month).family.find((x) => x.member.id === memberId);
        if (!f) {
          api.close();
          return;
        }
        const adjRows = f.adjustments.map((a) => `
          <div class="row">
            <div class="row-main"><div class="row-title">${a.amount < 0 ? 'Deducted' : 'Added'}</div>${a.note ? `<div class="row-sub">${esc(a.note)}</div>` : ''}</div>
            <div class="row-end"><div class="row-amount adj-amount ${a.amount < 0 ? 'minus' : 'plus'}">${a.amount < 0 ? '−' : '+'}${esc(amount(Math.abs(a.amount)))}</div></div>
            <button class="icon-btn" data-remove="${esc(a.id)}" aria-label="Remove">${icon('trash')}</button>
          </div>`).join('');
        api.setBody(`
          <div class="big-figure">
            <div class="label">Amount for ${esc(formatMonth(month, 'long'))}</div>
            <div class="value">${bigMoney(f.final)}</div>
            <div class="sub">Share EGP ${esc(amount(f.share))}, ${esc(partsLabel(member, state.settings.members))}</div>
          </div>
          ${adjRows ? `<div class="list" style="margin-bottom:16px">${adjRows}</div>` : ''}
          <div class="btn-row">
            <button class="btn soft" data-mode="deduct">Deduct amount</button>
            <button class="btn soft" data-mode="add">Add amount</button>
          </div>`);
      };
      const form = (mode) => {
        const deduct = mode === 'deduct';
        api.setBody(`
          <p class="sheet-lead">${deduct ? 'Deduct from' : 'Add to'} ${esc(memberName(member))} for ${esc(formatMonth(month, 'long'))}</p>
          <label class="field"><span>Amount</span>
            <div class="money-field"><span class="cur">EGP</span><input class="input" data-amount inputmode="decimal" autocomplete="off" placeholder="0" /></div>
          </label>
          <label class="field"><span>Note (optional)</span>
            <input class="input" data-note maxlength="120" placeholder="${deduct ? 'For example, loan repayment' : 'For example, repair costs'}" />
          </label>
          <div class="stack">
            <button class="btn primary block" data-save>${deduct ? 'Deduct' : 'Add'}</button>
            <button class="btn quiet block" data-back>Cancel</button>
          </div>`);
        const amt = api.q('[data-amount]');
        liveAmount(amt);
        setTimeout(() => amt.focus(), 60);
        api.q('[data-back]').addEventListener('click', main);
        api.q('[data-save]').addEventListener('click', async () => {
          const v = parseMoney(amt.value);
          if (!Number.isInteger(v) || v <= 0) {
            toast('Enter an amount.', { error: true });
            return;
          }
          try {
            await store.addAdjustment({
              month, memberId, amount: deduct ? -v : v, note: api.q('[data-note]').value,
            });
            toast(`${deduct ? 'Deducted' : 'Added'} EGP ${amount(v)}`);
            main();
          } catch (err) {
            toast(err.message, { error: true });
          }
        });
      };
      api.el.addEventListener('click', async (e) => {
        const modeBtn = e.target.closest('[data-mode]');
        if (modeBtn) {
          form(modeBtn.dataset.mode);
          return;
        }
        const rm = e.target.closest('[data-remove]');
        if (rm) {
          const ok = await confirmDialog({ title: 'Remove this amount?', confirmText: 'Remove', destructive: true });
          if (!ok) return;
          await store.removeAdjustment(rm.dataset.remove);
          main();
        }
      });
      main();
    },
  });
}

/* ---------------- Shared expense / extra income ---------------- */
function openItem(month, kind, item) {
  const expense = kind === 'expense';
  openSheet({
    title: item ? item.description : expense ? 'Shared expense' : 'Extra income',
    body: `
      <p class="sheet-lead">${expense ? 'Taken off' : 'Added to'} the total for <strong>${esc(formatMonth(month, 'long'))}</strong> before it is shared by the family.</p>
      <label class="field"><span>Amount</span>
        <div class="money-field"><span class="cur">EGP</span><input class="input" data-amount inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(item ? amountInput(item.amount) : '')}" /></div>
      </label>
      <label class="field"><span>Description</span>
        <input class="input" data-desc maxlength="80" autocomplete="off" value="${esc(item?.description || '')}" placeholder="${expense ? 'For example, electricity or repairs' : 'For example, parking fees'}" />
      </label>
      <div class="stack">
        <button class="btn primary block" data-save>${item ? 'Save changes' : expense ? 'Add expense' : 'Add extra income'}</button>
        ${item ? `<button class="btn danger block" data-remove>Remove ${expense ? 'expense' : 'extra income'}</button>` : ''}
      </div>`,
    onMount(api) {
      const amt = api.q('[data-amount]');
      liveAmount(amt);
      if (!item) setTimeout(() => amt.focus(), 60);
      api.q('[data-save]').addEventListener('click', async (e) => {
        busy(e.currentTarget, true);
        try {
          await store.saveItem({
            id: item?.id, month, kind, amount: amt.value, description: api.q('[data-desc]').value,
          });
          api.close();
          toast(item ? 'Saved' : expense ? 'Expense added' : 'Extra income added');
        } catch (err) {
          busy(e.currentTarget, false);
          toast(err.message, { error: true });
        }
      });
      api.q('[data-remove]')?.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: `Remove ${item.description}?`, message: `EGP ${amount(item.amount)} for ${formatMonth(month, 'long')}.`, confirmText: 'Remove', destructive: true,
        });
        if (!ok) return;
        await store.removeItem(item.id);
        api.close();
        toast('Removed', {
          actionLabel: 'Undo',
          onAction: () => store.saveItem({
            month, kind, amount: item.amount, description: item.description,
          }),
        });
      });
    },
  });
}

/* ---------------- WhatsApp image ---------------- */
async function openShare(month) {
  const s = monthSummary(store.getState(), month);
  if (!s.paidTenants.length && !s.incomeItems.length && !s.expenseItems.length) return;
  let blob;
  try {
    blob = await renderMonthImage(s);
  } catch (err) {
    toast(err.message, { error: true });
    return;
  }
  const url = URL.createObjectURL(blob);
  const name = imageFileName(month);
  openSheet({
    title: formatMonth(month, 'long'),
    body: `
      <img class="preview-img" src="${url}" alt="Summary image for ${esc(formatMonth(month, 'long'))}" />
      <div class="stack">
        <button class="btn primary block" data-share>${icon('share')}Share on WhatsApp</button>
        <button class="btn quiet block" data-save>Save image</button>
      </div>
      <p class="foot-note" style="text-align:center">Choose WhatsApp in the share options, then your family group.</p>`,
    onClose: () => setTimeout(() => URL.revokeObjectURL(url), 1000),
    onMount(api) {
      api.q('[data-share]').addEventListener('click', async () => {
        const r = await shareFile(blob, name);
        if (r === 'downloaded') toast('Image saved');
      });
      api.q('[data-save]').addEventListener('click', () => {
        downloadBlob(blob, name);
        toast('Image saved');
      });
    },
  });
}

export function parseMonthParam(value) {
  return isMonthKey(value) ? value : currentMonth();
}

