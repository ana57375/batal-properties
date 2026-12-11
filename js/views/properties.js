// Properties list.
import { esc, moneySmall } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { formatDate } from '../core/dates.js';
import { propertySnapshot } from '../core/ledger.js';
import {
  currentRent, upcomingIncrease, typeLabel, shortRentLabel, frequencyOf, frequencyLabel,
} from '../core/rent.js';
import {
  page, statusPill, emptyState, propAvatar, rerenderView,
} from './components.js';

const ui = { filter: 'active', query: '' };

export function propertyCard(p, state, settings, today) {
  const snap = propertySnapshot(p, state.payments, today, { graceDays: settings.reminders?.graceDays || 0 });
  const inc = upcomingIncrease(p, today);
  const status = p.archived ? '<span class="pill neutral">Archived</span>' : statusPill(snap.status, snap.overdue > 0);
  return `
    <button class="prop-card" data-href="property/${esc(p.id)}">
      <div class="prop-top">
        ${propAvatar(p.type)}
        <div class="row-main">
          <div class="prop-name">${esc(p.name)}</div>
          <div class="prop-tenant">${esc(p.tenantName || 'No tenant name')} · ${esc(typeLabel(p.type))}${frequencyOf(p) > 1 ? ` · ${esc(frequencyLabel(p))}` : ''}</div>
        </div>
        ${status}
      </div>
      <div class="prop-grid">
        <div><div class="k">${esc(shortRentLabel(p))}</div><div class="v">${moneySmall(currentRent(p, today))}</div></div>
        <div><div class="k">Outstanding</div><div class="v ${snap.outstanding ? (snap.overdue ? 'red' : '') : 'green'}">${snap.outstanding ? moneySmall(snap.outstanding) : (snap.credit ? `${moneySmall(snap.credit)} ahead` : 'None')}</div></div>
        <div><div class="k">Next increase</div><div class="v">${inc ? (inc.pending ? '<span style="color:var(--orange)">Confirm</span>' : esc(formatDate(inc.date))) : '—'}</div></div>
      </div>
    </button>`;
}

function render(params, { state, settings, today }) {
  const active = state.properties.filter((p) => !p.archived);
  const archived = state.properties.filter((p) => p.archived);
  const right = `<button class="nav-btn round" data-action="add-property" aria-label="Add property">${icon('plus')}</button>`;
  if (state.properties.length === 0) {
    return page({
      title: 'Properties',
      right,
      body: `<div class="card mt8">${emptyState({
        title: 'No properties yet',
        text: 'Add an apartment, shop or office with its tenant, monthly rent, due day and annual increase terms.',
        button: `<button class="btn inline" data-action="add-property">${icon('plus')} Add property</button>`,
      })}</div>`,
    });
  }
  let list = ui.filter === 'archived' ? archived : active;
  const q = ui.query.trim().toLowerCase();
  if (q) list = list.filter((p) => [p.name, p.tenantName, p.address].some((x) => (x || '').toLowerCase().includes(q)));
  const body = `
    <div class="filter-chips">
      <button class="fchip ${ui.filter === 'active' ? 'on' : ''}" data-filter="active">Active · ${active.length}</button>
      <button class="fchip ${ui.filter === 'archived' ? 'on' : ''}" data-filter="archived">Archived · ${archived.length}</button>
    </div>
    ${state.properties.length > 5 ? `<div class="form-group" style="margin-bottom:12px"><div class="field">${icon('search')}<input type="search" placeholder="Search name or tenant" value="${esc(ui.query)}" data-search style="text-align:left" /></div></div>` : ''}
    ${list.length ? list.map((p) => propertyCard(p, state, settings, today)).join('') : `<p class="center muted mt24">${ui.filter === 'archived' ? 'No archived properties.' : 'No matching properties.'}</p>`}
    ${ui.filter === 'archived' && list.length ? '<p class="section-foot">Archived properties keep their full payment history and still count in historical reports.</p>' : ''}`;
  return page({ title: 'Properties', right, body });
}

function mount(root, params, c) {
  root.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => {
    ui.filter = b.dataset.filter;
    rerenderView(root, view, params, c);
  }));
  const search = root.querySelector('[data-search]');
  if (search) {
    search.addEventListener('input', () => {
      ui.query = search.value;
      const pos = search.selectionStart;
      rerenderView(root, view, params, c);
      const s2 = root.querySelector('[data-search]');
      s2.focus();
      s2.setSelectionRange(pos, pos);
    });
  }
}

const view = { render, mount };
export default view;
