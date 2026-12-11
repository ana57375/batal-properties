// Report → PDF. Pages are drawn on canvas (so Arabic names and any script render correctly)
// and embedded as JPEG images in a minimal, standards-compliant PDF file.
import { formatMoney } from '../core/money.js';

const PT = { portrait: [595.28, 841.89], landscape: [841.89, 595.28] };
const SCALE = 2.2; // canvas pixels per PDF point
const FONT = '-apple-system, "SF Pro Text", "Helvetica Neue", Helvetica, Arial, "Geeza Pro", "Noto Sans Arabic", sans-serif';
const C = {
  ink: '#101418', ink2: '#5b6470', ink3: '#8a929c', line: '#e3e6ea', head: '#f1f4f6', accent: '#0d7a64', hero: '#0b1a30', red: '#c0262d', total: '#eef3f1',
};

function cellText(value, type) {
  if (value === null || value === undefined || value === '') return '';
  if (type === 'money') return formatMoney(value, { currency: false, decimals: 'always' });
  return String(value);
}

function fit(ctx, text, width) {
  if (ctx.measureText(text).width <= width) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(`${text.slice(0, mid)}…`).width <= width) lo = mid;
    else hi = mid - 1;
  }
  return `${text.slice(0, lo)}…`;
}

function wrap(ctx, text, width) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > width && line) {
      lines.push(line);
      line = w;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

class PageWriter {
  constructor(orientation, report) {
    [this.w, this.h] = PT[orientation];
    this.margin = 36;
    this.pages = [];
    this.report = report;
    this.newPage();
  }

  newPage() {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(this.w * SCALE);
    canvas.height = Math.round(this.h * SCALE);
    const ctx = canvas.getContext('2d');
    ctx.scale(SCALE, SCALE);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.textBaseline = 'alphabetic';
    this.ctx = ctx;
    this.pages.push(canvas);
    this.y = this.margin;
    if (this.pages.length > 1) {
      this.font(8, 600);
      this.ctx.fillStyle = C.ink3;
      this.ctx.fillText(`${this.report.title} — continued`, this.margin, this.y + 6);
      this.y += 18;
    }
  }

  font(size, weight = 400) {
    this.ctx.font = `${weight} ${size}px ${FONT}`;
  }

  ensure(space) {
    if (this.y + space > this.h - this.margin - 18) {
      this.newPage();
      return true;
    }
    return false;
  }

  text(t, x, y, { size = 9, weight = 400, color = C.ink, align = 'left', maxWidth = null } = {}) {
    this.font(size, weight);
    this.ctx.fillStyle = color;
    this.ctx.textAlign = align;
    const s = maxWidth ? fit(this.ctx, t, maxWidth) : t;
    this.ctx.fillText(s, x, y);
    this.ctx.textAlign = 'left';
  }
}

function drawHeader(pw, report) {
  const { ctx, margin, w } = pw;
  ctx.fillStyle = C.hero;
  ctx.fillRect(0, 0, w, 74);
  ctx.fillStyle = '#0e6b5c';
  ctx.fillRect(0, 70, w, 4);
  pw.text('BATAL PROPERTIES', margin, 26, { size: 8, weight: 700, color: '#6ee7c8' });
  pw.text(report.title, margin, 47, { size: 17, weight: 700, color: '#ffffff', maxWidth: w - margin * 2 - 150 });
  if (report.subtitle) pw.text(report.subtitle, margin, 62, { size: 9, color: 'rgba(255,255,255,0.78)', maxWidth: w - margin * 2 - 150 });
  pw.text(`Generated ${report.generatedAt}`, w - margin, 26, { size: 8, color: 'rgba(255,255,255,0.75)', align: 'right' });
  pw.text('Private financial statement', w - margin, 62, { size: 8, color: 'rgba(255,255,255,0.6)', align: 'right' });
  pw.y = 96;
}

function drawSummary(pw, summary) {
  if (!summary?.length) return;
  const { margin, w } = pw;
  const cols = pw.w > 700 ? 4 : 3;
  const gap = 8;
  const boxW = (w - margin * 2 - gap * (cols - 1)) / cols;
  const boxH = 40;
  summary.forEach((s, i) => {
    const col = i % cols;
    if (col === 0 && i > 0) pw.y += boxH + gap;
    if (col === 0) pw.ensure(boxH + 4);
    const x = margin + col * (boxW + gap);
    pw.ctx.fillStyle = '#f6f8f9';
    roundRect(pw.ctx, x, pw.y, boxW, boxH, 6);
    pw.ctx.fill();
    pw.text(s.label, x + 10, pw.y + 15, { size: 7.5, color: C.ink2, maxWidth: boxW - 20 });
    const val = s.type === 'money' ? formatMoney(s.value) : String(s.value);
    pw.text(val, x + 10, pw.y + 31, { size: 11.5, weight: 700, color: C.ink, maxWidth: boxW - 20 });
  });
  pw.y += boxH + 18;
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

function columnWidths(pw, section, available) {
  const { ctx } = pw;
  const natural = section.columns.map((c) => {
    pw.font(7.5, 700);
    let m = ctx.measureText(c.label).width;
    pw.font(8, 400);
    for (const r of section.rows.slice(0, 400)) m = Math.max(m, ctx.measureText(cellText(r[c.key], c.type)).width);
    if (section.total) {
      pw.font(8, 700);
      m = Math.max(m, ctx.measureText(cellText(section.total[c.key], c.type)).width);
    }
    return Math.min(m + 14, c.wide ? 260 : 180);
  });
  const total = natural.reduce((a, b) => a + b, 0);
  if (total <= available) {
    // distribute the spare width to text columns
    const spare = available - total;
    const textCols = section.columns.map((c, i) => (c.type === 'text' ? i : -1)).filter((i) => i >= 0);
    if (textCols.length) textCols.forEach((i) => { natural[i] += spare / textCols.length; });
    else natural[natural.length - 1] += spare;
    return natural;
  }
  // shrink free-text columns first; keep numbers and dates readable
  const fixed = (c) => c.type !== 'text' || c.key === 'date';
  const numericTotal = section.columns.reduce((s, c, i) => (fixed(c) ? s + natural[i] : s), 0);
  const textAvail = Math.max(available - numericTotal, available * 0.3);
  const textTotal = total - numericTotal;
  return natural.map((wd, i) => {
    if (fixed(section.columns[i])) return numericTotal > available * 0.7 ? wd * ((available * 0.7) / numericTotal) : wd;
    return Math.max(36, wd * (textAvail / textTotal));
  });
}

function drawTable(pw, section) {
  const { margin } = pw;
  const avail = pw.w - margin * 2;
  const widths = columnWidths(pw, section, avail);
  const rowH = 15;
  const headH = 18;
  pw.ensure(48);
  if (section.title) {
    pw.text(section.title, margin, pw.y + 10, { size: 10.5, weight: 700, color: C.ink });
    pw.y += 16;
  }
  if (section.note) {
    pw.text(section.note, margin, pw.y + 8, { size: 7.5, color: C.ink2, maxWidth: avail });
    pw.y += 13;
  }
  const drawHead = () => {
    pw.ctx.fillStyle = C.head;
    pw.ctx.fillRect(margin, pw.y, avail, headH);
    let x = margin;
    section.columns.forEach((c, i) => {
      const right = c.align === 'right';
      pw.text(c.label, right ? x + widths[i] - 6 : x + 6, pw.y + 12, { size: 7.5, weight: 700, color: C.ink2, align: right ? 'right' : 'left', maxWidth: widths[i] - 10 });
      x += widths[i];
    });
    pw.y += headH;
  };
  drawHead();
  if (section.rows.length === 0) {
    pw.text('No entries for this selection.', margin + 6, pw.y + 12, { size: 8, color: C.ink3 });
    pw.y += rowH + 6;
  }
  const drawRow = (r, isTotal, idx) => {
    if (pw.ensure(rowH + 2)) drawHead();
    if (isTotal) {
      pw.ctx.fillStyle = C.total;
      pw.ctx.fillRect(margin, pw.y, avail, rowH + 2);
    } else if (idx % 2 === 1) {
      pw.ctx.fillStyle = '#fafbfc';
      pw.ctx.fillRect(margin, pw.y, avail, rowH);
    }
    let x = margin;
    section.columns.forEach((c, i) => {
      const right = c.align === 'right';
      const raw = r[c.key];
      const t = cellText(raw, c.type);
      const neg = c.type === 'money' && typeof raw === 'number' && raw < 0;
      pw.text(t, right ? x + widths[i] - 6 : x + 6, pw.y + 10.5, {
        size: 8, weight: isTotal ? 700 : 400, color: neg ? C.red : C.ink, align: right ? 'right' : 'left', maxWidth: widths[i] - 10,
      });
      x += widths[i];
    });
    pw.ctx.fillStyle = C.line;
    pw.ctx.fillRect(margin, pw.y + rowH - 0.5, avail, 0.5);
    pw.y += isTotal ? rowH + 2 : rowH;
  };
  section.rows.forEach((r, i) => drawRow(r, false, i));
  if (section.total) drawRow(section.total, true, 0);
  pw.y += 16;
}

function drawNotes(pw, notes) {
  if (!notes?.length) return;
  const avail = pw.w - pw.margin * 2;
  pw.font(7.5, 400);
  for (const n of notes) {
    for (const line of wrap(pw.ctx, n, avail)) {
      pw.ensure(12);
      pw.text(line, pw.margin, pw.y + 8, { size: 7.5, color: C.ink2 });
      pw.y += 11;
    }
    pw.y += 3;
  }
}

function drawFooters(pw) {
  const n = pw.pages.length;
  pw.pages.forEach((canvas, i) => {
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    ctx.font = `400 7.5px ${FONT}`;
    ctx.fillStyle = C.ink3;
    ctx.textAlign = 'left';
    ctx.fillText('Batal Properties · Amounts in EGP · Generated on this device', pw.margin, pw.h - 20);
    ctx.textAlign = 'right';
    ctx.fillText(`Page ${i + 1} of ${n}`, pw.w - pw.margin, pw.h - 20);
    ctx.restore();
  });
}

export function renderReportCanvases(report) {
  const maxCols = Math.max(0, ...report.sections.map((s) => s.columns.length));
  const orientation = maxCols > 7 ? 'landscape' : 'portrait';
  const pw = new PageWriter(orientation, report);
  drawHeader(pw, report);
  drawSummary(pw, report.summary);
  for (const s of report.sections) drawTable(pw, s);
  drawNotes(pw, report.notes);
  drawFooters(pw);
  return { canvases: pw.pages, wPt: pw.w, hPt: pw.h };
}

function canvasToJpeg(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(async (blob) => {
      if (!blob) {
        reject(new Error('Could not render the PDF page.'));
        return;
      }
      resolve(new Uint8Array(await blob.arrayBuffer()));
    }, 'image/jpeg', 0.9);
  });
}

function pdfString(s) {
  // UTF-16BE hex string with BOM (supports any script in metadata)
  let hex = 'FEFF';
  for (const ch of String(s)) {
    const code = ch.codePointAt(0);
    if (code > 0xffff) {
      const v = code - 0x10000;
      hex += (0xd800 + (v >> 10)).toString(16).padStart(4, '0') + (0xdc00 + (v & 0x3ff)).toString(16).padStart(4, '0');
    } else hex += code.toString(16).padStart(4, '0');
  }
  return `<${hex.toUpperCase()}>`;
}

/** Build a PDF from JPEG page images. */
export function buildPdf(pages, { title = 'Report', author = 'Batal Properties' } = {}) {
  const enc = new TextEncoder();
  const chunks = [];
  let offset = 0;
  const offsets = [];
  const push = (data) => {
    const bytes = typeof data === 'string' ? enc.encode(data) : data;
    chunks.push(bytes);
    offset += bytes.length;
  };
  const objStart = (n) => {
    offsets[n] = offset;
    push(`${n} 0 obj\n`);
  };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const n = pages.length;
  // object numbering: 1 catalog, 2 pages, 3 info, then 3 objects per page
  const pageObj = (i) => 4 + i * 3;
  objStart(1);
  push('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objStart(2);
  push(`<< /Type /Pages /Kids [${pages.map((_, i) => `${pageObj(i)} 0 R`).join(' ')}] /Count ${n} >>\nendobj\n`);
  objStart(3);
  const d = new Date();
  const pad = (x) => String(x).padStart(2, '0');
  const date = `D:${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  push(`<< /Title ${pdfString(title)} /Author ${pdfString(author)} /Producer ${pdfString('Batal Properties')} /CreationDate (${date}) >>\nendobj\n`);
  pages.forEach((p, i) => {
    const po = pageObj(i);
    const co = po + 1;
    const io = po + 2;
    const w = p.wPt.toFixed(2);
    const h = p.hPt.toFixed(2);
    objStart(po);
    push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im${i} ${io} 0 R >> >> /Contents ${co} 0 R >>\nendobj\n`);
    const content = `q\n${w} 0 0 ${h} 0 0 cm\n/Im${i} Do\nQ\n`;
    objStart(co);
    push(`<< /Length ${enc.encode(content).length} >>\nstream\n${content}endstream\nendobj\n`);
    objStart(io);
    push(`<< /Type /XObject /Subtype /Image /Width ${p.wPx} /Height ${p.hPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
    push(p.jpeg);
    push('\nendstream\nendobj\n');
  });
  const total = 3 + n * 3;
  const xrefStart = offset;
  let xref = `xref\n0 ${total + 1}\n0000000000 65535 f \n`;
  for (let k = 1; k <= total; k += 1) xref += `${String(offsets[k]).padStart(10, '0')} 00000 n \n`;
  push(xref);
  push(`trailer\n<< /Size ${total + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);
  return new Blob(chunks, { type: 'application/pdf' });
}

export async function reportToPdf(report) {
  const { canvases, wPt, hPt } = renderReportCanvases(report);
  const pages = [];
  for (const c of canvases) {
    pages.push({ jpeg: await canvasToJpeg(c), wPx: c.width, hPx: c.height, wPt, hPt });
  }
  return buildPdf(pages, { title: `${report.title}${report.subtitle ? ` — ${report.subtitle}` : ''}` });
}
