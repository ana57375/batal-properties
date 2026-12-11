// First-run setup: family names, confirmed distribution, optional PIN.
import * as store from '../data/store.js';
import { esc, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { validateMembers, memberLabel, shareFraction, sharePercent } from '../core/shares.js';
import {
  membersFormHtml, readMembersForm, bindMembersForm, DISCLAIMER, CONFIRM_TEXT,
} from './family.js';
import { setPinFlow } from './security.js';
import { restoreFlow } from './backup.js';

const sx = { step: 0, members: null, pin: null };
const STEPS = 4;

function steps(n) {
  return `<div class="setup-steps">${Array.from({ length: STEPS }, (_, i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</div>`;
}

function welcome() {
  return `
    <div class="setup-hero">
      <img src="icons/icon-192.png" alt="Batal Properties" />
      <h1>Batal Properties</h1>
      <p>Your private rent book. Track every property, record payments in seconds and keep the family shares exact.</p>
    </div>
    <div class="feature-list">
      <div class="feature"><div class="f-icon">${icon('plusCircle')}</div><div><b>Receive rent in three taps</b><span>The amount and month are filled in from each property’s rent.</span></div></div>
      <div class="feature"><div class="f-icon">${icon('people')}</div><div><b>Exact family distribution</b><span>Every payment is split to the piaster, with transfers tracked separately.</span></div></div>
      <div class="feature"><div class="f-icon">${icon('trendUp')}</div><div><b>Increases, reminders, reports</b><span>Annual increases, overdue rent, PDF statements and CSV exports.</span></div></div>
      <div class="feature"><div class="f-icon">${icon('lock')}</div><div><b>Private and offline</b><span>Data stays on this iPhone. Back up to the Files app whenever you like.</span></div></div>
    </div>
    <div class="setup-foot btn-stack">
      <button class="btn" data-next>Get Started</button>
      <button class="btn gray" data-restore>${icon('restore')} Restore from a backup</button>
    </div>`;
}

function familyStep() {
  return `
    ${steps(0)}
    <h2>Your family</h2>
    <p class="lead">Enter the four beneficiaries. Their names are used throughout the app and on every statement. Share parts are pre-filled as 2 : 2 : 1 : 1 — adjust them if your arrangement differs.</p>
    ${membersFormHtml(sx.members)}
    <div class="setup-foot btn-stack"><button class="btn" data-next>Continue</button><button class="btn gray" data-back>Back</button></div>`;
}

function confirmStep() {
  const m = sx.members;
  return `
    ${steps(1)}
    <h2>Confirm the distribution</h2>
    <p class="lead">Rent you actually receive will be split like this:</p>
    <div class="list">${m.map((x) => `<div class="row"><div class="row-main"><div class="row-title">${esc(memberLabel(x))}</div><div class="row-sub">${esc(x.isMe ? 'You' : x.relation === 'brother' ? 'Brother' : 'Sister')} · ${x.gender === 'male' ? 'Male' : 'Female'}</div></div><div class="row-value strong">${esc(shareFraction(x, m))} · ${esc(sharePercent(x, m))}</div></div>`).join('')}</div>
    <div class="notice"><b>Please read</b>${esc(DISCLAIMER)}</div>
    <div class="form-group mt16"><label class="check-row"><input type="checkbox" data-confirm /><span>${esc(CONFIRM_TEXT)}</span></label></div>
    <p class="form-foot">You can change names and shares later in More → Family & shares, and set different ownership for individual properties.</p>
    <div class="setup-foot btn-stack"><button class="btn" data-next>Confirm & continue</button><button class="btn gray" data-back>Back</button></div>`;
}

function securityStep() {
  return `
    ${steps(2)}
    <h2>Lock the app?</h2>
    <p class="lead">Add a 6-digit PIN so the app’s screens stay private if someone uses your unlocked iPhone. Face ID unlock can be turned on afterwards in More → Security.</p>
    <div class="card center" style="padding:28px 16px">
      <div class="empty" style="padding:0"><div class="e-icon">${icon(sx.pin ? 'checkCircle' : 'lock')}</div><h3>${sx.pin ? 'PIN set' : 'Optional'}</h3><p style="margin-bottom:0">${sx.pin ? 'The app will ask for your PIN when opened.' : 'You can also do this later.'}</p></div>
    </div>
    <div class="setup-foot btn-stack">
      ${sx.pin ? '<button class="btn" data-next>Continue</button>' : '<button class="btn" data-set-pin>Set a PIN</button><button class="btn gray" data-next>Not now</button>'}
      <button class="btn gray" data-back>Back</button>
    </div>`;
}

function doneStep() {
  return `
    ${steps(3)}
    <h2>Keep a backup</h2>
    <p class="lead">Your data is saved automatically on this iPhone. To protect it against deleting the app or resetting the phone, save backups to the Files app:</p>
    <div class="feature-list" style="margin-top:4px">
      <div class="feature"><div class="f-icon">${icon('folder')}</div><div><b>More → Backup → Save Backup to Files</b><span>Choose On My iPhone → Batal Properties. Password protection is available.</span></div></div>
      <div class="feature"><div class="f-icon">${icon('bell')}</div><div><b>Reminders</b><span>The app reminds you to back up after recording payments.</span></div></div>
      <div class="feature"><div class="f-icon">${icon('restore')}</div><div><b>Restore any time</b><span>Pick a backup file from Files; it is verified before anything is replaced.</span></div></div>
    </div>
    <div class="setup-foot"><button class="btn" data-finish>Start using Batal Properties</button></div>`;
}

export function renderSetup(root, onDone) {
  if (!sx.members) sx.members = structuredClone(store.getSettings().members);
  const views = [welcome, familyStep, confirmStep, securityStep, doneStep];
  root.innerHTML = `<div class="setup">${views[sx.step]()}</div>`;
  window.scrollTo(0, 0);
  window.onscroll = null;
  const go = (n) => {
    sx.step = n;
    renderSetup(root, onDone);
  };
  if (sx.step === 1) bindMembersForm(root, sx.members);
  root.querySelector('[data-back]')?.addEventListener('click', () => {
    if (sx.step === 1) sx.members = readMembersForm(root, sx.members);
    go(sx.step - 1);
  });
  root.querySelector('[data-restore]')?.addEventListener('click', async () => {
    try {
      const ok = await restoreFlow();
      if (ok) onDone();
    } catch (e) {
      toast(e.message, { type: 'error' });
    }
  });
  root.querySelector('[data-set-pin]')?.addEventListener('click', async () => {
    const rec = await setPinFlow();
    if (rec) {
      sx.pin = rec;
      go(3);
    }
  });
  root.querySelector('[data-next]')?.addEventListener('click', () => {
    if (sx.step === 1) {
      const members = readMembersForm(root, sx.members);
      const errors = validateMembers(members);
      sx.members = members;
      if (errors.length) {
        toast(errors[0], { type: 'error' });
        return;
      }
    }
    if (sx.step === 2 && !root.querySelector('[data-confirm]').checked) {
      toast('Please confirm the distribution to continue.', { type: 'error' });
      return;
    }
    go(sx.step + 1);
  });
  root.querySelector('[data-finish]')?.addEventListener('click', async () => {
    await store.saveDistribution({ members: sx.members, statement: CONFIRM_TEXT });
    if (sx.pin) await store.updateSettings({ security: { pinEnabled: true, pin: sx.pin, autoLockMinutes: 1 } }, 'Enabled app lock', { silent: true });
    await store.updateSettings({ setupComplete: true }, 'Completed initial setup');
    sx.step = 0;
    sx.members = null;
    sx.pin = null;
    onDone();
  });
}
