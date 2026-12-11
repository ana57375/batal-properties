// Saving files on iPhone: the share sheet ("Save to Files", WhatsApp, Mail…) with a download fallback.
import { openSheet, esc, toast } from './dom.js';
import { icon } from './icons.js';

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function canShareFiles(sample) {
  try {
    return !!(navigator.canShare && navigator.share && navigator.canShare({ files: [sample] }));
  } catch {
    return false;
  }
}

/** Share a file (must run inside a tap). Returns 'shared' | 'downloaded' | 'cancelled'. */
export async function shareFile(blob, filename, title = '') {
  const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
  if (canShareFiles(file)) {
    try {
      await navigator.share({ files: [file], title: title || filename });
      return 'shared';
    } catch (e) {
      if (e && e.name === 'AbortError') return 'cancelled';
      // NotAllowedError etc. → fall back to a normal download
    }
  }
  downloadBlob(blob, filename);
  return 'downloaded';
}

/**
 * Show a "file ready" sheet so the share sheet opens from a fresh tap
 * (iOS requires a direct user gesture for sharing).
 * opts: { blob, filename, title, heading, description, shareLabel, hint, onResult(result), extraButtons }
 */
export function fileReadySheet(opts) {
  const sizeKb = Math.max(1, Math.round(opts.blob.size / 1024));
  const sheet = openSheet({
    title: opts.title || 'Ready',
    leftLabel: 'Close',
    body: `
      <div class="empty" style="padding:20px 8px 8px">
        <div class="e-icon">${icon(opts.icon || 'doc')}</div>
        <h3>${esc(opts.heading || 'Your file is ready')}</h3>
        <p>${esc(opts.description || '')}</p>
      </div>
      <div class="list"><div class="row"><div class="row-main"><div class="row-title" style="white-space:normal;word-break:break-all;font-size:15px">${esc(opts.filename)}</div><div class="row-sub">${sizeKb} KB</div></div></div></div>
      ${opts.hint ? `<p class="section-foot" style="margin-top:12px">${opts.hint}</p>` : ''}
      <div class="btn-stack mt16">
        <button class="btn" data-share>${icon('share')} ${esc(opts.shareLabel || 'Save or Share')}</button>
        ${opts.extraButtons || ''}
        <button class="btn gray" data-download>${icon('download')} Download instead</button>
      </div>`,
    onMount(api) {
      api.q('[data-share]').addEventListener('click', async () => {
        const res = await shareFile(opts.blob, opts.filename, opts.title);
        if (res !== 'cancelled') {
          await opts.onResult?.(res, api);
          if (opts.closeOnDone !== false) api.close();
        }
      });
      api.q('[data-download]').addEventListener('click', async () => {
        downloadBlob(opts.blob, opts.filename);
        await opts.onResult?.('downloaded', api);
        toast('Download started');
      });
      opts.onMount?.(api);
    },
  });
  return sheet;
}

/** Read a user-selected file as text. */
export function pickFileText(accept = '.json,application/json') {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.style.display = 'none';
    document.body.appendChild(input);
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) {
        resolve(null);
        return;
      }
      try {
        resolve({ name: file.name, size: file.size, text: await file.text() });
      } catch (e) {
        reject(e);
      }
    });
    input.click();
  });
}
