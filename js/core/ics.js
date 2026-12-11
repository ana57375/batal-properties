// Apple Calendar–compatible (.ics) reminders. Calendar alerts fire even when the app is closed,
// which a local-only web app cannot do by itself.
import { formatMoney } from './money.js';
import { addMonths, dueDateFor, monthOf, formatDate, addDays } from './dates.js';
import {
  currentRent, upcomingIncrease, frequencyOf, periodStartOf, chargeDueDate, rentLabel,
} from './rent.js';
import { memberLabel } from './shares.js';

const PRODID = '-//Batal Properties//Rent Reminders//EN';

export function escapeText(s) {
  return String(s ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** Fold a content line to 75 octets (UTF-8 aware), per RFC 5545. */
export function foldLine(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out = [];
  let cur = '';
  let curLen = 0;
  for (const ch of line) {
    const len = enc.encode(ch).length;
    const limit = out.length === 0 ? 75 : 74;
    if (curLen + len > limit) {
      out.push(cur);
      cur = ch;
      curLen = len;
    } else {
      cur += ch;
      curLen += len;
    }
  }
  if (cur) out.push(cur);
  return out.join('\r\n ');
}

const basic = (iso) => iso.replace(/-/g, '');

function utcStamp(now) {
  return now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** Monthly RRULE (optionally every N months) that clamps the day to short months (31 -> last day). */
export function monthlyRule(day, untilIso = null, interval = 1) {
  let byDay;
  if (day <= 28) byDay = `BYMONTHDAY=${day}`;
  else {
    const days = [];
    for (let d = 28; d <= day; d += 1) days.push(d);
    byDay = `BYMONTHDAY=${days.join(',')};BYSETPOS=-1`;
  }
  return `RRULE:FREQ=MONTHLY;${interval > 1 ? `INTERVAL=${interval};` : ''}${byDay}${untilIso ? `;UNTIL=${basic(untilIso)}` : ''}`;
}

function alarm(trigger, description) {
  return ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(description)}`, `TRIGGER:${trigger}`, 'END:VALARM'];
}

function event({ uid, date, summary, description, rrule = null, alarms = [], stamp }) {
  const lines = [
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${basic(date)}`,
    `DTEND;VALUE=DATE:${basic(addDays(date, 1))}`,
    `SUMMARY:${escapeText(summary)}`,
    `DESCRIPTION:${escapeText(description)}`,
    'TRANSP:TRANSPARENT',
  ];
  if (rrule) lines.push(rrule);
  for (const a of alarms) lines.push(...a);
  lines.push('END:VEVENT');
  return lines;
}

// Triggers are relative to the start of an all-day event (00:00 local).
const AT_9_ON_DAY = 'PT9H';
const AT_9_DAY_BEFORE = '-PT15H';
const AT_9_7_DAYS_BEFORE = '-P6DT15H';
const AT_9_30_DAYS_BEFORE = '-P29DT15H';

export const DEFAULT_ICS_OPTIONS = { rent: true, overdue: true, increases: true, contracts: true, transfers: true, backup: true };

/**
 * Build a calendar. `include` chooses event groups.
 */
export function buildCalendar({ properties, settings, today, include = DEFAULT_ICS_OPTIONS, now = new Date() }) {
  const stamp = utcStamp(now);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:${PRODID}`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Batal Properties'];
  const r = settings.reminders || {};
  const grace = Number(r.graceDays) || 0;
  let count = 0;
  for (const p of properties) {
    if (p.archived) continue;
    const thisMonth = monthOf(today);
    const f = frequencyOf(p);
    // Next due date of the payment schedule (monthly, quarterly, …).
    let start = periodStartOf(p, thisMonth);
    let first = chargeDueDate(p, start);
    if (first < today) {
      start = addMonths(start, f);
      first = chargeDueDate(p, start);
    }
    const trackingDue = p.trackingStart ? chargeDueDate(p, periodStartOf(p, p.trackingStart)) : null;
    if (trackingDue && first < trackingDue) first = trackingDue;
    const until = p.contractEnd && p.contractEnd >= first ? p.contractEnd : null;
    const contractOver = p.contractEnd && p.contractEnd < first;
    const tenant = p.tenantName ? ` from ${p.tenantName}` : '';
    if (include.rent && !contractOver) {
      lines.push(...event({
        uid: `rent-${p.id}@batal-properties`,
        date: first,
        summary: `Rent due · ${p.name}`,
        description: `${rentLabel(p)}${tenant}: ${formatMoney(currentRent(p, today))} (current amount). Open Batal Properties to record the payment when it arrives.`,
        rrule: monthlyRule(p.dueDay, until, f),
        alarms: [alarm(AT_9_DAY_BEFORE, `Rent due tomorrow · ${p.name}`), alarm(AT_9_ON_DAY, `Rent due today · ${p.name}`)],
        stamp,
      }));
      count += 1;
    }
    if (include.overdue && !contractOver) {
      const offset = Math.max(grace, 3);
      let ps = periodStartOf(p, thisMonth);
      let fu = addDays(chargeDueDate(p, ps), offset);
      if (fu < today) {
        ps = addMonths(ps, f);
        fu = addDays(chargeDueDate(p, ps), offset);
      }
      const followDay = Math.min(28, Number(fu.slice(8, 10)));
      fu = dueDateFor(monthOf(fu), followDay);
      lines.push(...event({
        uid: `overdue-${p.id}@batal-properties`,
        date: fu,
        summary: `Check rent received · ${p.name}`,
        description: `If the latest rent payment${tenant} has not arrived, it is overdue. Check Batal Properties and follow up with the tenant.`,
        rrule: monthlyRule(followDay, until, f),
        alarms: [alarm(AT_9_ON_DAY, `Has the rent for ${p.name} arrived?`)],
        stamp,
      }));
      count += 1;
    }
    const inc = upcomingIncrease(p, today);
    if (include.increases && inc && inc.date >= today) {
      lines.push(...event({
        uid: `increase-${p.id}-${inc.date}@batal-properties`,
        date: inc.date,
        summary: `Rent increase · ${p.name}`,
        description: `${formatMoney(inc.fromAmount)} → ${formatMoney(inc.toAmount)} (+${formatMoney(inc.delta)}) effective ${formatDate(inc.date)}. ${inc.mode === 'auto' ? 'Will be applied automatically.' : 'Confirm it in Batal Properties.'}`,
        alarms: [
          alarm(AT_9_30_DAYS_BEFORE, `Rent increase in 30 days · ${p.name}`),
          alarm(AT_9_7_DAYS_BEFORE, `Rent increase in 7 days · ${p.name}`),
          alarm(AT_9_ON_DAY, `Rent increase today · ${p.name}`),
        ],
        stamp,
      }));
      count += 1;
    }
    if (include.contracts && p.contractEnd && p.contractEnd >= today) {
      lines.push(...event({
        uid: `contract-${p.id}-${p.contractEnd}@batal-properties`,
        date: p.contractEnd,
        summary: `Contract ends · ${p.name}`,
        description: `The rental contract${tenant} ends on ${formatDate(p.contractEnd)}.`,
        alarms: [
          alarm(AT_9_30_DAYS_BEFORE, `Contract ends in 30 days · ${p.name}`),
          alarm(AT_9_7_DAYS_BEFORE, `Contract ends in 7 days · ${p.name}`),
          alarm(AT_9_ON_DAY, `Contract ends today · ${p.name}`),
        ],
        stamp,
      }));
      count += 1;
    }
  }
  const members = (settings.members || []).filter((m) => !m.isMe);
  if (include.transfers && members.length) {
    const day = Math.min(28, Math.max(1, Number(r.settleDay) || 10));
    let d = dueDateFor(monthOf(today), day);
    if (d < today) d = dueDateFor(addMonths(monthOf(today), 1), day);
    lines.push(...event({
      uid: 'transfers@batal-properties',
      date: d,
      summary: 'Transfer family rent shares',
      description: `Review pending shares for ${members.map(memberLabel).join(', ')} in Batal Properties and record each transfer.`,
      rrule: monthlyRule(day),
      alarms: [alarm(AT_9_ON_DAY, 'Transfer family rent shares')],
      stamp,
    }));
    count += 1;
  }
  if (include.backup) {
    const interval = Number(r.backupIntervalDays) || 7;
    const rule = interval >= 28 ? 'RRULE:FREQ=MONTHLY' : `RRULE:FREQ=WEEKLY;INTERVAL=${Math.max(1, Math.round(interval / 7))}`;
    lines.push(...event({
      uid: 'backup@batal-properties',
      date: addDays(today, 1),
      summary: 'Back up Batal Properties',
      description: 'Open Batal Properties → More → Backup and tap “Save Backup to Files”.',
      rrule: rule,
      alarms: [alarm('PT20H', 'Time to back up Batal Properties')],
      stamp,
    }));
    count += 1;
  }
  lines.push('END:VCALENDAR');
  return { text: lines.map(foldLine).join('\r\n') + '\r\n', count };
}
