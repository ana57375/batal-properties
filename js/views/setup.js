// First launch: who shares the rent.
import * as store from '../data/store.js';
import { toast } from '../ui/ui.js';
import { familyFormHtml, bindFamilyForm, readFamilyForm, restoreFlow } from './settings.js';

export function render() {
  const { members } = store.getState().settings;
  return `<div class="setup">
    <h1>Batal Properties</h1>
    <p class="intro">Record the rent each month and see each family member's share.</p>
    <h2>Who shares the rent?</h2>
    <div data-family>${familyFormHtml(members)}</div>
    <div class="stack" style="margin-top:20px">
      <button class="btn primary block" data-act="start">Start</button>
      <button class="btn quiet block" data-act="restore">Restore from a backup</button>
    </div>
  </div>`;
}

export function mount(root) {
  bindFamilyForm(root.querySelector('[data-family]'));
}

export const actions = {
  start: async (el) => {
    const members = readFamilyForm(document.querySelector('[data-family]'), store.getState().settings.members);
    try {
      await store.saveMembers(members, { setup: true });
      location.hash = '';
    } catch (err) {
      toast(err.message, { error: true });
    }
    return el;
  },
  restore: () => restoreFlow(),
};
