// App shell: screens, tab bar, passcode lock and offline updates.
import * as store from './data/store.js';
import * as month from './views/month.js';
import * as properties from './views/properties.js';
import * as settings from './views/settings.js';
import * as setup from './views/setup.js';
import * as calculator from './views/calculator.js';
import { showLock } from './views/lock.js';
import { toast, esc } from './ui/ui.js';
import { icon } from './ui/icons.js';
import { propertyReminders } from './core/calc.js';
import { todayISO } from './core/dates.js';

const viewEl = document.getElementById('view');
const tabbar = document.getElementById('tabbar');
let current = null;
let lastMonth = null;
let locked = false;

function parseRoute() {
  const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
  if (h === 'properties') return { name: 'properties', view: properties, params: {} };
  if (h === 'settings') return { name: 'settings', view: settings, params: {} };
  if (h === 'calculator') return { name: 'calculator', view: calculator, params: {} };
  const m = h.match(/^month\/(\d{4}-\d{2})$/);
  const params = { month: month.parseMonthParam(m?.[1] || lastMonth) };
  return { name: 'month', view: month, params };
}

function renderTabbar(active) {
  const tabs = [
    { name: 'month', href: `#month/${lastMonth || month.currentMonth()}`, label: 'Month', ic: 'month' },
    { name: 'properties', href: '#properties', label: 'Properties', ic: 'home' },
    { name: 'calculator', href: '#calculator', label: 'Calculator', ic: 'calc' },
    { name: 'settings', href: '#settings', label: 'Settings', ic: 'settings' },
  ];
  const dots = {
    settings: store.backupDue() ? 'Backup recommended' : null,
    properties: propertyReminders(store.getState().properties, todayISO()).length ? 'Reminders' : null,
  };
  tabbar.hidden = false;
  tabbar.innerHTML = tabs.map((t) => `<a href="${t.href}" class="${t.name === active ? 'on' : ''}" ${t.name === active ? 'aria-current="page"' : ''}>${icon(t.ic)}<span>${esc(t.label)}</span>${dots[t.name] ? `<i class="dot" aria-label="${dots[t.name]}"></i>` : ''}</a>`).join('');
}

function render() {
  if (locked) return;
  const state = store.getState();
  if (!state.settings.setupDone) {
    const first = current?.name !== 'setup';
    current = { name: 'setup', view: setup, params: {} };
    if (first) {
      viewEl.innerHTML = setup.render();
      setup.mount(viewEl);
    }
    viewEl.classList.add('no-tabs');
    tabbar.hidden = true;
    return;
  }
  const route = parseRoute();
  const same = current && current.name === route.name && current.params.month === route.params.month;
  const y = window.scrollY;
  current = route;
  if (route.name === 'month') lastMonth = route.params.month;
  viewEl.classList.remove('no-tabs');
  viewEl.innerHTML = route.view.render(route.params);
  route.view.mount?.(viewEl);
  renderTabbar(route.name);
  window.scrollTo(0, same ? y : 0);
}

viewEl.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || !viewEl.contains(el)) return;
  const fn = current?.view.actions?.[el.dataset.act];
  if (!fn) return;
  e.preventDefault();
  try {
    await fn(el, current);
  } catch (err) {
    console.error(err);
    toast(err.message || 'Something went wrong', { error: true });
  }
});

async function lockNow() {
  if (locked || !store.getState().lock) return;
  locked = true;
  await showLock();
  locked = false;
  render();
}

/* Hide content in the app switcher and lock again after a minute away. */
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    hiddenAt = Date.now();
    document.body.classList.add('hidden-app');
  } else {
    document.body.classList.remove('hidden-app');
    if (store.getState().lock && Date.now() - hiddenAt > 60000) lockNow();
  }
});

function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    const showUpdate = (worker) => {
      if (document.querySelector('.update-bar')) return;
      const bar = document.createElement('div');
      bar.className = 'update-bar';
      bar.innerHTML = '<span>A new version is ready.</span><button class="btn small">Update</button>';
      bar.querySelector('button').addEventListener('click', () => worker.postMessage({ type: 'SKIP_WAITING' }));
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
      if (!document.hidden) reg.update().catch(() => {});
    });
  }).catch(() => {});
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading || !hadController) return;
    reloading = true;
    location.reload();
  });
}

async function boot() {
  try {
    await store.init();
  } catch (err) {
    viewEl.innerHTML = `<div class="empty" style="margin-top:40px"><h3>The app could not open its data</h3><p>${esc(err.message)}</p></div>`;
    return;
  }
  store.subscribe(render);
  window.addEventListener('hashchange', render);
  if (store.getState().lock) await lockNow();
  else render();
  registerServiceWorker();
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
}

boot();
