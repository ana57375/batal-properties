// Home dashboard.
import { esc, moneyHtml } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { barChart, bindChart } from '../ui/charts.js';
import { formatMoney } from '../core/money.js';
import {
  addMonths, formatMonth, formatMonthName, monthOf, yearOf, formatDate,
} from '../core/dates.js';
import {
  computePeriodMetrics, outstandingSummary, monthlySeries, yearlySeries,
} from '../core/ledger.js';
import { upcomingIncrease } from '../core/rent.js';
import { computeReminders } from '../core/reminders.js';
import { memberLabel, meMember } from '../core/shares.js';
import { familyBalances, monthCollections, monthSettlement } from '../core/settlement.js';
import { statusPillHtml } from './settlement.js';
import { page, statTile, emptyState, rerenderView } from './components.js';
import { openReminderAction } from './reminders.js';

const ui = { type: 'month', month: null, year: null };

function periodOf(today) {
  if (!ui.month) ui.month = monthOf(today);
  if (!ui.year) ui.year = yearOf(today);
  if (ui.type === 'month') return { type: 'month', month: ui.month };
  if (ui.type === 'year') return { type: 'year', year: ui.year };
  return { type: 'all' };
}

function periodName(period, today) {
  if (period.type === 'month') return formatMonth(period.month, 'long');
  if (period.type === 'year') return period.year === yearOf(today) ? `${period.year} to date` : String(period.year);
  return 'All time';
}

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

function render(params, { state, settings, today }) {
  const me = meMember(settings.members);
  const firstName = memberLabel(me).split(' ')[0];
  const reminders = computeReminders(state, today, settings);
  const urgent = reminders.filter((r) => r.severity !== 'info' || r.type === 'due' || r.type === 'backup').slice(0, 3);
  const right = `
    <button class="nav-btn round" data-href="reminders" aria-label="Reminders">${icon('bell')}</button>
    <button class="nav-btn round" data-action="add-property" aria-label="Add property">${icon('plus')}</button>`;
  const active = state.properties.filter((p) => !p.archived);
  if (active.length === 0 && state.payments.length === 0) {
    return page({
      title: 'Overview',
      right,
      sub: `${greeting()}, ${esc(firstName)}`,
      body: `<div class="card mt8">${emptyState({
        iconName: 'building',
        title: 'Add your first property',
        text: 'Enter each property once with its monthly rent. After that, recording a payment takes a few taps.',
        button: `<button class="btn inline" data-action="add-property">${icon('plus')} Add property</button>`,
      })}</div>
      ${urgent.length ? `<div class="section">${urgent.map(attnHtml).join('')}</div>` : ''}`,
    });
  }
  const period = periodOf(today);
  const m = computePeriodMetrics(state, period, today, { graceDays: settings.reminders?.graceDays || 0, meId: me.id });
  const out = outstandingSummary(state, today, { graceDays: settings.reminders?.graceDays || 0 });
  const bal = familyBalances(state, settings, today);
  // My original share of rent for the selected rental months (never by receipt date)
  const myShare = m.months.reduce((sum, mk) => sum + (monthCollections(state, settings, mk).original[me.id] || 0), 0);
  const settleMonth = period.type === 'month' ? period.month : monthOf(today);
  const settle = monthSettlement(state, settings, settleMonth, today);
  const olderDue = bal.perMonth.filter((x) => x.month < settleMonth && x.totals.remaining > 0 && x.status !== 'closed');
  const pct = m.expected ? Math.min(100, Math.round((m.collected / m.expected) * 1000) / 10) : 0;
  const chartYear = period.type === 'year' ? period.year : period.type === 'month' ? yearOf(period.month) : yearOf(today);
  const yearIncome = computePeriodMetrics(state, { type: 'year', year: yearOf(today) }, today, { meId: me.id }).collected;
  const incs = active
    .map((p) => ({ p, inc: upcomingIncrease(p, today) }))
    .filter((x) => x.inc)
    .sort((a, b) => a.inc.date.localeCompare(b.inc.date))
    .slice(0, 3);
  const stepDisabledNext = period.type === 'all'
    || (period.type === 'month' && ui.month >= addMonths(monthOf(today), 12))
    || (period.type === 'year' && ui.year >= yearOf(today) + 1);
  const receivedLabel = period.type === 'month' ? `Cash received in ${formatMonthName(period.month)}` : period.type === 'year' ? `Cash received in ${period.year}` : 'Cash received (all time)';
  const body = `
    <div class="period">
      <div class="seg" role="tablist">
        ${['month', 'year', 'all'].map((t) => `<button class="${ui.type === t ? 'on' : ''}" data-period="${t}">${t === 'all' ? 'All' : t[0].toUpperCase() + t.slice(1)}</button>`).join('')}
      </div>
      <div class="stepper">
        <button data-step="-1" ${period.type === 'all' ? 'disabled' : ''} aria-label="Previous">${icon('chevronLeft')}</button>
        <span class="stepper-label">${period.type === 'month' ? formatMonth(period.month) : period.type === 'year' ? period.year : 'All time'}</span>
        <button data-step="1" ${stepDisabledNext ? 'disabled' : ''} aria-label="Next">${icon('chevronRight')}</button>
      </div>
    </div>

    <section class="hero">
      <div class="hero-label"><span>Rent collected for ${esc(periodName(period, today))}</span><span>${pct}%</span></div>
      <div class="hero-amount">${moneyHtml(m.collected)}</div>
      <div class="hero-sub">of <b>${esc(formatMoney(m.expected))}</b> expected rent</div>
      <div class="hero-progress"><span style="width:${pct}%"></span></div>
      <div class="hero-meta">
        <span>Remaining <b>${esc(formatMoney(m.remaining))}</b></span>
        <span>${m.statusCounts.paid}/${m.perProperty.length} paid</span>
      </div>
      <div class="hero-actions">
        <button class="btn-hero" data-action="open-receive">${icon('plusCircle')} Receive Rent</button>
        <button class="btn-hero ghost" data-action="open-calculator" aria-label="Share calculator">${icon('calculator')}</button>
      </div>
    </section>

    <div class="section">
      <button class="card" data-href="settlement/${esc(settleMonth)}" style="display:block;width:100%;text-align:left">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
          <div><div class="chart-title">${esc(formatMonth(settleMonth, 'long'))} settlement</div>
          <div class="small muted" style="margin-top:2px">Rent for the month ${esc(formatMoney(settle.collected))} · remaining to family <b style="color:${settle.totals.remaining ? 'var(--orange)' : 'var(--green)'}">${esc(formatMoney(settle.totals.remaining))}</b></div></div>
          ${statusPillHtml(settle.status)}
        </div>
        ${olderDue.length ? `<div class="small" style="margin-top:8px;color:var(--orange)">${icon('alert')} Earlier months still open: ${olderDue.slice(0, 3).map((x) => `${esc(formatMonth(x.month))} (${esc(formatMoney(x.totals.remaining, { currency: false }))})`).join(', ')}</div>` : ''}
      </button>
    </div>

    ${urgent.length ? `
      <div class="section">
        <div class="section-head"><h2 class="section-title">Needs attention</h2><a class="section-link" href="#reminders">See all</a></div>
        ${urgent.map(attnHtml).join('')}
      </div>` : ''}

    <div class="stats">
      ${statTile({ label: `${firstName}'s share`, value: myShare, sub: period.type === 'month' ? `of ${formatMonthName(period.month)} rent collected` : 'of rent collected', href: `member/${me.id}` })}
      ${statTile({ label: receivedLabel, value: m.received, sub: `${m.paymentsCount} payment${m.paymentsCount === 1 ? '' : 's'} · by receipt date`, href: 'payments' })}
      ${statTile({ label: 'Total outstanding', value: out.outstanding, sub: out.overdue ? `${esc(formatMoney(out.overdue))} overdue` : 'Nothing overdue', subClass: out.overdue ? 'red' : '', href: 'report/outstanding' })}
      ${statTile({ label: `Income ${yearOf(today)}`, value: yearIncome, sub: `rent collected for ${yearOf(today)}`, href: 'report/annual' })}
      ${statTile({ label: 'Active properties', value: `<span>${active.length}</span>`, sub: `${state.properties.length - active.length} archived`, href: 'properties' })}
      ${statTile({ label: 'Payable to family', value: bal.payable, sub: 'net, all months', href: 'shares' })}
    </div>

    <div class="status-strip">
      <button data-href="properties"><div class="n">${m.statusCounts.paid}</div><div class="l"><i class="dot-paid"></i>Paid</div></button>
      <button data-href="properties"><div class="n">${m.statusCounts.partial}</div><div class="l"><i class="dot-partial"></i>Partial</div></button>
      <button data-href="properties"><div class="n">${m.statusCounts.unpaid}</div><div class="l"><i class="dot-unpaid"></i>Unpaid</div></button>
    </div>

    ${incs.length ? `
      <div class="section">
        <div class="section-head"><h2 class="section-title">Upcoming increases</h2><a class="section-link" href="#report/increases">History</a></div>
        <div class="list">
          ${incs.map(({ p, inc }) => `
            <button class="row" data-href="property/${esc(p.id)}">
              <div class="row-main">
                <div class="row-title">${esc(p.name)}</div>
                <div class="row-sub">${esc(formatMoney(inc.fromAmount))} → <b style="color:var(--accent)">${esc(formatMoney(inc.toAmount))}</b> · +${esc(formatMoney(inc.delta))}</div>
              </div>
              <div class="row-value">${inc.pending ? '<span class="pill partial">Confirm</span>' : `${esc(formatDate(inc.date, 'short'))}<div class="small muted">${inc.daysUntil === 0 ? 'today' : `in ${inc.daysUntil} d`}</div>`}</div>
              <span class="row-chev">${icon('chevronRight')}</span>
            </button>`).join('')}
        </div>
      </div>` : ''}

    <div class="section">
      <div class="card chart-card">
        <div class="chart-head"><div class="chart-title">Monthly collection ${chartYear}</div>
          <div class="chart-legend"><span><i style="background:var(--chart-value)"></i>Collected</span><span><i style="background:var(--chart-expected)"></i>Expected</span></div>
        </div>
        <div class="chart" data-chart-id="monthly">${monthlyChart(state, chartYear, today, period)}</div>
        <div class="chart-readout" data-readout="monthly"></div>
      </div>
      <div class="card chart-card">
        <div class="chart-head"><div class="chart-title">Yearly rental income</div><div class="chart-legend"><span>by rental year</span></div></div>
        <div class="chart" data-chart-id="yearly">${yearlyChart(state, today)}</div>
        <div class="chart-readout" data-readout="yearly"></div>
      </div>
    </div>`;
  return page({ title: 'Overview', right, sub: `${greeting()}, ${esc(firstName)} · ${esc(formatDate(today, 'long'))}`, body });
}

function attnHtml(r) {
  const ic = { overdue: 'alert', due: 'clock', increase: 'trendUp', contract: 'doc', payable: 'transfer', backup: 'backup' }[r.type] || 'info';
  return `<button class="attn ${r.severity}" data-reminder="${esc(r.id)}">
    <div class="attn-icon">${icon(ic)}</div>
    <div class="row-main"><div class="attn-title">${esc(r.title)}</div><div class="attn-detail">${esc(r.detail)}</div></div>
    <span class="row-chev">${icon('chevronRight')}</span>
  </button>`;
}

let monthlyData = [];
let yearlyData = [];

function monthlyChart(state, year, today, period) {
  monthlyData = monthlySeries(state, year, today);
  const sel = period.type === 'month' && yearOf(period.month) === year ? Number(period.month.slice(5)) - 1 : (year === yearOf(today) ? Number(monthOf(today).slice(5)) - 1 : 11);
  return barChart({
    id: 'monthly',
    selected: sel,
    items: monthlyData.map((d) => ({ label: formatMonth(d.month), short: formatMonthName(d.month)[0], value: d.collected, target: d.expected })),
  });
}

function yearlyChart(state, today) {
  yearlyData = yearlySeries(state, today).slice(-8);
  return barChart({ id: 'yearly', selected: yearlyData.length - 1, items: yearlyData.map((d) => ({ label: String(d.year), short: String(d.year).slice(2), value: d.received })) });
}

function mount(root, params, { state, settings, today }) {
  root.querySelectorAll('[data-period]').forEach((b) => b.addEventListener('click', () => {
    ui.type = b.dataset.period;
    rerender(root, { state, settings, today });
  }));
  root.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => {
    const d = Number(b.dataset.step);
    if (ui.type === 'month') ui.month = addMonths(ui.month, d);
    else if (ui.type === 'year') ui.year += d;
    rerender(root, { state, settings, today });
  }));
  root.querySelectorAll('[data-reminder]').forEach((b) => b.addEventListener('click', () => {
    const r = computeReminders(state, today, settings).find((x) => x.id === b.dataset.reminder);
    if (r) openReminderAction(r);
  }));
  const mRead = root.querySelector('[data-readout="monthly"]');
  const showMonthly = (i) => {
    const d = monthlyData[i];
    if (!d || !mRead) return;
    mRead.innerHTML = `<span>${esc(formatMonth(d.month))}</span><span>Collected <b>${esc(formatMoney(d.collected))}</b> of ${esc(formatMoney(d.expected))}</span>`;
  };
  const yRead = root.querySelector('[data-readout="yearly"]');
  const showYearly = (i) => {
    const d = yearlyData[i];
    if (!d || !yRead) return;
    const prev = yearlyData[i - 1];
    const growth = prev && prev.received ? ` · ${d.received >= prev.received ? '+' : ''}${(((d.received - prev.received) / prev.received) * 100).toFixed(1)}% vs ${prev.year}` : '';
    yRead.innerHTML = `<span>${d.year}${d.year === yearOf(today) ? ' (to date)' : ''}</span><span>Collected <b>${esc(formatMoney(d.received))}</b>${esc(growth)}</span>`;
  };
  const sel = root.querySelector('[data-chart-id="monthly"] .col.sel');
  showMonthly(sel ? Number(sel.dataset.i) : 11);
  showYearly(yearlyData.length - 1);
  bindChart(root, 'monthly', showMonthly);
  bindChart(root, 'yearly', showYearly);
}

function rerender(root, c) {
  rerenderView(root, { render, mount }, {}, c);
}

export default { render, mount };
