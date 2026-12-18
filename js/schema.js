// Pure domain helpers (no DOM). Forms, timeline, filters, and search all read entry-type
// definitions from the account document, so custom types work everywhere built-ins do.

export const FIELD_KINDS = [
  { kind: 'text', label: 'Text' },
  { kind: 'longtext', label: 'Long text' },
  { kind: 'date', label: 'Date' },
  { kind: 'number', label: 'Number' },
  { kind: 'select', label: 'Select' },
  { kind: 'checkbox', label: 'Checkbox' },
  { kind: 'link', label: 'Link to entry' },
];
export const KIND_LABEL = Object.fromEntries(FIELD_KINDS.map(k => [k.kind, k.label]));
export const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const TYPE_COLORS = ['#2f5d8a', '#a4541c', '#5b4a99', '#8f2f45', '#3f6b3a', '#9a6a00', '#245e6b', '#b42318', '#7a2e8a', '#6b5b2a', '#172943', '#c2410c', '#0f766e', '#be185d', '#4d7c0f', '#64748b'];

export function newId(prefix = 'id') {
  const rand = globalThis.crypto?.randomUUID ? crypto.randomUUID().replace(/-/g, '').slice(0, 16) : Math.random().toString(16).slice(2, 18);
  return `${prefix}-${rand}`;
}
export function today(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
export function addDays(date, days) {
  const d = new Date(`${date}T12:00:00`); d.setDate(d.getDate() + days); return today(d);
}
export function daysBetween(from, to) {
  return Math.round((new Date(`${to}T12:00:00`) - new Date(`${from}T12:00:00`)) / 86400000);
}
export function relativeDay(date, from = today()) {
  const n = daysBetween(from, date);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  return n > 0 ? `In ${n} days` : `${-n} days ago`;
}

// ---- types ---------------------------------------------------------------
export const sortTypes = types => [...types].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name));
export const typeById = (doc, id) => doc.types.find(t => t.id === id);
export const activeTypes = doc => sortTypes(doc.types.filter(t => !t.archived));
export function allFields(type) { return [...(type.fields || []), ...(type.retiredFields || [])]; }

export function addField(type, field) {
  const clean = { id: field.id || newId('f'), label: String(field.label || '').trim(), kind: field.kind, options: field.kind === 'select' ? [...new Set((field.options || []).map(o => String(o).trim()).filter(Boolean))] : [], required: !!field.required, target: field.kind === 'link' ? (field.target || 'doctor') : '' };
  if (clean.kind === 'select') clean.allowCustom = !!field.allowCustom;
  if (!clean.label) throw Error('Give the field a label.');
  if (!KIND_LABEL[clean.kind]) throw Error('Choose a field kind.');
  if (clean.kind === 'select' && !clean.options.length) throw Error('Add at least one option for a select field.');
  if (allFields(type).some(f => f.label.toLowerCase() === clean.label.toLowerCase() && !type.retiredFields?.some(r => r.id === f.id))) throw Error(`This type already has a “${clean.label}” field.`);
  return { ...type, fields: [...type.fields, clean] };
}
/** Removing a field only retires its definition; entry values are untouched. */
export function removeField(type, fieldId) {
  const field = type.fields.find(f => f.id === fieldId);
  if (!field) return type;
  const fields = type.fields.filter(f => f.id !== fieldId);
  const primaryDateField = type.primaryDateField === fieldId ? (fields.find(f => f.kind === 'date')?.id || '') : type.primaryDateField;
  return { ...type, fields, primaryDateField, retiredFields: [...(type.retiredFields || []).filter(f => f.id !== fieldId), field] };
}
export function restoreField(type, fieldId) {
  const field = (type.retiredFields || []).find(f => f.id === fieldId);
  if (!field) return type;
  return { ...type, fields: [...type.fields, field], retiredFields: type.retiredFields.filter(f => f.id !== fieldId) };
}
export function moveField(type, fieldId, delta) {
  const fields = [...type.fields], i = fields.findIndex(f => f.id === fieldId), j = i + delta;
  if (i < 0 || j < 0 || j >= fields.length) return type;
  [fields[i], fields[j]] = [fields[j], fields[i]];
  return { ...type, fields };
}
export function updateField(type, fieldId, changes) {
  return { ...type, fields: type.fields.map(f => f.id === fieldId ? { ...f, ...changes, id: f.id, kind: f.kind } : f) };
}
export const archiveType = (type, archived = true) => ({ ...type, archived });
export function newType(doc, name = 'New type') {
  return { id: newId('type'), name, singular: name, icon: '', color: TYPE_COLORS[doc.types.length % TYPE_COLORS.length], titleLabel: 'Title', primaryDateField: '', timelineAdjust: false, timelineSpawn: false, problemResolve: false, fields: [], retiredFields: [], builtin: false, archived: false, sortOrder: Math.max(0, ...doc.types.map(t => t.sortOrder ?? 0)) + 1 };
}

// ---- entries -------------------------------------------------------------
const empty = v => v === undefined || v === null || v === '';
/** Sentinel option value for "Free text…" in a select that allows free text. */
export const FREE_TEXT = '__free_text__';
/**
 * Choices for a select field: its presets, plus (when the field allows free text) values typed
 * before for this type's field, newest first, so a custom status can be reused.
 */
export function selectChoices(doc, typeId, field, current = '') {
  const presets = [...(field.options || [])];
  if (!field.allowCustom) return { presets: current && !presets.includes(current) ? [...presets, current] : presets, used: [] };
  const seen = new Set(presets), used = [];
  const entries = doc.entries.filter(e => e.typeId === typeId).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  for (const v of [current, ...entries.map(e => e.values?.[field.id])]) {
    if (typeof v !== 'string' || !v.trim() || seen.has(v)) continue;
    seen.add(v); used.push(v);
  }
  return { presets, used };
}
export function validateEntry(doc, type, entry) {
  const errors = [];
  if (!String(entry.title || '').trim()) errors.push(`${type.titleLabel || 'Title'} is required.`);
  if (!doc.conditions.some(c => c.id === entry.conditionId)) errors.push('Choose a condition.');
  for (const f of type.fields) {
    const v = entry.values?.[f.id];
    if (f.required && (empty(v) || v === false)) { errors.push(`${f.label} is required.`); continue; }
    if (empty(v)) continue;
    if (f.kind === 'date' && !DATE_RE.test(v)) errors.push(`${f.label} must be a valid date.`);
    if (f.kind === 'number' && !Number.isFinite(Number(v))) errors.push(`${f.label} must be a number.`);
    if (f.kind === 'link' && !doc.entries.some(e => e.id === v)) errors.push(`${f.label} points at an entry that no longer exists.`);
  }
  return errors;
}
export const entryById = (doc, id) => doc.entries.find(e => e.id === id);
export function primaryDate(type, entry) { return type?.primaryDateField ? entry.values?.[type.primaryDateField] || '' : ''; }

export function displayValue(doc, field, value) {
  if (empty(value)) return '';
  if (field.kind === 'checkbox') return value ? 'Yes' : 'No';
  if (field.kind === 'link') return entryById(doc, value)?.title || '(removed entry)';
  if (field.kind === 'date') return formatDate(value);
  if (field.kind === 'number') return Number(value).toLocaleString();
  return String(value);
}
export function formatDate(date, opts = { month: 'short', day: 'numeric', year: 'numeric' }) {
  if (!DATE_RE.test(date || '')) return date || '';
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, opts);
}
/** Values that belong to retired (or unknown) fields; still shown so nothing is lost. */
export function retiredValues(type, entry) {
  const live = new Set(type.fields.map(f => f.id));
  const known = Object.fromEntries((type.retiredFields || []).map(f => [f.id, f]));
  return Object.entries(entry.values || {}).filter(([k, v]) => !live.has(k) && !empty(v)).map(([k, v]) => ({ field: known[k] || { id: k, label: k, kind: 'text' }, value: v }));
}
export function linkTargets(doc, field, conditionId) {
  const list = doc.entries.filter(e => field.target === 'any' || e.typeId === field.target);
  return list.sort((a, b) => (b.conditionId === conditionId) - (a.conditionId === conditionId) || a.title.localeCompare(b.title));
}
export function backlinks(doc, entryId) {
  const out = [];
  for (const e of doc.entries) {
    const type = typeById(doc, e.typeId); if (!type) continue;
    for (const f of allFields(type)) if (f.kind === 'link' && e.values?.[f.id] === entryId) out.push({ entry: e, field: f, type });
  }
  return out;
}

// ---- timeline, upcoming ----------------------------------------------------
/** Every filled date field of an entry is an event; the type's primary date field is marked. */
/**
 * Authorization periods (t76u). A letter with "Valid until" is a span from "Valid from" (or, when that
 * is blank, from its "Issued" date, which the record does have); a home health authorization is the
 * span start..end. Nothing is guessed: with no start date at all there is no span.
 */
// Deadline-bearing entries (t81u): any type with a "Valid until", "Respond by", or "Deadline" date is a
// span from its own start date (Valid from, else the type's main date such as Opened or the notice Date).
const END_IDS = ['valid_until', 'respond_by', 'deadline'];
export function spanFields(type) {
  if (!type) return null;
  if (type.id === 'hh_auth') return { start: 'start', end: 'end' };
  const ids = new Set((type.fields || []).filter(f => f.kind === 'date').map(f => f.id));
  const end = END_IDS.find(id => ids.has(id)); if (!end) return null;
  if (ids.has('valid_from')) return { start: 'valid_from', end, fallback: ids.has('issued') ? 'issued' : '' };
  const start = type.primaryDateField && type.primaryDateField !== end && ids.has(type.primaryDateField) ? type.primaryDateField : '';
  return start ? { start, end } : null;
}
export function spanFor(type, entry) {
  if (!type || !entry) return null;
  const v = entry.values || {}, ok = d => DATE_RE.test(d || ''), f = spanFields(type);
  if (!f) return null;
  if (type.id === 'hh_auth') return ok(v.start) ? { start: v.start, startField: 'start', end: ok(v.end) ? v.end : '', endField: 'end' } : null;
  if (!ok(v[f.end])) return null;
  let span = null;
  if (ok(v[f.start])) span = { start: v[f.start], startField: f.start, end: v[f.end], endField: f.end };
  else if (f.fallback && ok(v[f.fallback])) span = { start: v[f.fallback], startField: f.fallback, end: v[f.end], endField: f.end, fromIssued: true };
  return span && span.start <= span.end ? span : null;
}
/** Points a period can place on the timeline. Percentages run from the start toward the last date. */
export const SPAN_MARKS = [
  { id: 'end', label: 'Last date' },
  { id: 'start', label: 'Start date' },
  { id: '25', label: '25% before end date' },
  { id: '33', label: '33% before end date' },
  { id: '50', label: '50% before end date' },
  { id: '66', label: '66% before end date' },
  { id: '75', label: '75% before end date' },
];
export const spanMarkLabel = id => SPAN_MARKS.find(m => m.id === id)?.label || '';
export function normalizeSpanMarks(ids) {
  const set = new Set(Array.isArray(ids) ? ids : []);
  return SPAN_MARKS.map(m => m.id).filter(id => set.has(id));
}
/**
 * Chosen timeline points for "show timeline adjustment".
 * The type has to turn that on; otherwise the period stays at its start even if points were saved.
 * An entry that has never chosen keeps the start date. An empty list hides the period.
 */
export function spanMarksOf(entry, type) {
  if (type && !type.timelineAdjust) return ['start'];
  if (!entry || !Array.isArray(entry.spanMarks)) return ['start'];
  return normalizeSpanMarks(entry.spanMarks);
}
/** Reminder events for "spawn timeline". Same points, and the same point can be used more than once. */
export function normalizeSpawns(list) {
  if (!Array.isArray(list)) return [];
  const out = [], seen = new Set();
  for (const item of list) {
    const id = String(item?.id || ''), point = String(item?.point || '');
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || seen.has(id) || !spanMarkLabel(point)) continue;
    seen.add(id);
    out.push({ id, point, note: String(item?.note || '').replace(/[\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, 200) });
    if (out.length >= 40) break;
  }
  return out;
}
/** Built-in authorization types start with Problem / Resolved on. A saved true or false wins. */
const PROBLEM_DEFAULT = new Set(['letter', 'appeal', 'insurance_event', 'hh_auth']);
export function typeHasProblem(type) {
  if (!type) return false;
  if (typeof type.problemResolve === 'boolean') return type.problemResolve;
  return type.builtin !== false && PROBLEM_DEFAULT.has(type.id);
}
/** Notes, links, and files kept with a Problem / Resolved flag. A resolved date is what turns Problem into Resolved. */
export function resolutionOf(entry) {
  const r = entry?.resolution;
  const urls = Array.isArray(r?.urls) ? [...new Set(r.urls.map(u => String(u || '').trim()).filter(u => /^https?:\/\/\S+$/i.test(u)))] : [];
  return {
    resolvedOn: DATE_RE.test(r?.resolvedOn || '') ? r.resolvedOn : '',
    note: String(r?.note || '').replace(/[\u0000-\u0009\u000B-\u001F\u007F]+/g, ' ').trim(),
    urls,
    attachments: Array.isArray(r?.attachments) ? r.attachments : [],
  };
}
export const problemResolved = entry => !!resolutionOf(entry).resolvedOn;
/** Stored reminders. Without "spawn timeline" on the type they stay on the entry and do not show. */
export function spawnsOf(entry, type) {
  if (type && !type.timelineSpawn) return [];
  return normalizeSpawns(entry?.spawns);
}
/** A follow-up point (not the plain start) or a spawned reminder. */
export function eventNeedsAttention(doc, ev) {
  if (!ev) return false;
  if (ev.spawn) return true;
  if (ev.spanMark) return ev.spanMark !== 'start';
  const entry = entryById(doc, ev.entryId), type = typeById(doc, entry?.typeId), span = spanFor(type, entry);
  return !!(type?.timelineAdjust && span && ev.fieldId === span.endField && spanMarksOf(entry, type).includes('end'));
}
/** The calendar date for one point. 75% is three quarters of the way from the start to the last date. */
export function spanMarkDate(span, id) {
  if (!span || !DATE_RE.test(span.start || '')) return '';
  if (id === 'start') return span.start;
  if (!DATE_RE.test(span.end || '')) return '';
  if (id === 'end') return span.end;
  const pct = Number(id);
  if (!pct) return '';
  return addDays(span.start, Math.round(daysBetween(span.start, span.end) * pct / 100));
}
/** The date an entry sits at in lists: the start of its authorization period, else its main date. */
export function displayDate(type, entry) { return spanFor(type, entry)?.start || primaryDate(type, entry); }
/** Related dates inside a span: the entry's other dates and entries that link to it (e.g. visits using it). */
export function spanRelated(doc, entry) {
  const type = typeById(doc, entry.typeId), span = spanFor(type, entry); if (!span) return [];
  const out = [];
  for (const f of type.fields) if (f.kind === 'date' && f.id !== span.startField && f.id !== span.endField && DATE_RE.test(entry.values?.[f.id] || '')) out.push({ date: entry.values[f.id], label: f.label, entryId: entry.id });
  // Entries it links to (a letter's visit) and entries that link to it (home health visits using it).
  const out_ = new Set(type.fields.filter(f => f.kind === 'link').map(f => entry.values?.[f.id]).filter(Boolean));
  for (const e of doc.entries) {
    if (e.id === entry.id) continue;
    const t = typeById(doc, e.typeId); if (!t) continue;
    if (!out_.has(e.id) && !t.fields.some(f => f.kind === 'link' && e.values?.[f.id] === entry.id)) continue;
    const d = displayDate(t, e); if (DATE_RE.test(d || '')) out.push({ date: d, label: `${t.singular}: ${e.title}`, entryId: e.id });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
function spanMarkEvent(entry, type, span, id, key) {
  const date = spanMarkDate(span, id);
  if (!DATE_RE.test(date || '')) return null;
  return {
    key, entryId: entry.id, typeId: type.id, conditionId: entry.conditionId, date, end: span.end,
    fieldId: id === 'end' ? span.endField : span.startField, label: spanMarkLabel(id), primary: id === 'start', span: true, spanMark: id,
    title: entry.title, tagIds: entry.tagIds || [],
  };
}
function spawnEvent(entry, type, span, spawn) {
  const date = spanMarkDate(span, spawn.point);
  if (!DATE_RE.test(date || '')) return null;
  return {
    key: `${entry.id}:spawn:${spawn.id}`, entryId: entry.id, typeId: type.id, conditionId: entry.conditionId, date, end: span.end || '',
    fieldId: spawn.point === 'end' ? span.endField : span.startField, label: spanMarkLabel(spawn.point), primary: false, span: false,
    spawn: true, spawnId: spawn.id, spawnNote: spawn.note || '', title: entry.title, tagIds: entry.tagIds || [],
  };
}
export function entryEvents(doc, entry, { spans = true } = {}) {
  const type = typeById(doc, entry.typeId); if (!type) return [];
  const span = spanFor(type, entry);
  const evs = type.fields.filter(f => f.kind === 'date' && DATE_RE.test(entry.values?.[f.id] || '')).map(f => ({
    key: `${entry.id}:${f.id}`, entryId: entry.id, typeId: type.id, conditionId: entry.conditionId, date: entry.values[f.id], fieldId: f.id,
    label: f.label, primary: f.id === type.primaryDateField, title: entry.title, tagIds: entry.tagIds || [],
  }));
  const spawnEvs = span ? spawnsOf(entry, type).map(s => spawnEvent(entry, type, span, s)).filter(Boolean) : [];
  if (!span) return evs;
  const marks = spanMarksOf(entry, type);
  const soloStart = marks.length === 1 && marks[0] === 'start';
  const markEvs = marks.map(id => spanMarkEvent(entry, type, span, id, soloStart ? `${entry.id}:span` : `${entry.id}:span:${id}`)).filter(Boolean);
  if (!spans) return [...evs, ...markEvs.filter(m => m.spanMark !== 'start' && m.spanMark !== 'end'), ...spawnEvs];
  // The period's own start and end fold into the points the person chose. Spawned reminders are extra events.
  return [...markEvs, ...spawnEvs, ...evs.filter(e => e.fieldId !== span.startField && e.fieldId !== span.endField)];
}
export function allEvents(doc, { conditionId = '', spans = true } = {}) {
  const live = new Set(doc.conditions.filter(c => c.status !== 'archived').map(c => c.id));
  return doc.entries.filter(e => conditionId ? e.conditionId === conditionId : live.has(e.conditionId)).flatMap(e => entryEvents(doc, e, { spans }))
    .sort((a, b) => a.date.localeCompare(b.date) || (b.primary - a.primary) || a.title.localeCompare(b.title));
}
export function upcoming(doc, { from = today(), conditionId = '', limit = Infinity, onePerEntry = false } = {}) {
  const seen = new Set();
  // Upcoming keeps each deadline as its own reminder (e.g. "Valid until"), so no spans here.
  return allEvents(doc, { conditionId, spans: false }).filter(e => e.date >= from)
    .filter(e => !onePerEntry || (!seen.has(e.entryId) && seen.add(e.entryId)))
    .slice(0, limit);
}
/** Sunday that starts the week holding this date. */
export function weekStart(date) {
  const d = new Date(`${date}T12:00:00`); d.setDate(d.getDate() - d.getDay()); return today(d);
}
export const AGENDA_BACK = [0, 2, 3];
export const AGENDA_AHEAD = [30, 60, 90, 'all'];
/**
 * The Conditions page's "This week" and "What's next" (replaces the old Upcoming page).
 * weeks: this calendar week (Sun–Sat), plus `back` earlier weeks, oldest first, past days included.
 * bands: after this week, in 30/60/90-day steps from today, then Later; `ahead` caps how far it reaches.
 * more: how many items sit past the cap, and how many the next step would add.
 */
export function agenda(doc, { from = today(), back = 0, ahead = 30, conditionId = '' } = {}) {
  const events = allEvents(doc, { conditionId, spans: false });
  const ws = weekStart(from), weekEnd = addDays(ws, 6);
  const weeks = [];
  for (let i = back; i >= 0; i--) {
    const start = addDays(ws, -7 * i), end = addDays(start, 6);
    weeks.push({ ago: i, start, end, events: events.filter(e => e.date >= start && e.date <= end) });
  }
  const future = events.filter(e => e.date > weekEnd);
  const cap = ahead === 'all' ? Infinity : Number(ahead) || 30;
  const edges = [30, 60, 90, Infinity];
  const bands = [];
  let lo = weekEnd;
  for (const days of edges) {
    const hi = days === Infinity ? '9999-12-31' : addDays(from, days);
    if (days <= cap) bands.push({ days, from: addDays(lo, 1), to: hi, events: future.filter(e => e.date > lo && e.date <= hi) });
    lo = hi;
  }
  const reach = cap === Infinity ? '9999-12-31' : addDays(from, cap);
  const hidden = future.filter(e => e.date > reach);
  const step = AGENDA_AHEAD[AGENDA_AHEAD.indexOf(cap === Infinity ? 'all' : cap) + 1];
  const stepReach = step === undefined ? reach : step === 'all' ? '9999-12-31' : addDays(from, step);
  return { weekStart: ws, weekEnd, weeks, bands, more: { count: hidden.length, step: step ?? null, stepCount: hidden.filter(e => e.date <= stepReach).length } };
}
/** Types that actually appear in these events, in definition order (archived included if present). */
export function timelineTypes(doc, events) {
  const present = new Set(events.map(e => e.typeId));
  return sortTypes(doc.types.filter(t => present.has(t.id))).map(t => ({ type: t, count: events.filter(e => e.typeId === t.id).length }));
}
export function timelineTags(doc, events) {
  const counts = new Map();
  for (const e of events) for (const id of new Set(e.tagIds)) counts.set(id, (counts.get(id) || 0) + 1);
  return doc.tags.filter(t => counts.has(t.id)).sort((a, b) => a.label.localeCompare(b.label)).map(tag => ({ tag, count: counts.get(tag.id) }));
}
/** Types: any of the selected (OR). Tags: all of the selected (AND). Query: every word must match. */
export function filterEvents(doc, events, { typeIds = [], tagIds = [], query = '', depIds = [], docIds = [] } = {}) {
  const types = new Set(typeIds), st = statusTest(depIds, docIds);
  return events.filter(ev => (!types.size || types.has(ev.typeId)) && tagIds.every(t => ev.tagIds.includes(t)) && (!st || st(entryById(doc, ev.entryId))) && (!query.trim() || matchesSearch(doc, entryById(doc, ev.entryId), query)));
}

// ---- search, filter --------------------------------------------------------
/** Status filters (t82u): any selected date status (OR) and any selected document state (OR); both sets AND. */
export function statusTest(depIds = [], docIds = []) {
  const dep = new Set(depIds), dd = new Set(docIds);
  if (!dep.size && !dd.size) return null;
  return e => !!e && (!dep.size || dep.has(e.dependency || '')) && (!dd.size || dd.has(e.docState || ''));
}
/** Counts per status for chips: every state except none, with how many entries have it (zero included, so each filter is always there). */
export function statusCounts(entries, key, states) {
  return states.filter(s => s.id).map(state => ({ state, count: entries.filter(e => (e?.[key] || '') === state.id).length }));
}
const fold = s => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function entryText(doc, entry) {
  const type = typeById(doc, entry.typeId);
  const parts = [entry.title, type?.name, type?.singular, doc.conditions.find(c => c.id === entry.conditionId)?.name, entry.notes?.text];
  for (const f of type ? allFields(type) : []) parts.push(displayValue(doc, f, entry.values?.[f.id]), entry.values?.[f.id]);
  for (const id of entry.tagIds || []) parts.push(doc.tags.find(t => t.id === id)?.label);
  for (const s of entry.spawns || []) parts.push(spanMarkLabel(s.point), s.note);
  const res = entry.resolution; if (res) parts.push(res.note, ...(res.urls || []));
  return fold(parts.filter(p => p !== undefined && p !== null && p !== '').join(' \u2022 '));
}
export function matchesSearch(doc, entry, query) {
  if (!entry) return false;
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = entryText(doc, entry);
  return words.every(w => text.includes(w));
}
export function filterEntries(doc, { conditionId = '', typeIds = [], tagIds = [], query = '', depIds = [], docIds = [] } = {}) {
  const types = new Set(typeIds), st = statusTest(depIds, docIds);
  return doc.entries.filter(e => (!conditionId || e.conditionId === conditionId) && (!types.size || types.has(e.typeId)) && tagIds.every(t => (e.tagIds || []).includes(t)) && (!st || st(e)) && matchesSearch(doc, e, query));
}
export function conditionStats(doc, conditionId) {
  const entries = doc.entries.filter(e => e.conditionId === conditionId);
  const counts = sortTypes(doc.types).map(t => ({ type: t, count: entries.filter(e => e.typeId === t.id).length })).filter(x => x.count);
  return { total: entries.length, counts, next: upcoming(doc, { conditionId, limit: 1 })[0] || null };
}

// ---- tags ------------------------------------------------------------------
export function findOrCreateTag(doc, label, pending = []) {
  const clean = String(label).trim().replace(/\s+/g, ' ').slice(0, 40);
  if (!clean) return null;
  const existing = [...doc.tags, ...pending].find(t => t.label.toLowerCase() === clean.toLowerCase());
  if (existing) return { tag: existing, created: false };
  return { tag: { id: newId('tag'), label: clean, color: TYPE_COLORS[(doc.tags.length + pending.length) % TYPE_COLORS.length] }, created: true };
}

// ---- color contrast ----------------------------------------------------------
function luminance(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
export function contrastRatio(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}
/** Ink for text or icons drawn on a type/tag color: whichever of black or white contrasts more. */
export function readableText(color) {
  const hex = /^#[0-9a-f]{6}$/i.test(color || '') ? color : '#5c6674';
  return contrastRatio(hex, '#ffffff') >= contrastRatio(hex, '#000000') ? '#ffffff' : '#000000';
}

// ---- home health countdown (t14u) ------------------------------------------------------------
// Only visits whose Outcome is exactly "Completed" (any case) use up an authorization. Missed,
// scheduled, rescheduled, or typed outcomes are listed but never counted.
export const HH = { auth: 'hh_auth', visit: 'hh_visit', event: 'hh_event', waiting: 'Waiting for further approval' };
const AWAITING = ['pending approval', 'waiting for further approval'];
const norm = v => String(v ?? '').trim().toLowerCase();
export const isCompletedVisit = v => norm(v.values?.outcome) === 'completed';

export function authUsage(doc, auth, from = today()) {
  const authorized = Math.max(0, Math.floor(Number(auth.values?.visits_authorized) || 0));
  const visits = doc.entries.filter(e => e.typeId === HH.visit && e.values?.authorization === auth.id);
  const used = visits.filter(isCompletedVisit).length;
  const notCounted = {};
  for (const v of visits) {
    const o = String(v.values?.outcome ?? '').trim();
    if (!o || isCompletedVisit(v) || ['scheduled', 'rescheduled'].includes(norm(o))) continue;
    notCounted[o] = (notCounted[o] || 0) + 1;
  }
  const next = doc.entries.find(e => e.typeId === HH.auth && e.values?.previous === auth.id) || null;
  const waitingEvent = doc.entries.some(e => e.typeId === HH.event && e.values?.authorization === auth.id && norm(e.values?.event_kind) === norm(HH.waiting));
  const left = Math.max(0, authorized - used), over = Math.max(0, used - authorized);
  const ended = !!auth.values?.end && auth.values.end < from;
  let state;
  if (next) state = 'superseded';
  else if (AWAITING.includes(norm(auth.values?.status)) || waitingEvent) state = 'awaiting';
  else if (authorized && left === 0) state = 'used-up';
  else if (ended) state = 'ended';
  else if (left <= 2) state = 'low';
  else state = 'ok';
  return { authorized, used, left, over, visits, notCounted, next, state, attention: ['awaiting', 'used-up', 'low'].includes(state) };
}

export function authCountdown(u) { return `${u.left} of ${u.authorized} authorized visit${u.authorized === 1 ? '' : 's'} left`; }

export function authMessage(u) {
  switch (u.state) {
    case 'low': return `Only ${u.left} visit${u.left === 1 ? '' : 's'} left. Ask the agency to request more before they run out.`;
    case 'used-up': return `All authorized visits are used${u.over ? ` (${u.over} over)` : ''}. Visits usually stop until insurance approves more.`;
    case 'awaiting': return u.left ? `Waiting for insurance to approve more visits. ${u.left} still usable.` : 'Waiting for insurance to approve more visits.';
    case 'ended': return 'This authorization has ended.';
    case 'superseded': return 'Continued by a newer authorization.';
    default: return '';
  }
}

/** Current (not superseded) home health authorizations, most urgent first. */
export function homeHealthAuths(doc, { conditionId = '', from = today(), includeEnded = false } = {}) {
  const rank = { 'used-up': 0, awaiting: 1, low: 2, ok: 3, ended: 4 };
  return doc.entries.filter(e => e.typeId === HH.auth && (!conditionId || e.conditionId === conditionId))
    .map(entry => ({ entry, usage: authUsage(doc, entry, from) }))
    .filter(a => a.usage.state !== 'superseded' && (includeEnded || a.usage.state !== 'ended'))
    .sort((a, b) => rank[a.usage.state] - rank[b.usage.state] || (b.entry.values?.start || '').localeCompare(a.entry.values?.start || ''));
}

// ---- Disruptions filter (t18u) ----------------------------------------------
/** Built-in rule: other care disruptions, appeals, and clinical events always count; so does any entry
 *  whose choice fields read like a denial, a cancelled, missed, or rescheduled visit, a delay, a hold,
 *  or a lapse. Case-insensitive and on the text, so free-text and custom values count too. */
export const DISRUPTION_TYPES = ['disruption', 'appeal', 'clinical_event'];
export const DISRUPTION_RE = /\b(denied|denial|rejected|cancel+ed|no-show|missed|reschedul\w*|delay\w*|backorder\w*|paused|waiting for further|pending|info requested|partially approved|expired|used up|lapsed)\b/i;
export function disruptionByRule(doc, entry) {
  if (DISRUPTION_TYPES.includes(entry.typeId)) return true;
  const type = typeById(doc, entry.typeId); if (!type) return false;
  return allFields(type).some(f => f.kind === 'select' && DISRUPTION_RE.test(String(entry.values?.[f.id] ?? '')));
}
export function disruptionFilter(doc) {
  const f = (doc.filters || []).find(x => x.id === 'disruptions');
  return { id: 'disruptions', include: [...(f?.include || [])], exclude: [...(f?.exclude || [])] };
}
/** In the filter: by the rule unless removed, or added by hand in Edit Disruption mode. */
export function isDisruption(doc, entry, filter = disruptionFilter(doc)) {
  if (filter.include.includes(entry.id)) return true;
  if (filter.exclude.includes(entry.id)) return false;
  return disruptionByRule(doc, entry);
}
/** The filter record after clicking an entry in Edit Disruption mode (gray ↔ in). */
export function toggleDisruption(doc, entryId) {
  const f = disruptionFilter(doc), entry = entryById(doc, entryId); if (!entry) return f;
  const inNow = isDisruption(doc, entry, f), rule = disruptionByRule(doc, entry);
  f.include = f.include.filter(id => id !== entryId); f.exclude = f.exclude.filter(id => id !== entryId);
  if (inNow && rule) f.exclude.push(entryId);
  if (!inNow && !rule) f.include.push(entryId);
  return f;
}

// ---- Saved views (t27u) ----------------------------------------------------------------
/** Named Timeline filter sets, stored as filter records with ids "view-…" (offline-sync safe:
 *  they ride the same put/delete ops and three-way merge as every other record). */
export const isViewId = id => /^view-[A-Za-z0-9_-]{1,59}$/.test(String(id || ''));
export function savedViews(doc) {
  return (doc.filters || []).filter(f => isViewId(f.id)).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || String(a.name).localeCompare(String(b.name)));
}
/** A view record from the Timeline's current filter state. */
export function viewFromState(doc, name, state, id) {
  const slug = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'view';
  return {
    id: id || `view-${slug}-${Math.random().toString(36).slice(2, 8)}`, kind: 'view', name: String(name).trim().slice(0, 60),
    typeIds: [...state.typeIds], tagIds: [...state.tagIds], depIds: [...(state.depIds || [])], docIds: [...(state.docIds || [])], disruptions: !!state.disruptions,
    conditionId: state.conditionId || '', range: state.range || 'all', sortOrder: savedViews(doc).length,
  };
}
/** The Timeline state a view restores. Ids that no longer exist are dropped. */
export function stateFromView(doc, view) {
  const typeOk = new Set((doc.types || []).map(t => t.id)), tagOk = new Set((doc.tags || []).map(t => t.id));
  const condOk = (doc.conditions || []).some(c => c.id === view.conditionId);
  return {
    typeIds: new Set((view.typeIds || []).filter(id => typeOk.has(id))), tagIds: new Set((view.tagIds || []).filter(id => tagOk.has(id))),
    depIds: new Set((view.depIds || []).filter(id => DEPENDENCY.some(d => d.id && d.id === id))), docIds: new Set((view.docIds || []).filter(id => DOC_STATES.some(d => d.id && d.id === id))),
    disruptions: !!view.disruptions, conditionId: condOk ? view.conditionId : '', range: ['all', 'upcoming', 'past'].includes(view.range) ? view.range : 'all',
  };
}
/** True when the Timeline currently shows exactly this view. */
export function viewIsActive(doc, view, state) {
  const v = stateFromView(doc, view), eq = (a, b) => a.size === b.size && [...a].every(x => b.has(x));
  return eq(v.typeIds, state.typeIds) && eq(v.tagIds, state.tagIds) && eq(v.depIds, state.depIds || new Set()) && eq(v.docIds, state.docIds || new Set()) && v.disruptions === !!state.disruptions && v.conditionId === (state.conditionId || '') && v.range === (state.range || 'all');
}

/** No saved view, preset, or filter on the Timeline (t45u): what the "All entries" chip restores. */
export const defaultTimelineState = () => ({ conditionId: '', range: 'all', typeIds: new Set(), tagIds: new Set(), depIds: new Set(), docIds: new Set(), query: '', disruptions: false, disEdit: false });
export const timelineIsDefault = t => !t.typeIds.size && !t.tagIds.size && !t.depIds?.size && !t.docIds?.size && !t.disruptions && !t.conditionId && (t.range || 'all') === 'all' && !String(t.query || '').trim();

// ---- Condition short name + description (t30u) ------------------------------------------
export const conditionDescription = c => String(c?.description || '').trim();

// ---- Google Calendar shorthand ----------------------------------------------------------
// A short label placed in front of Upcoming dates sent to Google Calendar ("Knee: MRI").
// gcalPrecede === false sends the event title with nothing in front. With no shorthand and
// precede left on, the condition name is used, which is what syncs did before this field.
export const GCAL_SHORTHAND_MAX = 40;
export function calendarShorthand(c) {
  return String(c?.gcalShorthand || '').replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, GCAL_SHORTHAND_MAX);
}
export function calendarPrefix(c) {
  if (!c || c.gcalPrecede === false) return '';
  const short = calendarShorthand(c);
  if (short) return short;
  return String(c.name || '').trim();
}
export function calendarEventTitle(cond, title, extra = '') {
  const prefix = calendarPrefix(cond);
  const body = `${String(title || '').trim()}${extra}`;
  return `${prefix ? `${prefix}: ` : ''}${body}`.slice(0, 1024);
}
/** "Short name [longer description]" typed in the name box splits into the two parts. */
export function splitConditionName(text) {
  const m = /^\s*([^[\]]*?)\s*\[([^\]]*)\]\s*$/.exec(String(text || ''));
  if (!m || !m[1].trim()) return { name: String(text || '').trim(), description: '' };
  return { name: m[1].replace(/\*\s*\)/g, ')').replace(/\*$/, '').trim(), description: m[2].trim() };
}

// ---- Clinical Significance highlights ---------------------------------------------------------
// One record per highlight in doc.highlights ({id, conditionId, title, summary, detail, quote, date,
// sourceEntryId, sourceFileId, certainty, caveat, origin, sortOrder}). Usually written by an AI from
// the condition's reports (.agents/skills/clinical-significance), editable in the app.
export const HIGHLIGHT_CERTAINTY = { documented: 'From the record', uncertain: 'Uncertain — check', reported: 'Reported by family' };
export function highlightsFor(doc, conditionId) {
  return (doc.highlights || []).filter(h => h.conditionId === conditionId)
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || String(a.date || '').localeCompare(String(b.date || '')) || String(a.title).localeCompare(String(b.title)));
}
/** A highlight opens the side panel only when there is more to show than its one line. */
export const highlightHasMore = h => !!(h && (String(h.detail || '').trim() || String(h.quote || '').trim() || String(h.caveat || '').trim() || h.sourceEntryId || h.sourceFileId));

// ---- Tag display labels (t50u) ----------------------------------------------------------
/** A human label for a tag: the name of a saved view that is exactly this one tag, else the
 *  stored label, with a slug ("blocked-hiccups") shown as words ("Blocked hiccups"). */
export function tagDisplayLabel(doc, tag) {
  if (!tag) return '';
  const label = String(tag.label || '');
  if (!/^[a-z0-9]+(-[a-z0-9]+)+$/.test(label)) return label;
  const view = (doc?.filters || []).find(f => f.kind === 'view' && Array.isArray(f.tagIds) && f.tagIds.length === 1 && f.tagIds[0] === tag.id && !(f.typeIds || []).length && f.name);
  if (view) return String(view.name);
  const words = label.replace(/-/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// ---- Date status (t76u): is an appointment date firm, or waiting on something? -------------------
export const DEPENDENCY = [
  { id: '', label: 'No status', icon: '○', help: 'The date is set; nothing is waiting.' },
  { id: 'communicate-to', label: 'Will communicate to', icon: '↗', help: 'Some clinics ask to be notified as soon as an imaging order (such as a PET scan or radiology) is authorized and scheduled so they can book the subsequent follow-up visit in advance. You will let them know.' },
  { id: 'communicate-from', label: 'Will communicate from', icon: '↙', help: 'The clinic will contact you once they have the results or the scheduling.' },
  { id: 'uncertain', label: 'Uncertain', icon: '?', help: 'The date may change.' },
  { id: 'pending', label: 'Pending', icon: '◔', help: 'Waiting on results or an authorization before the date is firm.' },
  { id: 'blocked', label: 'Blocked', icon: '⊘', help: 'Cannot go ahead until something it depends on clears (for example, an authorization or a result).' },
];
export const dependencyOf = entry => DEPENDENCY.find(d => d.id === (entry?.dependency || '')) || DEPENDENCY[0];
export const nextDependency = id => DEPENDENCY[(DEPENDENCY.findIndex(d => d.id === (id || '')) + 1) % DEPENDENCY.length].id;

// ---- Document state (t80u): is the paperwork for this entry captured? A second icon slot on tiles. ----
export const DOC_STATES = [
  { id: '', label: 'No document status', icon: '▫', help: 'Nothing recorded about the paperwork yet.' },
  { id: 'ok', label: 'OK', icon: '✓', help: 'The document is captured and scanned.' },
  { id: 'need-scan', label: 'Need scan', icon: '⎙', help: 'There is a paper document that still needs to be scanned.' },
  { id: 'took-pic', label: 'Took pic', icon: '◙', help: 'You took a photo of it, but it is not scanned yet.' },
];
export const docStateOf = entry => DOC_STATES.find(d => d.id === (entry?.docState || '')) || DOC_STATES[0];
export const nextDocState = id => DOC_STATES[(DOC_STATES.findIndex(d => d.id === (id || '')) + 1) % DOC_STATES.length].id;

// ---- Need your input (t77u): missing information the app asks for. Add rules to extend it. ----------
const AUTH_KINDS = new Set(['referral', 'prior authorization']);
export const NEEDS_INPUT_RULES = [
  // Authorization periods: an approved referral / prior authorization, or a home health authorization,
  // with no start or no end date. The app never fills these in by itself.
  (doc, entry, type) => {
    const v = entry.values || {}, has = id => DATE_RE.test(v[id] || ''), fields = new Map(type.fields.map(f => [f.id, f]));
    let need = [];
    if (type.id === 'hh_auth') need = ['start', 'end'].filter(id => fields.has(id) && !has(id));
    else if (fields.has('valid_from') && fields.has('valid_until')) {
      const kind = String(v.letter_kind || '').toLowerCase(), approved = /approved|active/i.test(String(v.status || ''));
      if (AUTH_KINDS.has(kind) && (approved || has('valid_until'))) need = ['valid_from', 'valid_until'].filter(id => !has(id));
    }
    return need.map(id => ({ key: `${entry.id}:${id}`, entryId: entry.id, fieldId: id, kind: 'date', label: fields.get(id).label,
      why: id === 'valid_from' || id === 'start' ? 'Start of the authorization period' : 'End of the authorization period',
      hint: id === 'valid_from' && has('issued') ? `Issued ${formatDate(v.issued)}` : '' }));
  },
];
// Deadline entries (an appeal's Deadline, an insurance event's Respond by) that have the end but not
// their own start date: ask for the start so the span can show (t81u). Letters and home health are above.
NEEDS_INPUT_RULES.push((doc, entry, type) => {
  const f = spanFields(type), v = entry.values || {};
  if (!f || type.id === 'hh_auth' || f.fallback !== undefined || !DATE_RE.test(v[f.end] || '') || DATE_RE.test(v[f.start] || '')) return [];
  const field = type.fields.find(x => x.id === f.start);
  return field ? [{ key: `${entry.id}:${f.start}`, entryId: entry.id, fieldId: f.start, kind: 'date', label: field.label, why: `Start date for the ${type.fields.find(x => x.id === f.end).label} window`, hint: '' }] : [];
});
export function needsInput(doc, { conditionId = '' } = {}) {
  const out = [];
  for (const e of doc.entries) {
    if (conditionId && e.conditionId !== conditionId) continue;
    const t = typeById(doc, e.typeId); if (!t || t.archived) continue;
    for (const rule of NEEDS_INPUT_RULES) out.push(...rule(doc, e, t).map(x => ({ ...x, title: e.title, typeId: t.id })));
  }
  return out;
}

// ---- Tips (t79u): short reminders computed from the entry's own dates only. Add rows to extend. ----
// A tip needs an end date already on the record; with no end date there is no tip (nothing guessed).
const valueOf = (entry, id) => String(entry?.values?.[id] ?? '');
const hasTag = (doc, entry, re) => (entry.tagIds || []).some(id => re.test(doc.tags?.find(t => t.id === id)?.label || ''));
/** The end of an entry's own window: an authorization period's end, or an insurance event's "Respond by". */
export function tipWindow(doc, type, entry) {
  const span = spanFor(type, entry);
  if (span?.end) return { start: span.start, end: span.end };
  if (type?.id === 'insurance_event' && DATE_RE.test(valueOf(entry, 'respond_by'))) return { start: valueOf(entry, 'date'), end: valueOf(entry, 'respond_by') };
  return null;
}
export const TIPS = [
  { id: 'appeal-by', // denied by insurance
    applies: (doc, type, entry) => /denied/i.test(valueOf(entry, 'status')) || /denied/i.test(valueOf(entry, 'event_kind')) || hasTag(doc, entry, /denied|denial/i),
    text: (end, past) => past ? `The window to appeal ended ${formatDate(end)}.` : `You have until ${formatDate(end)} to appeal.` },
  { id: 'use-by', // an approved authorization or referral
    applies: (doc, type, entry) => (type.id === 'hh_auth' || ['referral', 'prior authorization'].includes(valueOf(entry, 'letter_kind').toLowerCase())) && /approved|active/i.test(valueOf(entry, 'status')) && !/denied/i.test(valueOf(entry, 'status')),
    text: (end, past, type, entry) => { const what = valueOf(entry, 'letter_kind').toLowerCase() === 'referral' ? 'referral' : type.id === 'hh_auth' ? 'authorization and its visits' : 'authorization'; return past ? `This ${what.split(' ')[0]} ended ${formatDate(end)}.` : `You have until ${formatDate(end)} to use this ${what}.`; } },
];
export function tipsFor(doc, entry, { from = today() } = {}) {
  const type = typeById(doc, entry?.typeId); if (!type) return [];
  const w = tipWindow(doc, type, entry); if (!w) return [];
  const t = TIPS.find(r => r.applies(doc, type, entry)); // the first matching rule wins
  return t ? [{ id: t.id, end: w.end, past: w.end < from, text: t.text(w.end, w.end < from, type, entry) }] : [];
}
