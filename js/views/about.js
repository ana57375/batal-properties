// Storage & about: honest explanation of iPhone storage, offline use and status.
import * as store from '../data/store.js';
import { esc, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { page, rerenderView } from './components.js';

const info = { estimate: null, persisted: null, loaded: false };

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

function render(params, { state }) {
  const usage = info.estimate?.usage;
  const body = `
    <div class="list">
      <div class="row"><div class="row-main"><div class="row-title">Version</div></div><div class="row-value">${esc(store.APP_VERSION)}</div></div>
      <div class="row"><div class="row-main"><div class="row-title">Running as</div></div><div class="row-value">${isStandalone() ? 'Home Screen app' : 'Browser tab'}</div></div>
      <div class="row"><div class="row-main"><div class="row-title">Offline ready</div></div><div class="row-value">${navigator.serviceWorker?.controller ? 'Yes' : 'After next launch'}</div></div>
      <div class="row"><div class="row-main"><div class="row-title">Storage used</div></div><div class="row-value">${usage !== undefined && usage !== null ? `${(usage / 1024 / 1024).toFixed(2)} MB` : '—'}</div></div>
      <div class="row"><div class="row-main"><div class="row-title">Persistent storage</div></div><div class="row-value">${info.persisted === null ? '—' : info.persisted ? 'Granted' : 'Not granted'}</div></div>
      <div class="row"><div class="row-main"><div class="row-title">Records</div></div><div class="row-value">${state.properties.length} properties · ${state.payments.length} payments</div></div>
    </div>
    ${!isStandalone() ? `<div class="banner warn mt16">${icon('alert')}<div>You are using the app in a browser tab. Install it (Share → Add to Home Screen) and keep using the installed app — its data is stored separately from Safari.</div></div>` : ''}
    <button class="btn gray mt16" data-update>${icon('refresh')} Check for update</button>

    <div class="section">
      <p class="section-caption">How your data is stored on iPhone</p>
      <div class="card small" style="line-height:1.6">
        <p style="margin:0 0 8px"><b>On this device only.</b> Everything is saved automatically in the app’s IndexedDB database on your iPhone. There is no server, account, cloud database, analytics or tracking.</p>
        <p style="margin:0 0 8px"><b>Home Screen app vs Safari.</b> The installed app keeps its own storage, separate from Safari. Data entered in a Safari tab will not appear in the installed app, and the reverse.</p>
        <p style="margin:0 0 8px"><b>When data can be lost.</b> Deleting the app icon from the Home Screen deletes its data. iOS may also remove website data if the iPhone runs very low on storage, and “Clear History and Website Data” in Safari settings can affect it. The app asks iOS for persistent storage, but iOS decides whether to grant it.</p>
        <p style="margin:0 0 8px"><b>The web address matters.</b> Data belongs to the exact address the app is installed from. If you move hosting to a new address, install from the new one and restore your latest backup.</p>
        <p style="margin:0"><b>Backups are your safety net.</b> Use <a href="#backup">Save Backup to Files</a> regularly (On My iPhone → Batal Properties). A web app cannot write to a folder by itself, so each backup goes through the iOS share sheet. To recover, open Backup → Restore and pick the file.</p>
      </div>
    </div>

    <div class="section">
      <p class="section-caption">Privacy</p>
      <div class="card small" style="line-height:1.6">The app loads no external scripts, fonts or trackers. Files you export (backups, PDFs, CSVs, calendar files) leave the phone only when you choose where to save or send them.</div>
    </div>`;
  return page({ title: 'Storage & About', back: { href: 'more', label: 'More' }, body });
}

function mount(root, params, c) {
  if (!info.loaded) {
    info.loaded = true;
    Promise.all([
      navigator.storage?.estimate?.().catch(() => null),
      navigator.storage?.persisted?.().catch(() => null),
    ]).then(([estimate, persisted]) => {
      info.estimate = estimate || null;
      info.persisted = persisted ?? null;
      if (root.isConnected && location.hash.includes('about')) rerenderView(root, view, params, c);
    });
  }
  root.querySelector('[data-update]')?.addEventListener('click', async () => {
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (!reg) {
        toast('Updates are checked automatically when installed over HTTPS.');
        return;
      }
      await reg.update();
      toast(reg.waiting || reg.installing ? 'Update found — tap Update when it appears' : 'You have the latest version');
    } catch {
      toast('Could not check for updates while offline', { type: 'error' });
    }
  });
}

const view = { render, mount };
export default view;
