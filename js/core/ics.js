// Calendar file (.ics) with a property's contract end and next rent increase,
// so the iPhone Calendar can remind you even when the app is closed.
import { isISODate, addDays } from './dates.js';
import { hasIncrease } from './calc.js';

const esc = (t) => String(t).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
const ymd = (iso) => iso.replace(/-/g, '');

function stamp(now) {
  return now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

export function propertyCalendar(property, now = new Date()) {
  const events = [];
  if (isISODate(property.contractEnd)) {
    events.push({ id: 'contract-end', date: property.contractEnd, title: `${property.name}: contract ends`, note: 'Renew the contract or update its end date in Batal Properties.' });
  }
  if (hasIncrease(property)) {
    events.push({
      id: 'rent-increase',
      date: property.increase.nextDate,
      title: `${property.name}: rent increase due`,
      note: 'Open Batal Properties to confirm the new rent.',
      yearlyUntil: isISODate(property.contractEnd) ? property.contractEnd : null,
      yearly: true,
    });
  }
  if (!events.length) return null;
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Batal Properties//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const e of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${property.id}-${e.id}@batal-properties`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART;VALUE=DATE:${ymd(e.date)}`,
      `DTEND;VALUE=DATE:${ymd(addDays(e.date, 1))}`,
      `SUMMARY:${esc(e.title)}`,
      `DESCRIPTION:${esc(e.note)}`,
    );
    if (e.yearly) lines.push(`RRULE:FREQ=YEARLY${e.yearlyUntil ? `;UNTIL=${ymd(e.yearlyUntil)}` : ''}`);
    for (const before of ['P30D', 'P7D']) {
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(e.title)}`, `TRIGGER:-${before}`, 'END:VALARM');
    }
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
