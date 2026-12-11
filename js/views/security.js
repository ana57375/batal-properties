// Security: PIN lock, Face ID quick unlock, auto-lock.
import * as store from '../data/store.js';
import { toast, openSheet } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { hashPin, verifyPin } from '../core/crypto.js';
import { page } from './components.js';
import {
  keypadHtml, bindKeypad, faceIdAvailable, registerFaceId, verifyFaceId,
} from './lock.js';

let faceSupport = null;

/** Sheet that asks for a new PIN twice; resolves the hashed record or null. */
export function setPinFlow({ requireCurrent = null } = {}) {
  return new Promise((resolve) => {
    let stage = requireCurrent ? 'current' : 'new';
    let first = null;
    let done = false;
    openSheet({
      title: 'App PIN',
      full: true,
      body: `<div class="lock" style="position:relative;inset:auto;border-radius:18px;min-height:560px;padding:24px 10px">${keypadHtml({ title: stage === 'current' ? 'Enter current PIN' : 'Choose a 6-digit PIN' })}</div>`,
      onClose: () => { if (!done) resolve(null); },
      onMount(api) {
        bindKeypad(api.body, {
          async onComplete(pin, k) {
            if (stage === 'current') {
              if (await verifyPin(pin, requireCurrent)) {
                stage = 'new';
                k.setTitle('Choose a 6-digit PIN');
                k.reset('');
              } else k.reset('Wrong PIN', true);
              return;
            }
            if (stage === 'new') {
              if (/^(\d)\1{5}$/.test(pin) || pin === '123456' || pin === '654321') {
                k.reset('Choose a less predictable PIN', true);
                return;
              }
              first = pin;
              stage = 'confirm';
              k.setTitle('Enter the PIN again');
              k.reset('');
              return;
            }
            if (pin !== first) {
              stage = 'new';
              first = null;
              k.setTitle('Choose a 6-digit PIN');
              k.reset('PINs did not match. Try again.', true);
              return;
            }
            const record = await hashPin(pin);
            done = true;
            api.close();
            resolve(record);
          },
        });
      },
    });
  });
}

function render(params, { settings }) {
  const sec = settings.security || {};
  const body = `
    <div class="form-group">
      <label class="field"><span class="f-label" style="width:auto;flex:1">App lock (PIN)</span><span class="toggle"><input type="checkbox" data-pin ${sec.pinEnabled ? 'checked' : ''}/><span></span></span></label>
      ${sec.pinEnabled ? `
        <button class="field" data-change-pin style="width:100%;color:var(--accent)">Change PIN</button>
        <label class="field" data-face-row style="${faceSupport === false ? 'opacity:.45;pointer-events:none' : ''}"><span class="f-label" style="width:auto;flex:1">Unlock with Face ID</span><span class="toggle"><input type="checkbox" data-face ${sec.faceId ? 'checked' : ''}/><span></span></span></label>
        <div class="field"><label>Auto-lock</label><select data-autolock>${[[0, 'Immediately'], [1, 'After 1 minute'], [5, 'After 5 minutes'], [15, 'After 15 minutes']].map(([v, l]) => `<option value="${v}" ${Number(sec.autoLockMinutes ?? 1) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>` : ''}
    </div>
    ${faceSupport === false && sec.pinEnabled ? '<p class="form-foot">Face ID unlock is not available here (it needs the installed app over HTTPS on a device with Face ID or Touch ID).</p>' : ''}
    <div class="card mt24 small" style="line-height:1.55">
      <b style="display:block;margin-bottom:6px;font-size:15px">${icon('shield')} How your data is protected</b>
      <p style="margin:0 0 8px">Your records stay on this iPhone inside the app’s private storage, which iOS encrypts with your device passcode. Nothing is sent to any server; the app has no analytics or tracking.</p>
      <p style="margin:0 0 8px">The PIN (stored only as a salted hash) keeps the app’s screens private if someone picks up your unlocked phone. Face ID is offered as a faster way to pass the same lock: a web app cannot use Face ID to encrypt data, so it adds convenience, not extra encryption.</p>
      <p style="margin:0">For files that leave the phone, use <a href="#backup">password-protected backups</a> (AES-256 encryption).</p>
    </div>
    ${sec.pinEnabled ? '<p class="form-foot">Forgot the PIN? The only way back in is to delete the app from the Home Screen (which erases its data) and restore your latest backup.</p>' : ''}`;
  return page({ title: 'Security', back: { href: 'more', label: 'More' }, body });
}

function mount(root) {
  const sec = () => store.getSettings().security || {};
  if (faceSupport === null) {
    faceIdAvailable().then((v) => {
      faceSupport = v;
      if (!v) {
        const row = root.querySelector('[data-face-row]');
        if (row) {
          row.style.opacity = '.45';
          row.style.pointerEvents = 'none';
        }
      }
    });
  }
  root.querySelector('[data-pin]')?.addEventListener('change', async (e) => {
    if (e.target.checked) {
      const record = await setPinFlow();
      if (!record) {
        e.target.checked = false;
        return;
      }
      await store.updateSettings({ security: { pinEnabled: true, pin: record, autoLockMinutes: sec().autoLockMinutes ?? 1 } }, 'Enabled app lock');
      toast('App lock enabled');
    } else {
      const ok = await setPinCheck();
      if (!ok) {
        e.target.checked = true;
        return;
      }
      await store.updateSettings({ security: { pinEnabled: false, pin: null, faceId: null } }, 'Disabled app lock');
      toast('App lock turned off');
    }
  });
  root.querySelector('[data-change-pin]')?.addEventListener('click', async () => {
    const record = await setPinFlow({ requireCurrent: sec().pin });
    if (!record) return;
    await store.updateSettings({ security: { pin: record } }, 'Changed app PIN');
    toast('PIN changed');
  });
  root.querySelector('[data-face]')?.addEventListener('change', async (e) => {
    if (e.target.checked) {
      try {
        const rec = await registerFaceId();
        if (!(await verifyFaceId(rec))) throw new Error('Face ID could not be verified.');
        await store.updateSettings({ security: { faceId: rec } }, 'Enabled Face ID unlock');
        toast('Face ID enabled');
      } catch (err) {
        e.target.checked = false;
        toast(err?.name === 'NotAllowedError' ? 'Face ID setup was cancelled' : (err.message || 'Face ID is unavailable'), { type: 'error' });
      }
    } else {
      await store.updateSettings({ security: { faceId: null } }, 'Disabled Face ID unlock');
    }
  });
  root.querySelector('[data-autolock]')?.addEventListener('change', async (e) => {
    await store.updateSettings({ security: { autoLockMinutes: Number(e.target.value) } });
    toast('Saved');
  });
}

/** Ask for the current PIN once (used before turning the lock off). */
function setPinCheck() {
  return new Promise((resolve) => {
    let ok = false;
    openSheet({
      title: 'Turn Off App Lock',
      full: true,
      body: `<div class="lock" style="position:relative;inset:auto;border-radius:18px;min-height:560px;padding:24px 10px">${keypadHtml({ title: 'Enter current PIN' })}</div>`,
      onClose: () => resolve(ok),
      onMount(api) {
        bindKeypad(api.body, {
          async onComplete(pin, k) {
            if (await verifyPin(pin, store.getSettings().security.pin)) {
              ok = true;
              api.close();
            } else k.reset('Wrong PIN', true);
          },
        });
      },
    });
  });
}

export default { render, mount };
