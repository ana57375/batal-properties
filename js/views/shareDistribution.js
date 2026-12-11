// Share Distribution: choose a rental month (or an explicit consolidated period / one payment)
// → preview as Image (default), PDF or Text → iOS share sheet → WhatsApp.
import * as store from '../data/store.js';
import { openSheet, esc, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { formatMoney } from '../core/money.js';
import {
  formatDate, formatMonth, formatMonthSpan, monthOf, yearOf, todayISO, isMonthKey,
} from '../core/dates.js';
import { isActivePayment, OPENING } from '../core/ledger.js';
import { buildDistributionStatement, statementText, statementToReport } from '../core/distribution.js';
import { renderStatementCanvas } from '../ui/statementImage.js';
import { renderReportCanvases, reportToPdf } from '../ui/pdf.js';
import { shareFile, downloadBlob } from '../ui/share.js';
import { safeFileName } from './member.js';

const pick = { type: 'month', month: null, year: null, fromMonth: null, toMonth: null, propertyIds: [], paymentId: null };

function fileBase(model) {
  return safeFileName(`Distribution ${model.periodLabel}`);
}

/** Open the scope picker, or go straight to the preview when a scope is given. */
export function openShareDistribution({ scope = null } = {}) {
  if (scope) return openPreview(scope, null);
  const today = todayISO();
  if (!pick.month) {
    pick.month = monthOf(today);
    pick.year = yearOf(today);
    pick.fromMonth = `${yearOf(today)}-01`;
    pick.toMonth = monthOf(today);
  }
  const st = store.getState();
  const recent = st.payments.filter(isActivePayment).slice(0, 40);
  const props = st.properties;
  const years = [...new Set([yearOf(today), ...st.payments.map((p) => yearOf(p.receivedDate))])].sort((a, b) => b - a);
  const sheet = openSheet({
    title: 'Share Distribution',
    full: true,
    body: '',
    foot: `<button class="btn whatsapp" data-preview>${icon('eye')} Preview statement</button>`,
    onMount(api) {
      const draw = () => {
        api.setBody(`
          <div class="seg full lg" style="margin-top:4px">
            ${[['month', 'Month'], ['year', 'Year'], ['range', 'Months'], ['payment', 'Payment']].map(([k, l]) => `<button class="${pick.type === k ? 'on' : ''}" data-type="${k}">${l}</button>`).join('')}
          </div>
          ${pick.type === 'payment' ? `
            <p class="section-caption mt16">Choose a payment</p>
            <div class="list">${recent.length ? recent.map((p) => {
    const prop = props.find((x) => x.id === p.propertyId);
    const ms = p.allocations.map((a) => a.key);
    const monthsTxt = [ms.includes(OPENING) ? 'Prev. balance' : '', formatMonthSpan(ms.filter(isMonthKey))].filter(Boolean).join(' + ');
    return `<button class="row" data-pay="${esc(p.id)}"><div class="row-main"><div class="row-title">${esc(prop?.name || 'Property')} · ${esc(formatMoney(p.amount))}</div><div class="row-sub">Rent for ${esc(monthsTxt)} · received ${esc(formatDate(p.receivedDate))}</div></div><span class="row-chev" style="color:var(--accent);font-size:20px">${pick.paymentId === p.id ? icon('check') : ''}</span></button>`;
  }).join('') : '<div class="row"><div class="row-main"><div class="row-sub">No payments recorded yet.</div></div></div>'}</div>`
    : `
            <div class="form-group mt16">
              ${pick.type === 'month' ? `<div class="field"><label>Rental month</label><input type="month" data-month value="${esc(pick.month)}" /></div>` : ''}
              ${pick.type === 'year' ? `<div class="field"><label>Year</label><select data-year>${years.map((y) => `<option value="${y}" ${Number(pick.year) === y ? 'selected' : ''}>${y}</option>`).join('')}</select></div>` : ''}
              ${pick.type === 'range' ? `<div class="field"><label>From month</label><input type="month" data-from value="${esc(pick.fromMonth)}" /></div><div class="field"><label>To month</label><input type="month" data-to value="${esc(pick.toMonth)}" /></div>` : ''}
            </div>
            ${pick.type === 'month' ? `
              <p class="section-caption mt16">Properties</p>
              <div class="filter-chips" style="flex-wrap:wrap;margin:0;padding:0">
                <button class="fchip ${pick.propertyIds.length === 0 ? 'on' : ''}" data-prop="all">All properties</button>
                ${props.map((p) => `<button class="fchip ${pick.propertyIds.includes(p.id) ? 'on' : ''}" data-prop="${esc(p.id)}">${esc(p.name)}</button>`).join('')}
              </div>
              <p class="section-foot">The monthly statement lists each property’s rent for that rental month, the total, each member’s original share, adjustments, net payable, transfers and remaining balance. Choosing specific properties shows their original shares only.</p>`
    : '<p class="section-foot">A consolidated statement combines several rental months. Each month is still settled separately.</p>'}`}
          <div class="banner info mt16">${icon('shield')}<div>Statements never include tenant details, phone numbers or bank references. You choose whether to include adjustment descriptions and private notes on the next screen.</div></div>`);
      };
      draw();
      api.body.addEventListener('click', (e) => {
        const t = e.target.closest('[data-type]');
        if (t) {
          pick.type = t.dataset.type;
          draw();
          return;
        }
        const p = e.target.closest('[data-prop]');
        if (p) {
          const id = p.dataset.prop;
          if (id === 'all') pick.propertyIds = [];
          else if (pick.propertyIds.includes(id)) pick.propertyIds = pick.propertyIds.filter((x) => x !== id);
          else pick.propertyIds = [...pick.propertyIds, id];
          if (pick.propertyIds.length === props.length) pick.propertyIds = [];
          draw();
          return;
        }
        const pay = e.target.closest('[data-pay]');
        if (pay) {
          pick.paymentId = pay.dataset.pay;
          draw();
        }
      });
      api.body.addEventListener('change', (e) => {
        if (e.target.matches('[data-month]') && /^\d{4}-\d{2}$/.test(e.target.value)) pick.month = e.target.value;
        if (e.target.matches('[data-year]')) pick.year = Number(e.target.value);
        if (e.target.matches('[data-from]') && e.target.value) pick.fromMonth = e.target.value;
        if (e.target.matches('[data-to]') && e.target.value) pick.toMonth = e.target.value;
      });
      api.q('[data-preview]').addEventListener('click', () => {
        let scope;
        if (pick.type === 'payment') {
          if (!pick.paymentId) {
            toast('Choose a payment', { type: 'error' });
            return;
          }
          scope = { type: 'payment', paymentId: pick.paymentId };
        } else if (pick.type === 'month') scope = { type: 'month', month: pick.month, propertyIds: pick.propertyIds };
        else if (pick.type === 'year') scope = { type: 'year', year: pick.year };
        else {
          if (pick.fromMonth > pick.toMonth) {
            toast('The first month is after the last month', { type: 'error' });
            return;
          }
          scope = { type: 'range', fromMonth: pick.fromMonth, toMonth: pick.toMonth };
        }
        openPreview(scope, api);
      });
    },
  });
  return sheet;
}

function openPreview(scope, parent) {
  const opts = { includeAdjustments: true, includeNotes: false };
  let model;
  let text;
  let files = { image: null, pdf: null };
  let format = 'image';
  const rebuild = () => {
    const st = store.getState();
    model = buildDistributionStatement(st, st.settings, { ...scope, ...opts }, todayISO());
    text = statementText(model);
    files = { image: null, pdf: null };
  };
  rebuild();
  const sheet = openSheet({
    title: scope.type === 'month' ? `${formatMonth(scope.month)} Distribution` : 'Preview',
    full: true,
    leftLabel: parent ? 'Back' : 'Close',
    body: `
      <div class="seg full lg" style="margin-top:4px">
        <button class="on" data-format="image">Image</button><button data-format="pdf">PDF</button><button data-format="text">Text</button>
      </div>
      ${model.showSettlement ? `
        <div class="form-group mt12">
          <label class="field"><span class="f-label" style="width:auto;flex:1">Adjustment descriptions</span><span class="toggle"><input type="checkbox" data-opt="includeAdjustments" checked /><span></span></span></label>
          <label class="field"><span class="f-label" style="width:auto;flex:1">Private notes</span><span class="toggle"><input type="checkbox" data-opt="includeNotes" /><span></span></span></label>
        </div>` : ''}
      <div class="mt12" data-preview-area><div class="center muted" style="padding:60px 0">Preparing…</div></div>
      ${model.total === 0 ? `<div class="banner warn mt12">${icon('info')}<div>No rent has been collected for this period yet.</div></div>` : ''}`,
    foot: `
      <button class="btn whatsapp" data-share disabled>${icon('message')} Share on WhatsApp</button>
      <div class="btn-row mt8"><button class="btn gray sm" data-alt>${icon('download')} Save</button><button class="btn gray sm" data-alt2>${icon('share')} Other apps</button></div>`,
    async onMount(api) {
      const area = api.q('[data-preview-area]');
      const shareBtn = api.q('[data-share]');
      const alt = api.q('[data-alt]');
      const alt2 = api.q('[data-alt2]');
      const show = async () => {
        shareBtn.disabled = true;
        if (format === 'text') {
          area.innerHTML = `<div class="wa-bubble">${esc(text).replace(/\*(.+?)\*/g, '<b>$1</b>').replace(/(^|\s)_(.+?)_(?=\s|$)/gm, '$1<i>$2</i>')}</div>
            <p class="section-foot">${text.length} characters · formatted for WhatsApp (bold and italics).</p>`;
          alt.innerHTML = `${icon('doc')} Copy text`;
          alt2.innerHTML = `${icon('message')} Open WhatsApp`;
          shareBtn.disabled = false;
          return;
        }
        alt.innerHTML = `${icon('download')} Save`;
        alt2.innerHTML = `${icon('share')} Other apps`;
        if (format === 'image') {
          if (!files.image) {
            area.innerHTML = '<div class="center muted" style="padding:60px 0">Preparing image…</div>';
            const canvas = await renderStatementCanvas(model);
            const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
            files.image = { blob, name: `${fileBase(model)}.png`, url: URL.createObjectURL(blob) };
          }
          if (format !== 'image') return;
          area.innerHTML = `<img class="preview-img" src="${files.image.url}" alt="Distribution statement preview" />`;
        } else {
          if (!files.pdf) {
            area.innerHTML = '<div class="center muted" style="padding:60px 0">Preparing PDF…</div>';
            const report = statementToReport(model);
            const { canvases } = renderReportCanvases(report);
            const blob = await reportToPdf(report);
            files.pdf = { blob, name: `${fileBase(model)}.pdf`, url: canvases[0].toDataURL('image/jpeg', 0.85), pages: canvases.length };
          }
          if (format !== 'pdf') return;
          area.innerHTML = `<img class="preview-img" src="${files.pdf.url}" alt="PDF first page" /><p class="section-foot center">PDF · ${files.pdf.pages} page${files.pdf.pages === 1 ? '' : 's'} · A4</p>`;
        }
        shareBtn.disabled = false;
      };
      api.el.addEventListener('click', async (e) => {
        const f = e.target.closest('[data-format]');
        if (f) {
          format = f.dataset.format;
          api.qa('[data-format]').forEach((b) => b.classList.toggle('on', b === f));
          show().catch((err) => toast(err.message, { type: 'error' }));
        }
      });
      api.el.addEventListener('change', (e) => {
        const o = e.target.closest('[data-opt]');
        if (!o) return;
        opts[o.dataset.opt] = o.checked;
        if (files.image?.url) URL.revokeObjectURL(files.image.url);
        rebuild();
        show().catch((err) => toast(err.message, { type: 'error' }));
      });
      shareBtn.addEventListener('click', async () => {
        try {
          if (format === 'text') {
            if (navigator.share) await navigator.share({ text });
            else window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
            return;
          }
          const f = files[format];
          const res = await shareFile(f.blob, f.name, model.title);
          if (res === 'downloaded') toast('Sharing is not available here — the file was downloaded instead.');
        } catch (err) {
          if (err?.name !== 'AbortError') toast(err.message || 'Could not share', { type: 'error' });
        }
      });
      alt.addEventListener('click', async () => {
        if (format === 'text') {
          try {
            await navigator.clipboard.writeText(text);
            toast('Text copied — paste it in WhatsApp');
          } catch {
            toast('Copy is not available here', { type: 'error' });
          }
          return;
        }
        const f = files[format];
        if (f) downloadBlob(f.blob, f.name);
      });
      alt2.addEventListener('click', async () => {
        if (format === 'text') {
          window.location.href = `https://wa.me/?text=${encodeURIComponent(text)}`;
          return;
        }
        const f = files[format];
        if (f) await shareFile(f.blob, f.name, model.title);
      });
      await show();
    },
    onClose() {
      if (files.image?.url) setTimeout(() => URL.revokeObjectURL(files.image.url), 1000);
    },
  });
  return sheet;
}
