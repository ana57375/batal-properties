// DOM helpers: escaping, global actions, toasts, bottom sheets and iOS-style dialogs.
import { icon } from './icons.js';
import { formatMoney } from '../core/money.js';

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Money with a small currency prefix, for large numbers. */
export function moneyHtml(piasters, opts = {}) {
  const s = formatMoney(piasters, { currency: false, ...opts });
  const neg = s.startsWith('−');
  return `${neg ? '−' : ''}<span class="cur">EGP</span>${esc(neg ? s.slice(1) : s)}`;
}

/** Grouped amount for editable inputs: 22500 → "22,500". */
export function amountInputValue(piasters) {
  if (!Number.isInteger(piasters)) return '';
  return formatMoney(piasters, { currency: false });
}

/** Size a large amount input to its content so the currency label sits right next to it. */
export function autosizeAmount(input) {
  if (!input) return;
  const len = Math.max(1, (input.value || input.placeholder || '0').length);
  input.style.width = `${len * 0.62 + 0.4}em`;
}

/** Small "EGP" prefix for compact grids. */
export function moneySmall(piasters) {
  const s = formatMoney(piasters, { currency: false });
  const neg = s.startsWith('−');
  return `${neg ? '−' : ''}<span class="cur-s">EGP</span>${esc(neg ? s.slice(1) : s)}`;
}

export function delegate(root, type, selector, handler) {
  root.addEventListener(type, (e) => {
    const el = e.target.closest(selector);
    if (el && root.contains(el)) handler(el, e);
  });
}

/* ---------------- Global actions ---------------- */
const actions = {};

export function registerActions(map) {
  Object.assign(actions, map);
}

export function initGlobalActions() {
  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const fn = actions[el.dataset.action];
    if (!fn) return;
    e.preventDefault();
    try {
      await fn(el, e);
    } catch (err) {
      console.error(err);
      toast(err.message || 'Something went wrong', { type: 'error' });
    }
  });
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-href]');
    if (!el || e.defaultPrevented) return;
    e.preventDefault();
    location.hash = el.dataset.href;
  });
}

/* ---------------- Toast ---------------- */
export function toast(message, { type = 'ok', actionLabel = null, onAction = null, duration = 3200 } = {}) {
  const root = document.getElementById('toast-root');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.setAttribute('role', 'status');
  el.innerHTML = `${icon(type === 'error' ? 'alert' : 'checkCircle')}<div class="toast-text">${esc(message)}</div>${actionLabel ? `<button class="toast-action">${esc(actionLabel)}</button>` : ''}`;
  root.appendChild(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('show')));
  let timer = null;
  const close = () => {
    clearTimeout(timer);
    el.classList.remove('show');
    setTimeout(() => el.remove(), 400);
  };
  if (actionLabel) {
    el.querySelector('.toast-action').addEventListener('click', async () => {
      close();
      try {
        await onAction?.();
      } catch (err) {
        toast(err.message, { type: 'error' });
      }
    });
  }
  timer = setTimeout(close, actionLabel ? Math.max(duration, 6000) : duration);
  return close;
}

/* ---------------- Sheets ---------------- */
const sheetStack = [];

function updateBodyLock() {
  document.body.classList.toggle('sheet-open', sheetStack.length > 0 || !!document.querySelector('.dialog-wrap'));
}

/**
 * Open a bottom sheet.
 * opts: { title, body, foot, full, leftLabel, rightLabel, onRight, onMount(api), onClose }
 */
export function openSheet(opts) {
  const z = 50 + sheetStack.length * 2;
  const backdrop = document.createElement('div');
  backdrop.className = 'sheet-backdrop';
  backdrop.style.zIndex = z;
  const el = document.createElement('section');
  el.className = `sheet${opts.full ? ' full' : ''}`;
  el.style.zIndex = z + 1;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.innerHTML = `
    <div class="sheet-grab"></div>
    <header class="sheet-head">
      <button class="nav-btn" data-sheet-close>${esc(opts.leftLabel || 'Cancel')}</button>
      <div class="sheet-title">${esc(opts.title || '')}</div>
      <div class="nav-right">${opts.rightLabel ? `<button class="nav-btn" data-sheet-right style="font-weight:600">${esc(opts.rightLabel)}</button>` : ''}</div>
    </header>
    <div class="sheet-body">${opts.body || ''}</div>
    ${opts.foot ? `<div class="sheet-foot">${opts.foot}</div>` : ''}`;
  document.body.appendChild(backdrop);
  document.body.appendChild(el);
  let closed = false;
  const api = {
    el,
    body: el.querySelector('.sheet-body'),
    q: (sel) => el.querySelector(sel),
    qa: (sel) => [...el.querySelectorAll(sel)],
    setBody(html) {
      api.body.innerHTML = html;
    },
    setFoot(html) {
      let foot = el.querySelector('.sheet-foot');
      if (!foot) {
        foot = document.createElement('div');
        foot.className = 'sheet-foot';
        el.appendChild(foot);
      }
      foot.innerHTML = html;
    },
    setTitle(t) {
      el.querySelector('.sheet-title').textContent = t;
    },
    setLeft(label) {
      el.querySelector('[data-sheet-close]').textContent = label;
    },
    close(result) {
      if (closed) return;
      closed = true;
      el.classList.remove('show');
      backdrop.classList.remove('show');
      const i = sheetStack.indexOf(api);
      if (i >= 0) sheetStack.splice(i, 1);
      updateBodyLock();
      setTimeout(() => {
        el.remove();
        backdrop.remove();
      }, 420);
      opts.onClose?.(result);
    },
  };
  sheetStack.push(api);
  updateBodyLock();
  backdrop.addEventListener('click', () => api.close());
  el.querySelector('[data-sheet-close]').addEventListener('click', () => api.close());
  const right = el.querySelector('[data-sheet-right]');
  if (right && opts.onRight) right.addEventListener('click', () => opts.onRight(api));
  enableDragToClose(el, api);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    el.classList.add('show');
    backdrop.classList.add('show');
  }));
  // Run after openSheet returns so callers can keep a reference to the sheet.
  queueMicrotask(() => {
    Promise.resolve(opts.onMount?.(api)).catch((err) => {
      console.error(err);
      toast(err.message || 'Something went wrong', { type: 'error' });
    });
  });
  return api;
}

function enableDragToClose(el, api) {
  const handles = [el.querySelector('.sheet-grab'), el.querySelector('.sheet-head')];
  let startY = null;
  let dy = 0;
  const onMove = (e) => {
    if (startY === null) return;
    dy = Math.max(0, e.clientY - startY);
    el.style.transform = `translateY(${dy}px)`;
  };
  const onUp = () => {
    if (startY === null) return;
    el.classList.remove('dragging');
    el.style.transform = '';
    if (dy > 110) api.close();
    startY = null;
    dy = 0;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
  };
  for (const h of handles) {
    h.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      startY = e.clientY;
      el.classList.add('dragging');
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
  }
}

export function closeAllSheets() {
  [...sheetStack].reverse().forEach((s) => s.close());
}

export function topSheet() {
  return sheetStack[sheetStack.length - 1] || null;
}

/* ---------------- Dialogs ---------------- */
function showDialog(inner, onReady) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'dialog-wrap';
    wrap.innerHTML = `<div class="sheet-backdrop"></div><div class="dialog" role="alertdialog" aria-modal="true">${inner}</div>`;
    document.body.appendChild(wrap);
    updateBodyLock();
    const dlg = wrap.querySelector('.dialog');
    const bd = wrap.querySelector('.sheet-backdrop');
    requestAnimationFrame(() => requestAnimationFrame(() => {
      dlg.classList.add('show');
      bd.classList.add('show');
    }));
    const done = (value) => {
      dlg.classList.remove('show');
      bd.classList.remove('show');
      setTimeout(() => {
        wrap.remove();
        updateBodyLock();
      }, 360);
      resolve(value);
    };
    bd.addEventListener('click', () => done(null));
    onReady(wrap, done);
  });
}

/**
 * Confirmation dialog. With `input`, resolves to the entered text (or null);
 * with `requireText`, the confirm button stays disabled until the text matches.
 */
export function confirmDialog({ title, message = '', confirmText = 'OK', cancelText = 'Cancel', destructive = false, input = null, requireText = null }) {
  const inputHtml = input || requireText
    ? `<input type="${esc(input?.type || 'text')}" ${input?.inputmode ? `inputmode="${esc(input.inputmode)}"` : ''} placeholder="${esc(input?.placeholder || requireText || '')}" value="${esc(input?.value || '')}" autocomplete="off" autocapitalize="off" />`
    : '';
  const inner = `
    <div class="dialog-box">
      <div class="dialog-msg"><h3>${esc(title)}</h3>${message ? `<p>${esc(message)}</p>` : ''}${inputHtml}</div>
      <button class="dialog-btn ${destructive ? 'destructive' : ''} bold" data-ok>${esc(confirmText)}</button>
    </div>
    <button class="dialog-btn dialog-cancel" data-cancel>${esc(cancelText)}</button>`;
  return showDialog(inner, (wrap, done) => {
    const inp = wrap.querySelector('input');
    const ok = wrap.querySelector('[data-ok]');
    if (requireText) {
      ok.disabled = true;
      ok.style.opacity = 0.4;
      inp.addEventListener('input', () => {
        const match = inp.value.trim() === requireText;
        ok.disabled = !match;
        ok.style.opacity = match ? 1 : 0.4;
      });
    }
    if (inp) setTimeout(() => inp.focus(), 350);
    ok.addEventListener('click', () => done(input ? inp.value : true));
    wrap.querySelector('[data-cancel]').addEventListener('click', () => done(input ? null : false));
    if (inp) inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !ok.disabled) done(input ? inp.value : true); });
  });
}

export function alertDialog({ title, message = '', okText = 'OK' }) {
  const inner = `<div class="dialog-box"><div class="dialog-msg"><h3>${esc(title)}</h3>${message ? `<p>${esc(message)}</p>` : ''}</div><button class="dialog-btn bold" data-ok>${esc(okText)}</button></div>`;
  return showDialog(inner, (wrap, done) => {
    wrap.querySelector('[data-ok]').addEventListener('click', () => done(true));
  });
}

/** iOS action sheet. actions: [{label, value, destructive}] → resolves value or null. */
export function actionSheet({ title = '', message = '', actions: list }) {
  const head = title || message ? `<div class="dialog-msg">${title ? `<h3>${esc(title)}</h3>` : ''}${message ? `<p>${esc(message)}</p>` : ''}</div>` : '';
  const inner = `<div class="dialog-box">${head}${list.map((a, i) => `<button class="dialog-btn ${a.destructive ? 'destructive' : ''}" data-i="${i}">${esc(a.label)}</button>`).join('')}</div>
    <button class="dialog-btn dialog-cancel" data-cancel>Cancel</button>`;
  return showDialog(inner, (wrap, done) => {
    wrap.querySelectorAll('[data-i]').forEach((b) => b.addEventListener('click', () => done(list[Number(b.dataset.i)].value)));
    wrap.querySelector('[data-cancel]').addEventListener('click', () => done(null));
  });
}

/** Prevent double submission of async handlers. */
export function once(button, fn) {
  return async (...args) => {
    if (button.dataset.busy === '1') return;
    button.dataset.busy = '1';
    button.disabled = true;
    try {
      return await fn(...args);
    } finally {
      button.dataset.busy = '0';
      button.disabled = false;
    }
  };
}
