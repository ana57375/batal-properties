// Family member profile: balances by rental month, adjustments, transfers, statement export.
import * as store from '../data/store.js';
import {
  esc, toast, actionSheet, moneySmall,
} from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { formatMoney } from '../core/money.js';
import {
  formatDate, formatMonth, monthOf, yearOf, todayISO,
} from '../core/dates.js';
import { isActivePayment } from '../core/ledger.js';
import {
  memberLabel, shareFraction, sharePercent, OTHERS_ID, RELATION_LABELS,
} from '../core/shares.js';
import {
  familyBalances, memberMonthRows, allocationShare, rentalMonthOf, adjustmentTypeLabel, describeAdjustment,
} from '../core/settlement.js';
import { buildReport } from '../core/reports.js';
import { reportToPdf } from '../ui/pdf.js';
import { fileReadySheet } from '../ui/share.js';
import { page, memberAvatar, rerenderView } from './components.js';
import { openTransfer, reverseTransferFlow } from './transferSheet.js';

const ui = { showAll: false };

export function safeFileName(s) {
  return String(s).replace(/[^\p{L}\p{N} ._-]+/gu, '-').replace(/-+/g, '-').replace(/^[-. ]+|[-. ]+$/g, '').slice(0, 80) || 'file';
}

function resolveMember(id, members) {
  if (id === OTHERS_ID) return { id: OTHERS_ID, name: 'Other co-owners', weight: 0 };
  return members.find((m) => m.id === id);
}

/** Original share by property and by rental year (from rent collected for each rental month). */
function breakdowns(state, settings, memberId) {
  const byProp = new Map();
  const byYear = new Map();
  const props = new Map(state.properties.map((p) => [p.id, p]));
  for (const pay of state.payments) {
    if (!isActivePayment(pay)) continue;
    const prop = props.get(pay.propertyId);
    if (!prop) continue;
    for (const a of pay.allocations || []) {
      const sh = allocationShare(a, prop, settings.members);
      const v = memberId === OTHERS_ID ? sh.others || 0 : sh.members?.[memberId] || 0;
      const cur = byProp.get(prop.id) || { property: prop, amount: 0, rent: 0 };
      cur.amount += v;
      cur.rent += a.amount;
      byProp.set(prop.id, cur);
      const y = yearOf(rentalMonthOf(a.key, prop));
      byYear.set(y, (byYear.get(y) || 0) + v);
    }
  }
  return {
    byProp: [...byProp.values()].sort((a, b) => b.amount - a.amount),
    byYear: [...byYear.entries()].sort((a, b) => b[0] - a[0]),
  };
}

function render({ id }, { state, settings, today }) {
  const members = settings.members;
  const m = resolveMember(id, members);
  if (!m) return page({ title: 'Not found', back: { href: 'shares', label: 'Shares' }, body: '' });
  const b = familyBalances(state, settings, today).byMember[m.id];
  const rows = memberMonthRows(state, settings, m.id, today);
  const shown = ui.showAll ? rows : rows.slice(0, 12);
  const { byProp, byYear } = breakdowns(state, settings, m.id);
  const isOthers = m.id === OTHERS_ID;
  const name = memberLabel(m);
  const adjustments = rows.flatMap((r) => r.adjustments.map((a) => ({ ...a }))).slice(0, 10);
  const transfers = state.transfers.filter((t) => t.memberId === m.id).slice(0, 10);
  const body = `
    <div class="detail-hero">
      ${memberAvatar(m, members, 64)}
      <h1>${esc(name)}</h1>
      <p>${isOthers ? 'Co-owners outside the family' : `${esc(m.isMe ? 'You' : RELATION_LABELS[m.relation] || '')} · Confirmed share ${esc(shareFraction(m, members))} (${esc(sharePercent(m, members))})`}</p>
    </div>
    <div class="kv-grid">
      <div class="kv"><div class="k">Original shares</div><div class="v">${esc(formatMoney(b.original))}</div></div>
      <div class="kv"><div class="k">Adjustments (net)</div><div class="v ${b.credits - b.deductions < 0 ? 'red' : b.credits - b.deductions > 0 ? 'green' : ''}">${esc(formatMoney(b.credits - b.deductions, { sign: true }))}</div></div>
      <div class="kv"><div class="k">${m.isMe ? 'Net kept' : 'Net payable'}</div><div class="v">${esc(formatMoney(b.net))}</div></div>
      ${m.isMe ? '' : `<div class="kv"><div class="k">Remaining</div><div class="v ${b.remaining > 0 ? 'red' : 'green'}">${esc(formatMoney(b.remaining))}</div></div>`}
    </div>
    ${!m.isMe && (b.transferred || b.heldAhead || b.overpaid) ? `<div class="small muted" style="margin:8px 4px 0">Transferred ${esc(formatMoney(b.transferred))}${b.heldAhead ? ` · ${esc(formatMoney(b.heldAhead))} held from rent paid in advance (due when that month arrives)` : ''}${b.overpaid ? ` · ${esc(formatMoney(b.overpaid))} overpaid in some months` : ''}.</div>` : ''}
    <div class="quick-actions">
      ${m.isMe ? '' : `<button class="qa" data-transfer>${icon('transfer')}Record Transfer</button>`}
      <button class="qa" data-pdf>${icon('share')}Share Statement</button>
      <button class="qa" data-href="report/distribution?member=${esc(m.id)}">${icon('doc')}Full Statement</button>
    </div>

    <div class="section">
      <div class="section-head"><h2 class="section-title">By rental month</h2>${rows.length > 12 ? `<button class="section-link" data-toggle>${ui.showAll ? 'Show less' : `Show all ${rows.length}`}</button>` : ''}</div>
      <div class="list">
        ${shown.length ? shown.map((r) => `
          <button class="row" data-href="settlement/${esc(r.month)}">
            <div class="row-main"><div class="row-title">${esc(formatMonth(r.month, 'long'))}</div>
              <div class="row-sub">Share ${esc(formatMoney(r.original, { currency: false }))}${r.credits ? ` · +${esc(formatMoney(r.credits, { currency: false }))}` : ''}${r.deductions ? ` · −${esc(formatMoney(r.deductions, { currency: false }))}` : ''} · net ${esc(formatMoney(r.net, { currency: false }))}${m.isMe ? '' : ` · paid ${esc(formatMoney(r.transferred, { currency: false }))}`}</div></div>
            <div class="row-value">${m.isMe ? `<span class="amt">${esc(formatMoney(r.net))}</span>` : `<div class="amt" style="color:${r.remaining > 0 ? 'var(--orange)' : r.remaining < 0 ? 'var(--blue)' : 'var(--green)'}">${esc(formatMoney(Math.abs(r.remaining)))}</div><div class="small muted">${r.remaining > 0 ? 'remaining' : r.remaining < 0 ? 'overpaid' : 'settled'}</div>`}</div>
            <span class="row-chev">${icon('chevronRight')}</span>
          </button>`).join('') : '<div class="row"><div class="row-main"><div class="row-sub">No rent collected yet.</div></div></div>'}
      </div>
      <p class="section-foot">Net payable = original share + credits − deductions. Each month keeps its own balance.</p>
    </div>

    ${adjustments.length ? `<div class="section">
      <div class="section-head"><h2 class="section-title">Adjustments</h2></div>
      <div class="list">${adjustments.map((a) => `<div class="row"><div class="row-main"><div class="row-title" style="white-space:normal">${esc(adjustmentTypeLabel(a.type))} · ${esc(formatMonth(a.month))}</div><div class="row-sub">${esc(describeAdjustment(a, members))} · ${esc(a.reason)}</div></div><div class="row-value"><span class="amt ${a.toMemberId === m.id ? 'pos' : ''}">${a.toMemberId === m.id ? '+' : '−'}${esc(formatMoney(a.amount))}</span></div></div>`).join('')}</div>
    </div>` : ''}

    ${!m.isMe ? `<div class="section">
      <div class="section-head"><h2 class="section-title">Transfers</h2></div>
      <div class="list">${transfers.length ? transfers.map((t) => `<button class="row pay-row ${t.status === 'reversed' ? 'reversed' : ''}" data-transfer-id="${esc(t.id)}"><div class="row-main"><div class="row-title">For ${esc(formatMonth(t.month, 'long'))}</div><div class="row-sub">Sent ${esc(formatDate(t.date))} · ${t.method === 'cash' ? 'Cash' : 'Bank'}${t.status === 'reversed' ? ' · Reversed' : ''}</div></div><div class="amt">${esc(formatMoney(t.amount))}</div></button>`).join('') : '<div class="row"><div class="row-main"><div class="row-sub">No transfers yet.</div></div></div>'}</div>
    </div>` : ''}

    ${byYear.length ? `<div class="section">
      <div class="section-head"><h2 class="section-title">Annual income</h2></div>
      <div class="list">${byYear.map(([y, v]) => `<div class="row"><div class="row-main"><div class="row-title">${y}${y === yearOf(today) ? ' (to date)' : ''}</div><div class="row-sub">Original share of rent for ${y}</div></div><div class="row-value strong">${esc(formatMoney(v))}</div></div>`).join('')}</div>
    </div>` : ''}

    ${byProp.length ? `<div class="section">
      <div class="section-head"><h2 class="section-title">By property</h2></div>
      <div class="list">${byProp.map((x) => `<div class="row"><div class="row-main"><div class="row-title">${esc(x.property.name)}</div><div class="row-sub">Rent collected ${esc(formatMoney(x.rent))}</div></div><div class="row-value strong">${moneySmall(x.amount)}</div></div>`).join('')}</div>
    </div>` : ''}`;
  return page({ title: name, back: { href: 'shares', label: 'Shares' }, body, largeTitle: false });
}

async function exportStatement(m) {
  const st = store.getState();
  const today = todayISO();
  const choice = await actionSheet({
    title: `Statement for ${memberLabel(m)}`,
    message: 'Choose the rental months. The PDF can be sent by WhatsApp, Mail or saved to Files.',
    actions: [
      { label: 'All months', value: 'all' },
      { label: `Rental months of ${yearOf(today)}`, value: 'year' },
      { label: `${formatMonth(monthOf(today), 'long')} only`, value: 'month' },
    ],
  });
  if (!choice) return;
  const filters = { memberId: m.id, to: monthOf(today) };
  if (choice === 'year') filters.from = `${yearOf(today)}-01`;
  if (choice === 'month') filters.from = monthOf(today);
  const report = buildReport('distribution', st, st.settings, filters, today);
  toast('Preparing PDF…');
  const blob = await reportToPdf(report);
  const filename = `${safeFileName(`Statement ${memberLabel(m)} ${choice === 'all' ? 'all-months' : choice === 'year' ? yearOf(today) : monthOf(today)}`)}.pdf`;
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
  root.querySelector('[data-toggle]')?.addEventListener('click', () => {
    ui.showAll = !ui.showAll;
    rerenderView(root, view, { id }, c);
  });
  root.querySelectorAll('[data-transfer-id]').forEach((b) => b.addEventListener('click', () => {
    const t = c.state.transfers.find((x) => x.id === b.dataset.transferId);
    if (t && t.status !== 'reversed') reverseTransferFlow(t);
  }));
}

const view = { render, mount };
export default view;

