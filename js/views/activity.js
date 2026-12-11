// Activity log (financial and modification history).
import { esc, openSheet } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { formatDate } from '../core/dates.js';
import { page, rerenderView } from './components.js';

const ui = { filter: 'all', limit: 150 };
const FILTERS = [['all', 'All'], ['payment', 'Payments'], ['property', 'Properties'], ['transfer', 'Transfers'], ['rent', 'Rent'], ['backup', 'Backup'], ['settings', 'Settings']];
const ICON = { payment: 'payments', property: 'building', transfer: 'transfer', rent: 'trendUp', backup: 'backup', settings: 'gear', distribution: 'people' };

function kindOf(entry) {
  return String(entry.action || '').split('.')[0];
}

function render(params, { state }) {
  const list = state.log.filter((l) => ui.filter === 'all' || kindOf(l) === ui.filter || (ui.filter === 'settings' && kindOf(l) === 'distribution'));
  const shown = list.slice(0, ui.limit);
  const groups = new Map();
  for (const l of shown) {
    const d = String(l.ts).slice(0, 10);
    if (!groups.has(d)) groups.set(d, []);
    groups.get(d).push(l);
  }
  const body = `
    <div class="filter-chips">${FILTERS.map(([k, l]) => `<button class="fchip ${ui.filter === k ? 'on' : ''}" data-filter="${k}">${l}</button>`).join('')}</div>
    ${shown.length === 0 ? '<p class="center muted mt24">No activity yet.</p>' : ''}
    ${[...groups.entries()].map(([d, items]) => `
      <div class="group-head"><span>${esc(formatDate(d, 'long'))}</span><span>${items.length}</span></div>
      <div class="list">${items.map((l) => `
        <button class="row with-icon" data-log="${esc(l.id)}">
          <div class="row-icon" style="background:var(--fill-2);color:var(--label-2)">${icon(ICON[kindOf(l)] || 'info')}</div>
          <div class="row-main"><div class="row-title" style="white-space:normal;font-size:15px">${esc(l.summary)}</div><div class="row-sub">${esc(new Date(l.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))} · ${esc(l.action)}</div></div>
        </button>`).join('')}</div>`).join('')}
    ${list.length > shown.length ? `<button class="btn gray mt16" data-more>Show more (${list.length - shown.length})</button>` : ''}
    <p class="section-foot">The log records every financial change and is included in backups. It cannot be edited.</p>`;
  return page({ title: 'Activity Log', back: { href: 'more', label: 'More' }, body });
}

function mount(root, params, c) {
  root.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => {
    ui.filter = b.dataset.filter;
    rerenderView(root, view, params, c);
  }));
  root.querySelector('[data-more]')?.addEventListener('click', () => {
    ui.limit += 200;
    rerenderView(root, view, params, c);
  });
  root.querySelectorAll('[data-log]').forEach((b) => b.addEventListener('click', () => {
    const l = c.state.log.find((x) => x.id === b.dataset.log);
    if (!l) return;
    openSheet({
      title: 'Activity',
      leftLabel: 'Done',
      body: `<div class="card"><p style="margin:0 0 6px;font-weight:600">${esc(l.summary)}</p><p class="small muted" style="margin:0">${esc(new Date(l.ts).toLocaleString())} · ${esc(l.action)}</p></div>
        ${l.details ? `<p class="section-caption mt16">Details</p><div class="card"><pre class="mono" style="white-space:pre-wrap;word-break:break-word;margin:0">${esc(JSON.stringify(l.details, null, 2))}</pre></div>` : ''}`,
    });
  }));
}

const view = { render, mount };
export default view;
