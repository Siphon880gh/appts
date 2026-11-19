// Date ranges and date status (t76u).
// 1. Authorization periods: an authorization sits at the START of its period, shown as "–Nov 4". The
//    hyphen is a toggle: it expands to the full range ("Nov 4 – Feb 4, 2027") with every related date
//    in it (the entry's other dates, visits that use it), and collapses back on a second click.
// 2. Date status: a small icon on each tile cycles None → Will communicate to → Will communicate from →
//    Uncertain → Pending → Blocked. Each state has its own shape and color; its label shows while the
//    tile is hovered or selected and eases closed otherwise. An (i) beside it explains every state.
// Both live inside tiles that are themselves buttons, so the controls are role="button" spans handled
// here in the capture phase: a click on them never opens the entry.
import * as S from './schema.js';
import { store, save, put } from './store.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const openSpans = new Set();
const daysLeft = end => { const n = S.daysBetween(S.today(), end); return n === 0 ? 'ends today' : `${n} day${n === 1 ? '' : 's'} left`; };
let shown = { id: '', at: 0 };
// One distinct shape per state (with its color, never color alone).
const PATHS = {
  '': '<circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
  'communicate-to': '<path d="M7 17L17 7M9.5 7H17v7.5"/>',
  'communicate-from': '<path d="M17 7L7 17M14.5 17H7V9.5"/>',
  'uncertain': '<path d="M9.2 9.3a2.9 2.9 0 1 1 4.3 2.5c-.9.5-1.5 1.1-1.5 2.1v.6"/><circle cx="12" cy="17.6" r="1.1" fill="currentColor" stroke="none"/>',
  'pending': '<path d="M7.5 4.5h9M7.5 19.5h9M8.5 4.5c0 3.6 7 4.4 7 7.5s-7 3.9-7 7.5M15.5 4.5c0 3.6-7 4.4-7 7.5s7 3.9 7 7.5"/>',
  'blocked': '<path d="M6.5 6.5l11 11"/>',
};
export const depIcon = id => `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[id || ''] || PATHS['']}</svg>`;

/** The right-hand date of a tile for an authorization period. */
export function spanHTML(doc, entry, span, { key = entry.id } = {}) {
  const open = openSpans.has(key), t = S.today();
  const active = span.start <= t && (!span.end || span.end >= t), ended = span.end && span.end < t;
  const related = S.spanRelated(doc, entry);
  const state = active ? `<span class="span-state active">Active${span.end ? ` · ${daysLeft(span.end)}` : ''}</span>` : ended ? '<span class="span-state ended">Ended</span>' : '<span class="span-state future">Not started</span>';
  return `<span class="span-date${open ? ' open' : ''}" data-span="${esc(key)}"><span class="span-line"><span class="span-toggle" role="button" tabindex="0" data-span-toggle="${esc(key)}" aria-expanded="${open}" aria-label="${open ? 'Collapse' : 'Show'} the full date range" title="${open ? 'Collapse to the start date' : 'Show the full date range'}">–</span><time class="span-start" datetime="${esc(span.start)}">${esc(S.formatDate(span.start))}</time><span class="span-full">${span.end ? `&nbsp;–&nbsp;<time datetime="${esc(span.end)}">${esc(S.formatDate(span.end))}</time>` : '&nbsp;– no end date'}</span></span>
    <span class="span-sub">${span.fromIssued ? '<small>from Issued</small> ' : ''}${state}</span>
    <span class="span-related">${related.length ? `<ul>${related.map(r => `<li><time datetime="${esc(r.date)}">${esc(S.formatDate(r.date))}</time> ${esc(r.label)}</li>`).join('')}</ul>` : '<small>No other dates in this period.</small>'}</span></span>`;
}

/** Status icon + label + (i) for a tile. */
export function depHTML(entry) {
  if (!entry) return '';
  const d = S.dependencyOf(entry), cls = d.id || 'none', recent = shown.id === entry.id && Date.now() - shown.at < 2500;
  const next = S.DEPENDENCY.find(x => x.id === S.nextDependency(d.id));
  return `<span class="dep dep-${cls}${recent ? ' show' : ''}" data-dep="${esc(cls)}"><span class="dep-btn" role="button" tabindex="0" data-dep-cycle="${esc(entry.id)}" aria-label="Date status: ${esc(d.label)}. Activate to change to ${esc(next.label)}." title="Date status: ${esc(d.label)} (click for ${esc(next.label)})">${depIcon(d.id)}</span><span class="dep-label" aria-hidden="true">${esc(d.id ? d.label : 'Set date status')}</span><span class="dep-info" role="button" tabindex="0" data-dep-info aria-label="What the date statuses mean" aria-haspopup="dialog">i</span></span>`;
}

async function cycle(id) {
  const doc = store.doc, e = S.entryById(doc, id); if (!e) return;
  const next = S.nextDependency(e.dependency);
  shown = { id, at: Date.now() };
  await save([put('entry', { ...e, dependency: next })], `Date status: ${S.DEPENDENCY.find(d => d.id === next).label}.`);
  document.querySelector(`[data-dep-cycle="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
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

// ---- (i) explainer popover ----
let pop = null, popFor = null, popSticky = false;
function popEl() {
  if (!pop) {
    pop = document.createElement('div'); pop.id = 'dep-pop'; pop.className = 'dep-pop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Date statuses'); pop.hidden = true;
    pop.innerHTML = `<p class="dep-pop-h">Date status <small>click the icon on a tile to cycle</small></p><ul>${S.DEPENDENCY.map(d => `<li class="dep-${d.id || 'none'}"><span class="dep-btn" aria-hidden="true">${depIcon(d.id)}</span><span><b>${esc(d.label)}</b> ${esc(d.help)}</span></li>`).join('')}</ul>`;
    document.body.appendChild(pop);
  }
  return pop;
}
function showPop(anchor) {
  const p = popEl(); popFor = anchor; p.hidden = false;
  const r = anchor.getBoundingClientRect(), w = Math.min(380, innerWidth - 16);
  p.style.width = `${w}px`; p.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left - 20))}px`;
  const below = r.bottom + 8, h = p.offsetHeight;
  p.style.top = `${below + h < innerHeight - 8 ? below : Math.max(8, r.top - h - 8)}px`;
}
export function hideDepPop() { if (pop) pop.hidden = true; popFor = null; popSticky = false; }

const control = t => t?.closest?.('[data-dep-cycle],[data-span-toggle],[data-dep-info]');
function act(el) {
  if (el.dataset.depCycle) return cycle(el.dataset.depCycle);
  if (el.dataset.spanToggle) return toggleSpan(el);
  // A click pins the explainer (hover may already show it); a second click on the same (i) closes it.
  if (el.hasAttribute('data-dep-info')) { if (popFor === el && popSticky && !pop.hidden) return hideDepPop(); showPop(el); popSticky = true; }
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
document.addEventListener('mouseover', e => { const el = e.target.closest?.('[data-dep-info]'); if (el && matchMedia('(hover:hover)').matches) showPop(el); });
document.addEventListener('mouseout', e => { const el = e.target.closest?.('[data-dep-info]'); if (el && !el.contains(e.relatedTarget) && !e.relatedTarget?.closest?.('#dep-pop') && popFor === el) setTimeout(() => { if (popFor === el && !popSticky && !pop.matches(':hover')) hideDepPop(); }, 120); });
document.addEventListener('focusin', e => { if (e.target.matches?.('[data-dep-info]')) { if (popFor !== e.target) showPop(e.target); } else if (pop && !pop.hidden && !e.target.closest('#dep-pop')) hideDepPop(); });
addEventListener('scroll', () => hideDepPop(), { passive: true });
