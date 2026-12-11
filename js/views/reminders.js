// Reminders: in-app list, Apple Calendar export and the app icon badge.
import * as store from '../data/store.js';
import { esc, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { computeReminders } from '../core/reminders.js';
import { todayISO } from '../core/dates.js';
import { buildCalendar, DEFAULT_ICS_OPTIONS } from '../core/ics.js';
import { fileReadySheet } from '../ui/share.js';
import { page, rerenderView } from './components.js';
import { openReceive } from './receive.js';

const ics = { ...DEFAULT_ICS_OPTIONS };

export function openReminderAction(r) {
  const a = r.action || {};
  if (a.kind === 'receive') openReceive({ propertyId: a.id });
  else if (a.kind === 'increase' || a.kind === 'property') location.hash = `property/${a.id}`;
  else if (a.kind === 'member') location.hash = `member/${a.id}`;
  else if (a.kind === 'settlement') location.hash = `settlement/${a.id}`;
  else if (a.kind === 'backup') location.hash = 'backup';
}

const TYPE_ICON = { overdue: 'alert', due: 'clock', increase: 'trendUp', contract: 'doc', payable: 'transfer', backup: 'backup' };

function render(params, { state, settings, today }) {
  const rem = computeReminders(state, today, settings);
  const badgeSupported = 'setAppBadge' in navigator && 'Notification' in window;
  const badgeOn = badgeSupported && Notification.permission === 'granted';
  const body = `
    ${rem.length ? rem.map((r) => `
      <button class="attn ${r.severity}" data-reminder="${esc(r.id)}">
        <div class="attn-icon">${icon(TYPE_ICON[r.type] || 'info')}</div>
        <div class="row-main"><div class="attn-title">${esc(r.title)}</div><div class="attn-detail">${esc(r.detail)}</div></div>
        <span class="row-chev">${icon('chevronRight')}</span>
      </button>`).join('') : `<div class="card center"><div class="empty" style="padding:16px"><div class="e-icon">${icon('checkCircle')}</div><h3>All clear</h3><p>No overdue rent, upcoming increases or pending transfers.</p></div></div>`}

    <div class="section">
      <div class="section-head"><h2 class="section-title">Calendar alerts</h2></div>
      <div class="card">
        <p class="small" style="margin:0 0 10px;line-height:1.5">A web app stored only on your iPhone cannot wake itself up to send notifications. For alerts that arrive even when the app is closed, add these reminders to Apple Calendar — Calendar then alerts you on time.</p>
        <div class="list" style="box-shadow:none;background:var(--bg-elev-2)">
          ${[
    ['rent', 'Rent due dates', 'Monthly, the day before and on the day'],
    ['overdue', 'Overdue check', 'A few days after each due date'],
    ['increases', 'Rent increases', '30 days, 7 days before and on the day'],
    ['contracts', 'Contract expiry', '30 days, 7 days before and on the day'],
    ['transfers', 'Family transfers', `Monthly on day ${settings.reminders?.settleDay || 10}`],
    ['backup', 'Backup reminder', `Every ${settings.reminders?.backupIntervalDays || 7} days`],
  ].map(([k, t, s]) => `<label class="row" style="background:transparent"><div class="row-main"><div class="row-title">${t}</div><div class="row-sub">${s}</div></div><span class="toggle"><input type="checkbox" data-ics="${k}" ${ics[k] ? 'checked' : ''}/><span></span></span></label>`).join('')}
        </div>
        <button class="btn mt12" data-calendar>${icon('calendar')} Add to Apple Calendar</button>
        <p class="small muted" style="margin:10px 2px 0;line-height:1.45">Calendar events use the current rent and dates. After rent changes or new properties, export again — delete the old “Batal Properties” events first to avoid duplicates.</p>
      </div>
    </div>

    <div class="section">
      <div class="section-head"><h2 class="section-title">App icon badge</h2></div>
      <div class="card">
        ${badgeSupported ? `
          <div class="row" style="padding:0;background:transparent"><div class="row-main"><div class="row-title">Show count on the app icon</div><div class="row-sub">Overdue rent, confirmations and due-today items</div></div>
          <span class="toggle"><input type="checkbox" data-badge ${badgeOn ? 'checked' : ''} ${badgeOn ? 'disabled' : ''}/><span></span></span></div>
          <p class="small muted" style="margin:10px 0 0;line-height:1.45">iPhone asks for notification permission to show a badge. The number updates each time you open the app; it cannot update in the background.</p>`
    : '<p class="small muted" style="margin:0;line-height:1.45">Icon badges are available after installing the app on the Home Screen (iOS 16.4 or later).</p>'}
      </div>
    </div>
    <p class="section-foot">Timing (due-soon days, grace period, contract warning) can be changed in <a href="#settings">Settings</a>.</p>`;
  return page({ title: 'Reminders', back: { href: 'more', label: 'More' }, body });
}

function openCalendarFile() {
  const st = store.getState();
  const { text, count } = buildCalendar({ properties: st.properties, settings: st.settings, today: todayISO(), include: ics });
  if (count === 0) {
    toast('Nothing selected to add', { type: 'error' });
    return;
  }
  const blob = new Blob([text], { type: 'text/calendar;charset=utf-8' });
  fileReadySheet({
    blob,
    filename: 'Batal-Properties-Reminders.ics',
    title: 'Calendar',
    icon: 'calendar',
    heading: `${count} reminder${count === 1 ? '' : 's'} ready`,
    description: 'Tap “Open in Calendar”, then “Add All”.',
    hint: 'If Calendar does not open from the Home Screen app: tap “Save or Share”, choose Mail and send it to yourself, then tap the attachment and choose “Add All”. Opening this page in Safari also works.',
    shareLabel: 'Save or Share',
    extraButtons: '<button class="btn secondary" data-open-ics>Open in Calendar</button>',
    onMount(api) {
      api.q('[data-open-ics]').addEventListener('click', () => {
        const url = URL.createObjectURL(blob);
        window.location.href = url;
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      });
    },
  });
}

function mount(root, params, c) {
  root.querySelectorAll('[data-reminder]').forEach((b) => b.addEventListener('click', () => {
    const r = computeReminders(c.state, c.today, c.settings).find((x) => x.id === b.dataset.reminder);
    if (r) openReminderAction(r);
  }));
  root.querySelectorAll('[data-ics]').forEach((el) => el.addEventListener('change', () => { ics[el.dataset.ics] = el.checked; }));
  root.querySelector('[data-calendar]')?.addEventListener('click', openCalendarFile);
  root.querySelector('[data-badge]')?.addEventListener('change', async (e) => {
    try {
      const res = await Notification.requestPermission();
      if (res !== 'granted') {
        e.target.checked = false;
        toast('Permission not granted. You can allow it in iPhone Settings → Notifications.', { type: 'error' });
      } else {
        toast('Badge enabled');
      }
    } catch {
      e.target.checked = false;
    }
    rerenderView(root, view, params, c);
  });
}

const view = { render, mount };
export default view;
