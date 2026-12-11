// Single report: filters, on-screen tables, PDF / CSV export.
import { esc, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { formatMoney } from '../core/money.js';
import { yearOf } from '../core/dates.js';
import { REPORTS, buildReport, defaultFilters } from '../core/reports.js';
import { reportToCSV } from '../core/csv.js';
import { memberLabel } from '../core/shares.js';
import { reportToPdf } from '../ui/pdf.js';
import { fileReadySheet } from '../ui/share.js';
import { page, rerenderView } from './components.js';
import { safeFileName } from './member.js';

const filterState = {};

function filtersFor(id, today, query) {
  if (!filterState[id]) filterState[id] = defaultFilters(today);
  const f = filterState[id];
  if (query?.property) f.propertyId = query.property;
  if (query?.member) f.memberId = query.member;
  return f;
}

function cell(v, type) {
  if (v === null || v === undefined || v === '') return '';
  if (type === 'money') return esc(formatMoney(v, { currency: false, decimals: 'always' }));
  return esc(v);
}

export function reportHtml(report) {
  return `
    ${report.summary.length ? `<div class="summary-grid">${report.summary.map((s) => `
      <div class="kv"><div class="k">${esc(s.label)}</div><div class="v" style="font-size:17px">${s.type === 'money' ? esc(formatMoney(s.value)) : esc(s.value)}</div></div>`).join('')}</div>` : ''}
    ${report.sections.map((sec) => `
      <div class="section">
        <div class="section-head"><h2 class="section-title" style="font-size:17px">${esc(sec.title)}</h2></div>
        ${sec.note ? `<p class="section-foot" style="margin:0 4px 8px">${esc(sec.note)}</p>` : ''}
        <div class="table-wrap"><table class="rep">
          <thead><tr>${sec.columns.map((c) => `<th class="${c.align === 'right' ? 'r' : ''}">${esc(c.label)}</th>`).join('')}</tr></thead>
          <tbody>
            ${sec.rows.length ? sec.rows.map((r) => `<tr>${sec.columns.map((c) => `<td class="${c.align === 'right' ? 'r' : ''} ${c.wide ? 'wide' : ''} ${c.type === 'money' && r[c.key] < 0 ? 'neg' : ''}">${cell(r[c.key], c.type)}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${sec.columns.length}" class="muted">No entries for this selection.</td></tr>`}
            ${sec.total ? `<tr class="total">${sec.columns.map((c) => `<td class="${c.align === 'right' ? 'r' : ''}">${cell(sec.total[c.key], c.type)}</td>`).join('')}</tr>` : ''}
          </tbody>
        </table></div>
      </div>`).join('')}
    ${report.notes.length ? `<div class="notes">${report.notes.map((n) => `<p>${esc(n)}</p>`).join('')}</div>` : ''}`;
}

function filterControls(meta, f, state, settings, today) {
  const props = state.properties;
  const parts = [];
  for (const k of meta.filters) {
    if (k === 'month') parts.push(`<div class="field"><label>Month</label><input type="month" data-f="month" value="${esc(f.month)}" /></div>`);
    if (k === 'year') {
      const years = new Set([yearOf(today)]);
      state.payments.forEach((p) => years.add(yearOf(p.receivedDate)));
      props.forEach((p) => years.add(yearOf(p.trackingStart)));
      parts.push(`<div class="field"><label>Year</label><select data-f="year">${[...years].sort((a, b) => b - a).map((y) => `<option value="${y}" ${Number(f.year) === y ? 'selected' : ''}>${y}</option>`).join('')}</select></div>`);
    }
    if (k === 'property' || k === 'propertyRequired') {
      if (k === 'propertyRequired' && (f.propertyId === 'all' || !props.some((p) => p.id === f.propertyId))) f.propertyId = props[0]?.id || 'all';
      parts.push(`<div class="field"><label>Property</label><select data-f="propertyId">${k === 'property' ? `<option value="all" ${f.propertyId === 'all' ? 'selected' : ''}>All properties</option>` : ''}${props.map((p) => `<option value="${esc(p.id)}" ${f.propertyId === p.id ? 'selected' : ''}>${esc(p.name)}${p.archived ? ' (archived)' : ''}</option>`).join('')}</select></div>`);
    }
    if (k === 'member') {
      const others = state.payments.some((p) => p.shares?.others > 0);
      parts.push(`<div class="field"><label>Family member</label><select data-f="memberId"><option value="all" ${f.memberId === 'all' ? 'selected' : ''}>All members</option>${settings.members.map((m) => `<option value="${esc(m.id)}" ${f.memberId === m.id ? 'selected' : ''}>${esc(memberLabel(m))}</option>`).join('')}${others ? `<option value="others" ${f.memberId === 'others' ? 'selected' : ''}>Other co-owners</option>` : ''}</select></div>`);
    }
    if (k === 'range') {
      parts.push(`<div class="field"><label>From</label><input type="month" data-f="from" value="${esc(f.from || '')}" /></div>`);
      parts.push(`<div class="field"><label>To</label><input type="month" data-f="to" value="${esc(f.to)}" /></div>`);
    }
  }
  return `<div class="form-group filters-card">${parts.join('')}</div>`;
}

function render({ id, query }, { state, settings, today }) {
  const meta = REPORTS.find((r) => r.id === id);
  if (!meta) return page({ title: 'Report', back: { href: 'reports', label: 'Reports' }, body: '<p class="muted">Unknown report.</p>' });
  const f = filtersFor(id, today, query);
  if (meta.filters.includes('propertyRequired') && state.properties.length === 0) {
    return page({ title: meta.title, back: { href: 'reports', label: 'Reports' }, body: '<p class="muted center mt24">Add a property first.</p>' });
  }
  const controls = filterControls(meta, f, state, settings, today);
  const report = buildReport(id, state, settings, f, today);
  const body = `
    ${controls}
    <div class="report-head mt16"><h2>${esc(report.title)}</h2><p>${esc(report.subtitle || '')}</p></div>
    ${reportHtml(report)}
    <div class="report-actions">
      <button class="btn" data-export="pdf">${icon('doc')} PDF</button>
      <button class="btn secondary" data-export="csv">${icon('download')} CSV</button>
    </div>
    <button class="btn gray mt12" data-print>${icon('print')} Print</button>`;
  return page({ title: meta.title, back: { href: 'reports', label: 'Reports' }, body, largeTitle: false });
}

function mount(root, params, c) {
  const { id } = params;
  const f = filterState[id];
  if (params.query && Object.keys(params.query).length) history.replaceState(null, '', `#report/${id}`);
  root.querySelectorAll('[data-f]').forEach((el) => el.addEventListener('change', () => {
    const k = el.dataset.f;
    if ((k === 'month' || k === 'from' || k === 'to') && !/^\d{4}-\d{2}$/.test(el.value)) return;
    f[k] = k === 'year' ? Number(el.value) : el.value;
    if (k === 'from' && f.to && f.from > f.to) f.to = f.from;
    if (k === 'to' && f.from && f.to < f.from) f.from = f.to;
    rerenderView(root, view, { ...params, query: {} }, c);
  }));
  root.querySelectorAll('[data-export]').forEach((b) => b.addEventListener('click', async () => {
    try {
      const report = buildReport(id, c.state, c.settings, f, c.today);
      const base = safeFileName(`${report.title} ${report.subtitle || ''} ${c.today}`);
      if (b.dataset.export === 'csv') {
        const blob = new Blob([reportToCSV(report)], { type: 'text/csv;charset=utf-8' });
        fileReadySheet({ blob, filename: `${base}.csv`, title: 'CSV Export', icon: 'download', heading: 'CSV ready', description: 'Opens in Excel, Numbers and Google Sheets.' });
      } else {
        b.disabled = true;
        toast('Preparing PDF…');
        const blob = await reportToPdf(report);
        b.disabled = false;
        fileReadySheet({ blob, filename: `${base}.pdf`, title: 'PDF Export', icon: 'doc', heading: 'PDF ready', description: 'Save it to Files or share it.', shareLabel: 'Save or Share' });
      }
    } catch (e) {
      b.disabled = false;
      toast(e.message, { type: 'error' });
    }
  }));
  root.querySelector('[data-print]')?.addEventListener('click', () => window.print());
}

const view = { render, mount };
export default view;
