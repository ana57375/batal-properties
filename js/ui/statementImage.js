// Renders a distribution statement as a PNG optimised for viewing inside WhatsApp.
// Section 1 shows the original ownership-based shares; section 2 the settlement
// (adjustments, net payable, transfers, remaining) — clearly separated.
import { formatMoney } from '../core/money.js';
import { formatDate } from '../core/dates.js';

const W = 1080;
const PAD = 60;
const FONT = '-apple-system, "SF Pro Display", "SF Pro Text", "Helvetica Neue", Helvetica, Arial, "Geeza Pro", "Noto Sans Arabic", sans-serif';
const ROUND = 'ui-rounded, "SF Pro Rounded", -apple-system, "Helvetica Neue", Arial, sans-serif';
const C = {
  bg: '#f2f4f7', card: '#ffffff', ink: '#0b1a30', ink2: '#5b6472', ink3: '#8a93a0', line: '#e6e9ee', mint: '#6ee7c8', green: '#0d7a64', greenSoft: '#e3f5ef', orange: '#c45500', red: '#c0262d', blue: '#0062cc',
};
const MEMBER_COLORS = ['#0d7a64', '#3f78c0', '#b25e92', '#c47d36'];

function font(ctx, size, weight = 400, family = FONT) {
  ctx.font = `${weight} ${size}px ${family}`;
}

function fit(ctx, text, width) {
  const s = String(text);
  if (ctx.measureText(s).width <= width) return s;
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(`${s.slice(0, mid)}…`).width <= width) lo = mid;
    else hi = mid - 1;
  }
  return `${s.slice(0, lo)}…`;
}

function wrap(ctx, text, width) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width > width && line) {
      lines.push(line);
      line = w;
    } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function text(ctx, t, x, y, { size = 30, weight = 400, color = C.ink, align = 'left', max = null, family = FONT } = {}) {
  font(ctx, size, weight, family);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.fillText(max ? fit(ctx, t, max) : t, x, y);
  ctx.textAlign = 'left';
}

function initials(name) {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

function loadLogo() {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = 'icons/icon-192.png';
  });
}

const n$ = (v) => formatMoney(v, { currency: false });

/** Returns a canvas with the rendered statement. */
export async function renderStatementCanvas(model) {
  const logo = await loadLogo();
  const measure = document.createElement('canvas').getContext('2d');
  font(measure, 24);
  const notes = model.notes.flatMap((n) => wrap(measure, n, W - PAD * 2 - 40));
  const people = [...model.members.map((m, i) => ({ ...m, color: MEMBER_COLORS[i % 4] })), ...(model.others ? [{ ...model.others, color: '#8e8e93', percent: 'outside family', fraction: '' }] : [])];
  const lineRowH = 104;
  const shareRowH = 112;
  const settleRowH = 156;
  const adjRows = model.adjustments.map((a) => (a.notes ? 128 : 96));
  const headerH = 330;
  const totalCardY = 268;
  const totalCardH = 236;
  let y = totalCardY + totalCardH + 30;
  const collectedY = y;
  const collectedH = 96 + Math.max(1, model.lines.length) * lineRowH + 16;
  y += collectedH + 30;
  const sharesY = y;
  const sharesH = 96 + people.length * shareRowH + 16;
  y += sharesH + 30;
  let settleY = 0;
  let settleH = 0;
  let adjY = 0;
  let adjH = 0;
  if (model.showSettlement) {
    settleY = y;
    settleH = 96 + people.length * settleRowH + 16;
    y += settleH + 30;
    if (model.adjustments.length) {
      adjY = y;
      adjH = 96 + adjRows.reduce((a, b) => a + b, 0) + 16;
      y += adjH + 30;
    }
  }
  const distY = y;
  const distH = model.showSettlement ? 190 : 150;
  const notesY = distY + distH + 34;
  const H = notesY + notes.length * 34 + 90;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.textBaseline = 'alphabetic';
  const cardX = PAD - 12;
  const cardW = W - cardX * 2;
  const card = (cy, ch, fill = C.card) => {
    ctx.fillStyle = fill;
    rr(ctx, cardX, cy, cardW, ch, 30);
    ctx.fill();
  };
  const divider = (dy, x0 = PAD + 24) => {
    ctx.fillStyle = C.line;
    ctx.fillRect(x0, dy, cardW - (x0 - cardX) - 24, 2);
  };

  // Background & header
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  const g = ctx.createLinearGradient(0, 0, W, headerH);
  g.addColorStop(0, '#0b1a30');
  g.addColorStop(0.55, '#10365a');
  g.addColorStop(1, '#0b6a5a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, headerH);
  const glow = ctx.createRadialGradient(W, 0, 10, W, 0, 520);
  glow.addColorStop(0, 'rgba(110,231,200,0.30)');
  glow.addColorStop(1, 'rgba(110,231,200,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, headerH);
  if (logo) {
    ctx.save();
    rr(ctx, W - PAD - 92, 54, 92, 92, 22);
    ctx.clip();
    ctx.drawImage(logo, W - PAD - 92, 54, 92, 92);
    ctx.restore();
  }
  text(ctx, 'BATAL PROPERTIES', PAD, 92, { size: 24, weight: 800, color: C.mint });
  text(ctx, model.title, PAD, 152, { size: 44, weight: 700, color: '#ffffff', max: W - PAD * 2 - 120 });
  text(ctx, model.periodLabel, PAD, 204, { size: 32, weight: 600, color: 'rgba(255,255,255,0.9)', max: W - PAD * 2 });
  const sub = [model.status ? `Status: ${model.status}` : '', model.propertyScope ? model.propertyScope.join(' · ') : ''].filter(Boolean).join(' · ');
  if (sub) text(ctx, sub, PAD, 244, { size: 24, color: 'rgba(255,255,255,0.65)', max: W - PAD * 2 });

  // Total card
  ctx.save();
  ctx.shadowColor = 'rgba(11,26,48,0.16)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 12;
  card(totalCardY, totalCardH);
  ctx.restore();
  text(ctx, model.kind === 'range' ? 'Total rent collected for these months' : 'Total rent collected', PAD + 24, totalCardY + 62, { size: 28, weight: 600, color: C.ink2 });
  font(ctx, 40, 600, ROUND);
  const curW = ctx.measureText('EGP ').width;
  text(ctx, 'EGP', PAD + 24, totalCardY + 152, { size: 40, weight: 600, color: C.ink3, family: ROUND });
  text(ctx, n$(model.total), PAD + 24 + curW, totalCardY + 152, { size: 88, weight: 800, color: C.ink, family: ROUND, max: W - PAD * 2 - curW - 40 });
  let totalSub;
  if (model.receivedDate) totalSub = `Received ${model.receivedDate}`;
  else if (model.kind === 'month') totalSub = `${model.expected ? `of ${formatMoney(model.expected)} expected` : ''}${model.outstandingRent ? ` · ${formatMoney(model.outstandingRent)} still to collect` : model.expected ? ' · fully collected' : ''}`;
  else totalSub = `${model.lines.length} rental month${model.lines.length === 1 ? '' : 's'}`;
  text(ctx, totalSub, PAD + 24, totalCardY + 202, { size: 26, color: C.ink2, max: W - PAD * 2 - 60 });

  // Rent collected
  card(collectedY, collectedH);
  text(ctx, model.kind === 'range' ? 'Rent collected by rental month' : 'Rent collected', PAD + 24, collectedY + 64, { size: 30, weight: 700 });
  y = collectedY + 96;
  if (model.lines.length === 0) text(ctx, 'No rent collected yet for this period.', PAD + 24, y + 60, { size: 28, color: C.ink2 });
  model.lines.forEach((l, i) => {
    if (i > 0) divider(y);
    const amountText = formatMoney(l.amount);
    font(ctx, 34, 700, ROUND);
    const aw = ctx.measureText(amountText).width;
    text(ctx, l.property, PAD + 24, y + 46, { size: 33, weight: 650, max: cardW - 110 - aw });
    const s2 = model.kind === 'range' ? `${l.rentFor} · ${l.received}` : model.kind === 'payment' ? `Rent for ${l.rentFor} · Received ${l.received}` : (l.received.includes('payments') || l.received.startsWith('Not') ? l.received : `Received ${l.received}`);
    text(ctx, s2, PAD + 24, y + 84, { size: 25, color: C.ink2, max: cardW - 110 - aw });
    text(ctx, amountText, W - PAD - 24, y + 62, { size: 34, weight: 700, align: 'right', family: ROUND });
    y += lineRowH;
  });

  // 1. Original ownership shares
  card(sharesY, sharesH);
  text(ctx, model.showSettlement ? '1 · Ownership shares (original)' : 'Family shares', PAD + 24, sharesY + 64, { size: 30, weight: 700 });
  y = sharesY + 96;
  people.forEach((r, i) => {
    if (i > 0) divider(y, PAD + 112);
    ctx.fillStyle = r.color;
    ctx.beginPath();
    ctx.arc(PAD + 58, y + 54, 32, 0, Math.PI * 2);
    ctx.fill();
    text(ctx, r.id === 'others' ? 'CO' : initials(r.name), PAD + 58, y + 64, { size: 26, weight: 700, color: '#ffffff', align: 'center' });
    const amountText = formatMoney(r.original);
    font(ctx, 36, 800, ROUND);
    const aw = ctx.measureText(amountText).width;
    text(ctx, r.name, PAD + 112, y + 48, { size: 31, weight: 650, max: cardW - 190 - aw });
    text(ctx, r.fraction ? `${r.fraction} · ${r.percent} ownership` : 'Co-owners outside the family', PAD + 112, y + 84, { size: 24, color: C.ink2, max: cardW - 190 - aw });
    text(ctx, amountText, W - PAD - 24, y + 64, { size: 36, weight: 800, align: 'right', family: ROUND });
    const barW = cardW - 160;
    ctx.fillStyle = '#eef1f4';
    rr(ctx, PAD + 112, y + 96, barW, 7, 3.5);
    ctx.fill();
    const frac = model.total ? r.original / model.total : 0;
    if (frac > 0) {
      ctx.fillStyle = r.color;
      rr(ctx, PAD + 112, y + 96, Math.max(7, barW * frac), 7, 3.5);
      ctx.fill();
    }
    y += shareRowH;
  });

  // 2. Settlement
  if (model.showSettlement) {
    card(settleY, settleH);
    text(ctx, '2 · Settlement', PAD + 24, settleY + 64, { size: 30, weight: 700 });
    text(ctx, 'Net = share + credits − deductions', W - PAD - 24, settleY + 64, { size: 22, color: C.ink3, align: 'right' });
    y = settleY + 96;
    people.forEach((r, i) => {
      if (i > 0) divider(y);
      const netText = formatMoney(r.net);
      font(ctx, 36, 800, ROUND);
      const aw = ctx.measureText(netText).width;
      text(ctx, r.name, PAD + 24, y + 46, { size: 31, weight: 700, max: cardW - 120 - aw });
      text(ctx, r.isMe ? 'Net (kept)' : 'Net payable', W - PAD - 24, y + 22 + 4, { size: 20, color: C.ink3, align: 'right' });
      text(ctx, netText, W - PAD - 24, y + 62, { size: 36, weight: 800, align: 'right', family: ROUND });
      const adj = [`Share ${n$(r.original)}`];
      const ded = r.deductions - (r.carriedOut || 0);
      const cred = r.credits - (r.carriedIn || 0);
      if (ded) adj.push(`Deductions −${n$(ded)}`);
      if (cred) adj.push(`Credits +${n$(cred)}`);
      if (r.carriedIn) adj.push(`Brought fwd +${n$(r.carriedIn)}`);
      if (r.carriedOut) adj.push(`Carried fwd −${n$(r.carriedOut)}`);
      text(ctx, adj.join('  ·  '), PAD + 24, y + 92, { size: 25, color: C.ink2, max: cardW - 60 });
      if (r.isMe) {
        text(ctx, 'Collector — keeps own share', PAD + 24, y + 128, { size: 25, weight: 600, color: C.ink3 });
      } else {
        const remText = r.remaining > 0 ? `Remaining ${formatMoney(r.remaining)}` : r.remaining < 0 ? `Overpaid ${formatMoney(-r.remaining)}` : 'Settled ✓';
        text(ctx, `Transferred ${n$(r.transferred)}`, PAD + 24, y + 128, { size: 25, color: C.ink2 });
        text(ctx, remText, W - PAD - 24, y + 128, { size: 27, weight: 750, align: 'right', color: r.remaining > 0 ? C.orange : r.remaining < 0 ? C.blue : C.green });
      }
      y += settleRowH;
    });
    if (model.adjustments.length) {
      card(adjY, adjH);
      text(ctx, 'Adjustments', PAD + 24, adjY + 64, { size: 30, weight: 700 });
      y = adjY + 96;
      model.adjustments.forEach((a, i) => {
        if (i > 0) divider(y);
        const amountText = formatMoney(a.amount);
        font(ctx, 30, 700, ROUND);
        const aw = ctx.measureText(amountText).width;
        text(ctx, `${a.type} · ${a.parties}`, PAD + 24, y + 44, { size: 28, weight: 650, max: cardW - 100 - aw });
        text(ctx, a.reason || '—', PAD + 24, y + 80, { size: 24, color: C.ink2, max: cardW - 60 });
        if (a.notes) text(ctx, `Note: ${a.notes}`, PAD + 24, y + 114, { size: 22, color: C.ink3, max: cardW - 60 });
        text(ctx, amountText, W - PAD - 24, y + 44, { size: 30, weight: 700, align: 'right', family: ROUND });
        y += adjRows[i];
      });
    }
  }

  // Totals
  card(distY, distH, C.greenSoft);
  if (model.showSettlement) {
    text(ctx, 'Net payable (family)', PAD + 24, distY + 58, { size: 28, weight: 700 });
    text(ctx, formatMoney(model.totals.net), W - PAD - 24, distY + 58, { size: 36, weight: 800, align: 'right', family: ROUND });
    text(ctx, `Transferred ${formatMoney(model.totals.transferred)}`, PAD + 24, distY + 104, { size: 26, color: C.ink2 });
    text(ctx, `Remaining ${formatMoney(model.totals.remaining)}`, W - PAD - 24, distY + 104, { size: 28, weight: 750, align: 'right', color: model.totals.remaining > 0 ? C.orange : C.green });
    text(ctx, model.reconciles ? '✓ Shares match the rent collected to the piaster' : 'Check: totals do not reconcile', PAD + 24, distY + 152, { size: 23, weight: 600, color: model.reconciles ? C.green : C.red });
  } else {
    text(ctx, 'Total distributed', PAD + 24, distY + 62, { size: 30, weight: 700 });
    text(ctx, model.reconciles ? '✓ Matches the rent collected to the piaster' : 'Check: does not match', PAD + 24, distY + 106, { size: 24, weight: 600, color: model.reconciles ? C.green : C.red });
    text(ctx, formatMoney(model.totals.original), W - PAD - 24, distY + 92, { size: 44, weight: 800, align: 'right', family: ROUND });
  }

  // Notes & footer
  y = notesY;
  for (const n of notes) {
    text(ctx, n, PAD + 8, y, { size: 24, color: C.ink2 });
    y += 34;
  }
  text(ctx, `Generated ${formatDate(model.generatedOn, 'long')} · Batal Properties · Amounts in EGP`, W / 2, H - 42, { size: 22, color: C.ink3, align: 'center' });
  return canvas;
}

export async function renderStatementPng(model) {
  const canvas = await renderStatementCanvas(model);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Could not create the image.');
  return blob;
}
