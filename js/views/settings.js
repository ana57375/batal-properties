// Settings: appearance, reminder timing, data maintenance.
import * as store from '../data/store.js';
import {
  esc, toast, confirmDialog, registerActions,
} from '../ui/dom.js';
import { page, row, rowIcon } from './components.js';

function select(name, value, options) {
  return `<select data-setting="${name}">${options.map(([v, l]) => `<option value="${v}" ${String(v) === String(value) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
}

function render(params, { settings }) {
  const r = settings.reminders;
  const theme = settings.appearance?.theme || 'system';
  const body = `
    <p class="form-caption">Appearance</p>
    <div class="form-group"><div class="field" style="padding-top:8px;padding-bottom:8px">
      <div class="seg full lg">${[['system', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => `<button class="${theme === v ? 'on' : ''}" data-theme="${v}">${l}</button>`).join('')}</div>
    </div></div>

    <p class="form-caption">Family</p>
    <div class="list">${row({ title: 'Family & shares', sub: 'Names, confirmed ownership shares', href: 'family', iconHtml: rowIcon('people', '#2b5f9e') })}</div>

    <p class="form-caption">Reminders</p>
    <div class="form-group">
      <div class="field"><label>Due soon</label>${select('reminders.dueSoonDays', r.dueSoonDays, [[1, '1 day before'], [2, '2 days before'], [3, '3 days before'], [5, '5 days before'], [7, '7 days before']])}</div>
      <div class="field"><label>Overdue after</label>${select('reminders.graceDays', r.graceDays, [[0, 'Due date'], [3, '3 days grace'], [5, '5 days grace'], [7, '7 days grace'], [10, '10 days grace'], [15, '15 days grace']])}</div>
      <div class="field"><label>Contract warning</label>${select('reminders.contractWarnDays', r.contractWarnDays, [[30, '30 days before'], [60, '60 days before'], [90, '90 days before']])}</div>
      <div class="field"><label>Transfer day</label>${select('reminders.settleDay', r.settleDay, Array.from({ length: 28 }, (_, i) => [i + 1, `Day ${i + 1} monthly`]))}</div>
      <div class="field"><label>Backup reminder</label>${select('reminders.backupIntervalDays', r.backupIntervalDays, [[3, 'Every 3 days'], [7, 'Weekly'], [14, 'Every 2 weeks'], [30, 'Monthly']])}</div>
    </div>
    <p class="form-foot">Rent counts as overdue after the due date plus the grace period. A backup reminder also appears after you record new payments.</p>

    <p class="form-caption">Data</p>
    <div class="list">
      ${row({ title: 'Recalculate all shares', sub: 'Re-split every past payment with current settings', action: 'recalc-all', iconHtml: rowIcon('refresh', '#ff9500') })}
      ${row({ title: 'Erase all data on this iPhone', sub: 'Permanently removes everything after a final backup', action: 'erase-all', cls: 'destructive', iconHtml: rowIcon('trash', '#ff3b30') })}
    </div>`;
  return page({ title: 'Settings', back: { href: 'more', label: 'More' }, body });
}

function mount(root) {
  root.querySelectorAll('[data-theme]').forEach((b) => b.addEventListener('click', async () => {
    await store.updateSettings({ appearance: { theme: b.dataset.theme } });
  }));
  root.querySelectorAll('[data-setting]').forEach((el) => el.addEventListener('change', async () => {
    const [group, key] = el.dataset.setting.split('.');
    await store.updateSettings({ [group]: { [key]: Number(el.value) } }, `Changed ${key} to ${el.value}`);
    toast('Saved');
  }));
}


registerActions({
  'recalc-all': async () => {
    const ok = await confirmDialog({
      title: 'Recalculate all shares?',
      message: 'Every past payment will be split again using the current family shares and each property’s ownership settings. Past statements may change.',
      confirmText: 'Recalculate',
      destructive: true,
    });
    if (!ok) return;
    const n = await store.recalculateShares();
    toast(`Recalculated ${n} payment${n === 1 ? '' : 's'}`);
  },
  'erase-all': async () => {
    const ok = await confirmDialog({
      title: 'Erase everything?',
      message: 'All properties, payments, transfers, settings and history on this iPhone will be deleted. Save a backup first if you may need them.\n\nType ERASE to confirm.',
      confirmText: 'Erase all data',
      destructive: true,
      requireText: 'ERASE',
    });
    if (!ok) return;
    await store.eraseAll();
    location.hash = 'home';
    toast('All data erased');
  },
});

export default { render, mount };
