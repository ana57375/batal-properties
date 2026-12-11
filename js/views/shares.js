// Shares tab: rental months to settle, family balances across months, recent transfers.
import { esc, moneyHtml, moneySmall } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { formatMoney } from '../core/money.js';
import { formatMonth, formatDate } from '../core/dates.js';
import {
  memberLabel, shareFraction, sharePercent, OTHERS_ID, RELATION_LABELS,
} from '../core/shares.js';
import { familyBalances, settlementMonths, monthSettlement } from '../core/settlement.js';
import { page, memberAvatar, rerenderView } from './components.js';
import { openTransfer, reverseTransferFlow } from './transferSheet.js';
import { openShareDistribution } from './shareDistribution.js';
import { statusPillHtml, defaultSettlementMonth } from './settlement.js';

const ui = { showAllMonths: false };

function render(params, { state, settings, today }) {
  const members = settings.members;
  const fam = familyBalances(state, settings, today);
  const months = settlementMonths(state, today).map((m) => fam.perMonth.find((x) => x.month === m) || monthSettlement(state, settings, m, today))
    .filter((s) => s.status !== 'empty');
  const shown = ui.showAllMonths ? months : months.slice(0, 8);
  const hasOthers = fam.byMember[OTHERS_ID].original > 0;
  const list = hasOthers ? [...members, { id: OTHERS_ID }] : members;
  const right = `
    <button class="nav-btn round" data-action="open-calculator" aria-label="Calculator">${icon('calculator')}</button>
    <button class="nav-btn round" data-href="family" aria-label="Family settings">${icon('gear')}</button>`;
  const focus = defaultSettlementMonth(state, settings, today);
  const recentTransfers = state.transfers.slice(0, 8);
  const body = `
    ${!settings.distribution?.confirmed ? `<div class="banner warn mb12">${icon('alert')}<div>Confirm the family distribution in <a href="#family">Family & shares</a> before relying on these figures.</div></div>` : ''}
    <section class="hero">
      <div class="hero-label"><span>Payable to family · all months</span></div>
      <div class="hero-amount">${moneyHtml(fam.payable)}</div>
      <div class="hero-sub">Net amounts still to transfer to ${members.filter((m) => !m.isMe).map((m) => esc(memberLabel(m).split(' ')[0])).join(', ')}${hasOthers ? ' and co-owners' : ''}, each kept with its own rental month${fam.heldAhead ? `. ${esc(formatMoney(fam.heldAhead))} more is held from rent paid in advance.` : ''}</div>
      <div class="share-bar" style="margin-top:16px">${members.map((m, i) => `<span class="sw-${i}" style="flex:${m.weight}"></span>`).join('')}</div>
      <div class="share-legend" style="color:var(--hero-ink-2)">${members.map((m, i) => `<span><i class="sw-${i}"></i>${esc(memberLabel(m).split(' ')[0])} ${esc(shareFraction(m, members))}</span>`).join('')}</div>
      <div class="hero-actions">
        <button class="btn-hero" data-href="settlement/${esc(focus)}">${icon('calendar')} Monthly Settlement</button>
        <button class="btn-hero ghost" data-share-dist aria-label="Share distribution statement">${icon('share')}</button>
      </div>
    </section>

    <div class="section">
      <div class="section-head"><h2 class="section-title">Rental months</h2>${months.length > 8 ? `<button class="section-link" data-toggle-months>${ui.showAllMonths ? 'Show less' : `Show all ${months.length}`}</button>` : ''}</div>
      <div class="list">
        ${shown.length ? shown.map((s) => `
          <button class="row" data-href="settlement/${esc(s.month)}">
            <div class="row-main"><div class="row-title">${esc(formatMonth(s.month, 'long'))}</div>
              <div class="row-sub">Collected ${esc(formatMoney(s.collected))}${s.outstanding ? ` of ${esc(formatMoney(s.expected, { currency: false }))}` : ''}${s.adjustments.length ? ` · ${s.adjustments.length} adjustment${s.adjustments.length === 1 ? '' : 's'}` : ''}${s.totals.remaining ? (s.status === 'ahead' ? ` · ${esc(formatMoney(s.totals.remaining))} held` : ` · <span style="color:var(--orange)">${esc(formatMoney(s.totals.remaining))} to pay</span>`) : ''}</div></div>
            <div class="row-value">${statusPillHtml(s.status)}</div>
            <span class="row-chev">${icon('chevronRight')}</span>
          </button>`).join('') : '<div class="row"><div class="row-main"><div class="row-sub">Months appear here once rent is expected or received.</div></div></div>'}
      </div>
      <p class="section-foot">Each rental month is settled on its own — rent paid late or transferred later stays with the month it belongs to.</p>
    </div>

    <div class="section">
      <div class="section-head"><h2 class="section-title">Family members</h2><button class="section-link" data-transfer>Record transfer</button></div>
      ${list.map((m) => {
    const b = fam.byMember[m.id];
    const isOthers = m.id === OTHERS_ID;
    return `<button class="member-card" data-href="member/${esc(m.id)}">
        <div class="member-top">
          ${memberAvatar(m, members)}
          <div class="row-main"><div class="member-name">${esc(memberLabel(m))}</div>
          <div class="member-share">${isOthers ? 'Outside the family' : `${esc(m.isMe ? 'You' : RELATION_LABELS[m.relation] || '')} · ${esc(shareFraction(m, members))} (${esc(sharePercent(m, members))})`}</div></div>
          <span class="row-chev">${icon('chevronRight')}</span>
        </div>
        <div class="member-grid">
          <div><div class="k">Original shares</div><div class="v">${moneySmall(b.original)}</div></div>
          <div><div class="k">Net payable</div><div class="v">${moneySmall(b.net)}</div></div>
          <div><div class="k">${m.isMe ? 'Kept by you' : 'Remaining'}</div><div class="v" style="color:${m.isMe ? 'var(--label)' : b.remaining > 0 ? 'var(--orange)' : 'var(--green)'}">${moneySmall(m.isMe ? b.net : b.remaining)}</div></div>
        </div>
        ${!m.isMe && b.monthsDue.length ? `<p class="small muted" style="margin:8px 0 0">Due for ${b.monthsDue.map((x) => esc(formatMonth(x.month))).join(', ')}</p>` : ''}
      </button>`;
  }).join('')}
    </div>

    <div class="section">
      <div class="section-head"><h2 class="section-title">Recent transfers</h2></div>
      <div class="list">
        ${recentTransfers.length ? recentTransfers.map((t) => {
    const m = t.memberId === OTHERS_ID ? { id: OTHERS_ID } : members.find((x) => x.id === t.memberId);
    return `<button class="row with-icon pay-row ${t.status === 'reversed' ? 'reversed' : ''}" data-transfer-id="${esc(t.id)}">
            ${memberAvatar(m || { id: 'x', name: '?' }, members, 32)}
            <div class="row-main"><div class="row-title">${esc(memberLabel(m))}</div><div class="row-sub">For ${esc(formatMonth(t.month))} · sent ${esc(formatDate(t.date))}${t.status === 'reversed' ? ' · Reversed' : ''}</div></div>
            <div class="amt">${esc(formatMoney(t.amount))}</div>
          </button>`;
  }).join('') : '<div class="row"><div class="row-main"><div class="row-sub">No transfers recorded yet.</div></div></div>'}
      </div>
      <p class="section-foot">Transfers are tracked separately from rent, so nothing is counted twice.</p>
    </div>`;
  return page({ title: 'Shares', right, body });
}

function mount(root, params, c) {
  root.querySelector('[data-transfer]')?.addEventListener('click', () => openTransfer());
  root.querySelector('[data-share-dist]')?.addEventListener('click', () => openShareDistribution());
  root.querySelector('[data-toggle-months]')?.addEventListener('click', () => {
    ui.showAllMonths = !ui.showAllMonths;
    rerenderView(root, view, params, c);
  });
  root.querySelectorAll('[data-transfer-id]').forEach((b) => b.addEventListener('click', () => {
    const t = c.state.transfers.find((x) => x.id === b.dataset.transferId);
    if (t && t.status !== 'reversed') reverseTransferFlow(t);
  }));
}

const view = { render, mount };
export default view;
