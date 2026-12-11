// Add / edit a family financial adjustment for a rental month.
import * as store from '../data/store.js';
import {
  openSheet, esc, toast, confirmDialog, amountInputValue,
} from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { formatMoney, parseMoney } from '../core/money.js';
import { formatMonth, todayISO } from '../core/dates.js';
import { memberLabel } from '../core/shares.js';
import { ADJUSTMENT_TYPES, validateAdjustment, adjustmentTypeLabel } from '../core/settlement.js';

export function openAdjustment({ month, adjustment = null, preset = {} } = {}) {
  const members = store.getSettings().members;
  const isSystem = adjustment && !ADJUSTMENT_TYPES.some((t) => t.id === adjustment.type);
  const s = {
    type: adjustment?.type || preset.type || 'transfer',
    month: adjustment?.month || month,
    fromMemberId: adjustment?.fromMemberId ?? preset.fromMemberId ?? '',
    toMemberId: adjustment?.toMemberId ?? preset.toMemberId ?? '',
    amount: adjustment?.amount ?? preset.amount ?? null,
    reason: adjustment?.reason ?? preset.reason ?? '',
    notes: adjustment?.notes || '',
    date: adjustment?.date || todayISO(),
  };
  const typeInfo = () => ADJUSTMENT_TYPES.find((t) => t.id === s.type);
  const memberOptions = (selected, allowNone) => `${allowNone ? `<option value="" ${!selected ? 'selected' : ''}>${allowNone}</option>` : ''}${members.map((m) => `<option value="${esc(m.id)}" ${selected === m.id ? 'selected' : ''}>${esc(memberLabel(m))}</option>`).join('')}`;

  const sheet = openSheet({
    title: adjustment ? 'Edit Adjustment' : 'New Adjustment',
    full: true,
    rightLabel: isSystem ? '' : 'Save',
    body: '',
    foot: isSystem
      ? `<button class="btn danger" data-delete>${icon('trash')} Remove carried balance</button>`
      : `<button class="btn" data-save>${adjustment ? 'Save changes' : 'Add adjustment'}</button>${adjustment ? `<button class="btn danger mt8" data-delete>${icon('trash')} Remove adjustment</button>` : ''}`,
    onRight: () => save(),
    onMount(api) {
      draw();
      api.body.addEventListener('change', (e) => {
        const t = e.target;
        if (t.matches('[data-type]')) {
          s.type = t.value;
          const info = typeInfo();
          if (info.from === 'none') s.fromMemberId = '';
          if (info.to === 'none') s.toMemberId = '';
          draw();
          return;
        }
        if (t.matches('[data-from]')) s.fromMemberId = t.value;
        if (t.matches('[data-to]')) s.toMemberId = t.value;
        if (t.matches('[data-month]') && /^\d{4}-\d{2}$/.test(t.value)) s.month = t.value;
        if (t.matches('[data-date]')) s.date = t.value;
        preview();
      });
      api.body.addEventListener('input', (e) => {
        const t = e.target;
        if (t.matches('[data-amount]')) s.amount = parseMoney(t.value);
        if (t.matches('[data-reason]')) s.reason = t.value;
        if (t.matches('[data-notes]')) s.notes = t.value;
        preview();
      });
      api.q('[data-save]')?.addEventListener('click', save);
      api.q('[data-delete]')?.addEventListener('click', remove);
    },
  });

  function draw() {
    if (isSystem) {
      sheet.setBody(`
        <div class="card mt8"><div class="chart-title">${esc(adjustmentTypeLabel(adjustment.type))}</div>
        <p class="small muted" style="margin:6px 0 0">${esc(adjustment.reason)} · ${esc(formatMoney(adjustment.amount))} · ${esc(memberLabel(members.find((m) => m.id === (adjustment.fromMemberId || adjustment.toMemberId))))}</p></div>
        <p class="section-foot">Carried balances are created in pairs (one in each month). Removing it removes both entries and returns the balance to its original month.</p>`);
      return;
    }
    const info = typeInfo();
    sheet.setBody(`
      <p class="form-caption">Adjustment</p>
      <div class="form-group">
        <div class="field"><label>Type</label><select data-type>${ADJUSTMENT_TYPES.map((t) => `<option value="${t.id}" ${s.type === t.id ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select></div>
        <div class="field"><label>Rental month</label><input type="month" data-month value="${esc(s.month)}" /></div>
      </div>
      <p class="form-foot">${esc(info.hint)}</p>

      <p class="form-caption">Family members</p>
      <div class="form-group">
        ${info.from !== 'none' ? `<div class="field"><label>Deduct from</label><select data-from>${memberOptions(s.fromMemberId, info.from === 'optional' ? 'Nobody (funded separately)' : 'Choose member')}</select></div>` : ''}
        ${info.to !== 'none' ? `<div class="field"><label>Credit to</label><select data-to>${memberOptions(s.toMemberId, info.to === 'optional' ? 'Nobody' : 'Choose member')}</select></div>` : ''}
        <div class="field"><label for="adj-amt">Amount</label><input id="adj-amt" data-amount inputmode="decimal" placeholder="0" value="${esc(amountInputValue(s.amount))}" /><span class="suffix">EGP</span></div>
      </div>
      <div class="card mt12 small" data-preview style="line-height:1.5"></div>

      <p class="form-caption">Details</p>
      <div class="form-group">
        <div class="field"><label for="adj-reason">Reason</label><input id="adj-reason" data-reason placeholder="e.g. Loan repayment" value="${esc(s.reason)}" /></div>
        <div class="field"><label for="adj-date">Date</label><input id="adj-date" type="date" data-date value="${esc(s.date)}" /></div>
        <div class="field-block"><label for="adj-notes">Private notes (optional)</label><textarea id="adj-notes" data-notes rows="2" placeholder="Not shared unless you choose to include notes">${esc(s.notes)}</textarea></div>
      </div>
      <p class="form-foot">The original ownership-based shares are never changed — adjustments are kept separately and only affect the net amount payable for ${esc(formatMonth(s.month, 'long'))}.</p>`);
    preview();
  }

  function preview() {
    const el = sheet.q('[data-preview]');
    if (!el) return;
    const name = (id) => memberLabel(members.find((m) => m.id === id));
    const amt = Number.isInteger(s.amount) && s.amount > 0 ? formatMoney(s.amount) : 'EGP 0';
    const parts = [];
    if (s.fromMemberId) parts.push(`<b>${esc(name(s.fromMemberId))}</b> <span class="red">−${esc(amt)}</span>`);
    if (s.toMemberId) parts.push(`<b>${esc(name(s.toMemberId))}</b> <span class="green">+${esc(amt)}</span>`);
    let effect = 'Choose who is affected.';
    if (s.fromMemberId && s.toMemberId) effect = 'Moved between family members — total rent and total payable stay the same.';
    else if (s.fromMemberId) effect = 'Reduces the total payable to the family (e.g. a cost or a debt owed to you). Tracked separately from rent.';
    else if (s.toMemberId) effect = 'Adds to the total payable, funded separately from rent. Tracked separately.';
    el.innerHTML = `${parts.join(' &nbsp;·&nbsp; ') || ''}${parts.length ? '<br>' : ''}<span class="muted">${esc(effect)}</span>`;
  }

  async function save() {
    const input = { ...s, id: adjustment?.id, fromMemberId: s.fromMemberId || null, toMemberId: s.toMemberId || null };
    const errors = validateAdjustment(input, members);
    if (errors.length) {
      toast(errors[0], { type: 'error' });
      return;
    }
    try {
      await store.saveAdjustment(input);
      sheet.close();
      toast(adjustment ? 'Adjustment updated' : `Adjustment added to ${formatMonth(input.month)}`);
    } catch (e) {
      toast(e.message, { type: 'error' });
    }
  }

  async function remove() {
    const ok = await confirmDialog({
      title: isSystem ? 'Remove carried balance?' : 'Remove this adjustment?',
      message: 'The net payable amounts will be recalculated. The activity log keeps a record.',
      confirmText: 'Remove',
      destructive: true,
    });
    if (!ok) return;
    try {
      await store.deleteAdjustment(adjustment.id);
      sheet.close();
      toast('Adjustment removed');
    } catch (e) {
      toast(e.message, { type: 'error' });
    }
  }

  return sheet;
}
