// Family members & confirmed distribution (used by Settings and Setup).
import * as store from '../data/store.js';
import { esc, toast, actionSheet } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { parseParts, formatParts } from '../core/money.js';
import { formatDate } from '../core/dates.js';
import {
  memberLabel, shareFraction, sharePercent, validateMembers, RELATION_LABELS,
} from '../core/shares.js';
import { page } from './components.js';

export const CONFIRM_TEXT = 'I confirm that these shares reflect our actual ownership and the distribution we have agreed for the rental income.';

export const DISCLAIMER = 'The default 2 : 2 : 1 : 1 split follows the Islamic rule that a son receives twice a daughter’s share when the children are the only heirs to the residue. It does not apply automatically: for example, a surviving spouse or parent, other heirs, a will, a gift, or a different ownership arrangement changes the shares. Please confirm your actual shares (with a qualified scholar or lawyer if needed). This app is a record-keeping tool, not religious or legal advice.';

/** Form fragment for names + share parts (shared with Setup). */
export function membersFormHtml(members, { showGender = true } = {}) {
  return `<div data-members-form>
    <div class="form-group">
      ${members.map((m) => `
        <div class="field-block" data-member-row="${m.id}">
          <label for="mn-${m.id}">${esc(m.isMe ? 'Your name' : `${RELATION_LABELS[m.relation]}${m.id === 'sister1' ? ' 1' : m.id === 'sister2' ? ' 2' : ''}’s name`)}</label>
          <input id="mn-${m.id}" data-name="${m.id}" value="${esc(m.name)}" placeholder="Full name" autocomplete="off" />
          <div style="display:flex;align-items:center;gap:10px;margin-top:10px">
            ${showGender ? `<div class="seg" data-gender="${m.id}"><button type="button" class="${m.gender === 'male' ? 'on' : ''}" data-val="male">Male</button><button type="button" class="${m.gender === 'female' ? 'on' : ''}" data-val="female">Female</button></div>` : ''}
            <span class="small muted" style="margin-left:auto">Share parts</span>
            <input data-parts="${m.id}" inputmode="decimal" value="${esc(formatParts(m.weight))}" style="width:72px;text-align:center" />
          </div>
        </div>`).join('')}
    </div>
    <div class="card mt12" data-share-preview></div>
  </div>`;
}

export function readMembersForm(root, members) {
  return members.map((m) => {
    const g = root.querySelector(`[data-gender="${m.id}"] .on`);
    return {
      ...m,
      name: root.querySelector(`[data-name="${m.id}"]`).value.trim(),
      weight: parseParts(root.querySelector(`[data-parts="${m.id}"]`).value) ?? -1,
      gender: g ? g.dataset.val : m.gender,
    };
  });
}

export function sharePreviewHtml(members) {
  const valid = members.every((m) => Number.isInteger(m.weight) && m.weight >= 0) && members.some((m) => m.weight > 0);
  if (!valid) return '<p class="small red" style="margin:0">Enter a share for each member (0 or more).</p>';
  return `
    <div class="share-bar" style="margin-top:0">${members.map((m, i) => `<span class="sw-${i}" style="flex:${m.weight || 0.0001}"></span>`).join('')}</div>
    ${members.map((m, i) => `<div style="display:flex;justify-content:space-between;font-size:15px;padding:3px 0"><span><i class="sw-${i}" style="display:inline-block;width:9px;height:9px;border-radius:3px;margin-right:8px"></i>${esc(memberLabel(m))}</span><span class="num"><b>${esc(shareFraction(m, members))}</b> · ${esc(sharePercent(m, members))}</span></div>`).join('')}`;
}

export function bindMembersForm(scope, members) {
  // Listen on the form container itself so listeners disappear with the form.
  const root = scope.querySelector('[data-members-form]');
  if (!root) return;
  const update = () => {
    root.querySelector('[data-share-preview]').innerHTML = sharePreviewHtml(readMembersForm(root, members));
  };
  root.addEventListener('input', update);
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-gender] [data-val]');
    if (b) {
      b.parentElement.querySelectorAll('[data-val]').forEach((x) => x.classList.toggle('on', x === b));
      update();
    }
  });
  update();
}

function render(params, { settings }) {
  const d = settings.distribution || {};
  const body = `
    <p class="page-sub">These names appear across the app, in statements and PDFs. Each payment is split by these shares (or by a property’s custom shares).</p>
    ${membersFormHtml(settings.members)}
    <div class="notice">${icon('info')} ${esc(DISCLAIMER)}</div>
    <div class="form-group mt16"><label class="check-row"><input type="checkbox" data-confirm ${d.confirmed ? 'checked' : ''} /><span>${esc(CONFIRM_TEXT)}</span></label></div>
    ${d.confirmedAt ? `<p class="form-foot">Last confirmed ${esc(formatDate(d.confirmedAt.slice(0, 10)))}.</p>` : ''}
    <button class="btn mt16" data-save>Save & confirm</button>`;
  return page({ title: 'Family & Shares', back: { href: 'more', label: 'More' }, body });
}

function mount(root, params, { settings, state }) {
  bindMembersForm(root, settings.members);
  root.querySelector('[data-save]').addEventListener('click', async () => {
    const members = readMembersForm(root, settings.members);
    const errors = validateMembers(members);
    if (errors.length) {
      toast(errors[0], { type: 'error' });
      return;
    }
    if (!root.querySelector('[data-confirm]').checked) {
      toast('Tick the confirmation to save the distribution.', { type: 'error' });
      return;
    }
    const weightsChanged = members.some((m, i) => m.weight !== settings.members[i].weight);
    let recalc = false;
    if (weightsChanged && state.payments.length) {
      const choice = await actionSheet({
        title: 'Shares changed',
        message: 'Apply the new shares to future payments only, or re-split all past payments too?',
        actions: [{ label: 'Future payments only', value: 'future' }, { label: 'Recalculate all past payments', value: 'all', destructive: true }],
      });
      if (!choice) return;
      recalc = choice === 'all';
    }
    await store.saveDistribution({ members, statement: CONFIRM_TEXT, recalculatePast: recalc });
    toast('Family shares saved');
  });
}

export default { render, mount };
