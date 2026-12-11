// Shares tab: family distribution overview.
import { esc, moneyHtml, moneySmall } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { formatMoney } from '../core/money.js';
import {
  addMonths, formatMonth, formatDate, monthOf, yearOf,
} from '../core/dates.js';
import { inPeriod, isActivePayment } from '../core/ledger.js';
import {
  memberBalances, memberLabel, shareFraction, sharePercent, shareTotals, OTHERS_ID, RELATION_LABELS,
} from '../core/shares.js';
import { page, memberAvatar, rerenderView } from './components.js';
import { openTransfer, reverseTransferFlow } from './transferSheet.js';
import { coveredText } from './payments.js';
import { openShareDistribution } from './shareDistribution.js';

const ui = { type: 'month', month: null, year: null };

function render(params, { state, settings, today }) {
  if (!ui.month) ui.month = monthOf(today);
  if (!ui.year) ui.year = yearOf(today);
  const members = settings.members;
  const period = ui.type === 'month' ? { type: 'month', month: ui.month } : ui.type === 'year' ? { type: 'year', year: ui.year } : { type: 'all' };
  const bal = memberBalances(state.payments, state.transfers, members);
  const inPer = shareTotals(state.payments, members, (p) => inPeriod(p.receivedDate, period));
  const hasOthers = bal.byMember[OTHERS_ID].entitled > 0;
  const list = hasOthers ? [...members, { id: OTHERS_ID }] : members;
  const right = `
    <button class="nav-btn round" data-action="open-calculator" aria-label="Calculator">${icon('calculator')}</button>
    <button class="nav-btn round" data-href="family" aria-label="Family settings">${icon('gear')}</button>`;
  const recentPays = state.payments.filter(isActivePayment).slice(0, 6);
  const recentTransfers = state.transfers.slice(0, 8);
  const periodText = period.type === 'month' ? formatMonth(period.month, 'long') : period.type === 'year' ? String(period.year) : 'All time';
  const body = `
    ${!settings.distribution?.confirmed ? `<div class="banner warn mb12">${icon('alert')}<div>Confirm the family distribution in <a href="#family">Family & shares</a> before relying on these figures.</div></div>` : ''}
    <section class="hero">
      <div class="hero-label"><span>Payable to family</span></div>
      <div class="hero-amount">${moneyHtml(bal.payable)}</div>
      <div class="hero-sub">Collected rent not yet transferred to ${members.filter((m) => !m.isMe).map((m) => esc(memberLabel(m).split(' ')[0])).join(', ')}</div>
      <div class="hero-meta" style="margin-top:8px"><span>Received · ${esc(periodText)}</span><b>${esc(formatMoney(inPer.total))}</b></div>
      <div class="share-bar" style="margin-top:16px">${members.map((m, i) => `<span class="sw-${i}" style="flex:${m.weight}"></span>`).join('')}</div>
      <div class="share-legend" style="color:var(--hero-ink-2)">${members.map((m, i) => `<span><i class="sw-${i}"></i>${esc(memberLabel(m).split(' ')[0])} ${esc(shareFraction(m, members))}</span>`).join('')}</div>
      <div class="hero-actions"><button class="btn-hero" data-transfer>${icon('transfer')} Record Transfer</button><button class="btn-hero ghost" data-share-dist aria-label="Share distribution statement">${icon('share')}</button></div>
    </section>

    <div class="period mt16">
      <div class="seg">${['month', 'year', 'all'].map((t) => `<button class="${ui.type === t ? 'on' : ''}" data-period="${t}">${t === 'all' ? 'All' : t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div>
      <div class="stepper">
        <button data-step="-1" ${period.type === 'all' ? 'disabled' : ''} aria-label="Previous">${icon('chevronLeft')}</button>
        <span class="stepper-label">${period.type === 'month' ? formatMonth(period.month) : period.type === 'year' ? period.year : 'All time'}</span>
        <button data-step="1" ${period.type === 'all' || (period.type === 'month' && ui.month >= monthOf(today)) || (period.type === 'year' && ui.year >= yearOf(today)) ? 'disabled' : ''} aria-label="Next">${icon('chevronRight')}</button>
      </div>
    </div>

    ${list.map((m) => {
    const b = bal.byMember[m.id];
    const isOthers = m.id === OTHERS_ID;
    const share = isOthers ? inPer.others : inPer.members[m.id];
    return `<button class="member-card" data-href="member/${esc(m.id)}">
        <div class="member-top">
          ${memberAvatar(m, members)}
          <div class="row-main"><div class="member-name">${esc(memberLabel(m))}</div>
          <div class="member-share">${isOthers ? 'Outside the family' : `${esc(m.isMe ? 'You' : RELATION_LABELS[m.relation] || '')} · ${esc(shareFraction(m, members))} (${esc(sharePercent(m, members))})`}</div></div>
          <span class="row-chev">${icon('chevronRight')}</span>
        </div>
        <div class="member-grid">
          <div><div class="k">${esc(period.type === 'all' ? 'Share' : `Share · ${period.type === 'month' ? formatMonth(period.month) : period.year}`)}</div><div class="v">${moneySmall(share)}</div></div>
          <div><div class="k">Total entitled</div><div class="v">${moneySmall(b.entitled)}</div></div>
          <div><div class="k">${m.isMe ? 'Kept by you' : 'Balance due'}</div><div class="v" style="color:${m.isMe ? 'var(--label)' : b.remaining > 0 ? 'var(--orange)' : 'var(--green)'}">${moneySmall(m.isMe ? b.entitled : b.remaining)}</div></div>
        </div>
      </button>`;
  }).join('')}

    <div class="section">
      <div class="section-head"><h2 class="section-title">Latest splits</h2><button class="section-link" data-share-dist2>Share on WhatsApp</button></div>
      <div class="list">
        ${recentPays.length ? recentPays.map((p) => {
    const prop = state.properties.find((x) => x.id === p.propertyId);
    return `<div class="row"><div class="row-main">
            <div class="row-title">${esc(prop?.name || 'Property')} · ${esc(formatMoney(p.amount))}</div>
            <div class="row-sub">${esc(formatDate(p.receivedDate))} · ${esc(coveredText(p))}</div>
            <div class="row-sub">${members.map((m) => `${esc(memberLabel(m).split(' ')[0])} ${esc(formatMoney(p.shares?.members?.[m.id] || 0, { currency: false }))}`).join(' · ')}${p.shares?.others ? ` · Co-owners ${esc(formatMoney(p.shares.others, { currency: false }))}` : ''}</div>
          </div></div>`;
  }).join('') : '<div class="row"><div class="row-main"><div class="row-sub">Shares appear here as soon as rent is received.</div></div></div>'}
      </div>
    </div>

    <div class="section">
      <div class="section-head"><h2 class="section-title">Transfers</h2></div>
      <div class="list">
        ${recentTransfers.length ? recentTransfers.map((t) => {
    const m = t.memberId === OTHERS_ID ? { id: OTHERS_ID } : members.find((x) => x.id === t.memberId);
    return `<button class="row with-icon pay-row ${t.status === 'reversed' ? 'reversed' : ''}" data-transfer-id="${esc(t.id)}">
            ${memberAvatar(m || { id: 'x', name: '?' }, members, 32)}
            <div class="row-main"><div class="row-title">${esc(memberLabel(m))}</div><div class="row-sub">${esc(formatDate(t.date))} · ${t.method === 'cash' ? 'Cash' : 'Bank'}${t.reference ? ` · ${esc(t.reference)}` : ''}${t.status === 'reversed' ? ' · Reversed' : ''}</div></div>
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
  root.querySelector('[data-share-dist2]')?.addEventListener('click', () => openShareDistribution());
  root.querySelectorAll('[data-period]').forEach((b) => b.addEventListener('click', () => {
    ui.type = b.dataset.period;
    rerenderView(root, view, params, c);
  }));
  root.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => {
    const d = Number(b.dataset.step);
    if (ui.type === 'month') ui.month = addMonths(ui.month, d);
    else if (ui.type === 'year') ui.year += d;
    rerenderView(root, view, params, c);
  }));
  root.querySelectorAll('[data-transfer-id]').forEach((b) => b.addEventListener('click', () => {
    const t = c.state.transfers.find((x) => x.id === b.dataset.transferId);
    if (t && t.status !== 'reversed') reverseTransferFlow(t);
  }));
}

const view = { render, mount };
export default view;
