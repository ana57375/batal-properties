// Money helpers. All amounts are stored as integer piasters (1 EGP = 100 piasters)
// so that every calculation is exact and reconciles to the last piaster.

export const CURRENCY = 'EGP';

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/** Convert Arabic-Indic / Persian digits and separators to ASCII. */
export function normalizeDigits(input) {
  return String(input ?? '')
    .replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)))
    .replace(/[٫]/g, '.')
    .replace(/[٬،]/g, ',');
}

/**
 * Parse a user-entered amount ("10,000", "3333.5", "EGP 1,200.75") into piasters.
 * Returns null for empty or invalid input. Rejects more than two decimals.
 */
export function parseMoney(input) {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    return Math.round(input * 100);
  }
  let s = normalizeDigits(input).trim().replace(/egp|£|ج\.?م\.?/gi, '').replace(/[\s,]/g, '');
  if (!s) return null;
  const neg = s.startsWith('-');
  if (neg) s = s.slice(1);
  if (!/^\d+(\.\d{0,2})?$/.test(s) && !/^\.\d{1,2}$/.test(s)) return null;
  const [whole = '0', frac = ''] = s.split('.');
  const value = Number(whole || '0') * 100 + Number((frac + '00').slice(0, 2));
  if (!Number.isSafeInteger(value)) return null;
  return neg ? -value : value;
}

function groupThousands(intString) {
  return intString.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Format piasters for display.
 * options.currency  - prefix "EGP" (default true)
 * options.decimals  - 'auto' (only when piasters != 0), 'always', 'never'
 * options.sign      - show "+" for positive values
 */
export function formatMoney(piasters, options = {}) {
  const { currency = true, decimals = 'auto', sign = false } = options;
  const value = Number(piasters) || 0;
  const neg = value < 0;
  const abs = Math.abs(Math.round(value));
  const pounds = Math.floor(abs / 100);
  const pia = abs % 100;
  let text = groupThousands(String(pounds));
  if (decimals === 'always' || (decimals === 'auto' && pia !== 0)) {
    text += '.' + String(pia).padStart(2, '0');
  } else if (decimals === 'never' && pia >= 50) {
    text = groupThousands(String(pounds + 1));
  }
  const prefix = currency ? `${CURRENCY} ` : '';
  const signText = neg ? '−' : sign && value > 0 ? '+' : '';
  return `${signText}${prefix}${text}`;
}

/** Plain decimal string for CSV / inputs, e.g. "10000.00". */
export function toDecimalString(piasters) {
  const value = Math.round(Number(piasters) || 0);
  const neg = value < 0;
  const abs = Math.abs(value);
  return `${neg ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** Value suitable for an editable input: "10000" or "10000.50". */
export function toInputString(piasters) {
  if (piasters === null || piasters === undefined || piasters === '') return '';
  const s = toDecimalString(piasters);
  return s.endsWith('.00') ? s.slice(0, -3) : s;
}

/** Compact axis label: 950, 12.5K, 1.2M. */
export function formatCompact(piasters) {
  const pounds = (Number(piasters) || 0) / 100;
  const abs = Math.abs(pounds);
  const trim = (n) => (Math.round(n * 10) / 10).toString();
  if (abs >= 1_000_000) return `${trim(pounds / 1_000_000)}M`;
  if (abs >= 1_000) return `${trim(pounds / 1_000)}K`;
  return String(Math.round(pounds));
}

/**
 * Exact multiplication by a ratio with round-half-up, using BigInt when needed.
 * Returns round(amount * numerator / denominator).
 */
export function mulDivRound(amount, numerator, denominator) {
  if (denominator === 0) throw new Error('Division by zero');
  if (!Number.isInteger(amount) || !Number.isInteger(numerator) || !Number.isInteger(denominator)) {
    throw new Error('mulDivRound expects integers');
  }
  const neg = (amount < 0) !== (numerator < 0) !== (denominator < 0);
  const a = BigInt(Math.abs(amount));
  const n = BigInt(Math.abs(numerator));
  const d = BigInt(Math.abs(denominator));
  const result = Number((a * n * 2n + d) / (d * 2n));
  return neg && result !== 0 ? -result : result;
}

/** Apply a percentage expressed in basis points (10% = 1000) with half-up rounding. */
export function applyBasisPoints(amount, basisPoints) {
  return mulDivRound(amount, basisPoints, 10000);
}

/**
 * Split an integer total into parts proportional to integer weights using the
 * largest-remainder method. The parts always sum exactly to the total.
 * Ties are broken by larger weight, then by original order (deterministic).
 */
export function splitByWeights(total, weights) {
  if (!Number.isInteger(total)) throw new Error('Total must be an integer number of piasters');
  const ws = weights.map((w) => {
    if (!Number.isInteger(w) || w < 0) throw new Error('Weights must be non-negative integers');
    return w;
  });
  const sumW = ws.reduce((a, b) => a + b, 0);
  if (sumW === 0) return ws.map(() => 0);
  if (total < 0) return splitByWeights(-total, ws).map((v) => (v === 0 ? 0 : -v));
  const T = BigInt(total);
  const W = BigInt(sumW);
  const base = [];
  const rem = [];
  ws.forEach((w, i) => {
    const exact = T * BigInt(w);
    base[i] = exact / W;
    rem[i] = exact % W;
  });
  let leftover = T - base.reduce((a, b) => a + b, 0n);
  const order = ws
    .map((w, i) => i)
    .filter((i) => ws[i] > 0)
    .sort((a, b) => {
      if (rem[a] !== rem[b]) return rem[b] > rem[a] ? 1 : -1;
      if (ws[a] !== ws[b]) return ws[b] - ws[a];
      return a - b;
    });
  let k = 0;
  while (leftover > 0n) {
    base[order[k % order.length]] += 1n;
    leftover -= 1n;
    k += 1;
  }
  return base.map((v) => Number(v));
}

/** Parse a percentage ("10", "7.5", "12.25%") into basis points. */
export function parsePercent(input) {
  const s = normalizeDigits(input).trim().replace('%', '').replace(/\s/g, '');
  if (!s) return null;
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  return Number(whole) * 100 + Number((frac + '00').slice(0, 2));
}

/** Format basis points as a percentage string: 1000 -> "10%", 750 -> "7.5%". */
export function formatPercentBp(bp) {
  const v = (Number(bp) || 0) / 100;
  return `${Number.isInteger(v) ? v : v.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}%`;
}

/** Format a ratio (0..1) as a percent with up to 2 decimals. */
export function formatRatio(numerator, denominator, digits = 2) {
  if (!denominator) return '0%';
  const v = (numerator / denominator) * 100;
  const fixed = v.toFixed(digits).replace(/\.?0+$/, '');
  return `${fixed}%`;
}

/** Parse share "parts" (e.g. "2", "33.5") into integer weights scaled by 100. */
export function parseParts(input) {
  const s = normalizeDigits(input).trim().replace(/\s/g, '');
  if (s === '') return null;
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  return Number(whole) * 100 + Number((frac + '00').slice(0, 2));
}

export function formatParts(weight) {
  const v = (Number(weight) || 0) / 100;
  return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
}

export function sum(values) {
  return values.reduce((a, b) => a + (Number(b) || 0), 0);
}
