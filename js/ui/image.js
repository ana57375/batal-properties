// The WhatsApp summary image: month, tenants who paid, total collected and each person's amount.
import { formatMoney } from '../core/money.js';
import { formatMonth } from '../core/dates.js';
import { memberName } from '../core/calc.js';

const W = 1080;
const PAD = 64;
const CARD_PAD = 44;
const FONT = '-apple-system, "SF Pro Display", "SF Pro Text", "Helvetica Neue", Inter, Helvetica, Arial, "Geeza Pro", "Noto Sans Arabic", sans-serif';
const NUM = 'ui-rounded, "SF Pro Rounded", -apple-system, "Helvetica Neue", Inter, Arial, sans-serif';
const C = {
  bg: '#F3F5F4', card: '#FFFFFF', ink: '#17231F', ink2: '#5D6A65', ink3: '#8E9994', line: '#E6EBE8', accent: '#24584A', onAccent: '#FFFFFF',
};

const ROW = 92;
const ROW_SUB = 118;

function setFont(ctx, size, weight = 400, family = FONT) {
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

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function text(ctx, value, x, y, {
  size, weight = 400, color = C.ink, align = 'left', family = FONT, max = null,
}) {
  setFont(ctx, size, weight, family);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.fillText(max ? fit(ctx, value, max) : String(value), x, y);
  return ctx.measureText(String(value)).width;
}

/** "EGP 10,000" right-aligned at x, with a smaller, lighter "EGP". Returns its width. */
function money(ctx, piasters, xRight, y, {
  size, weight = 600, color = C.ink, curColor = C.ink3,
}) {
  const num = formatMoney(piasters, { currency: false });
  setFont(ctx, size, weight, NUM);
  const nw = ctx.measureText(num).width;
  const cSize = Math.round(size * 0.58);
  setFont(ctx, cSize, 600, FONT);
  const cw = ctx.measureText('EGP').width;
  ctx.textAlign = 'left';
  ctx.fillStyle = curColor;
  ctx.fillText('EGP', xRight - nw - cw - size * 0.22, y);
  setFont(ctx, size, weight, NUM);
  ctx.fillStyle = color;
  ctx.fillText(num, xRight - nw, y);
  return nw + cw + size * 0.22;
}

function adjustmentNote(f) {
  const parts = [`Share ${formatMoney(f.share, { currency: false })}`];
  if (f.deducted) parts.push(`less ${formatMoney(f.deducted, { currency: false })}`);
  if (f.added) parts.push(`plus ${formatMoney(f.added, { currency: false })}`);
  return parts.join(', ');
}

export function imageFileName(month) {
  return `Rent ${formatMonth(month, 'long')}.png`;
}

/**
 * Draws the summary and resolves with a PNG blob.
 * Extra income and shared expenses appear only when the month has them.
 */
export async function renderMonthImage(summary) {
  const paid = summary.paidTenants;
  const family = summary.family;
  const items = [...summary.incomeItems, ...summary.expenseItems];
  const hasItems = items.length > 0;
  const tenantsH = paid.length ? 110 + paid.length * ROW + 24 : 0;
  const itemsH = hasItems ? 24 + (paid.length ? ROW : 0) + items.length * ROW_SUB + 24 : 0;
  const familyH = 110 + family.reduce((h, f) => h + (f.added || f.deducted ? ROW_SUB : ROW), 0) + 24;
  const H = 290 + (tenantsH ? tenantsH + 28 : 0) + (itemsH ? itemsH + 28 : 0) + 160 + 28 + familyH + 120;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);

  // Title
  text(ctx, 'Rental distribution', PAD, 120, { size: 32, weight: 600, color: C.accent });
  text(ctx, formatMonth(summary.month, 'long'), PAD, 214, { size: 84, weight: 700, max: W - PAD * 2 });

  let y = 290;
  const cardW = W - PAD * 2;
  const divider = (at) => {
    ctx.fillStyle = C.line;
    ctx.fillRect(PAD + CARD_PAD, at, cardW - CARD_PAD * 2, 2);
  };

  // Tenants who paid
  let ry;
  if (paid.length) {
    ctx.fillStyle = C.card;
    roundRect(ctx, PAD, y, cardW, tenantsH, 36);
    ctx.fill();
    text(ctx, 'Tenants who paid', PAD + CARD_PAD, y + 76, { size: 30, weight: 600, color: C.ink2 });
    ry = y + 110;
    paid.forEach((t, i) => {
      if (i > 0) divider(ry);
      setFont(ctx, 38, 600, NUM);
      const aw = ctx.measureText(formatMoney(t.payment.amount, { currency: false })).width + 90;
      text(ctx, t.property.name, PAD + CARD_PAD, ry + 60, { size: 36, weight: 500, max: cardW - CARD_PAD * 2 - aw - 24 });
      money(ctx, t.payment.amount, W - PAD - CARD_PAD, ry + 60, { size: 38, weight: 600 });
      ry += ROW;
    });
    y += tenantsH + 28;
  }

  // Rent received, extra income and shared expenses (only when the month has any)
  if (hasItems) {
    ctx.fillStyle = C.card;
    roundRect(ctx, PAD, y, cardW, itemsH, 36);
    ctx.fill();
    ry = y + 24;
    if (paid.length) {
      text(ctx, 'Total rent received', PAD + CARD_PAD, ry + 60, { size: 36, weight: 600 });
      money(ctx, summary.collected, W - PAD - CARD_PAD, ry + 60, { size: 38, weight: 700 });
      ry += ROW;
    }
    items.forEach((item, i) => {
      if (i > 0 || paid.length) divider(ry);
      const income = item.kind === 'income';
      const sign = income ? '+' : '−';
      setFont(ctx, 38, 600, NUM);
      const aw = ctx.measureText(`${sign}${formatMoney(item.amount, { currency: false })}`).width + 110;
      text(ctx, item.description, PAD + CARD_PAD, ry + 54, { size: 36, weight: 500, max: cardW - CARD_PAD * 2 - aw - 24 });
      text(ctx, income ? 'Extra income' : 'Shared expense', PAD + CARD_PAD, ry + 96, { size: 26, color: C.ink3 });
      const w = money(ctx, item.amount, W - PAD - CARD_PAD, ry + 72, { size: 38, weight: 600 });
      text(ctx, sign, W - PAD - CARD_PAD - w - 10, ry + 72, { size: 38, weight: 600, family: NUM, align: 'right' });
      ry += ROW_SUB;
    });
    y += itemsH + 28;
  }

  // Total to share
  ctx.fillStyle = C.accent;
  roundRect(ctx, PAD, y, cardW, 160, 36);
  ctx.fill();
  text(ctx, hasItems ? 'Net distributable income' : 'Total collected', PAD + CARD_PAD, y + 93, { size: 34, weight: 600, color: 'rgba(255,255,255,0.86)' });
  money(ctx, hasItems ? summary.net : summary.collected, W - PAD - CARD_PAD, y + 101, {
    size: 64, weight: 700, color: C.onAccent, curColor: 'rgba(255,255,255,0.7)',
  });

  // Distribution
  y += 160 + 28;
  ctx.fillStyle = C.card;
  roundRect(ctx, PAD, y, cardW, familyH, 36);
  ctx.fill();
  text(ctx, 'Distribution', PAD + CARD_PAD, y + 76, { size: 30, weight: 600, color: C.ink2 });
  ry = y + 110;
  family.forEach((f, i) => {
    if (i > 0) {
      ctx.fillStyle = C.line;
      ctx.fillRect(PAD + CARD_PAD, ry, cardW - CARD_PAD * 2, 2);
    }
    const adjusted = f.added || f.deducted;
    const h = adjusted ? ROW_SUB : ROW;
    const nameY = adjusted ? ry + 54 : ry + 60;
    setFont(ctx, 40, 700, NUM);
    const aw = ctx.measureText(formatMoney(f.final, { currency: false })).width + 90;
    text(ctx, memberName(f.member), PAD + CARD_PAD, nameY, { size: 36, weight: 500, max: cardW - CARD_PAD * 2 - aw - 24 });
    if (adjusted) text(ctx, adjustmentNote(f), PAD + CARD_PAD, ry + 96, { size: 26, color: C.ink3, max: cardW - CARD_PAD * 2 - aw - 24 });
    money(ctx, f.final, W - PAD - CARD_PAD, ry + (adjusted ? 72 : 62), { size: 40, weight: 700 });
    ry += h;
  });

  text(ctx, 'Batal Properties', PAD + 4, H - 56, { size: 24, weight: 500, color: C.ink3 });

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not create the image.'))), 'image/png');
  });
}
