// More tab.
import { esc } from '../ui/dom.js';
import { formatDate } from '../core/dates.js';
import { computeReminders, attentionCount } from '../core/reminders.js';
import { page, row, rowIcon } from './components.js';

function render(params, { state, settings, today }) {
  const rem = computeReminders(state, today, settings);
  const n = attentionCount(rem);
  const b = settings.backup || {};
  const backupSub = b.lastConfirmedAt ? `Last saved ${formatDate(b.lastConfirmedAt.slice(0, 10))}` : 'No backup saved yet';
  const body = `
    <div class="list">
      ${row({ title: 'Reports', sub: 'Statements, income, outstanding, PDF & CSV', href: 'reports', iconHtml: rowIcon('chart', '#0d7a64') })}
      ${row({ title: 'Reminders', sub: n ? `${n} need attention` : 'Due dates, increases, contracts', value: n ? `<span class="tab-badge" style="position:static">${n}</span>` : '', href: 'reminders', iconHtml: rowIcon('bell', '#ff9500') })}
      ${row({ title: 'Share calculator', sub: 'Split any amount instantly', action: 'open-calculator', iconHtml: rowIcon('calculator', '#5856d6') })}
    </div>
    <div class="list mt16">
      ${row({ title: 'Family & shares', sub: 'Names and confirmed distribution', href: 'family', iconHtml: rowIcon('people', '#2b5f9e') })}
      ${row({ title: 'Settings', sub: 'Appearance, reminder timing, data', href: 'settings', iconHtml: rowIcon('gear', '#8e8e93') })}
    </div>
    <div class="list mt16">
      ${row({ title: 'Backup & restore', sub: esc(backupSub), href: 'backup', iconHtml: rowIcon('backup', '#007aff') })}
      ${row({ title: 'Security', sub: settings.security?.pinEnabled ? `App lock on${settings.security?.faceId ? ' · Face ID' : ''}` : 'App lock off', href: 'security', iconHtml: rowIcon('lock', '#34c759') })}
      ${row({ title: 'Activity log', sub: `${state.log.length} recorded changes`, href: 'log', iconHtml: rowIcon('history', '#af52de') })}
    </div>
    <div class="list mt16">
      ${row({ title: 'Storage & about', sub: 'Offline use, iPhone storage, version', href: 'about', iconHtml: rowIcon('storage', '#636366') })}
    </div>
    <p class="section-foot center mt24">Batal Properties · private, on-device · no accounts, no tracking</p>`;
  return page({ title: 'More', body });
}

export default { render };
