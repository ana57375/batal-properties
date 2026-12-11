// App lock: PIN keypad, optional Face ID (WebAuthn platform authenticator), auto-lock.
import * as store from '../data/store.js';
import { verifyPin, randomBytes, bytesToBase64, base64ToBytes } from '../core/crypto.js';
import { icon } from '../ui/icons.js';
import { esc } from '../ui/dom.js';

let locked = false;
let hiddenAt = null;
let onUnlockCb = null;
const PIN_LEN = 6;

export function isLocked() {
  return locked;
}

/* ---------------- Face ID via WebAuthn ---------------- */
export async function faceIdAvailable() {
  try {
    return !!(window.PublicKeyCredential && window.isSecureContext
      && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

const b64url = (bytes) => bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function registerFaceId() {
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge: randomBytes(32),
      rp: { name: 'Batal Properties', id: location.hostname },
      user: { id: randomBytes(16), name: 'Batal Properties app lock', displayName: 'Batal Properties' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: 60000,
      attestation: 'none',
    },
  });
  if (!cred) throw new Error('Face ID setup was cancelled.');
  return { credentialId: bytesToBase64(new Uint8Array(cred.rawId)), createdAt: new Date().toISOString() };
}

/** Returns true only if the platform authenticator verified the user for our stored credential. */
export async function verifyFaceId(record) {
  if (!record?.credentialId) return false;
  const challenge = randomBytes(32);
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge,
      rpId: location.hostname,
      allowCredentials: [{ type: 'public-key', id: base64ToBytes(record.credentialId), transports: ['internal'] }],
      userVerification: 'required',
      timeout: 60000,
    },
  });
  if (!assertion) return false;
  if (bytesToBase64(new Uint8Array(assertion.rawId)) !== record.credentialId) return false;
  const client = JSON.parse(new TextDecoder().decode(assertion.response.clientDataJSON));
  if (client.type !== 'webauthn.get' || client.challenge !== b64url(challenge) || client.origin !== location.origin) return false;
  const flags = new Uint8Array(assertion.response.authenticatorData)[32];
  // bit 0: user present, bit 2: user verified (Face ID / passcode)
  return (flags & 0x01) === 0x01 && (flags & 0x04) === 0x04;
}

/* ---------------- Keypad ---------------- */
export function keypadHtml({ title, message = '', faceId = false }) {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', faceId ? 'face' : '', '0', 'del'];
  return `
    <img class="lock-logo" src="icons/icon-192.png" alt="" />
    <h2 data-title>${esc(title)}</h2>
    <div class="pin-dots" data-dots>${'<i></i>'.repeat(PIN_LEN)}</div>
    <div class="lock-msg" data-msg>${esc(message)}</div>
    <div class="keypad">
      ${keys.map((k) => {
    if (k === '') return '<span class="key blank"></span>';
    if (k === 'face') return `<button class="key fn" data-face aria-label="Use Face ID">${icon('faceid')}</button>`;
    if (k === 'del') return `<button class="key fn" data-del aria-label="Delete">${icon('chevronLeft')}</button>`;
    return `<button class="key" data-k="${k}">${k}</button>`;
  }).join('')}
    </div>`;
}

/** Bind a keypad inside `root`; calls onComplete(pin, api) when 6 digits are entered. */
export function bindKeypad(root, { onComplete, onFace }) {
  let pin = '';
  const dots = () => root.querySelectorAll('[data-dots] i').forEach((d, i) => d.classList.toggle('on', i < pin.length));
  const api = {
    reset(msg = '', shake = false) {
      pin = '';
      dots();
      root.querySelector('[data-msg]').textContent = msg;
      if (shake) {
        const el = root.querySelector('[data-dots]');
        el.classList.remove('shake');
        void el.offsetWidth;
        el.classList.add('shake');
      }
    },
    setTitle(t) {
      root.querySelector('[data-title]').textContent = t;
    },
  };
  const press = async (k) => {
    if (k === 'del') pin = pin.slice(0, -1);
    else if (pin.length < PIN_LEN) pin += k;
    dots();
    if (pin.length === PIN_LEN) {
      const value = pin;
      setTimeout(() => onComplete(value, api), 120);
    }
  };
  root.addEventListener('click', (e) => {
    const k = e.target.closest('[data-k]');
    if (k) press(k.dataset.k);
    if (e.target.closest('[data-del]')) press('del');
    if (e.target.closest('[data-face]')) onFace?.(api);
  });
  const onKey = (e) => {
    if (!root.isConnected || !root.querySelector('[data-dots]')) {
      document.removeEventListener('keydown', onKey);
      return;
    }
    if (e.target?.closest?.('input, textarea, select')) return;
    if (/^\d$/.test(e.key)) press(e.key);
    if (e.key === 'Backspace') press('del');
  };
  document.addEventListener('keydown', onKey);
  return api;
}

/* ---------------- Lock screen ---------------- */
export function showLock({ onUnlock } = {}) {
  const sec = store.getSettings().security;
  if (!sec?.pinEnabled) {
    onUnlock?.();
    return;
  }
  locked = true;
  onUnlockCb = onUnlock || onUnlockCb;
  const root = document.getElementById('lock-root');
  root.innerHTML = `<div class="lock">${keypadHtml({ title: 'Enter PIN', faceId: !!sec.faceId })}</div>`;
  root.classList.add('show');
  document.body.classList.remove('app-hidden');
  let attempts = 0;
  const unlock = () => {
    locked = false;
    root.classList.remove('show');
    root.innerHTML = '';
    const cb = onUnlockCb;
    onUnlockCb = null;
    cb?.();
  };
  const tryFace = async (api) => {
    try {
      if (await verifyFaceId(sec.faceId)) unlock();
      else api.reset('Face ID not recognised. Enter your PIN.');
    } catch {
      api.reset('Face ID unavailable. Enter your PIN.');
    }
  };
  bindKeypad(root.firstElementChild, {
    async onComplete(pin, api) {
      if (await verifyPin(pin, sec.pin)) {
        unlock();
      } else {
        attempts += 1;
        const wait = attempts >= 5 ? Math.min(60, (attempts - 4) * 10) : 0;
        api.reset(wait ? `Wrong PIN. Try again in ${wait} s.` : 'Wrong PIN', true);
        if (wait) {
          root.style.pointerEvents = 'none';
          setTimeout(() => {
            root.style.pointerEvents = '';
            api.reset('');
          }, wait * 1000);
        }
      }
    },
    onFace: tryFace,
  });
}

/** Lock again after the app has been in the background longer than the auto-lock time. */
export function initLockWatch(afterUnlock) {
  document.addEventListener('visibilitychange', () => {
    const sec = store.getSettings().security;
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      if (sec?.pinEnabled) document.body.classList.add('app-hidden');
      return;
    }
    document.body.classList.remove('app-hidden');
    if (!sec?.pinEnabled || locked || hiddenAt === null) return;
    const minutes = Number(sec.autoLockMinutes ?? 1);
    if (Date.now() - hiddenAt >= minutes * 60000) showLock({ onUnlock: afterUnlock });
    hiddenAt = null;
  });
}
