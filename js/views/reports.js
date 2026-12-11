// Reports list.
import { REPORTS } from '../core/reports.js';
import { page, row, rowIcon } from './components.js';

const ICONS = {
  monthly: ['calendar', '#0d7a64'],
  annual: ['chart', '#2b5f9e'],
  statement: ['doc', '#5856d6'],
  outstanding: ['alert', '#ff3b30'],
  distribution: ['people', '#af52de'],
  increases: ['trendUp', '#ff9500'],
  expected: ['percent', '#34c759'],
  growth: ['trendUp', '#007aff'],
};

function render() {
  const body = `
    <div class="list">
      ${REPORTS.map((r) => row({ title: r.title, sub: r.description, href: `report/${r.id}`, iconHtml: rowIcon(...ICONS[r.id]) })).join('')}
    </div>
    <p class="section-foot">Every report can be filtered and exported as a PDF or an Excel-compatible CSV file.</p>`;
  return page({ title: 'Reports', back: { href: 'more', label: 'More' }, body });
}

export default { render };
