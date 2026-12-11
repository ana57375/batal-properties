// Lightweight SVG bar charts with tap-to-inspect readouts.
import { formatCompact } from '../core/money.js';
import { esc } from './dom.js';

function niceMax(v) {
  if (v <= 0) return 100;
  const exp = 10 ** Math.floor(Math.log10(v));
  const f = v / exp;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * exp;
}

function topRoundedRect(x, y, w, h, r) {
  if (h <= 0) return '';
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

/**
 * items: [{ label, short, value, target? }]. When targets are given, each column shows the
 * target as a muted track with the value drawn over it.
 */
export function barChart({ id, items, selected = items.length - 1, height = 150 }) {
  const W = 340;
  const H = height;
  const pad = { l: 34, r: 4, t: 8, b: 20 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const max = niceMax(Math.max(1, ...items.map((i) => Math.max(i.value || 0, i.target || 0))));
  const band = plotW / Math.max(1, items.length);
  const barW = Math.max(6, Math.min(18, band - 6));
  const y = (v) => pad.t + plotH - (v / max) * plotH;
  const ticks = [0, max / 2, max];
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Bar chart">`;
  svg += '<g class="grid">';
  for (const t of ticks) svg += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}"/>`;
  svg += '</g><g class="axis">';
  for (const t of ticks) svg += `<text x="${pad.l - 6}" y="${(y(t) + 3).toFixed(1)}" text-anchor="end">${esc(formatCompact(t))}</text>`;
  items.forEach((it, i) => {
    const cx = pad.l + band * i + band / 2;
    svg += `<text x="${cx.toFixed(1)}" y="${H - 5}" text-anchor="middle">${esc(it.short ?? it.label)}</text>`;
  });
  svg += '</g>';
  items.forEach((it, i) => {
    const cx = pad.l + band * i + band / 2;
    const x = cx - barW / 2;
    svg += `<g class="col${i === selected ? ' sel' : ''}" data-i="${i}">`;
    if (it.target !== undefined) {
      const th = (it.target / max) * plotH;
      if (th > 0) svg += `<path class="bar-exp" d="${topRoundedRect(x, y(it.target), barW, th, 4)}"/>`;
    }
    const vh = ((it.value || 0) / max) * plotH;
    if (vh > 0) svg += `<path class="bar-val" d="${topRoundedRect(x, y(it.value), barW, Math.max(vh, 1.5), 4)}"${i === selected ? '' : ' opacity="0.82"'}/>`;
    svg += `<rect class="bar-hit" x="${(pad.l + band * i).toFixed(1)}" y="${pad.t}" width="${band.toFixed(1)}" height="${plotH + pad.b}" data-chart="${esc(id)}" data-i="${i}"/>`;
    svg += '</g>';
  });
  svg += '</svg>';
  return svg;
}

/** Wire tap/hover selection: calls render(index) to update the readout. */
export function bindChart(root, id, onSelect) {
  const container = root.querySelector(`[data-chart-id="${id}"]`);
  if (!container) return;
  const select = (i) => {
    container.querySelectorAll('.col').forEach((g) => g.classList.toggle('sel', Number(g.dataset.i) === i));
    container.querySelectorAll('.col .bar-val').forEach((p) => {
      const g = p.closest('.col');
      if (Number(g.dataset.i) === i) p.removeAttribute('opacity');
      else p.setAttribute('opacity', '0.82');
    });
    onSelect(i);
  };
  container.addEventListener('click', (e) => {
    const hit = e.target.closest('[data-i]');
    if (hit) select(Number(hit.dataset.i));
  });
  container.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const hit = e.target.closest('.bar-hit');
    if (hit) select(Number(hit.dataset.i));
  });
}
