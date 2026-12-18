// Queued tasks: the rules behind the Queued page, with no browser dependencies (tested in Node).
// A task has an optional cycle in days:
//   repeat  due `days` after the cycle start; doing it starts the next cycle from that day.
//   once    due `days` after countFrom; done once (on or after countFrom), it is complete.
//   none    no due date; the page only shows when it was last done.
// countFrom is the day the current cycle counts from (set when the cycle is set or changed).
// done[] holds ISO timestamps; days are compared as local calendar days.
import { today, addDays, daysBetween, formatDate, DATE_RE } from './schema.js';

export const CYCLES = [
  { id: 'repeat', label: 'Repeat', hint: 'Due every N days. Marking it done starts the next cycle.' },
  { id: 'once', label: 'Once', hint: 'Due once, N days from the start. Done is done.' },
  { id: 'none', label: 'No cycle', hint: 'No due date. Shows when you last did it.' },
];
export const DEFAULT_SECTION = { id: '', name: 'Default' };
export const SOON_DAYS = 2;

/** Local calendar day ("YYYY-MM-DD") of an ISO timestamp, or '' when it isn't one. */
export function localDay(iso) {
  if (typeof iso !== 'string' || !iso) return '';
  if (DATE_RE.test(iso)) return iso;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : today(d);
}
export const doneList = item => (Array.isArray(item?.done) ? item.done : []).filter(x => localDay(x)).sort((a, b) => new Date(a) - new Date(b));
export function lastDone(item) { const l = doneList(item); return l.length ? l[l.length - 1] : null; }

/** The day the current cycle counts from. */
export function countFrom(item) {
  return DATE_RE.test(item?.countFrom || '') ? item.countFrom : (localDay(item?.createdAt) || today());
}
export function cycleStart(item) {
  const from = countFrom(item);
  if (item?.cycle !== 'repeat') return from;
  const last = localDay(lastDone(item));
  return last > from ? last : from;
}
/** A one-time task is complete once it was done on or after the day its cycle counts from. */
export function isComplete(item) {
  if (item?.cycle !== 'once') return false;
  const from = countFrom(item);
  return doneList(item).some(d => localDay(d) >= from);
}
const validDays = item => Number.isInteger(item?.days) && item.days >= 1;
export function dueDate(item) {
  if (!item || (item.cycle !== 'repeat' && item.cycle !== 'once') || !validDays(item) || isComplete(item)) return '';
  return addDays(cycleStart(item), item.days);
}

/**
 * Where a task stands today: {kind, due, days}.
 * kind: 'late' (days = how many days late), 'today', 'soon' (due within SOON_DAYS), 'later',
 * 'complete' (a one-time task that was done), 'none' (no cycle), or 'archived'.
 */
export function status(item, on = today()) {
  if (item?.archived) return { kind: 'archived', due: dueDate(item), days: 0 };
  if (isComplete(item)) return { kind: 'complete', due: '', days: 0 };
  const due = dueDate(item);
  if (!due) return { kind: 'none', due: '', days: 0 };
  const left = daysBetween(on, due);
  if (left < 0) return { kind: 'late', due, days: -left };
  if (left === 0) return { kind: 'today', due, days: 0 };
  return { kind: left <= SOON_DAYS ? 'soon' : 'later', due, days: left };
}
export const isLate = (item, on = today()) => status(item, on).kind === 'late';

/** Late first (most late first), due today, then soonest due, then no cycle (longest since done
 *  first), then completed one-time tasks. Ties keep sortOrder, then title. */
export function sortQueue(items, on = today()) {
  const rank = { late: 0, today: 1, soon: 2, later: 2, none: 3, complete: 4, archived: 5 };
  const key = it => {
    const s = status(it, on);
    if (s.kind === 'late') return [rank.late, -s.days];
    if (s.kind === 'today' || s.kind === 'soon' || s.kind === 'later') return [rank[s.kind], s.days];
    const last = lastDone(it);
    return [rank[s.kind], last ? new Date(last).getTime() : -Infinity];
  };
  return [...items].sort((a, b) => {
    const ka = key(a), kb = key(b);
    return ka[0] - kb[0] || ka[1] - kb[1] || (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || String(a.title).localeCompare(String(b.title));
  });
}

export const sectionsOf = doc => [...(doc?.queueSections || [])].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || String(a.name).localeCompare(String(b.name)));
/** Active tasks grouped by section: Default first, then sections in their order. Unknown section ids fall back to Default. */
export function grouped(doc, on = today()) {
  const sections = sectionsOf(doc), ids = new Set(sections.map(s => s.id));
  const live = (doc?.queued || []).filter(q => !q.archived);
  const inSection = id => sortQueue(live.filter(q => (ids.has(q.sectionId) ? q.sectionId : '') === id), on);
  return [{ section: DEFAULT_SECTION, items: inSection('') }, ...sections.map(s => ({ section: s, items: inSection(s.id) }))];
}
export const archived = doc => [...(doc?.queued || [])].filter(q => q.archived).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
export const lateTasks = (doc, on = today()) => sortQueue((doc?.queued || []).filter(q => !q.archived && isLate(q, on)), on);

// ---- labels ------------------------------------------------------------------------------
const days = n => `${n} day${n === 1 ? '' : 's'}`;
export function cycleLabel(item) {
  if (item?.cycle === 'repeat' && validDays(item)) return item.days === 1 ? 'Every day' : `Every ${days(item.days)}`;
  if (item?.cycle === 'once' && validDays(item)) return `Once, in ${days(item.days)}`;
  return 'No cycle';
}
export function nextLabel(s) {
  switch (s.kind) {
    case 'late': return `${days(s.days)} late`;
    case 'today': return 'Due today';
    case 'soon': case 'later': return s.days === 1 ? 'Due tomorrow' : `In ${days(s.days)}`;
    case 'complete': return 'Done';
    default: return '—';
  }
}
export function lastLabel(item, on = today()) {
  const last = localDay(lastDone(item));
  if (!last) return 'Never';
  const n = daysBetween(last, on);
  return n <= 0 ? 'Today' : n === 1 ? 'Yesterday' : `${days(n)} ago`;
}
export const dueText = s => s.due ? `Due ${formatDate(s.due)}` : '';
/** One-line answer after "Done": what happens next. */
export function afterDoneMessage(item, on = today()) {
  if (item.cycle === 'once') return `Done: ${item.title}. That was its one cycle.`;
  const s = status(item, on);
  return s.due ? `Done: ${item.title}. Next due ${formatDate(s.due)}.` : `Done: ${item.title}.`;
}
