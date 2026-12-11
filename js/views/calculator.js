// Standalone distribution calculator.
import * as store from '../data/store.js';
import { openSheet, esc, autosizeAmount } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import {
  formatMoney, parseMoney, parsePercent,
} from '../core/money.js';
import {
  computeShares, memberLabel, shareFraction, sharePercent, sharesReconcile, weightsForProperty,
} from '../core/shares.js';
import { memberAvatar } from './components.js';

export function openCalculator() {
  const st = store.getState();
  const members = st.settings.members;
  const active = st.properties.filter((p) => !p.archived);
  const sheet = openSheet({
    title: 'Share Calculator',
    full: true,
    leftLabel: 'Done',
    body: `
      <div class="amount-input">
        <div class="ai-label">Amount</div>
        <div class="ai-wrap"><span class="ai-cur">EGP</span><input data-amount inputmode="decimal" placeholder="0" autocomplete="off" /></div>
      </div>
      <div class="form-group mt12">
        <div class="field"><label for="calc-own">Family ownership</label><input id="calc-own" data-own inputmode="decimal" value="100" /><span class="suffix">%</span></div>
        ${active.length ? `<div class="field"><label for="calc-prop">Use settings of</label><select id="calc-prop" data-prop><option value="">Confirmed family shares</option>${active.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></div>` : ''}
      </div>
      <div class="list mt16" data-results></div>
      <p class="section-foot" data-check></p>
      <p class="section-foot">Rounding: each share is calculated to the piaster; any leftover piaster goes to the largest remainder so the parts always add up exactly.</p>`,
    onMount(api) {
      let lastProp = '';
      const update = () => {
        const amount = parseMoney(api.q('[data-amount]').value) || 0;
        const propId = api.q('[data-prop]')?.value || '';
        const prop = propId ? st.properties.find((p) => p.id === propId) : null;
        if (propId !== lastProp) {
          api.q('[data-own]').value = String(((prop?.ownership?.familyBp) ?? 10000) / 100);
          lastProp = propId;
        }
        const familyBp = parsePercent(api.q('[data-own]').value);
        const own = Number.isInteger(familyBp) && familyBp <= 10000 ? familyBp : 10000;
        const virtual = { ownership: { familyBp: own, scheme: prop?.ownership?.scheme || 'default', weights: prop?.ownership?.weights || {} } };
        const shares = computeShares(amount, virtual, members);
        const weights = weightsForProperty(virtual, members);
        const totalW = weights.reduce((a, b) => a + b, 0);
        api.q('[data-results]').innerHTML = members.map((m, i) => `
          <div class="row with-icon">
            ${memberAvatar(m, members, 32)}
            <div class="row-main"><div class="row-title">${esc(memberLabel(m))}</div>
              <div class="row-sub">${prop?.ownership?.scheme === 'custom' ? `${weights[i] / 100}/${totalW / 100} parts` : `${esc(shareFraction(m, members))} · ${esc(sharePercent(m, members))}`}</div></div>
            <div class="row-value strong">${esc(formatMoney(shares.members[m.id], { decimals: 'always' }))}</div>
          </div>`).join('') + (shares.others ? `
          <div class="row with-icon">${memberAvatar({ id: 'others', name: 'Other co-owners' }, members, 32)}
            <div class="row-main"><div class="row-title">Other co-owners</div><div class="row-sub">${(10000 - own) / 100}% outside the family</div></div>
            <div class="row-value strong">${esc(formatMoney(shares.others, { decimals: 'always' }))}</div></div>` : '');
        const ok = sharesReconcile(amount, shares);
        api.q('[data-check]').innerHTML = amount ? `${ok ? `<span class="green">${icon('checkCircle')}</span>` : ''} Total ${esc(formatMoney(amount, { decimals: 'always' }))} · parts add up exactly` : '';
      };
      api.body.addEventListener('input', (e) => {
        if (e.target.matches('[data-amount]')) autosizeAmount(e.target);
        update();
      });
      autosizeAmount(api.q('[data-amount]'));
      api.body.addEventListener('change', update);
      update();
      setTimeout(() => api.q('[data-amount]').focus(), 450);
    },
  });
  return sheet;
}
