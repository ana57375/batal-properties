// Calendar helpers working on plain strings: dates are "YYYY-MM-DD", months are "YYYY-MM".
// All arithmetic is done on UTC components so daylight-saving changes never shift a day.

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const pad = (n, w = 2) => String(n).padStart(w, '0');

export function isISODate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

export function isMonthKey(s) {
  return typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}

/** Local "today" as YYYY-MM-DD (device time zone). */
export function todayISO(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function nowStamp(now = new Date()) {
  return `${todayISO(now)} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

export function parseISO(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m, d };
}

export function daysInMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function monthOf(iso) {
  return iso.slice(0, 7);
}

export function yearOf(isoOrMonth) {
  return Number(isoOrMonth.slice(0, 4));
}

export function makeMonth(y, m) {
  return `${y}-${pad(m)}`;
}

export function addMonths(monthKey, n) {
  const [y, m] = monthKey.split('-').map(Number);
  const idx = y * 12 + (m - 1) + n;
  return makeMonth(Math.floor(idx / 12), (idx % 12) + 1);
}

export function compareMonths(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function monthDiff(a, b) {
  const [ya, ma] = a.split('-').map(Number);
  const [yb, mb] = b.split('-').map(Number);
  return (yb * 12 + mb) - (ya * 12 + ma);
}

/** Inclusive list of months from `from` to `to`. Empty when from > to. */
export function monthRange(from, to) {
  const out = [];
  if (!from || !to || from > to) return out;
  let cur = from;
  let guard = 0;
  while (cur <= to && guard < 1200) {
    out.push(cur);
    cur = addMonths(cur, 1);
    guard += 1;
  }
  return out;
}

export function monthsOfYear(year) {
  return Array.from({ length: 12 }, (_, i) => makeMonth(year, i + 1));
}

/** Due date of a rent month, clamping the due day to the month length (e.g. 31 -> 28 Feb). */
export function dueDateFor(monthKey, dueDay) {
  const [y, m] = monthKey.split('-').map(Number);
  const d = Math.min(Math.max(1, Number(dueDay) || 1), daysInMonth(y, m));
  return `${y}-${pad(m)}-${pad(d)}`;
}

function toUTC(iso) {
  const { y, m, d } = parseISO(iso);
  return Date.UTC(y, m - 1, d);
}

function fromUTC(ms) {
  const dt = new Date(ms);
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function addDays(iso, n) {
  return fromUTC(toUTC(iso) + n * 86400000);
}

/** Whole days from a to b (b - a). */
export function diffDays(a, b) {
  return Math.round((toUTC(b) - toUTC(a)) / 86400000);
}

/** Add years, clamping 29 Feb to 28 Feb in non-leap years. */
export function addYears(iso, n) {
  const { y, m, d } = parseISO(iso);
  const ny = y + n;
  return `${ny}-${pad(m)}-${pad(Math.min(d, daysInMonth(ny, m)))}`;
}

export function minISO(a, b) {
  if (!a) return b;
  if (!b) return a;
  return a < b ? a : b;
}

export function maxISO(a, b) {
  if (!a) return b;
  if (!b) return a;
  return a > b ? a : b;
}

export function formatMonth(monthKey, style = 'short') {
  if (!isMonthKey(monthKey)) return monthKey || '';
  const [y, m] = monthKey.split('-').map(Number);
  return `${(style === 'long' ? MONTHS_LONG : MONTHS_SHORT)[m - 1]} ${y}`;
}

export function formatMonthName(monthKey, style = 'short') {
  const m = Number(monthKey.split('-')[1]);
  return (style === 'long' ? MONTHS_LONG : MONTHS_SHORT)[m - 1];
}

export function formatDate(iso, style = 'medium') {
  if (!iso || !isISODate(iso)) return iso || '';
  const { y, m, d } = parseISO(iso);
  if (style === 'short') return `${d} ${MONTHS_SHORT[m - 1]}`;
  if (style === 'long') return `${d} ${MONTHS_LONG[m - 1]} ${y}`;
  return `${d} ${MONTHS_SHORT[m - 1]} ${y}`;
}

/** Describe a month range compactly: "Dec 2026", "Nov – Dec 2026", "Dec 2026 – Feb 2027". */
export function formatMonthSpan(months) {
  const list = [...months].filter(isMonthKey).sort();
  if (list.length === 0) return '';
  if (list.length === 1) return formatMonth(list[0]);
  const first = list[0];
  const last = list[list.length - 1];
  const contiguous = monthDiff(first, last) === list.length - 1;
  if (!contiguous) return list.map((m) => formatMonth(m)).join(', ');
  if (yearOf(first) === yearOf(last)) return `${formatMonthName(first)} – ${formatMonth(last)}`;
  return `${formatMonth(first)} – ${formatMonth(last)}`;
}

export function relativeDays(fromISO, toISO) {
  const n = diffDays(fromISO, toISO);
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n === -1) return 'yesterday';
  if (n > 0) return `in ${n} days`;
  return `${-n} days ago`;
}

export function timestampForFilename(now = new Date()) {
  return `${todayISO(now)}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
}
