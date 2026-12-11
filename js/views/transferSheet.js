// Record a transfer of collected rent to a family member for specific RENTAL months.
// Transfers are kept separate from income and never change rental figures.
import * as store from '../data/store.js';
import {
  openSheet, esc, toast, confirmDialog, actionSheet, amountInputValue, autosizeAmount,
} from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { formatMoney, parseMoney } from '../core/money.js';
import { formatMonth, formatDate, todayISO, monthOf } from '../core/dates.js';
import { memberLabel, OTHERS_ID } from '../core/shares.js';
import { familyBalances, allocateTransfer, isMonthClosed } from '../core/settlement.js';

/**
 * opts.memberId — preselect a member; opts.months — preselect rental months; opts.amount — preset amount.
 */
export function openTransfer({ memberId = null, months = null, amount = null } = {}) {
  const st = store.getState();
  const members = st.settings.members;
  const today = todayISO();
  const bal = familyBalances(st, st.settings, today);
  const recipients = members.filter((m) => !m.isMe);
  if (bal.byMember[OTHERS_ID]?.original > 0 || memberId === OTHERS_ID) recipients.push({ id: OTHERS_ID });
  const dueOf = (id) => (bal.byMember[id]?.monthsDue || []).filter((x) => !isMonthClosed(st, x.month));
  const s = {
    memberId: memberId && recipients.some((r) => r.id === memberId) ? memberId : (recipients.find((r) => dueOf(r.id).length) || recipients[0]).id,
    selected: new Set(months || []),
    amount,
    touched: amount !== null,
    date: today,
    method: 'bank',
  };
  const monthChoices = () => {
    const due = dueOf(s.memberId);
    const list = due.map((x) => ({ month: x.month, due: x.amount }));
    for (const m of [...s.selected, monthOf(today)]) {
      if (!list.some((x) => x.month === m) && !isMonthClosed(st, m)) list.push({ month: m, due: 0 });
    }
    return list.sort((a, b) => a.month.localeCompare(b.month));
  };
  const resetSelection = () => {
    const due = dueOf(s.memberId);
    s.selected = new Set(due.length ? [due[0].month] : [monthOf(today)]);
  };
  if (!s.selected.size) resetSelection();
  const suggested = () => monthChoices().filter((x) => s.selected.has(x.month)).reduce((a, x) => a + x.due, 0);
  if (!s.touched) s.amount = suggested() || null;

  const sheet = openSheet({
    title: 'Record Transfer',
    full: true,
    body: '',
    foot: `<button class="btn" data-save>${icon('transfer')} <span data-save-label>Record transfer</span></button>`,
    onMount(api) {
      draw();
      api.body.addEventListener('click', (e) => {
        const m = e.target.closest('[data-member]');
        if (m) {
          s.memberId = m.dataset.member;
          resetSelection();
          if (!s.touched) s.amount = suggested() || null;
          draw();
          return;
        }
        const chip = e.target.closest('[data-month]');
        if (chip) {
          const k = chip.dataset.month;
          if (s.selected.has(k)) {
            if (s.selected.size > 1) s.selected.delete(k);
          } else s.selected.add(k);
          if (!s.touched) s.amount = suggested() || null;
          draw();
          return;
        }
        const meth = e.target.closest('[data-method]');
        if (meth) {
          s.method = meth.dataset.method;
          api.qa('[data-method]').forEach((b) => b.classList.toggle('on', b === meth));
        }
      });
      api.body.addEventListener('input', (e) => {
        if (e.target.matches('[data-amount]')) {
          s.amount = parseMoney(e.target.value);
          s.touched = true;
          autosizeAmount(e.target);
          preview();
        }
      });
      api.body.addEventListener('change', (e) => {
        if (e.target.matches('[data-date]')) s.date = e.target.value;
      });
      api.q('[data-save]').addEventListener('click', save);
    },
  });

  function draw() {
    const choices = monthChoices();
    const totalDue = dueOf(s.memberId).reduce((a, x) => a + x.amount, 0);
    sheet.setBody(`
      <p class="section-caption" style="margin-top:4px">Paid to</p>
      <div class="list">
        ${recipients.map((r) => {
    const due = dueOf(r.id).reduce((a, x) => a + x.amount, 0);
    return `<button class="row" data-member="${esc(r.id)}">
            <div class="row-main"><div class="row-title">${esc(memberLabel(r))}</div><div class="row-sub">${due ? `Remaining ${esc(formatMoney(due))} · ${dueOf(r.id).length} month${dueOf(r.id).length === 1 ? '' : 's'}` : 'Nothing remaining'}</div></div>
            <span class="row-chev" style="color:var(--accent);font-size:20px">${s.memberId === r.id ? icon('check') : ''}</span>
          </button>`;
  }).join('')}
      </div>
      <p class="section-caption mt16">For rental month${choices.length > 1 ? 's' : ''}</p>
      <div class="chips">
        ${choices.map((c) => `<button class="chip ${s.selected.has(c.month) ? 'on' : ''}" data-month="${esc(c.month)}">
          <div class="c-top">${s.selected.has(c.month) ? icon('checkCircle') : ''}${esc(formatMonth(c.month))}</div>
          <div class="c-sub">${c.due ? `${esc(formatMoney(c.due, { currency: false }))} remaining` : 'Nothing due'}</div></button>`).join('')}
      </div>
      <div class="amount-input mt8">
        <div class="ai-label">Amount transferred</div>
        <div class="ai-wrap"><span class="ai-cur">EGP</span><input data-amount inputmode="decimal" value="${esc(amountInputValue(s.amount))}" placeholder="0" /></div>
        <div class="ai-hint">${totalDue ? `Total remaining for ${esc(memberLabel(recipients.find((r) => r.id === s.memberId)))}: ${esc(formatMoney(totalDue))}` : ''}</div>
      </div>
      <div class="alloc-preview" data-preview></div>
      <div class="form-group mt16">
        <div class="field"><label for="tr-date">Transfer date</label><input id="tr-date" type="date" data-date value="${esc(s.date)}" max="${today}" /></div>
        <div class="field"><span class="f-label">Method</span><div class="seg" style="margin-left:auto">
          <button class="${s.method === 'bank' ? 'on' : ''}" data-method="bank">Bank transfer</button><button class="${s.method === 'cash' ? 'on' : ''}" data-method="cash">Cash</button></div></div>
        <div class="field"><label for="tr-ref">Reference</label><input id="tr-ref" data-ref placeholder="Optional" /></div>
        <div class="field"><label for="tr-note">Note</label><input id="tr-note" data-note placeholder="Optional" /></div>
      </div>
      <p class="form-foot">The transfer is recorded against the rental month it settles, whatever date you send it. Transfers are never counted as rental income.</p>`);
    autosizeAmount(sheet.q('[data-amount]'));
    preview();
  }

  function plan() {
    if (!Number.isInteger(s.amount) || s.amount <= 0) return [];
    return allocateTransfer(s.amount, monthChoices().map((c) => ({ month: c.month, amount: c.due })), [...s.selected]);
  }

  function preview() {
    const el = sheet.q('[data-preview]');
    const label = sheet.q('[data-save-label]');
    const parts = plan();
    el.innerHTML = parts.length ? `Applied to: ${parts.map((p) => `<b>${esc(formatMonth(p.month))}</b> ${esc(formatMoney(p.amount))}`).join(' · ')}` : '';
    label.textContent = parts.length ? `Record transfer · ${formatMoney(s.amount)}` : 'Record transfer';
  }

  async function save() {
    const btn = sheet.q('[data-save]');
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      const parts = plan();
      if (!parts.length) throw new Error('Enter the amount transferred.');
      const choices = monthChoices();
      const over = parts.map((p) => ({ ...p, due: choices.find((c) => c.month === p.month)?.due || 0 })).filter((p) => p.amount > p.due);
      if (over.length) {
        const ok = await confirmDialog({
          title: 'More than the remaining balance',
          message: `${over.map((p) => `${formatMonth(p.month)}: ${formatMoney(p.amount)} vs remaining ${formatMoney(p.due)}`).join('\n')}\n\nThe extra will show as overpaid for that month.`,
          confirmText: 'Record anyway',
        });
        if (!ok) return;
      }
      await store.recordTransfer({
        memberId: s.memberId,
        allocations: parts,
        date: sheet.q('[data-date]').value,
        method: s.method,
        reference: sheet.q('[data-ref]').value,
        note: sheet.q('[data-note]').value,
      });
      sheet.close();
      toast(`Transfer of ${formatMoney(s.amount)} recorded for ${parts.map((p) => formatMonth(p.month)).join(', ')}`);
    } catch (err) {
      toast(err.message, { type: 'error' });
    } finally {
      if (btn.isConnected) btn.disabled = false;
    }
  }

  return sheet;
}

/** Actions for an existing transfer: move it to another rental month, or reverse it. */
export async function reverseTransferFlow(t) {
  const choice = await actionSheet({
    title: `${formatMoney(t.amount)} · sent ${formatDate(t.date)}`,
    message: `Recorded for ${formatMonth(t.month, 'long')}.`,
    actions: [{ label: 'Move to another rental month', value: 'move' }, { label: 'Reverse transfer', value: 'reverse', destructive: true }],
  });
  if (choice === 'move') {
    const month = await confirmDialog({ title: 'Move to rental month', message: 'Enter the rental month this transfer settles (YYYY-MM).', confirmText: 'Move', input: { placeholder: 'YYYY-MM', value: t.month } });
    if (month === null) return;
    try {
      await store.moveTransfer(t.id, month.trim());
      toast(`Transfer moved to ${formatMonth(month.trim())}`);
    } catch (e) {
      toast(e.message, { type: 'error' });
    }
    return;
  }
  if (choice !== 'reverse') return;
  const reason = await confirmDialog({
    title: 'Reverse this transfer?',
    message: `${formatMoney(t.amount)} on ${formatDate(t.date)} for ${formatMonth(t.month)}. It stays in the history marked as reversed and that month's remaining balance increases again.`,
    confirmText: 'Reverse',
    destructive: true,
    input: { placeholder: 'Reason (optional)' },
  });
  if (reason === null) return;
  try {
    await store.reverseTransfer(t.id, reason);
    toast('Transfer reversed');
  } catch (e) {
    toast(e.message, { type: 'error' });
  }
}
