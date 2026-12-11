// Optional 6-digit passcode. Only a salted hash is stored, on this device only.
import * as store from '../data/store.js';
import { hashPin, verifyPin } from '../core/crypto.js';
import { openSheet, toast, confirmDialog } from '../ui/ui.js';
import { icon } from '../ui/icons.js';

const LEN = 6;

function keypadHtml() {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'];
  return `<div class="dots" data-dots>${'<i></i>'.repeat(LEN)}</div>
    <div class="keypad">${keys.map((k) => {
    if (!k) return '<span class="blank"></span>';
    if (k === 'del') return '<button class="del" data-key="del" aria-label="Delete">Delete</button>';
    return `<button data-key="${k}">${k}</button>`;
  }).join('')}</div>`;
}

/** Wire a keypad inside `root`. onComplete(pin) may return false to shake and clear. */
function bindKeypad(root, onComplete) {
  let pin = '';
  let busyNow = false;
  const dots = () => root.querySelectorAll('[data-dots] i').forEach((d, i) => d.classList.toggle('on', i < pin.length));
  const press = async (k) => {
    if (busyNow) return;
    if (k === 'del') pin = pin.slice(0, -1);
    else if (pin.length < LEN) pin += k;
    dots();
    if (pin.length === LEN) {
      busyNow = true;
      const ok = await onComplete(pin);
      busyNow = false;
      if (ok === false) {
        const d = root.querySelector('[data-dots]');
        d.classList.add('shake');
        setTimeout(() => d.classList.remove('shake'), 400);
      }
      pin = '';
      dots();
    }
  };
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-key]');
    if (b) press(b.dataset.key);
  });
  const onKey = (e) => {
    if (/^\d$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') press('del');
  };
  document.addEventListener('keydown', onKey);
  return () => document.removeEventListener('keydown', onKey);
}

/** Show the lock screen; resolves once the right passcode is entered. */
export function showLock() {
  const root = document.getElementById('lock-root');
  return new Promise((resolve) => {
    root.innerHTML = `<div class="lock">
      ${icon('lock', 'ic-lock')}
      <h2>Batal Properties</h2>
      <p data-msg>Enter your passcode</p>
      ${keypadHtml()}
      <button class="forgot" data-forgot>Forgot passcode?</button>
    </div>`;
    const unbind = bindKeypad(root, async (pin) => {
      if (await verifyPin(pin, store.getState().lock)) {
        unbind();
        root.innerHTML = '';
        resolve();
        return true;
      }
      root.querySelector('[data-msg]').textContent = 'Wrong passcode. Try again.';
      return false;
    });
    root.querySelector('[data-forgot]').addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Forgot your passcode?',
        message: 'The passcode cannot be recovered. You can erase all data on this iPhone and then restore it from a backup file.',
        confirmText: 'Erase all data',
        destructive: true,
      });
      if (!ok) return;
      await store.eraseAll();
      unbind();
      root.innerHTML = '';
      location.hash = '';
      resolve();
    });
  });
}

/** Turn the passcode on (enter twice) or off. */
export async function openPasscodeSheet() {
  if (store.getState().lock) {
    const ok = await confirmDialog({ title: 'Turn off the passcode?', message: 'The app will open without a passcode.', confirmText: 'Turn off' });
    if (!ok) return;
    await store.setLock(null);
    toast('Passcode turned off');
    return;
  }
  let first = null;
  openSheet({
    title: 'Set a passcode',
    body: `<div style="display:flex;flex-direction:column;align-items:center;padding-bottom:8px">
      <p class="sheet-lead" data-msg style="text-align:center">Choose a 6-digit passcode</p>
      ${keypadHtml()}</div>`,
    onMount(api) {
      const unbind = bindKeypad(api.el, async (pin) => {
        const msg = api.q('[data-msg]');
        if (!first) {
          first = pin;
          msg.textContent = 'Enter it again to confirm';
          return true;
        }
        if (pin !== first) {
          first = null;
          msg.textContent = "The passcodes didn't match. Choose a 6-digit passcode";
          return false;
        }
        await store.setLock(await hashPin(pin));
        unbind();
        api.close();
        toast('Passcode turned on');
        return true;
      });
      const close = api.close;
      api.close = () => {
        unbind();
        close();
      };
    },
  });
}
