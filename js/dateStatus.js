// Date ranges and date status (t76u).
// 1. Authorization periods: an authorization sits at the START of its period, shown as "–Nov 4". The
//    hyphen is a toggle: it expands to the full range ("Nov 4 – Feb 4, 2027") with every related date
//    in it (the entry's other dates, visits that use it), and collapses back on a second click.
// 2. Date status: a small icon on each tile cycles None → Will communicate to → Will communicate from →
//    Uncertain → Pending → Blocked. Each state has its own shape and color; its label shows while the
//    tile is hovered or selected and eases closed otherwise. An (i) beside it explains every state.
// 3. Document state (t80u): a second icon slot cycles None → OK (captured & scanned) → Need scan →
//    Took pic (photo, not scanned yet), with the same label, (i), keyboard, and touch behavior.
// They all live inside tiles that are themselves buttons, so the controls are role="button" spans handled
// here in the capture phase: a click on them never opens the entry.
import * as S from './schema.js';
import { store, save, put } from './store.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const openSpans = new Set();
const daysLeft = end => { const n = S.daysBetween(S.today(), end); return n === 0 ? 'ends today' : `${n} day${n === 1 ? '' : 's'} left`; };
function spanMarkButtons(entry, span) {
  const on = new Set(S.spanMarksOf(entry));
  return `<div class="span-show"><small>Show on the timeline</small><span class="span-mark-row">${S.SPAN_MARKS.map(m => {
    const needsEnd = m.id !== 'start' && !span.end;
    return `<span class="span-mark${on.has(m.id) ? ' on' : ''}" role="button" tabindex="0" data-span-mark="${esc(m.id)}" data-span-entry="${esc(entry.id)}" aria-pressed="${on.has(m.id) ? 'true' : 'false'}"${needsEnd ? ' aria-disabled="true" title="Add the last date first"' : ''}>${esc(m.label)}</span>`;
  }).join('')}</span></div>`;
}
/** The right-hand date of a tile for an authorization period. `mark` is the point this row is showing. */
export function spanHTML(doc, entry, span, { key = entry.id, mark = '' } = {}) {
  const open = openSpans.has(key), t = S.today(), type = S.typeById(doc, entry.typeId);
  const shown = mark ? (S.spanMarkDate(span, mark) || span.start) : span.start;
  const active = span.start <= t && (!span.end || span.end >= t), ended = span.end && span.end < t;
  const related = S.spanRelated(doc, entry);
  const word = ['letter', 'hh_auth'].includes(entry.typeId) ? 'Active' : 'Open';
  const state = active ? `<span class="span-state active">${word}${span.end ? ` · ${daysLeft(span.end)}` : ''}</span>` : ended ? '<span class="span-state ended">Ended</span>' : '<span class="span-state future">Not started</span>';
  const chosen = type?.timelineAdjust ? S.spanMarksOf(entry, type) : [];
  const basis = mark ? S.spanMarkLabel(mark) : (chosen.length ? `Timeline: ${chosen.map(S.spanMarkLabel).join(', ')}` : (type?.timelineAdjust ? 'Hidden from the timeline' : ''));
  return `<span class="span-date${open ? ' open' : ''}" data-span="${esc(key)}"><span class="span-line"><span class="span-toggle" role="button" tabindex="0" data-span-toggle="${esc(key)}" aria-expanded="${open}" aria-label="${open ? 'Collapse' : 'Show'} the full date range" title="${open ? 'Collapse to the start date' : 'Show the full date range'}">–</span><time class="span-start" datetime="${esc(shown)}">${esc(S.formatDate(shown))}</time><span class="span-full">${span.end ? `&nbsp;–&nbsp;<time datetime="${esc(span.end)}">${esc(S.formatDate(span.end))}</time>` : '&nbsp;– no end date'}</span></span>
    <span class="span-sub">${basis ? `<small class="span-basis">${esc(basis)}</small>` : ''}${span.fromIssued ? '<small>from Issued</small> ' : ''}${state}</span>
    <span class="span-related">${type?.timelineAdjust ? spanMarkButtons(entry, span) : ''}${related.length ? `<ul>${related.map(r => `<li><time datetime="${esc(r.date)}">${esc(S.formatDate(r.date))}</time> ${esc(r.label)}</li>`).join('')}</ul>` : '<small>No other dates in this period.</small>'}</span></span>`;
}

let shown = { slot: '', id: '', at: 0 };
const svg = (paths) => `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
// One distinct shape per state (with its color, never color alone).
const DEP_PATHS = {
  '': '<circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
  'communicate-to': '<path d="M7 17L17 7M9.5 7H17v7.5"/>',
  'communicate-from': '<path d="M17 7L7 17M14.5 17H7V9.5"/>',
  'uncertain': '<path d="M9.2 9.3a2.9 2.9 0 1 1 4.3 2.5c-.9.5-1.5 1.1-1.5 2.1v.6"/><circle cx="12" cy="17.6" r="1.1" fill="currentColor" stroke="none"/>',
  'pending': '<path d="M7.5 4.5h9M7.5 19.5h9M8.5 4.5c0 3.6 7 4.4 7 7.5s-7 3.9-7 7.5M15.5 4.5c0 3.6-7 4.4-7 7.5s7 3.9 7 7.5"/>',
  'blocked': '<path d="M6.5 6.5l11 11"/>',
};
const DOC_PATHS = {
  '': '<path d="M8 4.5h5.5L17 8v11.5H8z" stroke-width="2"/>',
  'ok': '<path d="M5.5 12.5l4 4 9-9.5"/>',
  'need-scan': '<path d="M5 9.5h14M7 9.5V5h10v4.5M6 9.5h12v6H6zM9 15.5v3.5h6v-3.5" stroke-width="2.2"/>',
  'took-pic': '<path d="M4.5 8.5h3l1.5-2h6l1.5 2h3v10h-15z" stroke-width="2.2"/><circle cx="12" cy="13.3" r="2.6" stroke-width="2.2"/>',
};
export const depIcon = id => svg(DEP_PATHS[id || ''] || DEP_PATHS['']);
export const docIcon = id => svg(DOC_PATHS[id || ''] || DOC_PATHS['']);
// Icon slots on a tile. Each: entry key, states, icon, and the words used on the control and explainer.
const SLOTS = {
  dep: { cls: 'dep', key: 'dependency', states: () => S.DEPENDENCY, of: S.dependencyOf, next: S.nextDependency, icon: depIcon, what: 'Date status', empty: 'Set date status', title: 'Date status', infoLabel: 'What the date statuses mean' },
  docst: { cls: 'docst', key: 'docState', states: () => S.DOC_STATES, of: S.docStateOf, next: S.nextDocState, icon: docIcon, what: 'Document', empty: 'Set document status', title: 'Document status', infoLabel: 'What the document statuses mean' },
};

/** One icon slot (button + label + (i)) for a tile. */
function slotHTML(slot, entry) {
  const c = SLOTS[slot], d = c.of(entry), cls = d.id || 'none', recent = shown.slot === slot && shown.id === entry.id && Date.now() - shown.at < 2500;
  const next = c.states().find(x => x.id === c.next(d.id));
  return `<span class="st ${c.cls} ${c.cls}-${cls}${recent ? ' show' : ''}" data-${c.cls}="${esc(cls)}"><span class="st-btn ${c.cls}-btn" role="button" tabindex="0" data-st-cycle="${slot}" data-${c.cls}-cycle="${esc(entry.id)}" aria-label="${c.what}: ${esc(d.label)}. Activate to change to ${esc(next.label)}." title="${c.what}: ${esc(d.label)} (click for ${esc(next.label)})">${c.icon(d.id)}</span><span class="st-label ${c.cls}-label" aria-hidden="true">${esc(d.id ? d.label : c.empty)}</span><span class="st-info ${c.cls}-info" role="button" tabindex="0" data-st-info="${slot}" data-${c.cls}-info aria-label="${c.infoLabel}" aria-haspopup="dialog">i</span></span>`;
}
/** Date status icon + label + (i) for a tile. */
export const depHTML = entry => entry ? slotHTML('dep', entry) : '';
/** Document state icon + label + (i) for a tile (t80u). */
export const docStateHTML = entry => entry ? slotHTML('docst', entry) : '';
/** Read-only status line for the entry detail. */
export function slotDetail(slot, entry) {
  const c = SLOTS[slot], d = c.of(entry);
  return d.id ? `<dt>${c.title}</dt><dd class="detail-${c.cls}"><span class="st ${c.cls} ${c.cls}-${esc(d.id)} show"><span class="st-btn ${c.cls}-btn" aria-hidden="true">${c.icon(d.id)}</span><span class="st-label ${c.cls}-label">${esc(d.label)}</span></span> <small class="muted">${esc(d.help)}</small></dd>` : '';
}

async function toggleSpanMark(el) {
  if (el.getAttribute('aria-disabled') === 'true') return;
  const id = el.dataset.spanMark, entry = S.entryById(store.doc, el.dataset.spanEntry);
  if (!entry || !S.spanMarkLabel(id)) return;
  const cur = S.spanMarksOf(entry);
  const next = S.normalizeSpanMarks(cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]);
  const label = S.spanMarkLabel(id);
  await save([put('entry', { ...entry, spanMarks: next })], cur.includes(id) ? `Timeline will no longer show ${label}.` : `Timeline will show ${label}.`);
  document.querySelector(`[data-span-mark="${CSS.escape(id)}"][data-span-entry="${CSS.escape(entry.id)}"]`)?.focus({ preventScroll: true });
}
async function cycle(slot, id) {
  const c = SLOTS[slot], e = S.entryById(store.doc, id); if (!e) return;
  const next = c.next(e[c.key]);
  shown = { slot, id, at: Date.now() };
  await save([put('entry', { ...e, [c.key]: next })], `${c.title}: ${c.states().find(d => d.id === next).label}.`);
  document.querySelector(`[data-${c.cls}-cycle="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
}
function toggleSpan(el) {
  const key = el.dataset.spanToggle, box = el.closest('.span-date'), open = !openSpans.has(key);
  if (open) openSpans.add(key); else openSpans.delete(key);
  document.querySelectorAll(`.span-date[data-span="${CSS.escape(key)}"]`).forEach(b => {
    b.classList.toggle('open', open);
    const t = b.querySelector('[data-span-toggle]'); t.setAttribute('aria-expanded', String(open)); t.setAttribute('aria-label', `${open ? 'Collapse' : 'Show'} the full date range`);
  });
  return box;
}

// ---- (i) explainer popover (one element, filled for the slot it explains) ----
let pop = null, popFor = null, popSticky = false;
function popEl(slot) {
  if (!pop) { pop = document.createElement('div'); pop.id = 'dep-pop'; pop.className = 'dep-pop'; pop.setAttribute('role', 'dialog'); pop.hidden = true; document.body.appendChild(pop); }
  if (pop.dataset.slot !== slot) {
    const c = SLOTS[slot]; pop.dataset.slot = slot; pop.setAttribute('aria-label', `${c.title} explained`);
    pop.innerHTML = `<p class="dep-pop-h">${c.title} <small>click the icon on a tile to cycle</small></p><ul>${c.states().map(d => `<li class="${c.cls}-${d.id || 'none'}"><span class="st-btn ${c.cls}-btn" aria-hidden="true">${c.icon(d.id)}</span><span><b>${esc(d.label)}</b> ${esc(d.help)}</span></li>`).join('')}</ul>`;
  }
  return pop;
}
function showPop(anchor) {
  const p = popEl(anchor.dataset.stInfo || 'dep'); popFor = anchor; p.hidden = false;
  const r = anchor.getBoundingClientRect(), w = Math.min(380, innerWidth - 16);
  p.style.width = `${w}px`; p.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left - 20))}px`;
  const below = r.bottom + 8, h = p.offsetHeight;
  p.style.top = `${below + h < innerHeight - 8 ? below : Math.max(8, r.top - h - 8)}px`;
}
export function hideDepPop() { if (pop) pop.hidden = true; popFor = null; popSticky = false; }

const control = t => t?.closest?.('[data-st-cycle],[data-span-toggle],[data-span-mark],[data-st-info]');
function act(el) {
  if (el.dataset.stCycle) return cycle(el.dataset.stCycle, el.dataset[el.dataset.stCycle === 'dep' ? 'depCycle' : 'docstCycle']);
  if (el.dataset.spanMark) return toggleSpanMark(el);
  if (el.dataset.spanToggle) return toggleSpan(el);
  // A click pins the explainer (hover may already show it); a second click on the same (i) closes it.
  if (el.dataset.stInfo) { if (popFor === el && popSticky && !pop.hidden) return hideDepPop(); showPop(el); popSticky = true; }
}
// Capture phase, registered before ui.js's listeners (this module loads first): the tile never sees it.
for (const type of ['pointerdown', 'mousedown', 'touchstart']) document.addEventListener(type, e => { if (control(e.target)) e.stopPropagation(); }, { capture: true, passive: true });
document.addEventListener('click', e => {
  const el = control(e.target);
  if (!el) { if (pop && !pop.hidden && !e.target.closest('#dep-pop')) hideDepPop(); return; }
  e.preventDefault(); e.stopImmediatePropagation(); act(el);
}, true);
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && pop && !pop.hidden) { const a = popFor; hideDepPop(); a?.focus(); e.stopImmediatePropagation(); return; }
  const el = control(e.target);
  if (el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopImmediatePropagation(); act(el); }
}, true);
document.addEventListener('mouseover', e => { const el = e.target.closest?.('[data-st-info]'); if (el && matchMedia('(hover:hover)').matches) showPop(el); });
document.addEventListener('mouseout', e => { const el = e.target.closest?.('[data-st-info]'); if (el && !el.contains(e.relatedTarget) && !e.relatedTarget?.closest?.('#dep-pop') && popFor === el) setTimeout(() => { if (popFor === el && !popSticky && !pop.matches(':hover')) hideDepPop(); }, 120); });
document.addEventListener('focusin', e => { if (e.target.matches?.('[data-st-info]')) { if (popFor !== e.target) showPop(e.target); } else if (pop && !pop.hidden && !e.target.closest('#dep-pop')) hideDepPop(); });
addEventListener('scroll', () => hideDepPop(), { passive: true });
