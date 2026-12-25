// Shared rendering helpers. All user text goes through esc().
import * as S from './schema.js';
import { typeBadge } from './icons.js';
import { store, save, put, notice } from './store.js';
import { imageURL } from './images.js';
import { pdfThumbHTML } from './pdfThumbs.js';
import { spanHTML, depHTML, docStateHTML, depIcon, docIcon } from './dateStatus.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
export const SEARCH_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>';

export function searchBox(id, value, label, placeholder) {
  return `<div class="search"><label for="${id}" class="skip">${esc(label)}</label>${SEARCH_ICON}<input id="${id}" type="search" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off"></div>`;
}
export function tagChip(tag) {
  return tag ? `<span class="tag" style="--tag-color:${esc(tag.color || '#5c6674')}"><i aria-hidden="true"></i>${esc(S.tagDisplayLabel(store.doc, tag))}</span>` : '';
}
export function tagsFor(entry) {
  return (entry.tagIds || []).map(id => store.doc.tags.find(t => t.id === id)).filter(Boolean);
}
/** "12:30 PM" / "4:15 pm" / "16:15" -> "16:15" for a datetime attribute ('' when unreadable). */
function isoTime(t) {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m?\.?\s*$/i.exec(t || '') || /^\s*(\d{1,2}):(\d{2})\s*$/.exec(t || '');
  if (!m) return '';
  let h = +m[1]; const min = m[2] || '00', ap = (m[3] || '').toLowerCase();
  if (ap === 'p' && h < 12) h += 12; if (ap === 'a' && h === 12) h = 0;
  return h < 24 && +min < 60 ? `${String(h).padStart(2, '0')}:${min}` : '';
}
/** A date as "Sep 11, 2026" (plus the time when there is one) with "68 days ago" / "In 14 days" /
 *  "Today" in smaller text below it, in one <time datetime> (t36u). */
export function relLabel(date, { time = '' } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return '';
  const n = S.daysBetween(S.today(), date), t = isoTime(time);
  return `<time class="when" datetime="${esc(date)}${t ? `T${t}` : ''}"><span class="when-date">${esc(S.formatDate(date))}${time ? ` · ${esc(time)}` : ''}</span><span class="rel ${n < 0 ? 'past' : n <= 7 ? 'soon' : ''}">${esc(S.relativeDay(date))}</span></time>`;
}
/** The time of day for an event, when its entry has a "time" field and the event is the main date. */
export function eventTime(entry, ev) { return ev?.primary !== false && typeof entry?.values?.time === 'string' ? entry.values.time.trim() : ''; }
export function dateBlock(date) {
  const d = new Date(`${date}T12:00:00`);
  return `<span class="date-block" aria-hidden="true"><span>${d.toLocaleDateString(undefined, { month: 'short' })}</span><b>${d.getDate()}</b><span>${d.toLocaleDateString(undefined, { weekday: 'short' })}</span></span>`;
}
/** A condition's short name; with a description it gets a hover title, a small * marker, and the
 *  description as visually hidden text so screen readers hear it too (t30u). */
export function condNameHTML(c) {
  const d = S.conditionDescription(c);
  return d ? `<span class="cond-name has-desc" data-desc="${esc(d)}">${esc(c.name)}<span class="cond-desc-mark" aria-hidden="true">*</span><span class="skip"> — ${esc(d)}</span></span>` : esc(c?.name);
}
// Condition description popover (t59u): a styled popup instead of the browser's plain title tooltip.
// Opens on hover and keyboard focus (of the name or the link around it), on tap on touch screens;
// closes on Esc, an outside click/tap, scroll, or moving away.
let dpEl = null, dpFor = null, dpHide = 0, dpPointer = 'mouse';
function descPop() {
  if (dpEl) return dpEl;
  dpEl = document.createElement('div'); dpEl.id = 'desc-pop'; dpEl.className = 'desc-pop'; dpEl.setAttribute('role', 'tooltip'); dpEl.hidden = true;
  dpEl.addEventListener('mouseenter', () => clearTimeout(dpHide)); dpEl.addEventListener('mouseleave', () => hideDesc(150));
  document.body.append(dpEl); return dpEl;
}
function showDesc(name) {
  const el = descPop(); clearTimeout(dpHide);
  el.innerHTML = '<span class="desc-arrow" aria-hidden="true"></span><b></b><p></p>';
  el.querySelector('b').textContent = name.firstChild?.textContent || '';
  el.querySelector('p').textContent = name.dataset.desc;
  el.hidden = false; dpFor = name;
  const r = name.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
  const left = Math.max(12, Math.min(r.left, window.innerWidth - w - 12));
  const below = window.innerHeight - r.bottom >= h + 16 || r.top < h + 16;
  el.classList.toggle('above', !below);
  el.style.left = `${left + window.scrollX}px`; el.style.top = `${(below ? r.bottom + 10 : r.top - h - 10) + window.scrollY}px`;
  el.style.setProperty('--arrow-x', `${Math.max(14, Math.min(w - 14, r.left + 18 - left))}px`);
}
export function hideDesc(delay = 0) { clearTimeout(dpHide); const go = () => { if (dpEl) dpEl.hidden = true; dpFor = null; }; if (delay) dpHide = setTimeout(go, delay); else go(); }
const descOf = t => t?.closest?.('.cond-name.has-desc') || t?.querySelector?.(':scope .cond-name.has-desc');
document.addEventListener('pointerdown', e => { dpPointer = e.pointerType || 'mouse'; }, true);
document.addEventListener('mouseover', e => { if (dpPointer !== 'mouse') return; const n = e.target.closest?.('.cond-name.has-desc'); if (n) { if (n !== dpFor) showDesc(n); else clearTimeout(dpHide); } else if (dpFor && !dpEl?.contains(e.target)) hideDesc(150); });
document.addEventListener('focusin', e => { const n = e.target.matches?.('a,button,[tabindex]') ? descOf(e.target) : null; if (n && e.target.matches(':focus-visible')) showDesc(n); else if (dpFor) hideDesc(); });
document.addEventListener('click', e => {
  const n = e.target.closest?.('.cond-name.has-desc');
  if (n && dpPointer !== 'mouse' && n !== dpFor) { e.preventDefault(); e.stopPropagation(); showDesc(n); return; } // first tap shows, second follows the link
  if (dpFor && !dpEl?.contains(e.target)) hideDesc();
}, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && dpFor) hideDesc(); });
window.addEventListener('scroll', () => { if (dpFor) hideDesc(); }, { passive: true });
/** Attributes for an <option> naming a condition: the description as its hover title. */
export const condOptionAttrs = c => { const d = S.conditionDescription(c); return d ? ` title="${esc(d)}"` : ''; };

const GCAL_SAMPLE = 'Follow-up visit';
function gcalConditions(doc) {
  return [...(doc?.conditions || [])].sort((a, b) => ((a.status === 'archived') - (b.status === 'archived')) || ((a.sortOrder ?? 0) - (b.sortOrder ?? 0)) || String(a.name).localeCompare(String(b.name)));
}
/** One shorthand editor: the text placed in front of Upcoming dates, or a choice to precede with nothing. */
export function gcalShorthandControl(c, { id, mode = 'form' } = {}) {
  const off = c?.gcalPrecede === false;
  const label = mode === 'row'
    ? 'Shorthand'
    : mode === 'compact'
      ? 'Google Calendar shorthand'
      : 'Google Calendar shorthand <small class="muted">— placed in front of Upcoming dates sent to Google Calendar</small>';
  const later = mode === 'form' ? '<p class="fine gcal-short-later">You can change this later in Google Calendar settings.</p>' : '';
  return `<div class="gcal-short-control" data-cond-name="${esc(c?.name || '')}">
    <label for="${esc(id)}">${label}</label>
    <input id="${esc(id)}" name="gcalShorthand" maxlength="${S.GCAL_SHORTHAND_MAX}" value="${esc(S.calendarShorthand(c))}" placeholder="e.g. Knee" autocomplete="off" spellcheck="false" aria-describedby="${esc(id)}-preview"${off ? ' disabled' : ''}>
    <label class="check" for="${esc(id)}-off"><input id="${esc(id)}-off" type="checkbox" name="gcalNoPrefix"${off ? ' checked' : ''}> Don't precede</label>
    <p id="${esc(id)}-preview" class="gcal-short-preview" data-gcal-preview aria-live="polite"></p>${later}
  </div>`;
}
const shortChev = dir => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${dir < 0 ? 'm15 18-6-6 6-6' : 'm9 18 6-6-6-6'}"/></svg>`;
export function gcalShorthandList(doc) {
  const conds = gcalConditions(doc);
  if (!conds.length) return '';
  const only = conds.length < 2;
  const slides = conds.map((c, i) => {
    const sid = `gcal-short-slide-${i}`, tid = `gcal-short-tab-${i}`;
    return `<div class="gcal-short-slide" id="${sid}" role="tabpanel" aria-labelledby="${tid}" data-short-name="${esc(c.name)}" data-index="${i}"${i ? ' hidden' : ''}>
      <div class="gcal-short-row" data-id="${esc(c.id)}">
        <div class="gcal-short-name" style="--swatch:${esc(c.color)}">${esc(c.name)}${c.status === 'archived' ? ' <span class="badge archived">Archived</span>' : ''}</div>
        ${gcalShorthandControl(c, { id: `gs-${c.id}`, mode: 'row' })}
      </div>
    </div>`;
  }).join('');
  const dots = conds.map((c, i) => `<button type="button" class="gcal-short-dot" id="gcal-short-tab-${i}" role="tab" aria-controls="gcal-short-slide-${i}" aria-selected="${i ? 'false' : 'true'}" tabindex="${i ? '-1' : '0'}" data-gcal-short-dot="${i}" aria-label="${esc(c.name)}"></button>`).join('');
  return `<form class="gcal-shorthand" id="gcal-shorthand" aria-labelledby="gcal-short-h">
    <h3 id="gcal-short-h">Condition shorthand</h3>
    <p class="fine">A shorthand is placed in front of each Upcoming date sent to Google Calendar. Choose “Don't precede” to send the event title on its own.</p>
    <div class="gcal-short-carousel" aria-roledescription="carousel" aria-label="Condition shorthand">
      <div class="gcal-short-track">${slides}</div>
      <div class="gcal-short-nav">
        <button type="button" class="gcal-short-chev" data-gcal-short-dir="-1" aria-label="Previous condition" disabled>${shortChev(-1)}</button>
        <div class="gcal-short-dots" role="tablist" aria-label="Conditions">${dots}</div>
        <button type="button" class="gcal-short-chev" data-gcal-short-dir="1" aria-label="Next condition"${only ? ' disabled' : ''}>${shortChev(1)}</button>
      </div>
      <p class="gcal-short-pos" aria-live="polite">${esc(conds[0].name)} · 1 of ${conds.length}</p>
    </div>
    <button class="primary" type="submit">Save shorthand</button>
  </form>`;
}
export function gcalShorthandFrom(box) {
  const input = box.querySelector('[name=gcalShorthand]');
  const off = box.querySelector('[name=gcalNoPrefix]');
  return { gcalShorthand: S.calendarShorthand({ gcalShorthand: input?.value || '' }), gcalPrecede: !off?.checked };
}
function showGcalShort(form, index, focus) {
  const slides = [...form.querySelectorAll('.gcal-short-slide')];
  const dots = [...form.querySelectorAll('[data-gcal-short-dot]')];
  if (!slides.length) return 0;
  const i = Math.max(0, Math.min(slides.length - 1, index));
  const single = slides.length < 2;
  slides.forEach((s, n) => { s.hidden = n !== i; });
  dots.forEach((d, n) => {
    const on = n === i;
    d.setAttribute('aria-selected', on ? 'true' : 'false');
    d.tabIndex = on ? 0 : -1;
  });
  const prev = form.querySelector('[data-gcal-short-dir="-1"]');
  const next = form.querySelector('[data-gcal-short-dir="1"]');
  if (prev) {
    prev.disabled = single || i === 0;
    prev.title = single ? 'Only one condition' : (i === 0 ? 'First condition' : 'Previous condition');
  }
  if (next) {
    next.disabled = single || i === slides.length - 1;
    next.title = single ? 'Only one condition' : (i === slides.length - 1 ? 'Last condition' : 'Next condition');
  }
  const pos = form.querySelector('.gcal-short-pos');
  if (pos) pos.textContent = `${slides[i].dataset.shortName || ''} · ${i + 1} of ${slides.length}`;
  if (focus) dots[i]?.focus();
  return i;
}
export function bindGcalShorthand(scope) {
  const form = scope.querySelector?.('#gcal-shorthand') || null;
  if (form) {
    const current = () => [...form.querySelectorAll('.gcal-short-slide')].findIndex(s => !s.hidden);
    showGcalShort(form, Math.max(0, current()), false);
    form.addEventListener('click', e => {
      const dirBtn = e.target.closest('[data-gcal-short-dir]');
      const dot = e.target.closest('[data-gcal-short-dot]');
      if (!dirBtn && !dot) return;
      const next = dirBtn ? current() + Number(dirBtn.dataset.gcalShortDir) : Number(dot.dataset.gcalShortDot);
      showGcalShort(form, next, false);
      if (dirBtn?.disabled) form.querySelector('.gcal-short-dot[aria-selected=true]')?.focus();
    });
    form.addEventListener('keydown', e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.target.matches('input, textarea, select')) return;
      if (!e.target.closest('.gcal-short-nav')) return;
      e.preventDefault();
      const delta = e.key === 'ArrowRight' ? 1 : -1;
      const count = form.querySelectorAll('.gcal-short-slide').length;
      const next = current() + delta;
      if (next < 0 || next >= count) return;
      showGcalShort(form, next, true);
    });
  }
  scope.querySelectorAll('.gcal-short-control').forEach(box => {
    const input = box.querySelector('[name=gcalShorthand]');
    const off = box.querySelector('[name=gcalNoPrefix]');
    const preview = box.querySelector('[data-gcal-preview]');
    const nameInput = box.closest('form')?.elements?.name;
    const paint = () => {
      const name = (nameInput && 'value' in nameInput ? nameInput.value : box.dataset.condName) || '';
      const cond = { name, gcalShorthand: input.value, gcalPrecede: !off.checked };
      const example = S.calendarEventTitle(cond, GCAL_SAMPLE);
      const short = S.calendarShorthand(cond);
      const note = off.checked
        ? `Upcoming dates are sent as “${example}”, with nothing in front.`
        : short
          ? `This shorthand is placed in front of Upcoming dates sent to Google Calendar, as “${example}”.`
          : name.trim()
            ? `With no shorthand, the condition name is placed in front, as “${example}”.`
            : 'Type a shorthand to place it in front of Upcoming dates sent to Google Calendar.';
      preview.textContent = note;
      input.disabled = off.checked;
    };
    input.addEventListener('input', paint);
    off.addEventListener('change', paint);
    if (nameInput && 'value' in nameInput) nameInput.addEventListener('input', paint);
    paint();
  });
}
/** Writes shorthand changes for the given conditions. Returns false when nothing changed. */
export async function saveConditionShorthand(pairs) {
  const ops = [];
  for (const { condition, gcalShorthand, gcalPrecede } of pairs) {
    if (!condition) continue;
    const sameShort = S.calendarShorthand(condition) === S.calendarShorthand({ gcalShorthand });
    const samePre = (condition.gcalPrecede === false) === (gcalPrecede === false);
    if (sameShort && samePre) continue;
    ops.push(put('condition', { ...condition, gcalShorthand: S.calendarShorthand({ gcalShorthand }), gcalPrecede: gcalPrecede !== false }));
  }
  if (!ops.length) { notice('Google Calendar shorthand is already saved.'); return false; }
  await save(ops, ops.length === 1 ? 'Google Calendar shorthand saved.' : 'Google Calendar shorthands saved.');
  return true;
}
export function conditionName(id) { return store.doc.conditions.find(c => c.id === id)?.name || 'Unknown condition'; }

/** One line that tells you the most about an entry: status, who, where. */
export function entrySummary(entry, type) {
  const doc = store.doc, bits = [];
  for (const f of type.fields) {
    if (bits.length >= 3) break;
    const v = entry.values?.[f.id];
    if (v === undefined || v === '' || v === null || f.kind === 'longtext' || f.kind === 'date' || (f.kind === 'checkbox' && !v)) continue;
    bits.push(f.kind === 'checkbox' ? f.label : f.kind === 'link' ? S.displayValue(doc, f, v) : S.displayValue(doc, f, v));
  }
  return bits;
}
// ---- list icons: key highlight ★ and attachments 📎 (t44u); Quick preview popover (t49u) ----
let tipSeq = 0;
/** Files on a record: {total, pdf, image, other, hint}. */
export function attachmentInfo(list) {
  const out = { total: 0, pdf: 0, image: 0, other: 0 };
  for (const a of list || []) { out.total++; if (a.kind === 'pdf' || /\.pdf$/i.test(a.id || '')) out.pdf++; else if (a.kind === 'image' || /\.(png|jpe?g|gif|webp)$/i.test(a.id || '')) out.image++; else out.other++; }
  out.hint = [out.pdf && plural(out.pdf, 'PDF'), out.image && plural(out.image, 'image'), out.other && plural(out.other, 'file')].filter(Boolean).join(', ');
  return out;
}
/** Icons for a list item. Returns {html, ids, label}: ids for aria-describedby, label text for aria-label.
 *  The ★ text is hidden visually; it is read by screen readers and shown in the Quick preview popover. */
export function itemIcons({ highlight = '', attachments = [], heading = 'Key highlight', gallery = '' } = {}) {
  const parts = [], ids = [], label = [];
  const hl = String(highlight || '').trim();
  if (hl) {
    const id = `tip-${++tipSeq}`; ids.push(id);
    parts.push(`<span class="hl-icon" title="${esc(heading)}"><span aria-hidden="true">★</span><span class="skip" id="${id}">${esc(heading)}: ${esc(hl)}</span></span>`);
    label.push(`has a ${heading.toLowerCase()}`);
  }
  const a = attachmentInfo(attachments);
  if (a.total) {
    parts.push(`<span class="att-icon"${gallery ? ` data-gallery="${esc(gallery)}"` : ''} title="${esc(a.hint)}"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false"><path d="M16.5 6.5l-7.8 7.8a2 2 0 0 0 2.8 2.8l8.1-8.1a4 4 0 0 0-5.7-5.7L5.6 11.6a6 6 0 0 0 8.5 8.5l6.4-6.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>${a.pdf ? '<span class="att-kind">PDF</span>' : ''}${a.image ? '<span class="att-kind">IMG</span>' : ''}<span class="att-count">${a.total}</span><span class="skip">${esc(a.hint)}</span></span>`);
    label.push(a.hint);
  }
  return { html: parts.length ? `<span class="item-icons">${parts.join('')}</span>` : '', ids, label: label.join('; ') };
}
export const entryIcons = entry => itemIcons({ highlight: entry?.highlight, attachments: entry?.attachments, gallery: entry ? `entry:${entry.id}` : '' });

// Quick preview (t49u): a mode, off by default and remembered on this device. When on, hovering
// (or focusing) an entry row shows a roomy popover with its key highlight and notes, keeping the
// note's spacing and line breaks. When off there is no hover popover at all.
const QP_KEY = 'appts.quickPreview';
export const quickPreviewOn = () => { try { return localStorage.getItem(QP_KEY) === '1'; } catch { return false; } };
export function setQuickPreview(on, { announce = false } = {}) {
  try { localStorage.setItem(QP_KEY, on ? '1' : '0'); } catch { /* private mode: session only */ }
  document.documentElement.classList.toggle('qp-on', !!on);
  document.querySelectorAll('[data-action=toggle-quick-preview]').forEach(b => { b.setAttribute('aria-pressed', String(!!on)); const st = b.querySelector('.qp-state'); if (st) st.textContent = on ? 'On' : 'Off'; });
  if (!on) hideQuickPreview();
  if (announce) notice(on ? 'Quick preview on: hover or tap an entry to see its notes. Press P to turn it off.' : 'Quick preview off. Press P to turn it on.');
}
const EYE = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" focusable="false"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="12" r="3" fill="currentColor"/></svg>';
/** The mode switch (t90u): says what it is, shows On/Off in words, and its P shortcut. */
export const quickPreviewToggle = () => { const on = quickPreviewOn(); return `<span class="qp-group"><button type="button" class="qp-toggle" data-action="toggle-quick-preview" aria-pressed="${on}" aria-keyshortcuts="P" title="Quick preview: hover (or tap) an entry to see its notes and key highlight. Shortcut: P"><span class="qp-switch" aria-hidden="true"></span><span class="qp-name">Quick preview</span><span class="qp-state">${on ? 'On' : 'Off'}</span><kbd class="qp-kbd" aria-hidden="true">P</kbd></button><button type="button" class="qp-info" data-qp-info aria-label="About Quick preview" title="About Quick preview" aria-haspopup="dialog" aria-expanded="false" aria-controls="qp-info-pop">i</button></span>`; }
// (i) next to the P badge (t100u): a popover explaining Quick preview and its P shortcut. Its own button, outside the
// switch, so opening it never turns Quick preview on or off.
let qpInfoPop = null, qpInfoFor = null;
function placeQpInfo() {
  const r = qpInfoFor.getBoundingClientRect(), p = qpInfoPop, m = 8;
  const w = Math.min(340, innerWidth - 2 * m);
  p.style.width = `${w}px`;
  p.style.left = `${Math.max(m, Math.min(innerWidth - w - m, r.right - w))}px`;
  const h = p.offsetHeight, below = r.bottom + 8;
  p.style.top = `${below + h <= innerHeight - m ? below : Math.max(m, r.top - h - 8)}px`;
}
function closeQpInfo(refocus = false) {
  if (!qpInfoPop || qpInfoPop.hidden) return;
  qpInfoPop.hidden = true;
  if (qpInfoFor) { qpInfoFor.setAttribute('aria-expanded', 'false'); if (refocus) qpInfoFor.focus({ preventScroll: true }); }
  qpInfoFor = null;
}
function openQpInfo(btn) {
  if (!qpInfoPop) {
    qpInfoPop = document.createElement('div'); qpInfoPop.id = 'qp-info-pop'; qpInfoPop.className = 'qp-info-pop';
    qpInfoPop.setAttribute('role', 'dialog'); qpInfoPop.setAttribute('aria-labelledby', 'qp-info-title'); qpInfoPop.tabIndex = -1; qpInfoPop.hidden = true;
    qpInfoPop.innerHTML = `<div class="qp-info-head"><p class="qp-info-h" id="qp-info-title">Quick preview</p><button type="button" class="qp-info-close" data-qp-info-close aria-label="Close Quick preview explanation">✕</button></div>
<p>When Quick preview is on, hovering over an entry shows its key highlight and notes beside it, without opening the entry. On a touch screen such as an iPad, tap an entry to see its notes in a sheet at the bottom.</p>
<p>The eye icon <span aria-hidden="true">👁</span> on an entry opens its preview and keeps it open.</p>
<p>Press <kbd>P</kbd> anywhere to turn Quick preview on or off, except while typing, inside a dialog, or with a modifier key.</p>`;
    document.body.append(qpInfoPop);
  }
  document.querySelectorAll('[data-qp-info]').forEach(b => b.setAttribute('aria-expanded', String(b === btn)));
  qpInfoFor = btn; qpInfoPop.hidden = false; btn.setAttribute('aria-expanded', 'true');
  placeQpInfo();
}
document.addEventListener('click', e => {
  if (e.target.closest?.('[data-qp-info-close]')) { closeQpInfo(true); return; }
  const b = e.target.closest?.('[data-qp-info]');
  if (b) { e.preventDefault(); e.stopPropagation(); if (qpInfoFor === b && !qpInfoPop.hidden) closeQpInfo(true); else openQpInfo(b); return; }
  if (qpInfoPop && !qpInfoPop.hidden && !qpInfoPop.contains(e.target)) closeQpInfo();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && qpInfoPop && !qpInfoPop.hidden) { e.preventDefault(); e.stopPropagation(); closeQpInfo(true); } }, true);
addEventListener('scroll', () => { if (qpInfoPop && !qpInfoPop.hidden && qpInfoFor) { if (qpInfoFor.getBoundingClientRect().bottom < 0) closeQpInfo(); else placeQpInfo(); } }, { passive: true });
addEventListener('resize', () => { if (qpInfoPop && !qpInfoPop.hidden && qpInfoFor) placeQpInfo(); });
// P toggles Quick preview anywhere (not while typing, in a dialog, or with a modifier key).
document.addEventListener('keydown', e => {
  if (e.key !== 'p' && e.key !== 'P') return;
  if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
  const t = e.target; if (t?.closest?.('input,textarea,select,[contenteditable=""],[contenteditable=true],dialog[open]') || document.querySelector('dialog[open]')) return;
  e.preventDefault(); setQuickPreview(!quickPreviewOn(), { announce: true });
});
document.documentElement.classList.toggle('qp-on', quickPreviewOn());
// Sticky Quick preview (t89u): once the page's own toggle scrolls out of view, a copy floats at the top right so it
// stays reachable on long pages. Both buttons share data-action, so setQuickPreview keeps them in sync.
let qpFloat = null, qpRaf = 0;
export function syncQuickPreviewFloat() {
  qpRaf = 0;
  const own = [...document.querySelectorAll('#app .qp-toggle')];
  const gone = own.length > 0 && own.every(b => { const r = b.getBoundingClientRect(); return r.bottom < 4 || (!r.width && !r.height); });
  if (!gone && !qpFloat) return;
  if (!qpFloat) {
    qpFloat = document.createElement('div'); qpFloat.id = 'qp-float'; qpFloat.className = 'qp-float'; qpFloat.hidden = true;
    qpFloat.innerHTML = quickPreviewToggle(); document.body.append(qpFloat);
  }
  if (qpFloat.hidden === gone) { qpFloat.querySelector('button').setAttribute('aria-pressed', String(quickPreviewOn())); qpFloat.hidden = !gone; }
  if (qpInfoFor && (!qpInfoFor.isConnected || qpInfoFor.closest('[hidden]'))) closeQpInfo();
  document.documentElement.style.setProperty('--qp-bar', qpFloat && !qpFloat.hidden ? `${qpFloat.getBoundingClientRect().height}px` : '0px');
}
const qpSchedule = () => { if (!qpRaf) qpRaf = requestAnimationFrame(syncQuickPreviewFloat); };
addEventListener('scroll', qpSchedule, { passive: true }); addEventListener('resize', qpSchedule);
/** Note HTML -> plain text with its paragraphs and line breaks kept (never inserted as HTML). */
export function noteText(notes) {
  if (!notes) return '';
  if (!notes.html) return String(notes.text || '');
  const body = new DOMParser().parseFromString(String(notes.html), 'text/html').body;
  body.querySelectorAll('br').forEach(b => b.replaceWith('\n'));
  body.querySelectorAll('li').forEach(li => li.prepend('• '));
  body.querySelectorAll('li,tr').forEach(el => el.append('\n'));
  body.querySelectorAll('p,div,h1,h2,h3,h4,blockquote,pre,ul,ol,table').forEach(el => el.append('\n\n'));
  return body.textContent.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
// ---- Quick preview popover (t49u … t90u) ----
// Two ways to see one: with the mode on, hovering (or keyboard-focusing) a tile shows a transient preview that never
// blocks a click (any press dismisses it at once and the click carries on). The 👁 button on any tile with notes
// or a key highlight opens the same preview kept open (pinned), mode on or off: it scrolls, steps through entries
// (‹ › or ←/→), opens the entry, and closes with × or Esc. On touch screens the preview is a bottom sheet.
let qpEl = null, qpFor = null, qpTimer = 0, qpHideTimer = 0, qpMuted = null, qpPinned = false, qpReturn = null; // qpMuted: tile clicked while previewing; no re-show until the pointer leaves it (t66u)
const touchUI = () => matchMedia('(hover:none)').matches;
const hasPreview = entry => !!(String(entry?.highlight || '').trim() || noteText(entry?.notes));
/** 👁 per-tile preview button (t90u): only on tiles with something to preview; always there, quiet until hover/focus. */
export const peekHTML = entry => entry && hasPreview(entry) ? `<span class="qp-peek" role="button" tabindex="0" data-qp-peek aria-label="Preview notes for ${esc(entry.title)}" title="Preview notes (stays open)">${EYE}</span>` : '';
function qpPanel() {
  if (qpEl) return qpEl;
  qpEl = document.createElement('div');
  qpEl.id = 'quick-preview'; qpEl.className = 'qp-pop'; qpEl.hidden = true;
  qpEl.addEventListener('mouseenter', () => clearTimeout(qpHideTimer));
  qpEl.addEventListener('mouseleave', () => { if (!qpPinned) scheduleHide(); });
  qpEl.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { if (e.target.closest('.qp-body')) return; e.preventDefault(); stepPreview(e.key === 'ArrowRight' ? 1 : -1); }
  });
  document.body.append(qpEl);
  return qpEl;
}
export function hideQuickPreview() {
  clearTimeout(qpTimer); const refocus = qpPinned && qpReturn && qpEl?.contains(document.activeElement);
  if (qpEl) { qpEl.hidden = true; qpEl.classList.remove('pinned', 'sheet', 'side'); }
  qpFor = null; qpPinned = false;
  if (refocus && qpReturn.isConnected) qpReturn.focus({ preventScroll: true });
  qpReturn = null;
}
const scheduleHide = () => { clearTimeout(qpHideTimer); qpHideTimer = setTimeout(hideQuickPreview, 180); };
const previewRows = () => [...document.querySelectorAll('#app .event[data-id], #app .entry-row[data-id]')].filter(r => hasPreview(S.entryById(store.doc, r.dataset.id)));
function stepPreview(dir) {
  const rows = previewRows(), i = rows.indexOf(qpFor); if (i < 0 || !rows.length) return;
  const next = rows[(i + dir + rows.length) % rows.length];
  next.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  showQuickPreview(next, { pinned: true, keepFocus: true });
}
function placePreview(el, row, sheet) {
  if (sheet) { // keep the tapped tile in view above the sheet
    el.style.left = el.style.top = el.style.width = '';
    const r = row.getBoundingClientRect(), sheetTop = window.innerHeight - el.offsetHeight;
    if (r.bottom > sheetTop - 8) window.scrollBy({ top: Math.min(r.bottom - sheetTop + 12, Math.max(0, r.top - 12)), behavior: 'auto' });
    return;
  }
  const r = row.getBoundingClientRect(), vw = document.documentElement.clientWidth, vh = window.innerHeight;
  // Wide layouts: beside the tile, over its right-hand side, so the tile's title and details and the tiles above and
  // below stay readable. Narrower: under the tile (or above when there is more room there), never over the tile.
  const side = r.width >= 1100;
  el.classList.toggle('side', side);
  const w = side ? Math.min(560, Math.max(500, Math.round(r.width * 0.44))) : Math.min(600, vw - 24);
  el.style.width = `${w}px`;
  const h = el.offsetHeight;
  let left, top;
  if (side) { left = r.right - w - 8; top = Math.max(12, Math.min(r.top, vh - h - 12)); }
  else {
    left = Math.max(12, Math.min(r.left + 24, vw - w - 12));
    const below = vh - r.bottom, above = r.top;
    top = below >= h + 12 || below >= above ? r.bottom + 6 : Math.max(12, r.top - h - 6);
  }
  el.style.left = `${left + window.scrollX}px`; el.style.top = `${top + window.scrollY}px`;
}
function showQuickPreview(row, { pinned = false, keepFocus = false } = {}) {
  const entry = S.entryById(store.doc, row.dataset.id); if (!entry) return;
  const hl = String(entry.highlight || '').trim(), notes = noteText(entry.notes), files = attachmentInfo(entry.attachments);
  const sheet = touchUI(); pinned = pinned || sheet;
  const rows = pinned ? previewRows() : [], i = rows.indexOf(row);
  const el = qpPanel();
  el.innerHTML = `<div class="qp-head"><p class="qp-title"></p>${pinned ? `<span class="qp-nav">${rows.length > 1 && i >= 0 ? `<button type="button" class="qp-btn" data-qp-prev aria-label="Previous entry with notes">‹</button><span class="qp-pos">${i + 1} of ${rows.length}</span><button type="button" class="qp-btn" data-qp-next aria-label="Next entry with notes">›</button>` : ''}<button type="button" class="qp-btn qp-close" data-qp-close aria-label="Close preview">×</button></span>` : ''}</div>`
    + `<div class="qp-body" tabindex="${pinned ? 0 : -1}">${hl ? '<div class="qp-hl"><b>★ Key highlight</b><div class="qp-text"></div></div>' : ''}${notes ? '<div class="qp-notes"><b>Notes</b><div class="qp-text"></div></div>' : ''}${!hl && !notes ? '<p class="qp-empty">No notes or key highlight on this entry.</p>' : ''}${files.total ? `<p class="qp-files">📎 ${esc(files.hint)}</p>` : ''}</div>`
    + `<p class="qp-open-row">${pinned ? '' : '<span class="qp-hint">Click the entry to open it · 👁 keeps a preview open · P turns previews off</span>'}<button type="button" class="qp-open" data-qp-open>Open entry ›</button></p>`;
  el.querySelector('.qp-title').textContent = entry.title;
  if (hl) el.querySelector('.qp-hl .qp-text').textContent = hl;
  if (notes) el.querySelector('.qp-notes .qp-text').textContent = notes;
  el.setAttribute('role', pinned ? 'dialog' : 'tooltip'); el.setAttribute('aria-label', `Preview: ${entry.title}`);
  el.classList.toggle('pinned', pinned); el.classList.toggle('sheet', sheet);
  el.classList.remove('qp-in'); void el.offsetWidth; el.classList.add('qp-in');
  el.hidden = false; qpFor = row; qpPinned = pinned;
  row.closest('#app')?.querySelectorAll('.qp-current').forEach(x => x.classList.remove('qp-current')); if (pinned) row.classList.add('qp-current');
  placePreview(el, row, sheet);
  const body = el.querySelector('.qp-body'); el.classList.toggle('clipped', !pinned && body.scrollHeight > body.clientHeight + 2);
  if (pinned && !keepFocus && !sheet) el.querySelector('[data-qp-next], [data-qp-close]')?.focus({ preventScroll: true });
  else if (pinned && keepFocus) (el.querySelector(keepFocus === true ? '[data-qp-next]' : keepFocus) || el.querySelector('[data-qp-close]'))?.focus({ preventScroll: true });
}
const clearCurrent = () => document.querySelectorAll('.qp-current').forEach(x => x.classList.remove('qp-current'));
const qpRow = t => t?.closest?.('.event[data-id], .entry-row[data-id]');
document.addEventListener('mouseover', e => {
  if (!quickPreviewOn() || qpPinned) return;
  const row = qpRow(e.target); if (!row) return;
  if (e.target.closest('[data-gallery]')) { clearTimeout(qpTimer); if (qpFor) hideQuickPreview(); return; } // 📎 gallery wins (t53u)
  clearTimeout(qpHideTimer);
  if (row === qpFor || row === qpMuted) return;
  clearTimeout(qpTimer); qpTimer = setTimeout(() => showQuickPreview(row), 220);
});
// Touch: the compatibility mouseout a tap can fire must not close the preview it just opened (taps elsewhere do).
document.addEventListener('mouseout', e => { if (!quickPreviewOn() || lastPointer === 'touch' || qpPinned) return; const row = qpRow(e.target); if (row && !row.contains(e.relatedTarget)) { if (row === qpMuted) qpMuted = null; clearTimeout(qpTimer); if (qpFor) scheduleHide(); } });
document.addEventListener('focusin', e => { if (qpPinned) { if (!qpEl?.contains(e.target) && !e.target.closest?.('[data-qp-peek]') && e.target.matches?.(':focus-visible')) { clearCurrent(); hideQuickPreview(); } return; } if (!quickPreviewOn()) return; const row = qpRow(e.target); if (row && row.matches(':focus-visible')) showQuickPreview(row); else if (!qpEl?.contains(e.target)) hideQuickPreview(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && qpEl && !qpEl.hidden) { clearCurrent(); hideQuickPreview(); } });
document.addEventListener('keydown', e => { // 👁 by keyboard: Enter or Space opens the kept-open preview without opening the entry
  const peek = e.target.closest?.('[data-qp-peek]'); if (!peek || (e.key !== 'Enter' && e.key !== ' ')) return;
  e.preventDefault(); e.stopPropagation(); const row = qpRow(peek); qpReturn = peek; showQuickPreview(row, { pinned: true });
}, true);
window.addEventListener('scroll', () => { if (qpFor && !qpPinned) hideQuickPreview(); }, { passive: true });
// Touch / iPad: with Quick preview on, the first tap on a tile shows its preview; tapping the same
// tile again (or "Open entry" in the preview) opens it; a tap anywhere else dismisses the preview.
let lastPointer = 'mouse', qpBypass = false;
document.addEventListener('pointerdown', e => {
  lastPointer = e.pointerType || 'mouse';
  if (qpEl && qpEl.contains(e.target)) return; // pressing inside a kept-open preview keeps it
  // Mouse/pen (t66u): any press dismisses the preview at once, with no fade, and the click carries on
  // to whatever is underneath (the popover itself lets clicks through on hover screens), so a click on
  // the tile opens the entry. That tile stays quiet until the pointer leaves it and comes back.
  if (lastPointer !== 'touch' && (quickPreviewOn() || qpPinned) && !e.target.closest?.('[data-qp-peek]')) { const row = qpRow(e.target); qpMuted = row || qpFor || null; clearTimeout(qpTimer); clearTimeout(qpHideTimer); if (qpFor) { clearCurrent(); hideQuickPreview(); } }
}, true);
document.addEventListener('keydown', () => { lastPointer = 'mouse'; }, true);
document.addEventListener('click', e => {
  if (agEl && agEl.contains(e.target)) { if (e.target.closest('[data-action=view-file]')) setTimeout(hideGallery, 0); return; }
  const clip = e.target.closest?.('[data-gallery]');
  if (clip && lastPointer !== 'mouse') { e.preventDefault(); e.stopPropagation(); hideQuickPreview(); if (agFor === clip) hideGallery(); else showGallery(clip); return; }
  hideGallery();
  const peek = e.target.closest?.('[data-qp-peek]');
  if (peek) { // 👁: open (or close again) the kept-open preview for this tile; never opens the entry
    e.preventDefault(); e.stopPropagation(); const row = qpRow(peek);
    if (qpPinned && qpFor === row) { clearCurrent(); hideQuickPreview(); } else { qpReturn = peek; qpMuted = null; showQuickPreview(row, { pinned: true, keepFocus: lastPointer === 'mouse' ? '[data-qp-close]' : false }); }
    return;
  }
  if (qpEl && qpEl.contains(e.target)) {
    const open = e.target.closest('[data-qp-open]');
    if (open && qpFor) { const row = qpFor; clearCurrent(); hideQuickPreview(); qpBypass = true; try { row.click(); } finally { qpBypass = false; } return; }
    if (e.target.closest('[data-qp-close]')) { clearCurrent(); hideQuickPreview(); return; }
    if (e.target.closest('[data-qp-next]')) return stepPreview(1);
    if (e.target.closest('[data-qp-prev]')) return stepPreview(-1);
    return;
  }
  const row = qpRow(e.target);
  if (!qpBypass && quickPreviewOn() && row && lastPointer !== 'mouse' && row !== qpFor && !e.target.closest('dialog')) {
    e.preventDefault(); e.stopPropagation(); clearTimeout(qpTimer); showQuickPreview(row); return;
  }
  clearCurrent(); hideQuickPreview();
}, true);

// ---- 📎 gallery (t53u): hover (or tap on touch) the attachment icon for thumbnails, 3 at a time ----
// Images show as thumbnails; PDFs as a PDF tile with the file name (no PDF renderer is bundled).
// More than 3: ‹ › chevrons and horizontal scroll with snap. Clicking a thumbnail opens the file.
let agEl = null, agFor = null, agTimer = 0, agHide = 0;
function galleryFiles(key) {
  const [kind, id] = String(key).split(':'), doc = store.doc;
  if (kind === 'entry') return S.entryById(doc, id)?.attachments || [];
  if (kind === 'condition') { const c = doc.conditions.find(x => x.id === id); const all = [...(c?.attachments || []), ...doc.entries.filter(e => e.conditionId === id).flatMap(e => e.attachments || [])]; return [...new Map(all.map(a => [a.id, a])).values()]; }
  return [];
}
const isPdf = a => a.kind === 'pdf' || /\.pdf$/i.test(a.id || '');
function agPanel() {
  if (agEl) return agEl;
  agEl = document.createElement('div'); agEl.id = 'att-gallery'; agEl.className = 'ag-pop'; agEl.hidden = true; agEl.setAttribute('role', 'dialog'); agEl.setAttribute('aria-label', 'Attachments');
  agEl.addEventListener('mouseenter', () => clearTimeout(agHide));
  agEl.addEventListener('mouseleave', () => { if (lastPointer === 'mouse') scheduleGalleryHide(); });
  agEl.addEventListener('click', e => { const b = e.target.closest('[data-ag-dir]'); if (!b) return; e.preventDefault(); e.stopPropagation(); const tr = agEl.querySelector('.ag-track'); tr.scrollBy({ left: Number(b.dataset.agDir) * tr.clientWidth, behavior: 'smooth' }); });
  document.body.append(agEl);
  return agEl;
}
const scheduleGalleryHide = () => { clearTimeout(agHide); agHide = setTimeout(hideGallery, 200); };
export function hideGallery() { clearTimeout(agTimer); if (agEl) agEl.hidden = true; agFor = null; }
function agChevrons() {
  if (!agEl) return; const tr = agEl.querySelector('.ag-track'); if (!tr) return;
  const prev = agEl.querySelector('[data-ag-dir="-1"]'), next = agEl.querySelector('[data-ag-dir="1"]');
  if (prev) prev.disabled = tr.scrollLeft <= 2;
  if (next) next.disabled = tr.scrollLeft + tr.clientWidth >= tr.scrollWidth - 2;
}
function showGallery(icon) {
  const files = galleryFiles(icon.dataset.gallery); if (!files.length) return;
  const el = agPanel(), more = files.length > 3;
  el.innerHTML = `<div class="ag-head"><b>${esc(plural(files.length, 'attachment'))}</b>${more ? '<span class="ag-hint">scroll for more</span>' : ''}</div><div class="ag-body">${more ? '<button type="button" class="ag-nav" data-ag-dir="-1" aria-label="Previous attachments">‹</button>' : ''}<div class="ag-track">${files.map(a => `<button type="button" class="ag-item" data-action="view-file" data-id="${esc(a.id)}" data-name="${esc(a.name)}" data-kind="${isPdf(a) ? 'pdf' : 'image'}" title="Open ${esc(a.name)}">${isPdf(a) ? pdfThumbHTML(a.id, '<span class="ag-pdf" aria-hidden="true">PDF</span>') : `<img src="${esc(imageURL(a.id))}" alt="" loading="lazy">`}<span class="ag-name">${esc(a.name)}</span></button>`).join('')}</div>${more ? '<button type="button" class="ag-nav" data-ag-dir="1" aria-label="More attachments">›</button>' : ''}</div>`;
  el.hidden = false; agFor = icon;
  el.querySelector('.ag-track').addEventListener('scroll', agChevrons, { passive: true }); agChevrons();
  const r = icon.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
  const left = Math.max(12, Math.min(r.left - 20, window.innerWidth - w - 12));
  const top = window.innerHeight - r.bottom >= h + 12 ? r.bottom + 6 : Math.max(12, r.top - h - 6);
  el.style.left = `${left + window.scrollX}px`; el.style.top = `${top + window.scrollY}px`;
}
document.addEventListener('mouseover', e => {
  if (lastPointer !== 'mouse') return;
  const icon = e.target.closest?.('[data-gallery]');
  if (icon) { clearTimeout(agHide); if (icon !== agFor) { clearTimeout(agTimer); agTimer = setTimeout(() => showGallery(icon), 150); } return; }
  if (agFor && !agEl?.contains(e.target)) { clearTimeout(agTimer); scheduleGalleryHide(); }
});
document.addEventListener('mouseout', e => { const icon = e.target.closest?.('[data-gallery]'); if (icon && !icon.contains(e.relatedTarget)) clearTimeout(agTimer); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && agEl && !agEl.hidden) hideGallery(); });
window.addEventListener('scroll', () => { if (agFor) hideGallery(); }, { passive: true });

/** Tips (t79u), e.g. "You have until Feb 3, 2027 to appeal.", from the entry's own dates. */
const TIP_ICON = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/></svg>';
export function tipHTML(entry, { block = false } = {}) {
  if (!entry) return '';
  return S.tipsFor(store.doc, entry).map(t => `<span class="entry-tip tip-${esc(t.id)}${t.past ? ' past' : ''}${block ? ' block' : ''}" data-tip="${esc(t.id)}">${TIP_ICON}<span class="skip">Tip: </span>${esc(t.text)}</span>`).join('');
}
/** Tags on their own line under the meta row (t83u), so nothing in the meta row can push them around. */
const tagLine = entry => { const t = entry ? tagsFor(entry) : []; return t.length ? `<span class="tile-tags">${t.map(tagChip).join('')}</span>` : ''; };
/** Tips on their own quiet line (t83u). */
const tipLine = entry => { const h = tipHTML(entry); return h ? `<span class="tile-tips">${h}</span>` : ''; };
/** Tile layout (t85u): title + attachment icons on one line; a calm control cluster (date status, document) at the
 *  head of a quiet "what it is" line; free-text details on their own muted line (clamped to 2 lines; the full text
 *  is in the entry and read with the tile); then tags; then tips. Nothing changes size on hover or focus. */
const tileHead = (title, ic, flag = '') => `<span class="tile-head"><strong>${title}</strong>${flag}${ic.html}</span>`;
const stGroup = entry => entry ? `<span class="st-group">${depHTML(entry)}${docStateHTML(entry)}${peekHTML(entry)}</span>` : ''; // the tile's controls: date status, document, 👁 preview
/** Problem badge with the same chevron as a condition status. The chevron opens Resolve underneath. */
export function problemFlagHTML(entry, type) {
  if (!entry || !S.typeHasProblem(type)) return '';
  const on = S.problemResolved(entry), when = on ? S.formatDate(S.resolutionOf(entry).resolvedOn) : '';
  const aria = on ? `Resolved ${when}. Change the resolution` : 'Problem. Open Resolve';
  return `<span class="badge status-toggle prob problem-toggle ${on ? 'resolved is-resolved' : 'problem is-problem'}" role="button" tabindex="0" data-problem="${esc(entry.id)}" aria-haspopup="dialog" aria-expanded="false" aria-label="${esc(aria)}" title="${on ? 'Change how this was resolved' : 'Resolve'}">${on ? 'Resolved' : 'Problem'}${when ? `<small>${esc(when)}</small>` : ''}</span>`;
}
const detailLine = bits => bits.length ? `<span class="tile-details">${bits.map(b => `<span>${esc(b)}</span>`).join('')}</span>` : '';
export function eventRow(ev, { showCondition = true, compact = false } = {}) {
  const doc = store.doc, type = S.typeById(doc, ev.typeId), entry = S.entryById(doc, ev.entryId);
  // An authorization period sits at its start date as "–Nov 4"; the hyphen expands the range (t76u).
  const span = ev.span && entry ? S.spanFor(type, entry) : null;
  const right = span ? spanHTML(doc, entry, span, { mark: ev.spanMark || '' }) : relLabel(ev.date, { time: eventTime(entry, ev) });
  const dep = (entry?.dependency ? `; date status ${S.dependencyOf(entry).label}` : '') + (entry?.docState ? `; document ${S.docStateOf(entry).label}` : '');
  const tips = entry ? S.tipsFor(doc, entry).map(t => `; tip: ${t.text}`).join('') : '';
  const ic = entryIcons(entry);
  const head = ev.spawn ? `Reminder, ${ev.label}` : (ev.spanMark ? ev.label : (span ? 'Authorization period' : ev.label));
  const noteBit = ev.spawnNote ? `; ${ev.spawnNote}` : '';
  const probBit = S.typeHasProblem(type) ? (S.problemResolved(entry) ? `; resolved ${S.formatDate(S.resolutionOf(entry).resolvedOn)}` : '; problem') : '';
  const label = `${head}: ${ev.title}, ${S.formatDate(ev.date)}${span?.end ? ` to ${S.formatDate(span.end)}` : ''}${noteBit}${dep}${tips}${probBit}${ic.label ? `; ${ic.label}` : ''}`, desc = ic.ids.length ? ` aria-describedby="${ic.ids.join(' ')}"` : '';
  const fieldLabel = ev.spawn ? `Reminder · ${ev.label}` : (ev.spanMark && !ev.primary ? ev.label : (ev.primary ? type.singular : ev.label));
  const attn = S.eventNeedsAttention(doc, ev);
  const attnHTML = attn ? `<span class="attn-chip">${WARN}Needs attention</span>` : '';
  const attnLabel = attn ? `${label}; needs attention` : label;
  const spawnAttr = ev.spawn ? ` data-spawn="${esc(ev.spawnId)}"` : '';
  const cls = `event${compact ? ' compact' : ''}${ev.spawn ? ' spawn-event' : ''}${attn ? ' needs-attention' : ''}`;
  const noteMeta = compact && ev.spawnNote ? `<span class="spawn-note">${esc(ev.spawnNote)}</span>` : '';
  const bits = entry ? entrySummary(entry, type) : [];
  const details = ev.spawnNote ? [ev.spawnNote, ...bits].slice(0, 2) : bits.slice(0, 2);
  const prob = problemFlagHTML(entry, type);
  if (compact) return `<li><button type="button" class="${cls}" data-action="open-entry" data-id="${esc(ev.entryId)}"${spawnAttr} aria-label="${esc(attnLabel)}"${desc}>${dateBlock(ev.date)}<span class="event-main">${tileHead(`${typeBadge(type, 'sm')} ${esc(ev.title)}`, ic, prob)}<span class="meta">${stGroup(entry)}<span class="event-field">${esc(fieldLabel)}</span>${noteMeta}${attnHTML}</span>${tipLine(entry)}</span>${right}</button></li>`;
  return `<li><button type="button" class="${cls}" data-action="open-entry" data-id="${esc(ev.entryId)}"${spawnAttr} aria-label="${esc(attnLabel)}"${desc}>${dateBlock(ev.date)}${typeBadge(type)}<span class="event-main">${tileHead(esc(ev.title), ic, prob)}<span class="meta">${stGroup(entry)}<span class="event-field">${esc(fieldLabel)}</span>${showCondition ? `<span class="meta-cond">${esc(conditionName(ev.conditionId))}</span>` : ''}${hhChip(entry)}${attnHTML}</span>${detailLine(details)}${tagLine(entry)}${tipLine(entry)}</span>${right}</button></li>`;
}
export function entryRow(entry) {
  const doc = store.doc, type = S.typeById(doc, entry.typeId), date = S.primaryDate(type, entry);
  const ic = entryIcons(entry);
  // The soonest future date (e.g. "Valid until", "Deadline") says more than a past primary date.
  const nextEv = S.entryEvents(doc, entry, { spans: false }).filter(e => e.date >= S.today()).sort((a, b) => a.date.localeCompare(b.date))[0];
  const span = S.spanFor(type, entry);
  const rel = span ? spanHTML(doc, entry, span) : nextEv ? `<span class="rel-wrap">${nextEv.primary ? '' : `<small>${esc(nextEv.label)}</small>`}${relLabel(nextEv.date, { time: eventTime(entry, nextEv) })}</span>` : date ? relLabel(date, { time: eventTime(entry, { primary: true }) }) : '';
  return `<li><button type="button" class="entry-row" data-action="open-entry" data-id="${esc(entry.id)}"${ic.ids.length ? ` aria-describedby="${ic.ids.join(' ')}"` : ''}>${typeBadge(type)}<span class="entry-main">${tileHead(esc(entry.title), ic, problemFlagHTML(entry, type))}<span class="meta">${stGroup(entry)}${!span && date && nextEv && !nextEv.primary ? `<span class="meta-date">${esc(S.formatDate(date))}</span>` : ''}${hhChip(entry)}</span>${detailLine(entrySummary(entry, type))}${tagLine(entry)}${tipLine(entry)}</span>${rel}</button></li>`;
}
export function typeChip(type, count, pressed, action) {
  return `<button type="button" class="chip" data-action="${action}" data-id="${esc(type.id)}" aria-pressed="${pressed}">${typeBadge(type, 'sm')}${esc(type.name)}<span class="count">${count}</span></button>`;
}
/** Filter chip for a date status or document state (t82u), with the tile's own icon and color. */
export function statusChip(slot, state, count, pressed, action) {
  const cls = slot === 'doc' ? 'docst' : 'dep', icon = slot === 'doc' ? docIcon(state.id) : depIcon(state.id);
  return `<button type="button" class="chip status-chip${count ? '' : ' zero'}" data-action="${action}" data-id="${esc(state.id)}" aria-pressed="${pressed}" title="${esc(state.help)}"><span class="st ${cls} ${cls}-${esc(state.id)}" aria-hidden="true"><span class="st-btn">${icon}</span></span>${esc(state.label)}<span class="count">${count}</span></button>`;
}
export function tagFilterChip(tag, count, pressed, action) {
  return `<button type="button" class="chip text-only" data-action="${action}" data-id="${esc(tag.id)}" aria-pressed="${pressed}"><span class="tag" style="--tag-color:${esc(tag.color)}"><i aria-hidden="true"></i>${esc(S.tagDisplayLabel(store.doc, tag))}</span><span class="count">${count}</span></button>`;
}

// ---- home health countdown -------------------------------------------------------------------
const WARN = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17v.5"/></svg>';
/** Compact "2 of 5 left" chip for list rows; null when the entry is not a home health authorization. */
export function hhChip(entry) {
  if (entry.typeId !== S.HH.auth) return '';
  const u = S.authUsage(store.doc, entry);
  if (u.state === 'superseded') return '<span class="hh-chip state-superseded">Continued</span>';
  return `<span class="hh-chip state-${u.state}">${u.attention ? WARN : ''}${u.left} of ${u.authorized} left${u.state === 'awaiting' ? ' · awaiting approval' : ''}</span>`;
}
/** Countdown panel: big count, a bar of used visits, the warning, and the visits that did not count. */
export function hhPanel(entry, { compact = false, showCondition = true } = {}) {
  const u = S.authUsage(store.doc, entry), msg = S.authMessage(u);
  const pct = u.authorized ? Math.min(100, Math.round((u.used / u.authorized) * 100)) : 0;
  const missed = Object.entries(u.notCounted);
  const title = compact ? `<button type="button" class="link hh-title" data-action="open-entry" data-id="${esc(entry.id)}">${esc(entry.title)}</button>${showCondition ? `<small class="muted">${esc(conditionName(entry.conditionId))}</small>` : ''}` : '';
  return `<div class="hh-panel state-${u.state}${compact ? ' compact' : ''}">${title}
    <p class="hh-count"><b>${u.left}</b> of ${u.authorized} authorized visit${u.authorized === 1 ? '' : 's'} left</p>
    <div class="hh-bar" role="img" aria-label="${u.used} of ${u.authorized} authorized visits used"><span style="width:${pct}%"></span></div>
    <p class="fine hh-used">${plural(u.used, 'completed visit')} counted${entry.values?.end ? ` · ends ${relLabel(entry.values.end)}` : ''}</p>
    ${msg ? `<p class="hh-alert" role="${u.attention ? 'alert' : 'status'}">${u.attention ? WARN : ''}${esc(msg)}</p>` : ''}
    ${!compact && missed.length ? `<p class="fine hh-missed"><b>Not counted:</b> ${missed.map(([o, n]) => `${esc(o)} (${n})`).join(', ')}</p>` : ''}</div>`;
}

// ---- dialogs ---------------------------------------------------------------
export const editor = () => document.querySelector('#editor');
export function openDialog(html, bind = () => {}, { el = editor() } = {}) {
  el.innerHTML = html;
  el.dataset.dirty = '';
  if (!el.open) el.showModal();
  bind(el);
  el.querySelector('[autofocus]')?.focus();
  return el;
}
export function closeDialog(el = editor()) { if (el.open) el.close(); el.innerHTML = ''; }
export function dialogHead(title, eyebrow = '', badge = '') {
  return `<div class="dialog-head">${badge}<div>${eyebrow ? `<p class="eyebrow">${esc(eyebrow)}</p>` : ''}<h2 id="dialog-title">${esc(title)}</h2></div><button type="button" class="close" data-close aria-label="Close">✕ Close</button></div>`;
}
document.addEventListener('click', e => { const c = e.target.closest('[data-close]'); if (c) closeDialog(c.closest('dialog')); });

// ---- every dialog: unsaved-edit guard for Esc and for a click outside the box (t46u) -------
// A form edit marks the dialog dirty; closing it with Esc or a backdrop click then asks first.
// A backdrop close needs the press AND the release outside the box, so a text selection dragged
// from inside the dialog to outside never closes it.
const outsideBox = (el, e) => { const r = el.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
const discardOk = el => el.dataset.dirty !== '1' || confirm('Discard your unsaved changes?');
document.addEventListener('input', e => { const d = e.target.closest?.('dialog'); if (d && e.target.closest('form')) d.dataset.dirty = '1'; }, true);
document.addEventListener('change', e => { const d = e.target.closest?.('dialog'); if (d && e.target.closest('form')) d.dataset.dirty = '1'; }, true);
document.addEventListener('cancel', e => { const d = e.target; if (d.tagName === 'DIALOG' && !discardOk(d)) e.preventDefault(); }, true);
document.addEventListener('close', e => { if (e.target.tagName === 'DIALOG') e.target.dataset.dirty = ''; }, true);
let pressedOutside = null;
document.addEventListener('pointerdown', e => { const d = e.target.tagName === 'DIALOG' ? e.target : null; pressedOutside = d && d.open && outsideBox(d, e) ? d : null; }, true);
document.addEventListener('click', e => {
  const d = pressedOutside; pressedOutside = null;
  if (!d || e.target !== d || !outsideBox(d, e) || !d.open) return;
  if (discardOk(d)) closeDialog(d);
}, true);
