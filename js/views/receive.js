// Quick Receive: record a rent payment in a few taps (also used to edit a payment).
import * as store from '../data/store.js';
import {
  openSheet, esc, toast, confirmDialog, amountInputValue, autosizeAmount,
} from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { formatMoney, parseMoney } from '../core/money.js';
import { formatMonth, formatDate, todayISO, monthOf } from '../core/dates.js';
import {
  monthOptions, defaultSelection, propertySnapshot, findPossibleDuplicates, OPENING,
} from '../core/ledger.js';
import {
  currentRent, typeLabel, perLabel, frequencyOf, frequencyLabel, chargeDueDate,
} from '../core/rent.js';
import { memberLabel } from '../core/shares.js';
import { propAvatar, statusPill, memberAvatar } from './components.js';
import { openShareDistribution } from './shareDistribution.js';
import { isMonthClosed, rentalMonthOf } from '../core/settlement.js';

function keyLabel(key) {
  return key === OPENING ? 'Prev. balance' : formatMonth(key);
}

export function openReceive({ propertyId = null, keys = null, editId = null } = {}) {
  const st = store.getState();
  const settings = st.settings;
  const today = todayISO();
  const editing = editId ? st.payments.find((p) => p.id === editId) : null;
  const active = st.properties.filter((p) => !p.archived);
  if (!editing && active.length === 0 && !propertyId) {
    toast('Add a property first', { type: 'error' });
    return null;
  }
  const s = {
    step: 'pick',
    propertyId: editing?.propertyId || propertyId || (active.length === 1 ? active[0].id : null),
    selected: new Set(),
    amount: null,
    touched: false,
    date: editing?.receivedDate || today,
    method: editing?.method || 'bank',
    reference: editing?.reference || '',
    note: editing?.note || '',
    options: [],
  };
  const grace = settings.reminders?.graceDays || 0;

  const sheet = openSheet({
    title: editing ? 'Edit Payment' : 'Receive Rent',
    full: true,
    onMount(api) {
      if (s.propertyId) selectProperty(s.propertyId, keys || (editing ? editing.allocations.map((a) => a.key) : null));
      else renderPick();
      api.body.addEventListener('click', onClick);
      api.body.addEventListener('input', onInput);
      api.body.addEventListener('change', onInput);
    },
  });

  function property() {
    return store.getState().properties.find((p) => p.id === s.propertyId);
  }

  function renderPick() {
    s.step = 'pick';
    const list = store.getState().properties
      .filter((p) => !p.archived)
      .map((p) => ({ p, snap: propertySnapshot(p, store.getState().payments, today, { graceDays: grace }) }))
      .sort((a, b) => (b.snap.overdue - a.snap.overdue) || (b.snap.outstanding - a.snap.outstanding) || a.p.name.localeCompare(b.p.name));
    sheet.setTitle('Receive Rent');
    sheet.setBody(`
      <p class="section-caption" style="margin-top:4px">Choose property</p>
      <div class="list">
        ${list.map(({ p, snap }) => `
          <button class="row with-icon" data-pick="${esc(p.id)}" style="min-height:64px">
            ${propAvatar(p.type).replace('prop-avatar', 'prop-avatar" style="width:36px;height:36px;font-size:19px;border-radius:10px')}
            <div class="row-main"><div class="row-title" style="font-weight:600">${esc(p.name)}</div><div class="row-sub">${esc(p.tenantName || typeLabel(p.type))} · ${esc(formatMoney(currentRent(p, today)))}${esc(perLabel(p))}</div></div>
            <div class="row-value">${snap.outstanding ? `<span class="amt" style="color:${snap.overdue ? 'var(--red)' : 'var(--label)'}">${esc(formatMoney(snap.outstanding))}</span><div class="small muted">${snap.overdue ? 'overdue' : 'due'}</div>` : statusPill('paid')}</div>
          </button>`).join('')}
      </div>`);
    const foot = sheet.el.querySelector('.sheet-foot');
    if (foot) foot.remove();
  }

  function selectProperty(id, presetKeys = null) {
    s.propertyId = id;
    s.step = 'form';
    if (!editing) {
      // Default to the method last used for this property (bank transfer otherwise).
      const last = store.getState().payments.find((x) => x.propertyId === id && x.status !== 'reversed');
      s.method = last?.method || 'bank';
    }
    const p = property();
    s.options = monthOptions(p, store.getState().payments, today, { excludePaymentId: editing?.id || null, futureMonths: Math.max(6, frequencyOf(p) * 2), graceDays: grace });
    const valid = new Set(s.options.map((o) => o.key));
    const preset = (presetKeys || []).filter((k) => valid.has(k));
    const open = s.options.filter((o) => !isMonthClosed(store.getState(), rentalMonthOf(o.key, p)));
    s.selected = new Set(preset.length ? preset : defaultSelection(open));
    if (editing) {
      s.amount = editing.amount;
      s.touched = true;
      for (const a of editing.allocations) if (!valid.has(a.key)) s.selected.add(a.key);
    } else {
      s.touched = false;
      s.amount = suggestedAmount();
    }
    renderForm();
  }

  function suggestedAmount() {
    const p = property();
    let total = 0;
    for (const o of s.options) if (s.selected.has(o.key)) total += o.outstanding > 0 ? o.outstanding : o.expected;
    return total || currentRent(p, today);
  }

  function chipsHtml() {
    return s.options.map((o) => {
      const on = s.selected.has(o.key);
      const state = o.outstanding === 0 ? 'paid' : o.overdue ? 'overdue' : '';
      const sub = o.outstanding === 0 ? 'Paid' : o.paid > 0 ? `${formatMoney(o.outstanding, { currency: false })} left` : formatMoney(o.outstanding, { currency: false });
      const isFuture = o.month && monthOf(o.due) > monthOf(today);
      const locked = isMonthClosed(store.getState(), rentalMonthOf(o.key, property()));
      if (locked) return `<button class="chip" data-locked="${esc(o.key)}" style="opacity:.5"><div class="c-top">${icon('lock')}${esc(keyLabel(o.key))}</div><div class="c-sub">Month closed</div></button>`;
      return `<button class="chip ${on ? 'on' : ''} ${state}" data-key="${esc(o.key)}">
        <div class="c-top">${on ? icon('checkCircle') : ''}${esc(keyLabel(o.key))}</div>
        <div class="c-sub">${esc(sub)}${o.overdue ? ' · late' : isFuture && o.outstanding ? ' · advance' : ''}</div>
      </button>`;
    }).join('');
  }

  function renderForm() {
    const p = property();
    const canChange = !editing && store.getState().properties.filter((x) => !x.archived).length > 1;
    sheet.setTitle(editing ? 'Edit Payment' : 'Receive Rent');
    sheet.setBody(`
      <div class="list"><div class="row with-icon">
        ${propAvatar(p.type).replace('prop-avatar', 'prop-avatar" style="width:36px;height:36px;font-size:19px;border-radius:10px')}
        <div class="row-main"><div class="row-title" style="font-weight:600">${esc(p.name)}</div><div class="row-sub">${esc(p.tenantName || typeLabel(p.type))} · ${frequencyOf(p) > 1 ? `${esc(frequencyLabel(p))} · ` : ''}due day ${p.dueDay}</div></div>
        ${canChange ? '<button class="link-btn" data-change>Change</button>' : ''}
      </div></div>

      <p class="section-caption" style="margin-top:18px">Rental month${s.options.length > 1 ? 's' : ''}</p>
      <div class="chips" data-chips>${chipsHtml()}</div>

      <div class="amount-input">
        <div class="ai-label">Amount received</div>
        <div class="ai-wrap"><span class="ai-cur">EGP</span><input data-amount inputmode="decimal" autocomplete="off" value="${esc(amountInputValue(s.amount))}" aria-label="Amount received" /></div>
        <div class="ai-hint" data-hint></div>
      </div>
      <div class="alloc-preview" data-preview></div>

      <div class="form-group mt16">
        <div class="field"><label for="rv-date">Received on</label><input id="rv-date" type="date" data-date value="${esc(s.date)}" max="${today}" /></div>
        <div class="field"><span class="f-label">Method</span>
          <div class="seg" style="margin-left:auto">
            <button class="${s.method === 'bank' ? 'on' : ''}" data-method="bank">Bank transfer</button>
            <button class="${s.method === 'cash' ? 'on' : ''}" data-method="cash">Cash</button>
          </div>
        </div>
        <div class="field"><label for="rv-ref">Reference</label><input id="rv-ref" data-ref placeholder="Optional" value="${esc(s.reference)}" autocomplete="off" /></div>
        <div class="field"><label for="rv-note">Note</label><input id="rv-note" data-note placeholder="Optional" value="${esc(s.note)}" /></div>
      </div>
      <p class="form-foot" data-shares></p>`);
    sheet.setFoot(`<button class="btn" data-confirm>${icon('check')} <span data-confirm-label></span></button>`);
    sheet.el.querySelector('[data-confirm]').addEventListener('click', confirm);
    autosizeAmount(sheet.q('[data-amount]'));
    updatePreview();
  }

  function updatePreview() {
    const p = property();
    const hint = sheet.q('[data-hint]');
    const prev = sheet.q('[data-preview]');
    const sharesEl = sheet.q('[data-shares]');
    const label = sheet.q('[data-confirm-label]');
    const btn = sheet.q('[data-confirm]');
    const sel = s.options.filter((o) => s.selected.has(o.key));
    const due = sel.reduce((a, o) => a + o.outstanding, 0);
    hint.textContent = sel.length
      ? `${due ? `Due ${formatMoney(due)}` : 'Already paid'} for ${sel.map((o) => keyLabel(o.key)).join(', ')}`
      : 'Select the month this payment is for';
    if (!Number.isInteger(s.amount) || s.amount <= 0) {
      prev.innerHTML = '';
      sharesEl.textContent = '';
      label.textContent = editing ? 'Save changes' : 'Confirm receipt';
      btn.disabled = true;
      return;
    }
    btn.disabled = false;
    label.textContent = `${editing ? 'Save' : 'Confirm'} · ${formatMoney(s.amount)}`;
    const res = store.previewPayment({ propertyId: p.id, amount: s.amount, keys: [...s.selected] }, editing?.id || null);
    if (!res) return;
    const parts = res.allocations.map((a) => {
      const o = s.options.find((x) => x.key === a.key);
      const outstanding = o ? o.outstanding : null;
      const tag = outstanding !== null && a.amount < outstanding ? ' (partial)' : a.key !== OPENING && monthOf(chargeDueDate(p, a.key)) > monthOf(today) ? ' (advance)' : '';
      return `<b>${esc(keyLabel(a.key))}</b> ${esc(formatMoney(a.amount))}${tag}`;
    });
    let extra = '';
    if (res.overpaid > 0) extra = `<br><span class="red">${esc(formatMoney(res.overpaid))} exceeds the remaining contract rent and will be kept as credit.</span>`;
    const remaining = due - res.allocations.filter((a) => s.selected.has(a.key)).reduce((x, a) => x + a.amount, 0);
    if (remaining > 0) extra += `<br>${esc(formatMoney(remaining))} will remain outstanding.`;
    prev.innerHTML = `Applied to: ${parts.join(' · ')}${extra}`;
    const members = store.getSettings().members;
    sharesEl.textContent = `Shares: ${members.map((m) => `${memberLabel(m)} ${formatMoney(res.shares.members[m.id], { currency: false })}`).join(' · ')}${res.shares.others ? ` · Co-owners ${formatMoney(res.shares.others, { currency: false })}` : ''}`;
  }

  function onClick(e) {
    const pick = e.target.closest('[data-pick]');
    if (pick) {
      selectProperty(pick.dataset.pick);
      return;
    }
    if (e.target.closest('[data-change]')) {
      renderPick();
      return;
    }
    if (e.target.closest('[data-locked]')) {
      toast('This rental month is closed. Reopen it in Monthly Settlement to record rent for it.', { type: 'error' });
      return;
    }
    const chip = e.target.closest('[data-key]');
    if (chip) {
      const k = chip.dataset.key;
      if (s.selected.has(k)) {
        if (s.selected.size > 1) s.selected.delete(k);
      } else s.selected.add(k);
      if (!s.touched) {
        s.amount = suggestedAmount();
        sheet.q('[data-amount]').value = amountInputValue(s.amount);
        autosizeAmount(sheet.q('[data-amount]'));
      }
      sheet.q('[data-chips]').innerHTML = chipsHtml();
      updatePreview();
      return;
    }
    const m = e.target.closest('[data-method]');
    if (m) {
      s.method = m.dataset.method;
      sheet.qa('[data-method]').forEach((b) => b.classList.toggle('on', b.dataset.method === s.method));
    }
  }

  function onInput(e) {
    const t = e.target;
    if (t.matches('[data-amount]')) {
      s.amount = parseMoney(t.value);
      s.touched = true;
      autosizeAmount(t);
      updatePreview();
    } else if (t.matches('[data-date]')) s.date = t.value;
    else if (t.matches('[data-ref]')) s.reference = t.value;
    else if (t.matches('[data-note]')) s.note = t.value;
  }

  let saving = false;
  async function confirm() {
    if (saving) return;
    const btn = sheet.q('[data-confirm]');
    saving = true;
    btn.disabled = true;
    try {
      const input = {
        propertyId: s.propertyId,
        amount: s.amount,
        keys: [...s.selected],
        receivedDate: s.date,
        method: s.method,
        reference: s.reference,
        note: s.note,
      };
      if (!Number.isInteger(input.amount) || input.amount <= 0) throw new Error('Enter the amount received.');
      if (!input.receivedDate) throw new Error('Enter the date received.');
      const preview = store.previewPayment(input, editing?.id || null);
      const dups = findPossibleDuplicates(store.getState().payments, { ...input, allocations: preview?.allocations || [] }, { excludeId: editing?.id || null });
      if (dups.length) {
        const d = dups[0];
        const ok = await confirmDialog({
          title: 'Possible duplicate',
          message: `${d.reason}: ${formatMoney(d.payment.amount)} recorded on ${formatDate(d.payment.receivedDate)}${d.payment.reference ? ` (ref ${d.payment.reference})` : ''}.\n\nRecord this payment anyway?`,
          confirmText: 'Record Anyway',
        });
        if (!ok) return;
      }
      if (editing) {
        await store.updatePayment(editing.id, input);
        sheet.close();
        toast('Payment updated');
      } else {
        const pay = await store.recordPayment(input);
        renderSuccess(pay);
      }
    } catch (err) {
      toast(err.message, { type: 'error' });
    } finally {
      saving = false;
      if (btn.isConnected) btn.disabled = false;
    }
  }

  function renderSuccess(pay) {
    const p = property();
    const members = store.getSettings().members;
    const unbacked = store.getSettings().backup?.paymentsSinceBackup || 0;
    sheet.setTitle('Payment Recorded');
    sheet.setLeft('Done');
    sheet.setBody(`
      <div class="success">
        <div class="s-icon">${icon('check')}</div>
        <h2>${esc(formatMoney(pay.amount))}</h2>
        <p>received · ${esc(p.name)}</p>
        <p>Rent for ${esc(pay.allocations.map((a) => keyLabel(a.key)).join(', '))} · received ${esc(formatDate(pay.receivedDate))}</p>
      </div>
      <p class="section-caption mt16">Original family shares</p>
      <div class="list">
        ${members.map((m) => `<div class="row with-icon">${memberAvatar(m, members, 30)}<div class="row-main"><div class="row-title">${esc(memberLabel(m))}</div></div><div class="row-value strong">${esc(formatMoney(pay.shares.members[m.id]))}</div></div>`).join('')}
        ${pay.shares.others ? `<div class="row"><div class="row-main"><div class="row-title">Co-owners outside the family</div></div><div class="row-value strong">${esc(formatMoney(pay.shares.others))}</div></div>` : ''}
      </div>
      ${unbacked ? `<button class="banner warn mt16" data-backup style="width:100%;text-align:left">${icon('backup')}<div><b>${unbacked} payment${unbacked === 1 ? '' : 's'} not backed up.</b> Tap to save a backup to Files.</div></button>` : ''}`);
    sheet.setFoot(`
      <button class="btn whatsapp" data-share-wa>${icon('message')} Share on WhatsApp</button>
      <div class="btn-row mt8"><button class="btn gray sm" data-undo>${icon('undo')} Undo</button><button class="btn secondary sm" data-done>Done</button></div>`);
    sheet.q('[data-share-wa]').addEventListener('click', () => {
      sheet.close();
      const months = [...new Set(pay.allocations.map((a) => rentalMonthOf(a.key, p)))];
      // One rental month → share that month's distribution; several months → share this payment.
      const scope = months.length === 1 ? { type: 'month', month: months[0] } : { type: 'payment', paymentId: pay.id };
      setTimeout(() => openShareDistribution({ scope }), 200);
    });
    sheet.q('[data-done]').addEventListener('click', () => sheet.close());
    sheet.q('[data-backup]')?.addEventListener('click', () => {
      sheet.close();
      location.hash = 'backup';
    });
    sheet.q('[data-undo]').addEventListener('click', async () => {
      try {
        await store.undoPayment(pay.id);
        sheet.close();
        toast('Payment removed');
      } catch (err) {
        toast(err.message, { type: 'error' });
      }
    });
  }

  return sheet;
}
