// Family member profile with financial statement and PDF export.
import * as store from '../data/store.js';
import {
  esc, toast, actionSheet,
} from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { formatMoney } from '../core/money.js';
import {
  formatDate, formatMonth, monthOf, yearOf, todayISO,
} from '../core/dates.js';
import {
  memberBalances, memberLabel, memberMonthly, memberYearly, memberByProperty, memberStatement, shareFraction, sharePercent, OTHERS_ID, RELATION_LABELS,
} from '../core/shares.js';
import { buildReport } from '../core/reports.js';
import { reportToPdf } from '../ui/pdf.js';
import { fileReadySheet } from '../ui/share.js';
import { page, memberAvatar, rerenderView } from './components.js';
import { openTransfer, reverseTransferFlow } from './transferSheet.js';

const ui = { year: null, showAll: false };

export function safeFileName(s) {
  return String(s).replace(/[^\p{L}\p{N} ._-]+/gu, '-').replace(/-+/g, '-').replace(/^[-. ]+|[-. ]+$/g, '').slice(0, 80) || 'file';
}

function resolveMember(id, members) {
  if (id === OTHERS_ID) return { id: OTHERS_ID, name: 'Other co-owners', weight: 0 };
  return members.find((m) => m.id === id);
}

function render({ id }, { state, settings, today }) {
  const members = settings.members;
  const m = resolveMember(id, members);
  if (!m) return page({ title: 'Not found', back: { href: 'shares', label: 'Shares' }, body: '' });
  if (!ui.year) ui.year = yearOf(today);
  const bal = memberBalances(state.payments, state.transfers, members).byMember[m.id];
  const monthly = memberMonthly(m.id, state.payments, ui.year);
  const yearly = memberYearly(m.id, state.payments);
  const thisYear = yearly.find((y) => y.year === yearOf(today))?.amount || 0;
  const byProp = memberByProperty(m.id, state.payments, state.properties);
  const st = memberStatement(m.id, state.payments, state.transfers, state.properties);
  const entries = [...st.entries].reverse();
  const shown = ui.showAll ? entries : entries.slice(0, 12);
  const isOthers = m.id === OTHERS_ID;
  const name = memberLabel(m);
  const years = [...new Set([...yearly.map((y) => y.year), yearOf(today)])].sort();
  const body = `
    <div class="detail-hero">
      ${memberAvatar(m, members, 64)}
      <h1>${esc(name)}</h1>
      <p>${isOthers ? 'Co-owners outside the family' : `${esc(m.isMe ? 'You' : RELATION_LABELS[m.relation] || '')} · Confirmed share ${esc(shareFraction(m, members))} (${esc(sharePercent(m, members))})`}</p>
    </div>
    <div class="kv-grid">
      <div class="kv"><div class="k">Total entitlement</div><div class="v">${esc(formatMoney(bal.entitled))}</div></div>
      <div class="kv"><div class="k">Share in ${yearOf(today)}</div><div class="v">${esc(formatMoney(thisYear))}</div></div>
      ${m.isMe ? '' : `<div class="kv"><div class="k">Transferred</div><div class="v">${esc(formatMoney(bal.transferred))}</div></div>
      <div class="kv"><div class="k">Balance due</div><div class="v ${bal.remaining > 0 ? 'red' : 'green'}">${esc(formatMoney(bal.remaining))}</div></div>`}
    </div>
    <div class="quick-actions">
      ${m.isMe ? '' : `<button class="qa" data-transfer>${icon('transfer')}Record Transfer</button>`}
      <button class="qa" data-pdf>${icon('share')}Share Statement</button>
      <button class="qa" data-href="report/distribution?member=${esc(m.id)}">${icon('doc')}Full Statement</button>
    </div>

    <div class="section">
      <div class="section-head"><h2 class="section-title">Monthly income</h2>
        <div class="seg">${years.slice(-3).map((y) => `<button class="${y === ui.year ? 'on' : ''}" data-year="${y}">${y}</button>`).join('')}</div>
      </div>
      <div class="list">
        ${monthly.filter((r) => r.received > 0 || r.month <= monthOf(today)).filter((r) => r.received > 0).map((r) => `
          <div class="row"><div class="row-main"><div class="row-title">${esc(formatMonth(r.month, 'long'))}</div><div class="row-sub">Rent received ${esc(formatMoney(r.received))}</div></div><div class="row-value strong">${esc(formatMoney(r.amount))}</div></div>`).join('') || `<div class="row"><div class="row-main"><div class="row-sub">No rent received in ${ui.year}.</div></div></div>`}
        ${monthly.some((r) => r.received) ? `<div class="row"><div class="row-main"><div class="row-title" style="font-weight:600">Total ${ui.year}</div></div><div class="row-value strong">${esc(formatMoney(monthly.reduce((a, r) => a + r.amount, 0)))}</div></div>` : ''}
      </div>
    </div>

    ${yearly.length ? `<div class="section">
      <div class="section-head"><h2 class="section-title">Annual income</h2></div>
      <div class="list">${[...yearly].reverse().map((y) => `<div class="row"><div class="row-main"><div class="row-title">${y.year}${y.year === yearOf(today) ? ' (to date)' : ''}</div></div><div class="row-value strong">${esc(formatMoney(y.amount))}</div></div>`).join('')}</div>
    </div>` : ''}

    ${byProp.length ? `<div class="section">
      <div class="section-head"><h2 class="section-title">By property</h2></div>
      <div class="list">${byProp.map((x) => `<div class="row"><div class="row-main"><div class="row-title">${esc(x.property?.name || 'Deleted property')}</div><div class="row-sub">${x.count} payment${x.count === 1 ? '' : 's'} · rent ${esc(formatMoney(x.received))}</div></div><div class="row-value strong">${esc(formatMoney(x.amount))}</div></div>`).join('')}</div>
    </div>` : ''}

    <div class="section">
      <div class="section-head"><h2 class="section-title">Transactions</h2>${entries.length > 12 ? `<button class="section-link" data-toggle>${ui.showAll ? 'Show less' : `Show all ${entries.length}`}</button>` : ''}</div>
      <div class="list">
        ${shown.length ? shown.map((e) => `
          <${e.kind === 'transfer' ? `button data-transfer-id="${esc(e.ref)}"` : 'div'} class="row">
            <div class="row-main"><div class="row-title">${esc(e.kind === 'transfer' ? 'Transfer' : e.description.replace('Share of rent · ', ''))}</div>
            <div class="row-sub">${esc(formatDate(e.date))}${e.kind === 'share' ? ` · ${esc(formatMoney(e.gross))} received` : ` · ${esc(e.description.replace(/^Transfer /, ''))}`} · balance ${esc(formatMoney(e.balance))}</div></div>
            <div class="row-value"><span class="amt ${e.kind === 'share' ? 'pos' : ''}">${e.kind === 'share' ? '+' : '−'}${esc(formatMoney(e.credit || e.debit))}</span></div>
          </${e.kind === 'transfer' ? 'button' : 'div'}>`).join('') : '<div class="row"><div class="row-main"><div class="row-sub">No transactions yet.</div></div></div>'}
      </div>
      <p class="section-foot">Shares are credited when rent is actually received. ${m.isMe ? '' : 'Transfers reduce the balance due.'}</p>
    </div>`;
  return page({ title: name, back: { href: 'shares', label: 'Shares' }, body, largeTitle: false });
}

async function exportStatement(m) {
  const st = store.getState();
  const today = todayISO();
  const choice = await actionSheet({
    title: `Statement for ${memberLabel(m)}`,
    message: 'Choose the period. The PDF can be sent by WhatsApp, Mail or saved to Files.',
    actions: [
      { label: 'All time', value: 'all' },
      { label: `This year (${yearOf(today)})`, value: 'year' },
      { label: 'This month', value: 'month' },
    ],
  });
  if (!choice) return;
  const filters = { memberId: m.id, to: monthOf(today) };
  if (choice === 'year') filters.from = `${yearOf(today)}-01`;
  if (choice === 'month') filters.from = monthOf(today);
  const report = buildReport('distribution', st, st.settings, filters, today);
  toast('Preparing PDF…');
  const blob = await reportToPdf(report);
  const filename = `${safeFileName(`Statement ${memberLabel(m)} ${choice === 'all' ? 'all-time' : choice === 'year' ? yearOf(today) : monthOf(today)}`)}.pdf`;
  fileReadySheet({
    blob,
    filename,
    title: 'Statement PDF',
    icon: 'doc',
    heading: 'Statement ready',
    description: `Share it with ${memberLabel(m)} by WhatsApp, or save it to Files.`,
    shareLabel: 'Share (WhatsApp, Files…)',
  });
}

function mount(root, { id }, c) {
  const m = resolveMember(id, c.settings.members);
  if (!m) return;
  root.querySelector('[data-transfer]')?.addEventListener('click', () => openTransfer({ memberId: m.id }));
  root.querySelector('[data-pdf]')?.addEventListener('click', () => exportStatement(m).catch((e) => toast(e.message, { type: 'error' })));
  root.querySelectorAll('[data-year]').forEach((b) => b.addEventListener('click', () => {
    ui.year = Number(b.dataset.year);
    rerenderView(root, view, { id }, c);
  }));
  root.querySelector('[data-toggle]')?.addEventListener('click', () => {
    ui.showAll = !ui.showAll;
    rerenderView(root, view, { id }, c);
  });
  root.querySelectorAll('[data-transfer-id]').forEach((b) => b.addEventListener('click', () => {
    const t = c.state.transfers.find((x) => x.id === b.dataset.transferId);
    if (t) reverseTransferFlow(t);
  }));
}

const view = { render, mount };
export default view;
