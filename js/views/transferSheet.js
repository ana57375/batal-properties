// Record a transfer of collected rent to a family member (kept separate from income).
import * as store from '../data/store.js';
import {
  openSheet, esc, toast, confirmDialog, amountInputValue, autosizeAmount,
} from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { formatMoney, parseMoney } from '../core/money.js';
import { todayISO } from '../core/dates.js';
import { memberBalances, memberLabel, OTHERS_ID } from '../core/shares.js';

export function openTransfer({ memberId = null } = {}) {
  const st = store.getState();
  const members = st.settings.members;
  const bal = memberBalances(st.payments, st.transfers, members);
  const recipients = members.filter((m) => !m.isMe);
  if (bal.byMember[OTHERS_ID]?.entitled > 0 || memberId === OTHERS_ID) recipients.push({ id: OTHERS_ID });
  const s = {
    memberId: memberId && recipients.some((r) => r.id === memberId) ? memberId : (recipients.find((r) => bal.byMember[r.id]?.remaining > 0) || recipients[0]).id,
    amount: null,
    date: todayISO(),
    method: 'bank',
    touched: false,
  };
  const remainingOf = (id) => Math.max(0, bal.byMember[id]?.remaining || 0);
  s.amount = remainingOf(s.memberId) || null;

  const sheet = openSheet({
    title: 'Record Transfer',
    full: true,
    body: `
      <p class="section-caption" style="margin-top:4px">Paid to</p>
      <div class="list" data-recipients>
        ${recipients.map((r) => `
          <button class="row" data-member="${esc(r.id)}">
            <div class="row-main"><div class="row-title">${esc(memberLabel(r))}</div><div class="row-sub">Balance due ${esc(formatMoney(remainingOf(r.id)))}</div></div>
            <span class="row-chev" data-check="${esc(r.id)}" style="color:var(--accent);font-size:20px">${s.memberId === r.id ? icon('check') : ''}</span>
          </button>`).join('')}
      </div>
      <div class="amount-input mt16">
        <div class="ai-label">Amount transferred</div>
        <div class="ai-wrap"><span class="ai-cur">EGP</span><input data-amount inputmode="decimal" value="${esc(amountInputValue(s.amount))}" placeholder="0" /></div>
        <div class="ai-hint" data-hint></div>
      </div>
      <div class="form-group mt16">
        <div class="field"><label for="tr-date">Date</label><input id="tr-date" type="date" data-date value="${esc(s.date)}" max="${todayISO()}" /></div>
        <div class="field"><span class="f-label">Method</span><div class="seg" style="margin-left:auto">
          <button class="on" data-method="bank">Bank transfer</button><button data-method="cash">Cash</button></div></div>
        <div class="field"><label for="tr-ref">Reference</label><input id="tr-ref" data-ref placeholder="Optional" /></div>
        <div class="field"><label for="tr-note">Note</label><input id="tr-note" data-note placeholder="Optional" /></div>
      </div>
      <p class="form-foot">Transfers reduce what you owe each family member. They are never counted as rental income.</p>`,
    foot: `<button class="btn" data-save>${icon('transfer')} <span data-save-label>Record transfer</span></button>`,
    onMount(api) {
      const hint = () => {
        api.q('[data-hint]').textContent = `Balance due to ${memberLabel(recipients.find((r) => r.id === s.memberId))}: ${formatMoney(remainingOf(s.memberId))}`;
        api.q('[data-save-label]').textContent = Number.isInteger(s.amount) && s.amount > 0 ? `Record transfer · ${formatMoney(s.amount)}` : 'Record transfer';
      };
      hint();
      autosizeAmount(api.q('[data-amount]'));
      api.body.addEventListener('click', (e) => {
        const m = e.target.closest('[data-member]');
        if (m) {
          s.memberId = m.dataset.member;
          api.qa('[data-check]').forEach((c) => { c.innerHTML = c.dataset.check === s.memberId ? icon('check') : ''; });
          if (!s.touched) {
            s.amount = remainingOf(s.memberId) || null;
            api.q('[data-amount]').value = amountInputValue(s.amount);
            autosizeAmount(api.q('[data-amount]'));
          }
          hint();
        }
        const meth = e.target.closest('[data-method]');
        if (meth) {
          s.method = meth.dataset.method;
          api.qa('[data-method]').forEach((b) => b.classList.toggle('on', b === meth));
        }
      });
      api.q('[data-amount]').addEventListener('input', (e) => {
        s.amount = parseMoney(e.target.value);
        s.touched = true;
        autosizeAmount(e.target);
        hint();
      });
      api.q('[data-save]').addEventListener('click', async () => {
        const btn = api.q('[data-save]');
        if (btn.disabled) return;
        btn.disabled = true;
        try {
          const input = {
            memberId: s.memberId,
            amount: s.amount,
            date: api.q('[data-date]').value,
            method: s.method,
            reference: api.q('[data-ref]').value,
            note: api.q('[data-note]').value,
          };
          if (!Number.isInteger(input.amount) || input.amount <= 0) throw new Error('Enter the amount transferred.');
          const due = remainingOf(s.memberId);
          if (input.amount > due) {
            const ok = await confirmDialog({
              title: 'More than the balance due',
              message: `The balance due is ${formatMoney(due)}. Recording ${formatMoney(input.amount)} will show ${formatMoney(input.amount - due)} as paid in advance.`,
              confirmText: 'Record anyway',
            });
            if (!ok) return;
          }
          await store.recordTransfer(input);
          api.close();
          toast(`Transfer of ${formatMoney(input.amount)} recorded`);
        } catch (err) {
          toast(err.message, { type: 'error' });
        } finally {
          if (btn.isConnected) btn.disabled = false;
        }
      });
    },
  });
  return sheet;
}

export async function reverseTransferFlow(t) {
  const reason = await confirmDialog({
    title: 'Reverse this transfer?',
    message: `${formatMoney(t.amount)} on ${t.date}. It stays in the history marked as reversed and the balance due increases again.`,
    confirmText: 'Reverse',
    destructive: true,
    input: { placeholder: 'Reason (optional)' },
  });
  if (reason === null) return;
  await store.reverseTransfer(t.id, reason);
  toast('Transfer reversed');
}
