// In-app reminders computed from the data each time the app opens (no fake notifications).
import { formatMoney } from './money.js';
import {
  diffDays, formatDate, formatMonth, formatMonthSpan, relativeDays, addDays, monthOf,
} from './dates.js';
import { propertyLedger, OPENING } from './ledger.js';
import { upcomingIncrease } from './rent.js';
import { memberBalances, memberLabel } from './shares.js';

const SEVERITY_ORDER = { danger: 0, warn: 1, info: 2 };

export const DEFAULT_REMINDER_SETTINGS = {
  dueSoonDays: 3,
  graceDays: 0,
  contractWarnDays: 60,
  backupIntervalDays: 7,
  settleDay: 10,
};

function chargeLabel(c) {
  return c.key === OPENING ? 'Previous balance' : formatMonth(c.month);
}

export function computeReminders(state, today, settings) {
  const r = { ...DEFAULT_REMINDER_SETTINGS, ...(settings.reminders || {}) };
  const members = settings.members || [];
  const out = [];
  for (const property of state.properties) {
    if (property.archived) continue;
    const ledger = propertyLedger(property, state.payments, today, { graceDays: r.graceDays, dueThrough: monthOf(addDays(today, r.dueSoonDays)) });
    const overdue = ledger.charges.filter((c) => c.overdue);
    if (overdue.length) {
      const total = overdue.reduce((s, c) => s + c.outstanding, 0);
      const oldest = overdue[0];
      out.push({
        id: `overdue-${property.id}`,
        type: 'overdue',
        severity: 'danger',
        title: `Overdue rent · ${property.name}`,
        detail: `${formatMoney(total)} unpaid · ${overdue.length === 1 ? chargeLabel(oldest) : `${overdue.length} months since ${chargeLabel(oldest)}`} · ${oldest.daysOverdue} days late`,
        date: oldest.due,
        propertyId: property.id,
        amount: total,
        action: { kind: 'receive', id: property.id },
      });
    }
    // One reminder per due date (a quarterly payment covers several months).
    const byDue = new Map();
    for (const c of ledger.charges) {
      if (c.overdue || c.outstanding <= 0) continue;
      const days = diffDays(today, c.due);
      if (days < 0 || days > r.dueSoonDays) continue;
      if (!byDue.has(c.due)) byDue.set(c.due, []);
      byDue.get(c.due).push(c);
    }
    for (const [due, list] of byDue) {
      const days = diffDays(today, due);
      const amount = list.reduce((s, c) => s + c.outstanding, 0);
      const partly = list.some((c) => c.paid > 0);
      const label = list.length === 1 ? chargeLabel(list[0]) : formatMonthSpan(list.filter((c) => c.month).map((c) => c.month));
      out.push({
        id: `due-${property.id}-${list[0].key}`,
        type: 'due',
        severity: days === 0 ? 'warn' : 'info',
        title: `Rent due ${relativeDays(today, due)} · ${property.name}`,
        detail: `${label} · ${formatMoney(amount)}${partly ? ' remaining' : ''}`,
        date: due,
        propertyId: property.id,
        amount,
        action: { kind: 'receive', id: property.id },
      });
    }
    const inc = upcomingIncrease(property, today);
    if (inc) {
      const base = {
        propertyId: property.id,
        date: inc.date,
        detail: `${formatMoney(inc.fromAmount)} → ${formatMoney(inc.toAmount)} (+${formatMoney(inc.delta)}) · effective ${formatDate(inc.date)}`,
        action: { kind: 'increase', id: property.id },
      };
      if (inc.pending) {
        out.push({
          ...base,
          id: `increase-pending-${property.id}`,
          type: 'increase',
          severity: 'warn',
          title: `Confirm rent increase · ${property.name}`,
        });
      } else if (inc.daysUntil === 0) {
        out.push({ ...base, id: `increase-today-${property.id}`, type: 'increase', severity: 'warn', title: `Rent increase today · ${property.name}` });
      } else if (inc.daysUntil <= 7) {
        out.push({ ...base, id: `increase-7-${property.id}`, type: 'increase', severity: 'info', title: `Rent increase in ${inc.daysUntil} days · ${property.name}` });
      } else if (inc.daysUntil <= 30) {
        out.push({ ...base, id: `increase-30-${property.id}`, type: 'increase', severity: 'info', title: `Rent increase in ${inc.daysUntil} days · ${property.name}` });
      }
    }
    if (property.contractEnd) {
      const days = diffDays(today, property.contractEnd);
      if (days < 0) {
        out.push({
          id: `contract-expired-${property.id}`,
          type: 'contract',
          severity: 'warn',
          title: `Contract ended · ${property.name}`,
          detail: `Ended ${formatDate(property.contractEnd)}. Renew the contract or archive the property.`,
          date: property.contractEnd,
          propertyId: property.id,
          action: { kind: 'property', id: property.id },
        });
      } else if (days <= r.contractWarnDays) {
        out.push({
          id: `contract-${property.id}`,
          type: 'contract',
          severity: days <= 7 ? 'warn' : 'info',
          title: `Contract ends ${relativeDays(today, property.contractEnd)} · ${property.name}`,
          detail: `End date ${formatDate(property.contractEnd)}`,
          date: property.contractEnd,
          propertyId: property.id,
          action: { kind: 'property', id: property.id },
        });
      }
    }
  }
  if (members.length) {
    const bal = memberBalances(state.payments, state.transfers, members);
    for (const m of members) {
      if (m.isMe) continue;
      const b = bal.byMember[m.id];
      if (b && b.remaining > 0) {
        out.push({
          id: `payable-${m.id}`,
          type: 'payable',
          severity: 'info',
          title: `Transfer pending · ${memberLabel(m)}`,
          detail: `${formatMoney(b.remaining)} of collected rent is still payable`,
          date: today,
          memberId: m.id,
          amount: b.remaining,
          action: { kind: 'member', id: m.id },
        });
      }
    }
    const others = bal.byMember.others;
    if (others && others.remaining > 0) {
      out.push({
        id: 'payable-others',
        type: 'payable',
        severity: 'info',
        title: 'Transfer pending · Other co-owners',
        detail: `${formatMoney(others.remaining)} belongs to co-owners outside the family`,
        date: today,
        memberId: 'others',
        amount: others.remaining,
        action: { kind: 'member', id: 'others' },
      });
    }
  }
  const backup = settings.backup || {};
  const hasData = state.properties.length > 0 || state.payments.length > 0;
  if (hasData) {
    if (!backup.lastConfirmedAt) {
      out.push({
        id: 'backup-none',
        type: 'backup',
        severity: 'warn',
        title: 'No backup saved yet',
        detail: 'Save a backup to the Files app so your records can be restored if needed.',
        date: today,
        action: { kind: 'backup' },
      });
    } else {
      const days = diffDays(backup.lastConfirmedAt.slice(0, 10), today);
      const changes = backup.paymentsSinceBackup || 0;
      if (days >= r.backupIntervalDays) {
        out.push({
          id: 'backup-old',
          type: 'backup',
          severity: 'warn',
          title: `Last backup ${days} days ago`,
          detail: changes ? `${changes} payment${changes === 1 ? '' : 's'} recorded since then.` : 'Save a fresh backup to the Files app.',
          date: today,
          action: { kind: 'backup' },
        });
      } else if (changes > 0) {
        out.push({
          id: 'backup-changes',
          type: 'backup',
          severity: 'info',
          title: `${changes} new payment${changes === 1 ? '' : 's'} not backed up`,
          detail: `Last backup ${formatDate(backup.lastConfirmedAt.slice(0, 10))}.`,
          date: today,
          action: { kind: 'backup' },
        });
      }
    }
  }
  out.sort((a, b) => (SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]) || String(a.date).localeCompare(String(b.date)));
  return out;
}

export function attentionCount(reminders) {
  return reminders.filter((x) => x.severity !== 'info' || x.type === 'due').length;
}

