// Shared view fragments.
import { esc, moneyHtml } from '../ui/dom.js';
import { icon, propertyIcon } from '../ui/icons.js';
import { formatMoney } from '../core/money.js';
import { memberLabel } from '../core/shares.js';

/**
 * Page scaffold with an iOS navigation bar and large title.
 * opts: { title, back: {href,label}, right: html, sub, body, largeTitle=true }
 */
export function page({ title, back = null, right = '', sub = '', body = '', largeTitle = true }) {
  return `
    <header class="nav${largeTitle ? '' : ' always'}">
      <div class="nav-left">${back ? `<a class="nav-btn back-btn" href="#${esc(back.href)}">${icon('chevronLeft')}${esc(back.label || 'Back')}</a>` : ''}</div>
      <div class="nav-title">${esc(title)}</div>
      <div class="nav-right">${right}</div>
    </header>
    ${largeTitle ? `<h1 class="large-title">${esc(title)}</h1>` : ''}
    ${sub ? `<p class="page-sub">${sub}</p>` : ''}
    ${body}`;
}

export function statusPill(status, overdue = false) {
  if (overdue) return `<span class="pill overdue">Overdue</span>`;
  const map = { paid: ['paid', 'Paid'], partial: ['partial', 'Partial'], unpaid: ['unpaid', 'Unpaid'], none: ['neutral', '—'] };
  const [cls, label] = map[status] || map.none;
  return `<span class="pill ${cls}">${label}</span>`;
}

export function emptyState({ iconName = 'building', title, text, button = '' }) {
  return `<div class="empty"><div class="e-icon">${icon(iconName)}</div><h3>${esc(title)}</h3><p>${esc(text)}</p>${button}</div>`;
}

export function memberIndex(members, id) {
  const i = members.findIndex((m) => m.id === id);
  return i >= 0 ? i : 'x';
}

export function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function memberAvatar(member, members, size = 40) {
  const idx = member.id === 'others' ? 'x' : memberIndex(members, member.id);
  return `<div class="avatar av-${idx}" style="width:${size}px;height:${size}px;border-radius:${size / 2}px">${esc(initials(memberLabel(member)))}</div>`;
}

export function propAvatar(type) {
  return `<div class="prop-avatar">${propertyIcon(type)}</div>`;
}

export function statTile({ label, value, sub = '', subClass = '', dot = '', href = '' }) {
  const tag = href ? 'button' : 'div';
  return `<${tag} class="stat"${href ? ` data-href="${esc(href)}"` : ''}>
    <div class="stat-label">${dot ? `<i class="dot ${dot}"></i>` : ''}${esc(label)}</div>
    <div class="stat-value">${typeof value === 'number' ? moneyHtml(value) : value}</div>
    ${sub ? `<div class="stat-sub ${subClass}">${sub}</div>` : ''}
  </${tag}>`;
}

export function money(v, opts) {
  return esc(formatMoney(v, opts));
}

export function row({ title, sub = '', value = '', valueClass = '', href = '', action = '', data = {}, iconHtml = '', chevron = !!(href || action), cls = '' }) {
  const attrs = [
    href ? `data-href="${esc(href)}"` : '',
    action ? `data-action="${esc(action)}"` : '',
    ...Object.entries(data).map(([k, v]) => `data-${k}="${esc(v)}"`),
  ].join(' ');
  const tag = href || action ? 'button' : 'div';
  return `<${tag} class="row ${iconHtml ? 'with-icon' : ''} ${cls}" ${attrs}>
    ${iconHtml}
    <div class="row-main"><div class="row-title">${title}</div>${sub ? `<div class="row-sub">${sub}</div>` : ''}</div>
    ${value !== '' ? `<div class="row-value ${valueClass}">${value}</div>` : ''}
    ${chevron ? `<span class="row-chev">${icon('chevronRight')}</span>` : ''}
  </${tag}>`;
}

export function rowIcon(name, color = 'var(--accent)') {
  return `<div class="row-icon" style="background:${color}">${icon(name)}</div>`;
}

/** Toggle the compact navigation bar background once the large title scrolls away. */
export function bindNavScroll(root) {
  const nav = root.querySelector('.nav');
  const title = root.querySelector('.large-title');
  if (!nav) return;
  const onScroll = () => {
    const limit = title ? title.offsetTop + title.offsetHeight - nav.offsetHeight + 4 : 4;
    nav.classList.toggle('scrolled', window.scrollY > Math.max(4, limit));
  };
  window.onscroll = onScroll;
  onScroll();
}

/** Re-render the current view in place (keeps scroll position). */
export function rerenderView(root, view, params, c) {
  const y = window.scrollY;
  root.innerHTML = view.render(params, c);
  view.mount?.(root, params, c);
  bindNavScroll(root);
  window.scrollTo(0, y);
}
