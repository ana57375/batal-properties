// Excel-compatible CSV (UTF-8 with BOM so Arabic names open correctly).
import { toDecimalString } from './money.js';

export function csvCell(value) {
  if (value === null || value === undefined) return '';
  let s = String(value);
  // Neutralise spreadsheet formula injection for text cells.
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function formatCell(value, type) {
  if (value === null || value === undefined || value === '') return '';
  if (type === 'money') return toDecimalString(value);
  if (type === 'percent') return typeof value === 'number' ? value.toFixed(2) : value;
  return value;
}

/** columns: [{key,label,type}], rows: [{...}] */
export function toCSV(columns, rows, { bom = true } = {}) {
  const header = columns.map((c) => csvCell(c.type === 'money' ? `${c.label} (EGP)` : c.label)).join(',');
  const body = rows.map((r) => columns.map((c) => csvCell(formatCell(r[c.key], c.type))).join(','));
  return (bom ? '﻿' : '') + [header, ...body].join('\r\n') + '\r\n';
}

/** Flatten a report model (several sections) into one CSV. */
export function reportToCSV(report) {
  const parts = [];
  parts.push(csvCell(report.title));
  if (report.subtitle) parts.push(csvCell(report.subtitle));
  parts.push(csvCell(`Generated ${report.generatedAt}`));
  if (report.summary?.length) {
    parts.push('');
    for (const s of report.summary) parts.push([csvCell(s.label), csvCell(formatCell(s.value, s.type))].join(','));
  }
  for (const section of report.sections) {
    parts.push('');
    if (section.title) parts.push(csvCell(section.title));
    const rows = section.total ? [...section.rows, section.total] : section.rows;
    parts.push(toCSV(section.columns, rows, { bom: false }).trimEnd());
  }
  return '﻿' + parts.join('\r\n') + '\r\n';
}
