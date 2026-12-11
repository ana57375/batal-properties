// Monthly Settlement: one rental month — collections, original shares, adjustments,
// net payable, transfers, remaining balances, close / reopen.
import * as store from '../data/store.js';
import {
  esc, toast, confirmDialog, actionSheet, openSheet, moneyHtml, moneySmall, amountInputValue,
} from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { formatMoney, parseMoney } from '../core/money.js';
import {
  addMonths, formatMonth, formatDate, monthOf, todayISO,
} from '../core/dates.js';
import { memberLabel, shareFraction, sharePercent, OTHERS_ID } from '../core/shares.js';
import {
  monthSettlement, settlementMonths, familyBalances, statusLabel, adjustmentTypeLabel, describeAdjustment, isMonthClosed,
} from '../core/settlement.js';
import { page, memberAvatar } from './components.js';
import { openTransfer, reverseTransferFlow } from './transferSheet.js';
import { openAdjustment } from './adjustmentSheet.js';
import { openShareDistribution } from './shareDistribution.js';

export function defaultSettlementMonth(state, settings, today) {
  const fam = familyBalances(state, settings, today);
  const oldest = Object.entries(fam.byMember)
    .filter(([id]) => !settings.members.find((m) => m.id === id)?.isMe)
    .flatMap(([, b]) => b.monthsDue.map((x) => x.month))
    .sort()[0];
  return oldest || monthOf(today);
}

const STATUS_CLASS = {
  open: 'partial', settled: 'paid', closed: 'accent', awaiting: 'neutral', empty: 'neutral', ahead: 'info',
  kept: 'accent', none: 'neutral', unpaid: 'unpaid', partial: 'partial', overpaid: 'info',
};

export function statusPillHtml(status) {
  return `<span class="pill ${STATUS_CLASS[status] || 'neutral'}">${status === 'closed' ? `${icon('lock')} ` : ''}${esc(statusLabel(status))}</span>`;
}

function memberCard(r, s, members, closed) {
  const isOthers = r.id === OTHERS_ID;
  // Adjustments excluding balances carried between months (shown on their own line)
  const cr = r.credits - (r.carriedIn || 0);
  const de = r.deductions - (r.carriedOut || 0);
  const adj = (cr ? `+${formatMoney(cr, { currency: false })}` : '') + (cr && de ? ' / ' : '') + (de ? `−${formatMoney(de, { currency: false })}` : '');
  const carryLinks = s.adjustments.filter((a) => (a.type === 'carry_out' || a.type === 'carry_in') && (a.fromMemberId === r.id || a.toMemberId === r.id));
  const member = isOthers ? { id: OTHERS_ID, name: 'Other co-owners' } : r.member;
  return `
    <div class="member-card" style="cursor:default">
      <div class="member-top">
        ${memberAvatar(member, members)}
        <div class="row-main"><div class="member-name">${esc(r.name)}</div>
          <div class="member-share">${isOthers ? 'Outside the family' : `${esc(shareFraction(r.member, members))} · ${esc(sharePercent(r.member, members))} ownership share`}</div></div>
        ${statusPillHtml(r.status)}
      </div>
      <div class="member-grid">
        <div><div class="k">Original share</div><div class="v">${moneySmall(r.original)}</div></div>
        <div><div class="k">Adjustments</div><div class="v" style="color:${cr - de < 0 ? 'var(--red)' : cr - de > 0 ? 'var(--green)' : 'var(--label-3)'}">${adj ? esc(adj) : '—'}</div></div>
        <div><div class="k">${r.isMe ? 'Net (kept)' : 'Net payable'}</div><div class="v">${moneySmall(r.net)}</div></div>
      </div>
      ${carryLinks.length ? `<p class="small" style="margin:10px 0 0;color:var(--blue)">${carryLinks.map((a) => `${icon('arrowRight')} ${esc(a.reason)} · ${esc(formatMoney(a.amount))}`).join('<br>')}</p>` : ''}
      ${r.isMe ? '<p class="small muted" style="margin:10px 0 0">You collect the rent, so your net share stays with you.</p>' : `
      <div class="member-grid" style="border-top:0;margin-top:0;padding-top:8px">
        <div><div class="k">Transferred</div><div class="v">${moneySmall(r.transferred)}</div></div>
        <div><div class="k">${r.remaining < 0 ? 'Overpaid' : 'Remaining'}</div><div class="v" style="color:${r.remaining > 0 ? 'var(--orange)' : r.remaining < 0 ? 'var(--blue)' : 'var(--green)'}">${moneySmall(Math.abs(r.remaining))}</div></div>
        <div style="display:flex;align-items:end;justify-content:flex-end;gap:6px">
          ${closed ? '' : `${r.remaining > 0 ? `<button class="btn sm" data-pay="${esc(r.id)}">Pay</button>` : ''}${r.remaining !== 0 ? `<button class="btn gray sm" data-settle="${esc(r.id)}">Settle</button>` : ''}`}
        </div>
      </div>`}
    </div>`;
}

function render(params, { state, settings, today }) {
  const month = params.id && /^\d{4}-\d{2}$/.test(params.id) ? params.id : defaultSettlementMonth(state, settings, today);
  const members = settings.members;
  const s = monthSettlement(state, settings, month, today);
  const closed = s.status === 'closed';
  const months = settlementMonths(state, today);
  const prev = addMonths(month, -1);
  const next = addMonths(month, 1);
  const right = `<button class="nav-btn round" data-share-month aria-label="Share monthly distribution">${icon('share')}</button>`;
  const body = `
    <div class="period" style="margin-top:2px">
      <div class="stepper">
        <button data-goto="${prev}" aria-label="Previous month">${icon('chevronLeft')}</button>
        <span class="stepper-label" style="min-width:140px">${esc(formatMonth(month, 'long'))}</span>
        <button data-goto="${next}" ${next > addMonths(monthOf(today), 12) ? 'disabled' : ''} aria-label="Next month">${icon('chevronRight')}</button>
      </div>
      ${statusPillHtml(s.status)}
    </div>

    ${s.status === 'ahead' ? `<div class="banner info mb12">${icon('info')}<div>Rent for this month was received in advance. Its shares are held until the month comes; you can still settle it early.</div></div>` : ''}
    ${closed ? `<div class="banner info mb12">${icon('lock')}<div><b>Closed ${esc(formatDate((s.record.closedAt || '').slice(0, 10)))}.</b> Reopen the month to change payments, adjustments or transfers for it.</div></div>` : ''}

    <section class="hero">
      <div class="hero-label"><span>Rent collected for ${esc(formatMonth(month, 'long'))}</span></div>
      <div class="hero-amount">${moneyHtml(s.collected)}</div>
      <div class="hero-sub">of <b>${esc(formatMoney(s.expected))}</b> expected${s.outstanding ? ` · <b>${esc(formatMoney(s.outstanding))}</b> still to collect` : ''}</div>
      <div class="hero-meta" style="margin-top:14px"><span>Remaining to family</span><b>${esc(formatMoney(s.totals.remaining))}</b></div>
      <div class="hero-actions"><button class="btn-hero" data-share-month>${icon('message')} Share Monthly Distribution</button></div>
    </section>

    <div class="section">
      <div class="section-head"><h2 class="section-title">Collected by property</h2></div>
      <div class="list">
        ${s.byProperty.length ? s.byProperty.map((x) => `
          <div class="row"><div class="row-main"><div class="row-title">${esc(x.property.name)}</div>
            <div class="row-sub">${x.receipts.length ? x.receipts.map((r) => `${r.isPreviousBalance ? 'Previous balance · ' : ''}received ${esc(formatDate(r.receivedDate))}${x.receipts.length > 1 ? ` (${esc(formatMoney(r.amount, { currency: false }))})` : ''}`).join(' · ') : 'Not received yet'}</div></div>
            <div class="row-value"><div class="amt">${esc(formatMoney(x.collected))}</div>${x.collected < x.expected ? `<div class="small" style="color:var(--orange)">of ${esc(formatMoney(x.expected, { currency: false }))}</div>` : ''}</div>
          </div>`).join('') : '<div class="row"><div class="row-main"><div class="row-sub">No rent for this month yet.</div></div></div>'}
      </div>
    </div>

    <div class="section">
      <div class="section-head"><h2 class="section-title">Family shares</h2></div>
      ${s.rows.map((r) => memberCard(r, s, members, closed)).join('')}
      ${s.others ? memberCard(s.others, s, members, closed) : ''}
    </div>

    <div class="section">
      <div class="section-head"><h2 class="section-title">Adjustments</h2>${closed ? '' : '<button class="section-link" data-add-adj>+ Add</button>'}</div>
      <div class="list">
        ${s.adjustments.length ? s.adjustments.map((a) => `
          <button class="row" data-adj="${esc(a.id)}" ${closed ? 'disabled' : ''}>
            <div class="row-main"><div class="row-title" style="white-space:normal">${esc(adjustmentTypeLabel(a.type))} · ${esc(describeAdjustment(a, members))}</div>
              <div class="row-sub">${esc(a.reason)}${a.notes ? ' · has private note' : ''}${a.date ? ` · ${esc(formatDate(a.date, 'short'))}` : ''}</div></div>
            <div class="row-value strong">${esc(formatMoney(a.amount))}</div>
          </button>`).join('') : `<div class="row"><div class="row-main"><div class="row-sub">No adjustments. Use them for debts between members, expenses paid on someone’s behalf, deductions or extra payments.</div></div></div>`}
      </div>
    </div>

    <div class="section">
      <div class="section-head"><h2 class="section-title">Transfers for this month</h2>${closed ? '' : '<button class="section-link" data-add-transfer>+ Record</button>'}</div>
      <div class="list">
        ${s.transfers.length ? s.transfers.map((t) => {
    const m = t.memberId === OTHERS_ID ? { id: OTHERS_ID } : members.find((x) => x.id === t.memberId);
    return `<button class="row with-icon" data-transfer-id="${esc(t.id)}" ${closed ? 'disabled' : ''}>${memberAvatar(m || { id: 'x', name: '?' }, members, 32)}
            <div class="row-main"><div class="row-title">${esc(memberLabel(m))}</div><div class="row-sub">Sent ${esc(formatDate(t.date))} · ${t.method === 'cash' ? 'Cash' : 'Bank'}${t.reference ? ` · ${esc(t.reference)}` : ''}</div></div>
            <div class="amt">${esc(formatMoney(t.amount))}</div></button>`;
  }).join('') : '<div class="row"><div class="row-main"><div class="row-sub">No transfers recorded for this month yet.</div></div></div>'}
      </div>
    </div>

    <div class="section">
      <p class="section-caption">Reconciliation</p>
      <div class="card small" style="line-height:1.7">
        <div style="display:flex;justify-content:space-between"><span>Rent collected</span><b class="num">${esc(formatMoney(s.collected))}</b></div>
        <div style="display:flex;justify-content:space-between"><span>= Original family shares${s.others ? ' + co-owners' : ''}</span><b class="num">${esc(formatMoney(s.totals.original + (s.others?.original || 0)))}</b></div>
        ${s.totals.internal ? `<div style="display:flex;justify-content:space-between"><span>Moved between members (net zero)</span><span class="num">${esc(formatMoney(s.totals.internal))}</span></div>` : ''}
        ${s.totals.externalCredits ? `<div style="display:flex;justify-content:space-between"><span>+ Additional payments (funded separately)</span><span class="num green">${esc(formatMoney(s.totals.externalCredits))}</span></div>` : ''}
        ${s.totals.externalDeductions ? `<div style="display:flex;justify-content:space-between"><span>− Deductions kept outside the family</span><span class="num red">${esc(formatMoney(s.totals.externalDeductions))}</span></div>` : ''}
        ${s.totals.carryIn ? `<div style="display:flex;justify-content:space-between"><span>+ Brought from other months</span><span class="num">${esc(formatMoney(s.totals.carryIn))}</span></div>` : ''}
        ${s.totals.carryOut ? `<div style="display:flex;justify-content:space-between"><span>− Carried to other months</span><span class="num">${esc(formatMoney(s.totals.carryOut))}</span></div>` : ''}
        <div style="display:flex;justify-content:space-between;border-top:0.5px solid var(--sep);margin-top:4px;padding-top:4px"><span>Total net (family)</span><b class="num">${esc(formatMoney(s.totals.net))}</b></div>
        <div style="margin-top:6px;color:${s.reconciles.shares && s.reconciles.net ? 'var(--green)' : 'var(--red)'}">${icon(s.reconciles.shares && s.reconciles.net ? 'checkCircle' : 'alert')} ${s.reconciles.shares && s.reconciles.net ? 'Everything reconciles to the piaster.' : 'Totals do not reconcile — review adjustments.'}</div>
      </div>
    </div>

    <div class="section btn-stack">
      ${closed
    ? `<button class="btn secondary" data-reopen>${icon('lock')} Reopen ${esc(formatMonth(month))}</button>`
    : `<button class="btn" data-close ${s.canClose ? '' : 'disabled'}>${icon('checkCircle')} Close ${esc(formatMonth(month))}</button>
           ${s.canClose ? '' : `<p class="section-foot center" style="margin-top:6px">${s.status === 'empty' || s.status === 'awaiting' ? 'Nothing to settle yet.' : 'Close the month once every remaining balance is zero.'}</p>`}`}
    </div>

    ${months.length > 1 ? `<div class="section"><p class="section-caption">Other months</p><div class="filter-chips" style="flex-wrap:wrap;margin:0;padding:0">${months.slice(0, 18).map((m) => `<button class="fchip ${m === month ? 'on' : ''}" data-goto="${m}">${esc(formatMonth(m))}</button>`).join('')}</div></div>` : ''}`;
  return page({ title: 'Monthly Settlement', back: { href: 'shares', label: 'Shares' }, right, body, largeTitle: false });
}

function openCarry(r, month) {
  const over = r.remaining < 0;
  const amount = Math.abs(r.remaining);
  openSheet({
    title: over ? 'Move Overpayment' : 'Carry Forward',
    body: `
      <div class="card mt8 small" style="line-height:1.5">${over
    ? `${esc(r.name)} received <b>${esc(formatMoney(amount))}</b> more than the net payable for ${esc(formatMonth(month, 'long'))}. Move it to another month, where it will be deducted.`
    : `<b>${esc(formatMoney(amount))}</b> is still owed to ${esc(r.name)} for ${esc(formatMonth(month, 'long'))}. Carrying it forward settles this month and adds the amount to another month — both months keep a reference.`}</div>
      <div class="form-group mt16">
        <div class="field"><label>To month</label><input type="month" data-to value="${esc(addMonths(month, 1))}" /></div>
        <div class="field"><label>Amount</label><input data-amt inputmode="decimal" value="${esc(amountInputValue(amount))}" /><span class="suffix">EGP</span></div>
        <div class="field"><label>Note</label><input data-note placeholder="Optional" /></div>
      </div>`,
    foot: `<button class="btn" data-ok>${over ? 'Move overpayment' : 'Carry forward'}</button>`,
    onMount(api) {
      api.q('[data-ok]').addEventListener('click', async () => {
        try {
          const to = api.q('[data-to]').value;
          if (isMonthClosed(store.getState(), to)) throw new Error(`${formatMonth(to)} is closed.`);
          await store.carryForward({ memberId: r.id, fromMonth: month, toMonth: to, amount: parseMoney(api.q('[data-amt]').value), note: api.q('[data-note]').value, kind: over ? 'overpayment' : 'balance' });
          api.close();
          toast(`${over ? 'Overpayment moved' : 'Balance carried'} to ${formatMonth(to)}`);
        } catch (e) {
          toast(e.message, { type: 'error' });
        }
      });
    },
  });
}

async function settle(r, month) {
  const owed = r.remaining > 0;
  const choice = await actionSheet({
    title: `${r.name} · ${formatMonth(month)}`,
    message: owed ? `${formatMoney(r.remaining)} still payable.` : `${formatMoney(-r.remaining)} overpaid.`,
    actions: owed
      ? [
        { label: `Record transfer of ${formatMoney(r.remaining)}`, value: 'pay' },
        { label: 'Carry forward to another month', value: 'carry' },
        { label: `Write off ${formatMoney(r.remaining)}`, value: 'waive', destructive: true },
      ]
      : [
        { label: 'Move overpayment to another month', value: 'carry' },
        { label: 'Record as additional payment', value: 'credit' },
      ],
  });
  if (!choice) return;
  if (choice === 'pay') openTransfer({ memberId: r.id, months: [month], amount: r.remaining });
  if (choice === 'carry') openCarry(r, month);
  if (choice === 'waive') {
    const reason = await confirmDialog({ title: 'Write off the remaining balance?', message: `Adds a deduction of ${formatMoney(r.remaining)} from ${r.name} for ${formatMonth(month)}.`, confirmText: 'Write off', destructive: true, input: { placeholder: 'Reason (e.g. agreed waiver)', value: 'Balance written off' } });
    if (reason === null) return;
    try {
      await store.saveAdjustment({ month, type: 'deduction', fromMemberId: r.id, amount: r.remaining, reason: reason || 'Balance written off', date: todayISO() });
      toast('Balance written off');
    } catch (e) {
      toast(e.message, { type: 'error' });
    }
  }
  if (choice === 'credit') {
    try {
      await store.saveAdjustment({ month, type: 'credit', toMemberId: r.id, amount: -r.remaining, reason: 'Overpayment treated as additional payment', date: todayISO() });
      toast('Recorded as additional payment');
    } catch (e) {
      toast(e.message, { type: 'error' });
    }
  }
}

function mount(root, params, { state, settings, today }) {
  const month = params.id && /^\d{4}-\d{2}$/.test(params.id) ? params.id : defaultSettlementMonth(state, settings, today);
  const s = monthSettlement(state, settings, month, today);
  root.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => { location.hash = `settlement/${b.dataset.goto}`; }));
  root.querySelectorAll('[data-share-month]').forEach((b) => b.addEventListener('click', () => openShareDistribution({ scope: { type: 'month', month } })));
  root.querySelector('[data-add-adj]')?.addEventListener('click', () => openAdjustment({ month }));
  root.querySelector('[data-add-transfer]')?.addEventListener('click', () => openTransfer({ months: [month] }));
  root.querySelectorAll('[data-adj]').forEach((b) => b.addEventListener('click', () => {
    const a = state.adjustments.find((x) => x.id === b.dataset.adj);
    if (a) openAdjustment({ month, adjustment: a });
  }));
  root.querySelectorAll('[data-transfer-id]').forEach((b) => b.addEventListener('click', () => {
    const t = state.transfers.find((x) => x.id === b.dataset.transferId);
    if (t) reverseTransferFlow(t);
  }));
  const rowOf = (id) => (id === OTHERS_ID ? s.others : s.rows.find((r) => r.id === id));
  root.querySelectorAll('[data-pay]').forEach((b) => b.addEventListener('click', () => {
    const r = rowOf(b.dataset.pay);
    openTransfer({ memberId: r.id, months: [month], amount: r.remaining });
  }));
  root.querySelectorAll('[data-settle]').forEach((b) => b.addEventListener('click', () => settle(rowOf(b.dataset.settle), month)));
  root.querySelector('[data-close]')?.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: `Close ${formatMonth(month, 'long')}?`, message: 'All balances for this month are settled. Closing locks its payments, adjustments and transfers until you reopen it.', confirmText: 'Close month' });
    if (!ok) return;
    try {
      await store.closeMonth(month);
      toast(`${formatMonth(month)} closed`);
    } catch (e) {
      toast(e.message, { type: 'error' });
    }
  });
  root.querySelector('[data-reopen]')?.addEventListener('click', async () => {
    const reason = await confirmDialog({ title: `Reopen ${formatMonth(month, 'long')}?`, message: 'You can then correct payments, adjustments or transfers for this month.', confirmText: 'Reopen', input: { placeholder: 'Reason (optional)' } });
    if (reason === null) return;
    await store.reopenMonth(month, reason);
    toast(`${formatMonth(month)} reopened`);
  });
}

export default { render, mount };
