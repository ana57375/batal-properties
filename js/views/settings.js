// Settings: family and shares, backup to Files, restore, passcode, erase.
import * as store from '../data/store.js';
import {
  memberName, partsLabel, DEFAULT_MEMBERS,
} from '../core/calc.js';
import { formatDate, todayISO } from '../core/dates.js';
import { parseParts, formatParts } from '../core/money.js';
import { encryptText } from '../core/crypto.js';
import { buildBackup, backupFileName, readBackup } from '../core/backup.js';
import {
  esc, openSheet, toast, confirmDialog, busy,
} from '../ui/ui.js';
import { icon } from '../ui/icons.js';
import { shareFile, pickFileText } from '../ui/share.js';
import { openPasscodeSheet } from './lock.js';

export function render() {
  const state = store.getState();
  const { members, backup } = state.settings;
  const last = backup.lastAt ? `Last saved ${formatDate(backup.lastAt.slice(0, 10), 'long')}` : 'No backup saved yet';
  return `
    <header class="page-head"><h1>Settings</h1></header>

    <div class="section-head"><h2>Family</h2><button class="link" data-act="family">Edit</button></div>
    <div class="list">
      ${members.map((m) => `<button class="row" data-act="family">
        <span class="avatar">${esc((memberName(m)[0] || '?').toUpperCase())}</span>
        <div class="row-main"><div class="row-title">${esc(memberName(m))}${m.isMe ? ' <span style="color:var(--ink-3);font-weight:500">(you)</span>' : ''}</div><div class="row-sub">${esc(partsLabel(m, members))}</div></div>
      </button>`).join('')}
    </div>

    <div class="section-head"><h2>Backup</h2></div>
    <div class="list">
      <button class="row" data-act="backup">${icon('save')}<div class="row-main"><div class="row-title">Save backup to Files</div><div class="row-sub">${esc(last)}</div></div></button>
      <button class="row" data-act="restore">${icon('restore')}<div class="row-main"><div class="row-title">Restore from a backup</div></div></button>
    </div>
    ${store.backupDue() ? '<p class="notice">You have changes that are not in a backup yet.</p>' : ''}
    <p class="foot-note">Your data is kept only on this iPhone, not in iCloud. Save a backup to the Files app from time to time.</p>

    <div class="section-head"><h2>Privacy</h2></div>
    <div class="list">
      <button class="row" data-act="passcode">${icon('lock')}<div class="row-main"><div class="row-title">Passcode</div></div><div class="row-end"><div class="row-sub">${state.lock ? 'On' : 'Off'}</div></div></button>
    </div>

    <div class="list" style="margin-top:30px">
      <button class="row" data-act="erase"><div class="row-main"><div class="row-title" style="color:var(--red)">Erase all data</div></div></button>
    </div>
    <p class="foot-note" style="text-align:center;margin-top:24px">Batal Properties ${store.APP_VERSION}. Works offline, with no tracking.</p>`;
}

export const actions = {
  family: () => openFamilyEditor(),
  backup: () => openBackupSheet(),
  restore: () => restoreFlow(),
  passcode: () => openPasscodeSheet(),
  erase: async () => {
    const ok = await confirmDialog({
      title: 'Erase all data?',
      message: 'All properties, payments and family details will be deleted from this iPhone. Save a backup first if you may need them.',
      confirmText: 'Erase',
      destructive: true,
    });
    if (!ok) return;
    await store.eraseAll();
    location.hash = '';
    toast('All data erased');
  },
};

/* ---------------- Family editor (also used by setup) ---------------- */
export function familyFormHtml(members) {
  return `
    <div class="labels"><span>Name</span><span>Parts</span><span></span></div>
    <div data-members>${members.map((m) => memberRowHtml(m)).join('')}</div>
    <button class="btn quiet small" data-add-member style="margin:2px 0 14px">${icon('plus')}Add person</button>
    <p class="foot-note" style="margin-top:0">Rent is shared by parts. The usual split between two brothers and two sisters is 2 : 2 : 1 : 1. Change the parts if your family's arrangement is different.</p>`;
}

function memberRowHtml(m) {
  return `<div class="member-edit" data-member="${esc(m.id)}" ${m.isMe ? 'data-me' : ''}>
    <input class="input" data-name value="${esc(m.name || '')}" placeholder="${esc(m.isMe ? 'Your name' : `${m.role || 'Family member'}'s name`)}" autocomplete="off" aria-label="Name" />
    <input class="input parts" data-parts inputmode="decimal" value="${esc(formatParts(m.weight))}" aria-label="Parts" />
    ${m.isMe ? '<span class="icon-btn" title="You" style="font-size:13px">You</span>' : `<button class="icon-btn" data-remove-member aria-label="Remove">${icon('trash')}</button>`}
  </div>`;
}

export function bindFamilyForm(root) {
  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-add-member]')) {
      const id = store.uid();
      root.querySelector('[data-members]').insertAdjacentHTML('beforeend', memberRowHtml({
        id, name: '', role: 'Family member', weight: 100,
      }));
      root.querySelector(`[data-member="${id}"] [data-name]`).focus();
    }
    const rm = e.target.closest('[data-remove-member]');
    if (rm) rm.closest('[data-member]').remove();
  });
}

export function readFamilyForm(root, existing) {
  return [...root.querySelectorAll('[data-member]')].map((row) => {
    const prev = existing.find((m) => m.id === row.dataset.member) || DEFAULT_MEMBERS.find((m) => m.id === row.dataset.member) || {};
    const weight = parseParts(row.querySelector('[data-parts]').value);
    return {
      ...prev,
      id: row.dataset.member,
      name: row.querySelector('[data-name]').value.trim(),
      role: prev.role || 'Family member',
      weight: weight ?? 0,
      ...(row.hasAttribute('data-me') ? { isMe: true } : {}),
    };
  });
}

function openFamilyEditor() {
  const members = store.getState().settings.members;
  openSheet({
    title: 'Family',
    body: `${familyFormHtml(members)}<button class="btn primary block" data-save>Save</button>`,
    onMount(api) {
      bindFamilyForm(api.el);
      api.q('[data-save]').addEventListener('click', async () => {
        const next = readFamilyForm(api.el, members);
        const removed = members.filter((m) => !next.some((n) => n.id === m.id));
        if (removed.length) {
          const ok = await confirmDialog({
            title: `Remove ${removed.map(memberName).join(' and ')}?`,
            message: 'Their added or deducted amounts will be removed too. Shares are recalculated for every month.',
            confirmText: 'Remove',
            destructive: true,
          });
          if (!ok) return;
        }
        try {
          await store.saveMembers(next);
          api.close();
          toast('Family saved');
        } catch (err) {
          toast(err.message, { error: true });
        }
      });
    },
  });
}

/* ---------------- Backup ---------------- */
function openBackupSheet() {
  let withPassword = false;
  openSheet({
    title: 'Save backup',
    onMount(api) {
      const start = () => {
        api.setBody(`
          <p class="sheet-lead">Creates one file with all your properties, payments and family details. Then choose <strong>Save to Files</strong> and <strong>On My iPhone</strong>.</p>
          <div class="seg" style="margin-bottom:16px">
            <button data-pw="0" class="${withPassword ? '' : 'on'}">No password</button>
            <button data-pw="1" class="${withPassword ? 'on' : ''}">With password</button>
          </div>
          <div data-pw-fields ${withPassword ? '' : 'hidden'}>
            <label class="field"><span>Password</span><input class="input" type="password" data-p1 autocomplete="new-password" /></label>
            <label class="field"><span>Repeat password</span><input class="input" type="password" data-p2 autocomplete="new-password" />
              <span class="hint">A forgotten password cannot be recovered.</span></label>
          </div>
          <button class="btn primary block" data-make>Create backup</button>`);
      };
      start();
      api.el.addEventListener('click', async (e) => {
        const pw = e.target.closest('[data-pw]');
        if (pw) {
          withPassword = pw.dataset.pw === '1';
          api.qa('[data-pw]').forEach((b) => b.classList.toggle('on', b === pw));
          api.q('[data-pw-fields]').hidden = !withPassword;
          return;
        }
        const make = e.target.closest('[data-make]');
        if (!make) return;
        let password = null;
        if (withPassword) {
          password = api.q('[data-p1]').value;
          if (password.length < 6) {
            toast('Use a password of at least 6 characters.', { error: true });
            return;
          }
          if (password !== api.q('[data-p2]').value) {
            toast("The passwords don't match.", { error: true });
            return;
          }
        }
        busy(make, true, 'Creating…');
        try {
          const now = new Date();
          const backup = await buildBackup(store.getState(), now);
          let text = JSON.stringify(backup, null, 1);
          if (password) text = JSON.stringify(await encryptText(text, password, { exportedAt: backup.exportedAt }));
          const name = backupFileName(now, !!password);
          const blob = new Blob([text], { type: 'application/json' });
          api.setBody(`
            <p class="sheet-lead">Your backup is ready${password ? ' and protected with your password' : ''}.</p>
            <div class="list" style="margin-bottom:18px"><div class="row"><div class="row-main"><div class="row-title" style="white-space:normal;word-break:break-all;font-size:15.5px">${esc(name)}</div><div class="row-sub">${backup.counts.properties} properties, ${backup.counts.payments} payments</div></div></div></div>
            <button class="btn primary block" data-save-file>${icon('save')}Save to Files</button>`);
          api.q('[data-save-file]').addEventListener('click', async () => {
            const r = await shareFile(blob, name);
            if (r === 'cancelled') return;
            await store.noteBackupSaved(name);
            api.close();
            toast('Backup saved');
          });
        } catch (err) {
          busy(make, false);
          toast(err.message, { error: true });
        }
      });
    },
  });
}

/* ---------------- Restore ---------------- */
export async function restoreFlow() {
  let file;
  try {
    file = await pickFileText();
  } catch (err) {
    toast(err.message, { error: true });
    return;
  }
  if (!file) return;
  let result;
  let password = null;
  for (;;) {
    try {
      result = await readBackup(file.text, { password, today: todayISO() });
      break;
    } catch (err) {
      if (err.needsPassword || /Wrong password/.test(err.message)) {
        password = await confirmDialog({
          title: err.needsPassword ? 'Enter the backup password' : 'Wrong password',
          message: err.needsPassword ? 'This backup is protected with a password.' : 'Try again.',
          confirmText: 'Open',
          input: { type: 'password', placeholder: 'Password' },
        });
        if (password === null) return;
        continue;
      }
      toast(err.message, { error: true });
      return;
    }
  }
  const { data } = result;
  const when = result.exportedAt ? formatDate(result.exportedAt.slice(0, 10), 'long') : 'an earlier date';
  const hasData = store.getState().properties.length > 0;
  const ok = await confirmDialog({
    title: 'Restore this backup?',
    message: `Backup from ${when}: ${data.properties.length} properties and ${data.payments.length} payments.${hasData ? ' Your current data will be replaced.' : ''}`,
    confirmText: 'Restore',
    destructive: hasData,
  });
  if (!ok) return;
  try {
    const previous = await store.replaceAll(data);
    location.hash = '';
    toast('Backup restored', hasData ? { actionLabel: 'Undo', onAction: () => store.replaceAll(previous) } : {});
    if (result.warnings.length) setTimeout(() => toast(result.warnings[0]), 7000);
  } catch (err) {
    toast(err.message, { error: true });
  }
}
