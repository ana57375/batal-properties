// Backup & restore: Save Backup to Files, encrypted backups, verified restore, local snapshots.
import * as store from '../data/store.js';
import {
  esc, toast, confirmDialog, openSheet, alertDialog,
} from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { formatDate, diffDays, todayISO } from '../core/dates.js';
import {
  buildBackup, backupFileName, encryptBackup, decryptBackup, isEncryptedBackup, verifyBackup, parseBackupText,
} from '../core/backup.js';
import { fileReadySheet, pickFileText } from '../ui/share.js';
import { page } from './components.js';

const FILES_HINT = 'In the share sheet tap <b>Save to Files</b> → <b>On My iPhone</b> → <b>Batal Properties</b> → <b>Save</b>. The first time, tap the folder icon with + to create the “Batal Properties” folder.';

function fmtStamp(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${formatDate(iso.slice(0, 10))}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

async function saveBackup({ encrypted }) {
  let password = null;
  if (encrypted) {
    password = await confirmDialog({ title: 'Backup password', message: 'At least 8 characters. Without this password the backup cannot be restored — there is no recovery.', confirmText: 'Next', input: { type: 'password', placeholder: 'Password' } });
    if (password === null) return;
    if (password.length < 8) {
      toast('Use at least 8 characters', { type: 'error' });
      return;
    }
    const again = await confirmDialog({ title: 'Confirm password', confirmText: 'Create backup', input: { type: 'password', placeholder: 'Repeat password' } });
    if (again === null) return;
    if (again !== password) {
      toast('Passwords do not match', { type: 'error' });
      return;
    }
  }
  const now = new Date();
  const backup = await buildBackup(store.getExportData(), { appVersion: store.APP_VERSION, now });
  const payload = encrypted ? await encryptBackup(backup, password) : backup;
  const filename = backupFileName(now, encrypted);
  const blob = new Blob([JSON.stringify(payload, null, encrypted ? 0 : 1)], { type: 'application/json' });
  fileReadySheet({
    blob,
    filename,
    title: 'Backup',
    icon: 'backup',
    heading: encrypted ? 'Password-protected backup ready' : 'Backup ready',
    description: `${backup.counts.properties} properties · ${backup.counts.payments} payments · ${backup.counts.transfers} transfers · full history and settings`,
    hint: FILES_HINT,
    shareLabel: 'Save Backup to Files',
    onResult: async () => {
      await store.markBackupConfirmed(filename, encrypted);
      toast('Backup saved');
    },
  });
}

/** Restore flow (also used from Setup on a new device). Resolves true when data was restored. */
export async function restoreFlow() {
  const file = await pickFileText('.json,application/json,text/plain');
  if (!file) return false;
  let obj = parseBackupText(file.text);
  if (isEncryptedBackup(obj)) {
    const password = await confirmDialog({ title: 'Password-protected backup', message: 'Enter the password used when this backup was saved.', confirmText: 'Unlock', input: { type: 'password', placeholder: 'Password' } });
    if (password === null) return false;
    try {
      obj = await decryptBackup(obj, password);
    } catch (e) {
      await alertDialog({ title: 'Could not open backup', message: e.message });
      return false;
    }
  }
  const v = await verifyBackup(obj);
  return new Promise((resolve) => {
    let done = false;
    openSheet({
      title: 'Restore Backup',
      body: `
        <div class="banner ${v.ok ? 'ok' : 'warn'} mt8">${icon(v.ok ? 'checkCircle' : 'alert')}<div><b>${v.ok ? 'Integrity check passed' : 'This backup cannot be restored'}</b><br>${esc(file.name)}</div></div>
        ${v.counts ? `<div class="list mt12">
          <div class="row"><div class="row-main"><div class="row-title">Saved on</div></div><div class="row-value">${esc(v.counts.exportedAt ? fmtStamp(v.counts.exportedAt) : 'Unknown')}</div></div>
          <div class="row"><div class="row-main"><div class="row-title">Properties</div></div><div class="row-value">${v.counts.properties}${v.counts.archived ? ` (${v.counts.archived} archived)` : ''}</div></div>
          <div class="row"><div class="row-main"><div class="row-title">Payments</div></div><div class="row-value">${v.counts.payments}</div></div>
          <div class="row"><div class="row-main"><div class="row-title">Transfers</div></div><div class="row-value">${v.counts.transfers}</div></div>
          <div class="row"><div class="row-main"><div class="row-title">History entries</div></div><div class="row-value">${v.counts.log}</div></div>
          ${v.counts.members.length ? `<div class="row"><div class="row-main"><div class="row-title">Family</div><div class="row-sub">${esc(v.counts.members.join(', '))}</div></div></div>` : ''}
        </div>` : ''}
        ${v.errors.length ? `<p class="section-caption mt16">Problems found</p><div class="card small red">${v.errors.map((e) => `<div>• ${esc(e)}</div>`).join('')}</div>` : ''}
        ${v.warnings.length ? `<p class="section-caption mt16">Notes</p><div class="card small">${v.warnings.map((e) => `<div>• ${esc(e)}</div>`).join('')}</div>` : ''}
        ${v.ok ? '<p class="section-foot mt12">Restoring replaces all data on this iPhone with the backup. A safety snapshot of the current data is taken first, so this can be undone from “Local snapshots”.</p>' : ''}`,
      foot: v.ok ? '<button class="btn danger-solid" data-restore>Replace all data with this backup</button>' : '<button class="btn gray" data-close>Close</button>',
      onClose: () => { if (!done) resolve(false); },
      onMount(api) {
        api.q('[data-close]')?.addEventListener('click', () => api.close());
        api.q('[data-restore]')?.addEventListener('click', async () => {
          const ok = await confirmDialog({ title: 'Replace all data?', message: 'Current data on this iPhone will be replaced by the backup.', confirmText: 'Restore', destructive: true });
          if (!ok) return;
          try {
            await store.replaceAllData(obj.data, { source: file.name });
            done = true;
            api.close();
            toast('Backup restored');
            resolve(true);
          } catch (e) {
            toast(e.message, { type: 'error' });
          }
        });
      },
    });
  });
}

async function snapshotsSheet() {
  const snaps = await store.listSnapshots();
  openSheet({
    title: 'Local Snapshots',
    leftLabel: 'Done',
    body: `
      <p class="section-foot" style="margin:4px 4px 12px">Automatic copies kept inside the app (one per day and before each restore, last 10). They live in the same storage as your data, so they do not replace backups saved to Files.</p>
      <div class="list">
        ${snaps.length ? snaps.map((s) => `<button class="row" data-snap="${esc(s.id)}"><div class="row-main"><div class="row-title">${esc(fmtStamp(s.createdAt))}</div><div class="row-sub">${esc(s.reason)} · ${s.counts.properties} properties · ${s.counts.payments} payments</div></div><span class="row-chev">${icon('chevronRight')}</span></button>`).join('') : '<div class="row"><div class="row-main"><div class="row-sub">No snapshots yet.</div></div></div>'}
      </div>`,
    onMount(api) {
      api.qa('[data-snap]').forEach((b) => b.addEventListener('click', async () => {
        const snap = snaps.find((s) => s.id === b.dataset.snap);
        const ok = await confirmDialog({ title: 'Restore this snapshot?', message: `Data will be replaced with the copy from ${fmtStamp(snap.createdAt)}. A snapshot of the current data is taken first.`, confirmText: 'Restore', destructive: true });
        if (!ok) return;
        await store.replaceAllData(snap.data, { source: `snapshot of ${fmtStamp(snap.createdAt)}` });
        api.close();
        toast('Snapshot restored');
      }));
    },
  });
}

function render(params, { settings, state }) {
  const b = settings.backup || {};
  const days = b.lastConfirmedAt ? diffDays(b.lastConfirmedAt.slice(0, 10), todayISO()) : null;
  const stale = days === null || days >= (settings.reminders?.backupIntervalDays || 7) || (b.paymentsSinceBackup || 0) > 0;
  const body = `
    <div class="card">
      <div style="display:flex;gap:12px;align-items:center">
        <div class="row-icon" style="background:${stale ? 'var(--orange)' : 'var(--green)'};width:40px;height:40px;border-radius:12px;font-size:22px">${icon(stale ? 'alert' : 'checkCircle')}</div>
        <div class="row-main">
          <div class="row-title" style="font-weight:600">${b.lastConfirmedAt ? `Last backup ${days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`}` : 'No backup saved yet'}</div>
          <div class="row-sub">${b.lastConfirmedAt ? `${esc(fmtStamp(b.lastConfirmedAt))}${b.lastEncrypted ? ' · password-protected' : ''}` : 'Save one now and after recording payments.'}</div>
        </div>
      </div>
      ${b.lastFileName ? `<p class="small muted" style="margin:10px 0 0;word-break:break-all">${esc(b.lastFileName)}</p>` : ''}
      ${(b.paymentsSinceBackup || b.changesSinceBackup) ? `<p class="small" style="margin:8px 0 0;color:var(--orange)">${b.paymentsSinceBackup || 0} new payment${b.paymentsSinceBackup === 1 ? '' : 's'} and ${b.changesSinceBackup || 0} change${b.changesSinceBackup === 1 ? '' : 's'} since the last backup.</p>` : ''}
    </div>

    <div class="btn-stack mt16">
      <button class="btn" data-save>${icon('folder')} Save Backup to Files</button>
      <button class="btn secondary" data-save-enc>${icon('lock')} Save Password-Protected Backup</button>
      <button class="btn gray" data-restore>${icon('restore')} Restore from Backup File</button>
    </div>
    <p class="section-foot">${FILES_HINT}</p>

    <div class="section">
      <p class="section-caption">What each backup contains</p>
      <div class="card small" style="line-height:1.55">
        All ${state.properties.length} propert${state.properties.length === 1 ? 'y' : 'ies'} and tenants, ${state.payments.length} payment${state.payments.length === 1 ? '' : 's'}, ${state.transfers.length} family transfer${state.transfers.length === 1 ? '' : 's'}, rent and increase history, family members and confirmed shares, settings and the activity log. File names include the date and time, e.g. <span class="mono">${esc(backupFileName(new Date()))}</span>. Every file carries a SHA-256 checksum that is verified before restoring.
      </div>
    </div>

    <div class="section">
      <div class="list">
        <button class="row" data-snapshots><div class="row-main"><div class="row-title">Local snapshots</div><div class="row-sub">Automatic in-app copies for quick undo</div></div><span class="row-chev">${icon('chevronRight')}</span></button>
        <a class="row" href="#about"><div class="row-main"><div class="row-title">How iPhone stores this app’s data</div></div><span class="row-chev">${icon('chevronRight')}</span></a>
      </div>
    </div>`;
  return page({ title: 'Backup & Restore', back: { href: 'more', label: 'More' }, body });
}

function mount(root) {
  const guard = (fn) => async () => {
    try {
      await fn();
    } catch (e) {
      toast(e.message, { type: 'error' });
    }
  };
  root.querySelector('[data-save]').addEventListener('click', guard(() => saveBackup({ encrypted: false })));
  root.querySelector('[data-save-enc]').addEventListener('click', guard(() => saveBackup({ encrypted: true })));
  root.querySelector('[data-restore]').addEventListener('click', guard(() => restoreFlow()));
  root.querySelector('[data-snapshots]').addEventListener('click', guard(() => snapshotsSheet()));
}

export default { render, mount };
