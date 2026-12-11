// Payment details sheet: allocation, shares, edit, reverse / restore.
import * as store from '../data/store.js';
import {
  openSheet, esc, toast, confirmDialog,
} from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { formatMoney } from '../core/money.js';
import { formatDate, formatMonth } from '../core/dates.js';
import { OPENING, paymentLateness } from '../core/ledger.js';
import { memberLabel, OTHERS_ID } from '../core/shares.js';
import { openReceive } from './receive.js';
import { openShareDistribution } from './shareDistribution.js';
import { rentalMonthOf } from '../core/settlement.js';

export function openPaymentSheet(id) {
  const st = store.getState();
  const pay = st.payments.find((p) => p.id === id);
  if (!pay) return;
  const property = st.properties.find((p) => p.id === pay.propertyId);
  const members = st.settings.members;
  const late = paymentLateness(pay, property, st.settings.reminders?.graceDays || 0);
  const reversed = pay.status === 'reversed';
  const body = `
    <div class="detail-hero" style="padding-top:10px">
      <div class="hero-amount" style="color:${reversed ? 'var(--label-3)' : 'var(--label)'};${reversed ? 'text-decoration:line-through' : ''}">${esc(formatMoney(pay.amount))}</div>
      <p>${esc(property?.name || 'Deleted property')} · ${esc(formatDate(pay.receivedDate, 'long'))}</p>
      <div class="mt8">${reversed ? '<span class="pill overdue">Reversed</span>' : late ? `<span class="pill partial">Late · ${late} days</span>` : '<span class="pill paid">Recorded</span>'}</div>
    </div>
    ${reversed ? `<div class="banner warn mt12">${icon('info')}<div>Reversed ${esc(formatDate((pay.reversedAt || '').slice(0, 10)))}${pay.reversalReason ? ` — ${esc(pay.reversalReason)}` : ''}. It no longer counts toward balances or shares.</div></div>` : ''}
    <p class="section-caption mt16">Applied to rental months</p>
    <div class="list">
      ${pay.allocations.map((a) => `<div class="row"><div class="row-main"><div class="row-title">${esc(a.key === OPENING ? 'Previous balance' : formatMonth(a.key, 'long'))}</div></div><div class="row-value strong">${esc(formatMoney(a.amount))}</div></div>`).join('')}
    </div>
    <p class="section-caption mt16">Details</p>
    <div class="list">
      <div class="row"><div class="row-main"><div class="row-title">Method</div></div><div class="row-value">${pay.method === 'cash' ? 'Cash' : 'Bank transfer'}</div></div>
      ${pay.reference ? `<div class="row"><div class="row-main"><div class="row-title">Reference</div></div><div class="row-value">${esc(pay.reference)}</div></div>` : ''}
      ${pay.note ? `<div class="row"><div class="row-main"><div class="row-title">Note</div><div class="row-sub">${esc(pay.note)}</div></div></div>` : ''}
      <div class="row"><div class="row-main"><div class="row-title">Recorded</div></div><div class="row-value">${esc(formatDate(pay.createdAt.slice(0, 10)))} ${esc(pay.createdAt.slice(11, 16))}</div></div>
    </div>
    <p class="section-caption mt16">Original family shares of this payment</p>
    <div class="list">
      ${members.map((m) => `<div class="row"><div class="row-main"><div class="row-title">${esc(memberLabel(m))}</div></div><div class="row-value strong">${esc(formatMoney(pay.shares?.members?.[m.id] || 0))}</div></div>`).join('')}
      ${pay.shares?.others ? `<div class="row"><div class="row-main"><div class="row-title">${esc(memberLabel({ id: OTHERS_ID }))}</div></div><div class="row-value strong">${esc(formatMoney(pay.shares.others))}</div></div>` : ''}
    </div>
    <p class="section-foot">Each rental month is split separately and the shares add up exactly to the amount received. Adjustments and transfers are handled per month in Monthly Settlement.</p>
    <div class="btn-stack mt24">
      ${reversed
    ? '<button class="btn secondary" data-restore>Restore payment</button>'
    : `<button class="btn whatsapp" data-share-wa>${icon('message')} Share distribution</button>
         <button class="btn secondary" data-edit>${icon('pencil')} Edit payment</button>
         <button class="btn danger" data-reverse>${icon('undo')} Reverse payment</button>`}
    </div>`;
  const sheet = openSheet({
    title: 'Payment',
    leftLabel: 'Done',
    body,
    onMount(api) {
      api.q('[data-share-wa]')?.addEventListener('click', () => {
        api.close();
        const months = [...new Set(pay.allocations.map((a) => rentalMonthOf(a.key, property)))];
        setTimeout(() => openShareDistribution({ scope: months.length === 1 ? { type: 'month', month: months[0] } : { type: 'payment', paymentId: pay.id } }), 250);
      });
      api.q('[data-edit]')?.addEventListener('click', () => {
        api.close();
        setTimeout(() => openReceive({ editId: pay.id }), 250);
      });
      api.q('[data-reverse]')?.addEventListener('click', async () => {
        const reason = await confirmDialog({
          title: 'Reverse this payment?',
          message: 'Use this for a payment recorded by mistake or returned. It stays in the history marked as reversed and stops counting toward balances and shares.',
          confirmText: 'Reverse',
          destructive: true,
          input: { placeholder: 'Reason (optional)' },
        });
        if (reason === null) return;
        await store.reversePayment(pay.id, reason);
        api.close();
        toast('Payment reversed');
      });
      api.q('[data-restore]')?.addEventListener('click', async () => {
        await store.restorePayment(pay.id);
        api.close();
        toast('Payment restored');
      });
    },
  });
  return sheet;
}
