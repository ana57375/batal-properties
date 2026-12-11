// Renders a distribution statement as a PNG optimised for viewing inside WhatsApp.
import { formatMoney } from '../core/money.js';
import { formatDate } from '../core/dates.js';

const W = 1080;
const PAD = 60;
const FONT = '-apple-system, "SF Pro Display", "SF Pro Text", "Helvetica Neue", Helvetica, Arial, "Geeza Pro", "Noto Sans Arabic", sans-serif';
const ROUND = 'ui-rounded, "SF Pro Rounded", -apple-system, "Helvetica Neue", Arial, sans-serif';
const C = {
  bg: '#f2f4f7', card: '#ffffff', ink: '#0b1a30', ink2: '#5b6472', ink3: '#8a93a0', line: '#e6e9ee', mint: '#6ee7c8', green: '#0d7a64', greenSoft: '#e3f5ef',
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

/** Returns a canvas with the rendered statement. */
export async function renderStatementCanvas(model) {
  const logo = await loadLogo();
  const measure = document.createElement('canvas').getContext('2d');
  font(measure, 24);
  const notes = model.notes.flatMap((n) => wrap(measure, n, W - PAD * 2 - 40));
  const lineRowH = 112;
  const memberRowH = 124;
  const memberRows = model.members.length + (model.others ? 1 : 0);
  const headerH = 330;
  const totalCardY = 268;
  const totalCardH = 236;
  const collectedY = totalCardY + totalCardH + 30;
  const collectedH = 96 + Math.max(1, model.lines.length) * lineRowH + 16;
  const membersY = collectedY + collectedH + 30;
  const membersH = 96 + memberRows * memberRowH + 16;
  const distY = membersY + membersH + 30;
  const distH = 150;
  const notesY = distY + distH + 34;
  const H = notesY + notes.length * 34 + 90;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.textBaseline = 'alphabetic';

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
  text(ctx, model.title, PAD, 152, { size: 46, weight: 700, color: '#ffffff', max: W - PAD * 2 - 120 });
  text(ctx, model.periodLabel, PAD, 204, { size: 30, weight: 500, color: 'rgba(255,255,255,0.82)', max: W - PAD * 2 });
  if (model.propertyScope) text(ctx, model.propertyScope.join(' · '), PAD, 244, { size: 24, color: 'rgba(255,255,255,0.62)', max: W - PAD * 2 });

  // Total card
  ctx.save();
  ctx.shadowColor = 'rgba(11,26,48,0.16)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 12;
  ctx.fillStyle = C.card;
  rr(ctx, PAD - 12, totalCardY, W - (PAD - 12) * 2, totalCardH, 34);
  ctx.fill();
  ctx.restore();
  text(ctx, 'Total rent received', PAD + 24, totalCardY + 62, { size: 28, weight: 600, color: C.ink2 });
  const amt = formatMoney(model.total, { currency: false });
  font(ctx, 40, 600, ROUND);
  const curW = ctx.measureText('EGP ').width;
  text(ctx, 'EGP', PAD + 24, totalCardY + 152, { size: 40, weight: 600, color: C.ink3, family: ROUND });
  text(ctx, amt, PAD + 24 + curW, totalCardY + 152, { size: 88, weight: 800, color: C.ink, family: ROUND, max: W - PAD * 2 - curW - 40 });
  const sub = model.receivedDate
    ? `Received ${model.receivedDate}`
    : `${model.paymentsCount} payment${model.paymentsCount === 1 ? '' : 's'} received`;
  text(ctx, sub, PAD + 24, totalCardY + 202, { size: 26, color: C.ink2, max: W - PAD * 2 - 60 });

  // Rent collected
  const cardX = PAD - 12;
  const cardW = W - cardX * 2;
  ctx.fillStyle = C.card;
  rr(ctx, cardX, collectedY, cardW, collectedH, 30);
  ctx.fill();
  text(ctx, 'Rent collected', PAD + 24, collectedY + 64, { size: 30, weight: 700 });
  let y = collectedY + 96;
  if (model.lines.length === 0) {
    text(ctx, 'No rent received in this period.', PAD + 24, y + 60, { size: 28, color: C.ink2 });
  }
  model.lines.forEach((l, i) => {
    if (i > 0) {
      ctx.fillStyle = C.line;
      ctx.fillRect(PAD + 24, y, cardW - 72, 2);
    }
    const amountText = formatMoney(l.amount);
    font(ctx, 34, 700, ROUND);
    const aw = ctx.measureText(amountText).width;
    text(ctx, l.property, PAD + 24, y + 48, { size: 34, weight: 650, max: cardW - 110 - aw });
    text(ctx, `Rent for ${l.rentFor} · ${l.received.includes('payments') ? l.received : `Received ${l.received}`}`, PAD + 24, y + 88, { size: 25, color: C.ink2, max: cardW - 110 - aw });
    text(ctx, amountText, W - PAD - 24, y + 66, { size: 34, weight: 700, align: 'right', family: ROUND });
    y += lineRowH;
  });

  // Family distribution
  ctx.fillStyle = C.card;
  rr(ctx, cardX, membersY, cardW, membersH, 30);
  ctx.fill();
  text(ctx, 'Family distribution', PAD + 24, membersY + 64, { size: 30, weight: 700 });
  y = membersY + 96;
  const rows = [
    ...model.members.map((m, i) => ({ name: m.name, sub: `${m.fraction} · ${m.percent} ownership share`, amount: m.amount, color: MEMBER_COLORS[i % 4], init: initials(m.name) })),
    ...(model.others ? [{ name: 'Co-owners outside the family', sub: 'Per property ownership', amount: model.others, color: '#8e8e93', init: 'CO' }] : []),
  ];
  rows.forEach((r, i) => {
    if (i > 0) {
      ctx.fillStyle = C.line;
      ctx.fillRect(PAD + 112, y, cardW - 160, 2);
    }
    ctx.fillStyle = r.color;
    ctx.beginPath();
    ctx.arc(PAD + 58, y + 58, 34, 0, Math.PI * 2);
    ctx.fill();
    text(ctx, r.init, PAD + 58, y + 69, { size: 28, weight: 700, color: '#ffffff', align: 'center' });
    const amountText = formatMoney(r.amount);
    font(ctx, 38, 800, ROUND);
    const aw = ctx.measureText(amountText).width;
    text(ctx, r.name, PAD + 112, y + 50, { size: 32, weight: 650, max: cardW - 190 - aw });
    text(ctx, r.sub, PAD + 112, y + 86, { size: 24, color: C.ink2, max: cardW - 190 - aw });
    text(ctx, amountText, W - PAD - 24, y + 66, { size: 38, weight: 800, align: 'right', family: ROUND });
    const barW = cardW - 160;
    ctx.fillStyle = '#eef1f4';
    rr(ctx, PAD + 112, y + 102, barW, 8, 4);
    ctx.fill();
    const frac = model.total ? r.amount / model.total : 0;
    if (frac > 0) {
      ctx.fillStyle = r.color;
      rr(ctx, PAD + 112, y + 102, Math.max(8, barW * frac), 8, 4);
      ctx.fill();
    }
    y += memberRowH;
  });

  // Total distributed
  ctx.fillStyle = C.greenSoft;
  rr(ctx, cardX, distY, cardW, distH, 30);
  ctx.fill();
  text(ctx, 'Total distributed', PAD + 24, distY + 62, { size: 30, weight: 700, color: C.ink });
  text(ctx, model.reconciles ? '✓ Matches the rent received to the piaster' : 'Check: does not match the total received', PAD + 24, distY + 106, { size: 24, weight: 600, color: model.reconciles ? C.green : '#c0262d' });
  text(ctx, formatMoney(model.distributed), W - PAD - 24, distY + 92, { size: 46, weight: 800, align: 'right', family: ROUND, color: C.ink });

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
