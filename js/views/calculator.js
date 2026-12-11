// Inheritance calculator: splits any amount by the family's confirmed parts.
// Standalone — nothing here is saved or affects rental records.
import * as store from '../data/store.js';
import { memberName, partsLabel } from '../core/calc.js';
import { parseMoney, splitByWeights, formatMoney, formatParts } from '../core/money.js';
import { esc, amount, toast, liveAmount } from '../ui/ui.js';
import { icon } from '../ui/icons.js';

let value = '';

function results(members) {
  const total = parseMoney(value);
  const valid = Number.isInteger(total) && total > 0;
  const shares = valid ? splitByWeights(total, members.map((m) => m.weight || 0)) : members.map(() => 0);
  return { valid, total, shares };
}

function rowsHtml(members) {
  const { valid, shares } = results(members);
  return members.map((m, i) => `
    <div class="row">
      <span class="avatar">${esc((memberName(m)[0] || '?').toUpperCase())}</span>
      <div class="row-main"><div class="row-title">${esc(memberName(m))}${m.isMe ? ' <span style="color:var(--ink-3);font-weight:500">(you)</span>' : ''}</div><div class="row-sub">${esc(partsLabel(m, members))}</div></div>
      <div class="row-end"><div class="row-amount${valid ? '' : ' muted'}">${esc(amount(shares[i]))}</div></div>
    </div>`).join('');
}

export function render() {
  const { members } = store.getState().settings;
  return `
    <header class="page-head"><h1>Calculator</h1></header>
    <p class="foot-note" style="margin:-10px 4px 20px">Splits any amount by your family's shares. Nothing is saved.</p>
    <label class="field"><span>Amount</span>
      <div class="money-field"><span class="cur">EGP</span><input class="input" data-calc inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(value)}" /></div>
    </label>
    <div class="list" data-results>${rowsHtml(members)}</div>
    <div class="btn-row" style="margin-top:18px">
      <button class="btn soft" data-act="reset">Reset</button>
      <button class="btn primary" data-act="share">${icon('share')}Share</button>
    </div>`;
}

export function mount(root) {
  const input = root.querySelector('[data-calc]');
  liveAmount(input);
  input.addEventListener('input', () => {
    value = input.value;
    root.querySelector('[data-results]').innerHTML = rowsHtml(store.getState().settings.members);
  });
}

export function shareText(members, total) {
  const shares = splitByWeights(total, members.map((m) => m.weight || 0));
  const sumParts = members.reduce((s, m) => s + (m.weight || 0), 0);
  return [
    'Inheritance calculation',
    `Amount: ${formatMoney(total)}`,
    '',
    ...members.map((m, i) => `${memberName(m)} (${formatParts(m.weight)}/${formatParts(sumParts)}): ${formatMoney(shares[i])}`),
  ].join('\n');
}

export const actions = {
  reset: () => {
    value = '';
    const input = document.querySelector('[data-calc]');
    input.value = '';
    document.querySelector('[data-results]').innerHTML = rowsHtml(store.getState().settings.members);
    input.focus();
  },
  share: async () => {
    const { members } = store.getState().settings;
    const { valid, total } = results(members);
    if (!valid) {
      toast('Enter an amount first.', { error: true });
      return;
    }
    const text = shareText(members, total);
    if (navigator.share) {
      try {
        await navigator.share({ text });
        return;
      } catch (e) {
        if (e?.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      toast('Copied. Paste it in WhatsApp.');
    } catch {
      toast('Sharing is not available here.', { error: true });
    }
  },
};
