// Batal Properties — application bootstrap, router and app shell.
import * as store from './data/store.js';
import { todayISO } from './core/dates.js';
import { computeReminders, attentionCount } from './core/reminders.js';
import { formatMoney } from './core/money.js';
import {
  initGlobalActions, registerActions, toast, closeAllSheets, esc,
} from './ui/dom.js';
import { icon } from './ui/icons.js';
import { bindNavScroll } from './views/components.js';

import home from './views/home.js';
import properties from './views/properties.js';
import propertyDetail from './views/propertyDetail.js';
import payments from './views/payments.js';
import shares from './views/shares.js';
import member from './views/member.js';
import settlement from './views/settlement.js';
import more from './views/more.js';
import reports from './views/reports.js';
import reportView from './views/reportView.js';
import reminders from './views/reminders.js';
import settings from './views/settings.js';
import family from './views/family.js';
import backup from './views/backup.js';
import security from './views/security.js';
import activity from './views/activity.js';
import about from './views/about.js';
import { renderSetup } from './views/setup.js';
import { showLock, isLocked, initLockWatch } from './views/lock.js';
import { openReceive } from './views/receive.js';
import { openPropertyForm } from './views/propertyForm.js';
import { openCalculator } from './views/calculator.js';

const ROUTES = [
  { pattern: /^(home)?$/, view: home, tab: 'home' },
  { pattern: /^properties$/, view: properties, tab: 'properties' },
  { pattern: /^property\/([\w-]+)$/, view: propertyDetail, tab: 'properties', params: ['id'] },
  { pattern: /^payments$/, view: payments, tab: 'payments' },
  { pattern: /^shares$/, view: shares, tab: 'shares' },
  { pattern: /^member\/([\w-]+)$/, view: member, tab: 'shares', params: ['id'] },
  { pattern: /^settlement(?:\/(\d{4}-\d{2}))?$/, view: settlement, tab: 'shares', params: ['id'] },
  { pattern: /^more$/, view: more, tab: 'more' },
  { pattern: /^reports$/, view: reports, tab: 'more' },
  { pattern: /^report\/([\w-]+)$/, view: reportView, tab: 'more', params: ['id'] },
  { pattern: /^reminders$/, view: reminders, tab: 'more' },
  { pattern: /^settings$/, view: settings, tab: 'more' },
  { pattern: /^family$/, view: family, tab: 'more' },
  { pattern: /^backup$/, view: backup, tab: 'more' },
  { pattern: /^security$/, view: security, tab: 'more' },
  { pattern: /^log$/, view: activity, tab: 'more' },
  { pattern: /^about$/, view: about, tab: 'more' },
];

const TABS = [
  { id: 'home', label: 'Home', icon: 'home', href: 'home' },
  { id: 'properties', label: 'Properties', icon: 'building', href: 'properties' },
  { id: 'payments', label: 'Payments', icon: 'payments', href: 'payments' },
  { id: 'shares', label: 'Shares', icon: 'shares', href: 'shares' },
  { id: 'more', label: 'More', icon: 'more', href: 'more' },
];

let current = { route: null, params: {}, path: null };
let rendering = false;

export function ctx() {
  const state = store.getState();
  return { state, settings: state.settings, today: todayISO(), store };
}

function matchRoute(fullPath) {
  const [path, qs = ''] = fullPath.split('?');
  const query = Object.fromEntries(new URLSearchParams(qs));
  for (const r of ROUTES) {
    const m = path.match(r.pattern);
    if (m) {
      const params = { query };
      (r.params || []).forEach((name, i) => { params[name] = m[i + 1] ? decodeURIComponent(m[i + 1]) : undefined; });
      return { route: r, params };
    }
  }
  return { route: ROUTES[0], params: { query } };
}

function renderTabbar(activeTab) {
  const c = ctx();
  const rem = computeReminders(c.state, c.today, c.settings);
  const badge = attentionCount(rem);
  return TABS.map((t) => `
    <a class="tab${t.id === activeTab ? ' active' : ''}" href="#${t.href}" aria-label="${t.label}">
      ${icon(t.icon)}<span>${t.label}</span>
      ${t.id === 'more' && badge ? `<span class="tab-badge">${badge}</span>` : ''}
    </a>`).join('');
}

export function render({ preserveScroll = false, animate = false } = {}) {
  if (rendering || !store.getState().ready) return;
  if (!store.getSettings().setupComplete) {
    renderSetup(document.getElementById('view'), () => {
      document.getElementById('tabbar').classList.remove('hidden');
      location.hash = 'home';
      render({ animate: true });
    });
    document.getElementById('tabbar').classList.add('hidden');
    return;
  }
  rendering = true;
  try {
    const path = location.hash.replace(/^#\/?/, '');
    const { route, params } = matchRoute(path);
    const changed = current.path !== path;
    current = { route, params, path };
    const root = document.getElementById('view');
    const y = window.scrollY;
    const c = ctx();
    root.innerHTML = route.view.render(params, c);
    root.classList.remove('enter');
    if (animate || changed) {
      void root.offsetWidth;
      root.classList.add('enter');
    }
    document.getElementById('tabbar').innerHTML = renderTabbar(route.tab);
    route.view.mount?.(root, params, c);
    bindNavScroll(root);
    if (preserveScroll && !changed) window.scrollTo(0, y);
    else if (changed) window.scrollTo(0, 0);
    document.title = 'Batal Properties';
  } catch (e) {
    console.error(e);
    document.getElementById('view').innerHTML = `<div class="empty"><div class="e-icon">${icon('alert')}</div><h3>Something went wrong</h3><p>${esc(e.message)}</p><a class="btn inline" href="./">Reload</a></div>`;
  } finally {
    rendering = false;
  }
  updateBadge();
}

/* ---------------- Theme ---------------- */
const media = window.matchMedia('(prefers-color-scheme: dark)');
export function applyTheme() {
  const pref = store.getSettings().appearance?.theme || localStorage.getItem('bp-theme') || 'system';
  const dark = pref === 'dark' || (pref === 'system' && media.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  try { localStorage.setItem('bp-theme', pref); } catch { /* ignore */ }
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#000000' : '#f2f2f7');
}
media.addEventListener?.('change', applyTheme);

/* ---------------- App badge (real, updated when the app runs) ---------------- */
async function updateBadge() {
  if (!('setAppBadge' in navigator)) return;
  try {
    const c = ctx();
    const n = attentionCount(computeReminders(c.state, c.today, c.settings));
    if (n > 0) await navigator.setAppBadge(n);
    else await navigator.clearAppBadge?.();
  } catch { /* permission not granted — ignore */ }
}

/* ---------------- Service worker ---------------- */
function registerSW() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    const showUpdate = (worker) => {
      if (document.querySelector('.update-bar')) return;
      const bar = document.createElement('div');
      bar.className = 'update-bar';
      bar.innerHTML = `${icon('sparkle')}<span>A new version is ready.</span><button>Update</button>`;
      bar.querySelector('button').addEventListener('click', () => {
        worker.postMessage({ type: 'SKIP_WAITING' });
      });
      document.body.appendChild(bar);
    };
    if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      nw?.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) showUpdate(nw);
      });
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  }).catch((e) => console.warn('Service worker registration failed', e));
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // First install: the page simply becomes controlled — no reload needed.
    if (reloading || !hadController) return;
    reloading = true;
    location.reload();
  });
}

/* ---------------- Global actions ---------------- */
registerActions({
  'open-receive': (el) => openReceive({ propertyId: el.dataset.id || null }),
  'add-property': () => openPropertyForm(),
  'open-calculator': () => openCalculator(),
});

/* ---------------- Boot ---------------- */
async function boot() {
  applyTheme();
  initGlobalActions();
  try {
    await store.init();
  } catch (e) {
    document.getElementById('view').innerHTML = `<div class="empty" style="padding-top:80px"><div class="e-icon">${icon('alert')}</div><h3>Storage unavailable</h3><p>${esc(e.message)} Make sure you are not in Private Browsing and that the app is opened over HTTPS.</p></div>`;
    return;
  }
  applyTheme();
  store.subscribe((change) => {
    if (change?.type === 'settings' && change.keys?.includes('appearance')) applyTheme();
    if (!isLocked()) render({ preserveScroll: true });
  });
  window.addEventListener('hashchange', () => {
    closeAllSheets();
    render();
  });
  initLockWatch(() => render({ preserveScroll: true }));
  const sec = store.getSettings().security;
  const start = async () => {
    render({ animate: true });
    if (store.getSettings().setupComplete) {
      try {
        const applied = await store.runAutomations(todayISO());
        for (const a of applied) {
          const last = a.steps[a.steps.length - 1];
          toast(`Rent increase applied · ${a.property.name}: ${formatMoney(last.toAmount)}`);
        }
      } catch (e) {
        console.warn('Automation failed', e);
      }
      requestPersistence();
    }
  };
  if (sec?.pinEnabled && store.getSettings().setupComplete) {
    showLock({ onUnlock: start });
  } else {
    await start();
  }
  registerSW();
}

async function requestPersistence() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
      const s = store.getState();
      if (s.properties.length || s.payments.length) await navigator.storage.persist();
    }
  } catch { /* not supported */ }
}

boot();
