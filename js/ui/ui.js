// Small UI helpers: escaping, money markup, toasts, bottom sheets and confirm dialogs.
import { formatMoney, toInputString } from '../core/money.js';

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

/** "10,000" without the currency. */
export const amount = (piasters) => formatMoney(piasters, { currency: false });

/** Money with a small "EGP". */
export function moneyHtml(piasters, cls = '') {
  const s = amount(piasters);
  const neg = s.startsWith('−');
  return `<span class="money ${cls}">${neg ? '−' : ''}<span class="cur">EGP</span>${esc(neg ? s.slice(1) : s)}</span>`;
}

/** Value for an amount input: 1000000 → "10,000". */
export function amountInput(piasters) {
  return Number.isInteger(piasters) ? amount(piasters) : '';
}
export { toInputString };

/* ---------------- Toast ---------------- */
export function toast(message, { error = false, actionLabel = null, onAction = null } = {}) {
  const root = document.getElementById('toast-root');
  root.querySelectorAll('.toast').forEach((t) => t.remove());
  const el = document.createElement('div');
  el.className = `toast${error ? ' error' : ''}`;
  el.setAttribute('role', 'status');
  el.innerHTML = `<span class="toast-text">${esc(message)}</span>${actionLabel ? `<button class="toast-action">${esc(actionLabel)}</button>` : ''}`;
  root.appendChild(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('show')));
  const close = () => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 300);
  };
  el.querySelector('.toast-action')?.addEventListener('click', async () => {
    close();
    try {
      await onAction?.();
    } catch (e) {
      toast(e.message, { error: true });
    }
  });
  setTimeout(close, actionLabel ? 6500 : 2600);
}

/* ---------------- Sheets ---------------- */
let openCount = 0;

/**
 * Bottom sheet. opts: { title, body, onMount(api), onClose }
 * api: { el, q(sel), qa(sel), setBody(html), close() }
 */
export function openSheet({
  title = '', body = '', onMount, onClose, wide = false,
}) {
  const backdrop = document.createElement('div');
  backdrop.className = 'backdrop';
  const el = document.createElement('section');
  el.className = `sheet${wide ? ' wide' : ''}`;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', title);
  el.innerHTML = `
    <header class="sheet-head">
      <h2 class="sheet-title">${esc(title)}</h2>
      <button class="sheet-close" data-close aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
    </header>
    <div class="sheet-body">${body}</div>`;
  document.body.append(backdrop, el);
  openCount += 1;
  document.body.classList.add('sheet-open');
  let closed = false;
  const api = {
    el,
    q: (sel) => el.querySelector(sel),
    qa: (sel) => [...el.querySelectorAll(sel)],
    setBody(html) {
      el.querySelector('.sheet-body').innerHTML = html;
    },
    setTitle(t) {
      el.querySelector('.sheet-title').textContent = t;
    },
    close() {
      if (closed) return;
      closed = true;
      el.classList.remove('show');
      backdrop.classList.remove('show');
      openCount -= 1;
      if (openCount <= 0) document.body.classList.remove('sheet-open');
      setTimeout(() => {
        el.remove();
        backdrop.remove();
      }, 320);
      onClose?.();
    },
  };
  backdrop.addEventListener('click', () => api.close());
  el.querySelector('[data-close]').addEventListener('click', () => api.close());
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') api.close();
  });
  requestAnimationFrame(() => requestAnimationFrame(() => {
    el.classList.add('show');
    backdrop.classList.add('show');
  }));
  queueMicrotask(() => {
    try {
      onMount?.(api);
    } catch (e) {
      console.error(e);
      toast(e.message, { error: true });
    }
  });
  return api;
}

/* ---------------- Dialog ---------------- */
/**
 * Simple centred dialog. Resolves true / false, or the typed text when `input` is given (null if cancelled).
 * opts: { title, message, confirmText, cancelText, destructive, input: { type, placeholder, value } }
 */
export function confirmDialog({
  title, message = '', confirmText = 'OK', cancelText = 'Cancel', destructive = false, input = null,
}) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'dialog-wrap';
    wrap.innerHTML = `
      <div class="dialog" role="alertdialog" aria-modal="true">
        <h3>${esc(title)}</h3>
        ${message ? `<p>${esc(message)}</p>` : ''}
        ${input ? `<input class="input" type="${esc(input.type || 'text')}" placeholder="${esc(input.placeholder || '')}" value="${esc(input.value || '')}" autocomplete="off" />` : ''}
        <div class="dialog-actions">
          ${cancelText ? `<button class="btn quiet" data-no>${esc(cancelText)}</button>` : ''}
          <button class="btn ${destructive ? 'danger' : 'primary'}" data-yes>${esc(confirmText)}</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add('show'));
    const field = wrap.querySelector('input');
    if (field) setTimeout(() => field.focus(), 50);
    const done = (v) => {
      wrap.classList.remove('show');
      setTimeout(() => wrap.remove(), 200);
      resolve(v);
    };
    wrap.querySelector('[data-yes]').addEventListener('click', () => done(field ? field.value : true));
    wrap.querySelector('[data-no]')?.addEventListener('click', () => done(field ? null : false));
    field?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') done(field.value);
    });
  });
}

/** Keep an amount input grouped as you type: "10000" → "10,000". */
export function liveAmount(input) {
  input.addEventListener('input', () => {
    const raw = input.value.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[^\d.]/g, '');
    const [whole, ...rest] = raw.split('.');
    const frac = rest.length ? `.${rest.join('').slice(0, 2)}` : '';
    const grouped = whole.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const next = grouped + frac;
    if (next !== input.value) input.value = next;
  });
}

export function busy(button, on, label) {
  if (!button) return;
  if (on) {
    button.dataset.label = button.innerHTML;
    button.disabled = true;
    if (label) button.textContent = label;
  } else {
    button.disabled = false;
    if (button.dataset.label) button.innerHTML = button.dataset.label;
  }
}
