// Queued page (#/queued): tasks to get done, grouped into sections, each with an optional cycle in
// days (repeat, once, or none). Late tasks turn red, are counted in a banner and on the nav link.
// The rules live in js/queue.js; this file only draws the page and its dialogs.
import * as S from './schema.js';
import * as Q from './queue.js';
import { store, save, put, remove } from './store.js';
import { esc, plural, openDialog, closeDialog, dialogHead, condNameHTML, condOptionAttrs } from './ui.js';

const COLLAPSE_KEY = 'appts-queue-collapsed';
const ARCHIVED = '__archived';
let menuFor = '';

function collapsed() { try { return JSON.parse(localStorage.getItem(COLLAPSE_KEY) || '{}') || {}; } catch { return {}; } }
function isCollapsed(id) { const c = collapsed(); return id === ARCHIVED ? c[id] !== false : !!c[id]; }
function setCollapsed(id, value) { const c = collapsed(); c[id] = value; try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify(c)); } catch { /* private mode */ } }

const ICON = {
  late: '<svg class="q-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.5"/></svg>',
  check: '<svg class="q-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  repeat: '<svg class="q-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h12"/><path d="M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/></svg>',
  once: '<svg class="q-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M8 3v4M16 3v4M3.5 10h17"/></svg>',
  none: '<svg class="q-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 12h14"/></svg>',
  chevron: '<svg class="q-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
};

/** Late count for the nav link. */
export const lateCount = () => store.doc ? Q.lateTasks(store.doc).length : 0;

// ---- page -------------------------------------------------------------------------------
export function renderQueued() {
  const doc = store.doc, on = S.today(), groups = Q.grouped(doc, on), arch = Q.archived(doc), late = Q.lateTasks(doc, on);
  const live = groups.flatMap(g => g.items), dueToday = live.filter(q => Q.status(q, on).kind === 'today').length;
  const heading = `<div class="page-heading"><div><p class="eyebrow">Things to get done</p><h1>Queued</h1><p class="muted">Calls, refills, forms, and follow-ups. Give a task a cycle in days and it turns red when it's late. Mark it done and a repeating task starts its next cycle.</p></div>
    <div class="actions"><button type="button" data-action="q-sections">Sections</button><button class="primary" type="button" data-action="q-add">+ Add task</button></div></div>`;
  if (!live.length && !arch.length && !Q.sectionsOf(doc).length) {
    return `${heading}<div class="empty"><h2>Nothing queued yet</h2><p class="muted">Add something you need to keep doing, like “Refill test strips” every 30 days, or something to do once, like “Send the appeal form” in 10 days.</p><button class="primary" type="button" data-action="q-add">+ Add your first task</button></div>`;
  }
  const summary = `<p class="q-summary">${plural(live.length, 'task')}${late.length ? ` · <strong class="q-sum-late">${late.length} late</strong>` : ''}${dueToday ? ` · ${dueToday} due today` : ''}${arch.length ? ` · ${arch.length} archived` : ''}</p>`;
  const banner = late.length ? `<div class="q-late-banner" role="status">${ICON.late}<p><strong>${late.length} late:</strong> ${late.map(q => `<button type="button" class="link" data-action="q-jump" data-id="${esc(q.id)}">${esc(q.title)}</button>`).join(', ')}</p></div>` : '';
  // Default is hidden when empty once other sections exist; sections you made always show.
  const sections = groups.filter(g => g.section.id || g.items.length || groups.length === 1).map(g => sectionHTML(g.section.id, g.section.name, g.items, on)).join('');
  const archivedHTML = arch.length ? sectionHTML(ARCHIVED, 'Archived', arch, on, { archived: true }) : '';
  return `${heading}${summary}${banner}${sections}${archivedHTML}`;
}

function sectionHTML(id, name, items, on, { archived = false } = {}) {
  const key = id || 'default', open = !isCollapsed(id || 'default'), late = archived ? 0 : items.filter(q => Q.isLate(q, on)).length;
  const head = `<h2 class="q-sec-head"><button type="button" data-action="q-collapse" data-id="${esc(key)}" aria-expanded="${open}" aria-controls="q-sec-${esc(key)}">${ICON.chevron}<span class="q-sec-name">${esc(name)}</span><span class="q-sec-count">${items.length}</span>${late ? `<span class="q-sec-late">${late} late</span>` : ''}</button></h2>`;
  const cols = '<div class="q-cols" aria-hidden="true"><span>Task</span><span>Last done</span><span>Next</span><span></span></div>';
  const body = items.length
    ? `${cols}<ul class="q-list" aria-label="${esc(name)} tasks">${items.map(q => rowHTML(q, on, archived)).join('')}</ul>`
    : '<p class="fine q-empty">No tasks in this section yet.</p>';
  const add = archived ? '' : `<button type="button" class="q-add-here" data-action="q-add" data-id="${esc(id)}">+ Add to ${esc(name)}</button>`;
  return `<section class="q-section${archived ? ' is-archived' : ''}" aria-label="${esc(name)}">${head}<div id="q-sec-${esc(key)}" class="q-sec-body"${open ? '' : ' hidden'}>${body}${add}</div></section>`;
}

function rowHTML(q, on, archived) {
  const s = Q.status(q, on), last = Q.lastDone(q), cond = q.conditionId ? store.doc.conditions.find(c => c.id === q.conditionId) : null;
  const cycleIcon = ICON[q.cycle] || ICON.none;
  const condHTML = cond ? `<a class="q-cond" href="#/c/${esc(cond.id)}" style="--cond-color:${esc(cond.color)}"${condOptionAttrs(cond)}>${condNameHTML(cond)}</a>` : '';
  const shown = archived ? Q.status({ ...q, archived: false }, on) : s;
  const pillKind = archived ? 'archived' : s.kind;
  const pill = `<span class="q-pill is-${pillKind}">${pillKind === 'late' ? ICON.late : pillKind === 'complete' ? ICON.check : ''}${esc(archived ? 'Archived' : Q.nextLabel(s))}</span>`;
  const due = shown.due ? `<small class="q-due">${esc(Q.dueText(shown))}</small>` : '';
  const lastHTML = last ? `<time datetime="${esc(Q.localDay(last))}" title="${esc(S.formatDate(Q.localDay(last)))}">${esc(Q.lastLabel(q, on))}</time>` : '<span class="q-never">Never</span>';
  const doneBtn = archived
    ? `<button type="button" class="q-done" data-action="q-restore" data-id="${esc(q.id)}">Restore</button>`
    : s.kind === 'complete' ? '' : `<button type="button" class="q-done${s.kind === 'late' ? ' is-late' : ''}" data-action="q-done" data-id="${esc(q.id)}" aria-label="${esc(`Mark ${q.title} done`)}">${ICON.check}<span>Done</span></button>`;
  const open = menuFor === q.id;
  const menu = `<div class="q-menu"><button type="button" class="q-menu-btn" data-action="q-menu" data-id="${esc(q.id)}" aria-haspopup="menu" aria-expanded="${open}" aria-label="${esc(`More for ${q.title}`)}">⋯</button>
    <div class="q-menu-pop" role="menu"${open ? '' : ' hidden'}>
      <button type="button" role="menuitem" data-action="q-edit" data-id="${esc(q.id)}">Edit…</button>
      ${last ? `<button type="button" role="menuitem" data-action="q-undo" data-id="${esc(q.id)}">Undo last done</button>` : ''}
      ${archived ? `<button type="button" role="menuitem" data-action="q-restore" data-id="${esc(q.id)}">Restore</button>` : `<button type="button" role="menuitem" data-action="q-archive" data-id="${esc(q.id)}">Archive</button>`}
      <button type="button" role="menuitem" class="danger" data-action="q-delete" data-id="${esc(q.id)}">Delete…</button>
    </div></div>`;
  const cls = archived ? ' is-archived' : s.kind === 'late' ? ' is-late' : s.kind === 'today' ? ' is-today' : s.kind === 'complete' ? ' is-complete' : '';
  return `<li class="q-row${cls}" data-q-row="${esc(q.id)}">
    <div class="q-name"><button type="button" class="q-title" data-action="q-edit" data-id="${esc(q.id)}">${esc(q.title)}</button>
      <span class="q-meta"><span class="q-cycle">${cycleIcon}${esc(Q.cycleLabel(q))}</span>${condHTML}</span>${q.note ? `<span class="q-note">${esc(q.note)}</span>` : ''}</div>
    <div class="q-last" data-label="Last done">${lastHTML}</div>
    <div class="q-next" data-label="Next">${pill}${due}</div>
    <div class="q-acts">${doneBtn}${menu}</div></li>`;
}

// ---- actions ----------------------------------------------------------------------------
const taskById = id => (store.doc.queued || []).find(q => q.id === id);
function focusRow(id, sel = '.q-done') {
  const row = document.querySelector(`[data-q-row="${CSS.escape(id)}"]`);
  (row?.querySelector(sel) || row?.querySelector('.q-title'))?.focus({ preventScroll: false });
}
function closeMenu() {
  if (!menuFor) return;
  const id = menuFor; menuFor = '';
  const row = document.querySelector(`[data-q-row="${CSS.escape(id)}"]`);
  row?.querySelector('.q-menu-pop')?.setAttribute('hidden', '');
  row?.querySelector('.q-menu-btn')?.setAttribute('aria-expanded', 'false');
}

export async function queueAction(name, id) {
  if (name !== 'q-menu') closeMenu();
  const q = id ? taskById(id) : null;
  switch (name) {
    case 'q-add': return openTaskForm(null, { sectionId: id || '' });
    case 'q-edit': return q && openTaskForm(q);
    case 'q-sections': return openSectionsDialog();
    case 'q-collapse': {
      const btn = document.querySelector(`[data-action="q-collapse"][data-id="${CSS.escape(id)}"]`), body = document.getElementById(`q-sec-${id}`);
      const open = btn?.getAttribute('aria-expanded') !== 'true';
      setCollapsed(id === ARCHIVED ? ARCHIVED : id, !open);
      btn?.setAttribute('aria-expanded', String(open)); if (body) body.hidden = !open;
      return;
    }
    case 'q-menu': {
      const was = menuFor === id; closeMenu();
      if (was) return;
      menuFor = id;
      const row = document.querySelector(`[data-q-row="${CSS.escape(id)}"]`);
      row?.querySelector('.q-menu-pop')?.removeAttribute('hidden');
      row?.querySelector('.q-menu-btn')?.setAttribute('aria-expanded', 'true');
      row?.querySelector('.q-menu-pop [role=menuitem]')?.focus();
      return;
    }
    case 'q-jump': {
      const row = document.querySelector(`[data-q-row="${CSS.escape(id)}"]`); if (!row) return;
      const body = row.closest('.q-sec-body'); if (body?.hidden) { body.hidden = false; body.closest('.q-section').querySelector('[data-action=q-collapse]')?.setAttribute('aria-expanded', 'true'); }
      row.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      row.classList.remove('flash'); void row.offsetWidth; row.classList.add('flash');
      row.querySelector('.q-title')?.focus({ preventScroll: true });
      return;
    }
    case 'q-done': {
      if (!q) return;
      document.querySelectorAll(`[data-action="q-done"][data-id="${CSS.escape(id)}"]`).forEach(b => { b.disabled = true; });
      const next = { ...q, done: [...(q.done || []), new Date().toISOString()] };
      await save([put('queued', next)], Q.afterDoneMessage(next));
      return focusRow(id);
    }
    case 'q-undo': {
      const last = q && Q.lastDone(q); if (!last) return;
      const done = [...(q.done || [])]; done.splice(done.lastIndexOf(last), 1);
      await save([put('queued', { ...q, done })], `Removed the done mark from ${S.formatDate(Q.localDay(last))} for ${q.title}.`);
      return focusRow(id);
    }
    case 'q-archive': if (q) { await save([put('queued', { ...q, archived: true })], `Archived ${q.title}. It's under Archived at the bottom.`); } return;
    case 'q-restore': if (q) { await save([put('queued', { ...q, archived: false })], `Restored ${q.title}.`); focusRow(id); } return;
    case 'q-delete':
      if (!q || !confirm(`Delete “${q.title}” and its done history? Archive keeps it instead.`)) return;
      closeDialog();
      await save([remove('queued', id)], `Deleted ${q.title}.`); return;
  }
}
document.addEventListener('click', e => { if (menuFor && !e.target.closest('.q-menu')) closeMenu(); });
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !menuFor) return;
  const id = menuFor; closeMenu();
  document.querySelector(`[data-q-row="${CSS.escape(id)}"] .q-menu-btn`)?.focus();
});

// ---- add / edit a task --------------------------------------------------------------------
const NEW_SECTION = '__new';
function openTaskForm(task, { sectionId = '' } = {}) {
  const doc = store.doc, sections = Q.sectionsOf(doc), isNew = !task, today = S.today();
  let done = [...Q.doneList(task || {})];
  const cycle = task?.cycle || 'repeat', section = task ? (sections.some(s => s.id === task.sectionId) ? task.sectionId : '') : sectionId;
  const conds = doc.conditions.filter(c => c.status !== 'archived' || c.id === task?.conditionId);
  const html = `<form novalidate class="q-form">${dialogHead(isNew ? 'Add a task' : 'Edit task', 'Queued')}<div class="dialog-body"><div class="field-grid">
    <div class="wide"><label for="q-title">Task <span class="req" aria-hidden="true">*</span></label><input id="q-title" name="title" required maxlength="160" value="${esc(task?.title)}" placeholder="e.g. Refill test strips" autofocus></div>
    <div><label for="q-section">Section</label><select id="q-section" name="sectionId"><option value="">${esc(Q.DEFAULT_SECTION.name)}</option>${sections.map(s => `<option value="${esc(s.id)}"${s.id === section ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}<option value="${NEW_SECTION}">+ New section…</option></select>
      <input name="newSection" maxlength="60" placeholder="New section name" aria-label="New section name" hidden></div>
    <div><label for="q-cond">Condition <small class="muted">— optional</small></label><select id="q-cond" name="conditionId"><option value="">Not tied to a condition</option>${conds.map(c => `<option value="${esc(c.id)}"${c.id === task?.conditionId ? ' selected' : ''}${condOptionAttrs(c)}>${esc(c.name)}</option>`).join('')}</select></div>
    <fieldset class="wide q-cycle-field"><legend class="field-label">Cycle</legend><div class="segmented" role="radiogroup" aria-label="Cycle">${Q.CYCLES.map(c => `<label class="q-seg"><input type="radio" name="cycle" value="${c.id}"${c.id === cycle ? ' checked' : ''}><span>${esc(c.label)}</span></label>`).join('')}</div><p class="fine q-cycle-hint"></p></fieldset>
    <div class="q-days-field"><label for="q-days">Days</label><input id="q-days" name="days" type="number" inputmode="numeric" min="1" max="3650" step="1" value="${esc(task?.days || 30)}"></div>
    <div class="q-from-field"><label for="q-from">Count from</label><input id="q-from" name="countFrom" type="date" value="${esc(task?.countFrom || today)}"></div>
    <p class="wide q-preview" aria-live="polite"></p>
    <div class="wide"><label for="q-note">Notes</label><textarea id="q-note" name="note" rows="2" maxlength="2000" placeholder="Phone number, what to ask, where the form is…">${esc(task?.note)}</textarea></div></div>
    ${isNew ? '' : `<div class="form-section q-history"><h3>Done history</h3><ul class="q-done-list"></ul><div class="q-add-done"><label for="q-done-date">Add a done date</label><div class="q-add-done-row"><input id="q-done-date" type="date" max="${today}"><button type="button" data-q-add-done>Add</button></div></div></div>`}
    <p class="form-error" role="alert"></p></div>
    <div class="dialog-foot">${isNew ? '' : `<button type="button" class="danger" data-action="q-delete" data-id="${esc(task.id)}">Delete…</button><button type="button" data-q-archive>${task.archived ? 'Restore' : 'Archive'}</button><span class="q-foot-gap"></span>`}<button type="button" data-close>Cancel</button><button class="primary" type="submit">${isNew ? 'Add task' : 'Save task'}</button></div></form>`;
  openDialog(html, el => {
    const form = el.querySelector('form'), f = form.elements;
    let fromTouched = false;
    const draft = () => ({ ...(task || { createdAt: new Date().toISOString() }), cycle: f.cycle.value, days: parseInt(f.days.value, 10), countFrom: f.countFrom.value, done, archived: false });
    const sync = () => {
      const c = f.cycle.value, hasDays = c !== 'none';
      el.querySelector('.q-days-field').hidden = !hasDays; el.querySelector('.q-from-field').hidden = !hasDays;
      el.querySelector('.q-cycle-hint').textContent = Q.CYCLES.find(x => x.id === c)?.hint || '';
      f.newSection.hidden = f.sectionId.value !== NEW_SECTION;
      const d = draft(), s = Q.status(d, S.today()), preview = el.querySelector('.q-preview');
      preview.className = `wide q-preview is-${s.kind}`;
      preview.textContent = !hasDays ? 'No due date. The list shows when you last did it.'
        : !(d.days >= 1) ? 'Enter how many days.'
        : s.kind === 'complete' ? 'Done: it was marked done in this cycle.'
        : `${Q.dueText(s)} · ${Q.nextLabel(s)}`;
      const list = el.querySelector('.q-done-list');
      if (list) list.innerHTML = done.length ? [...done].reverse().map(at => `<li><span>${esc(S.formatDate(Q.localDay(at)))} <small class="muted">${esc(new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))}</small></span><button type="button" class="q-x" data-q-remove-done="${esc(at)}" aria-label="${esc(`Remove done mark from ${S.formatDate(Q.localDay(at))}`)}">✕</button></li>`).join('') : '<li class="muted">Never marked done.</li>';
    };
    form.addEventListener('change', e => {
      if (e.target.name === 'countFrom') fromTouched = true;
      // Switching the kind of cycle starts the new cycle today, unless you picked the day yourself.
      if (e.target.name === 'cycle' && !fromTouched && !isNew) f.countFrom.value = S.today();
      sync();
      if (e.target.name === 'sectionId' && f.sectionId.value === NEW_SECTION) f.newSection.focus();
    });
    form.addEventListener('input', sync);
    form.addEventListener('click', e => {
      const rm = e.target.closest('[data-q-remove-done]');
      if (rm) { done = done.filter(x => x !== rm.dataset.qRemoveDone); el.dataset.dirty = '1'; sync(); return; }
      if (e.target.closest('[data-q-add-done]')) {
        const input = el.querySelector('#q-done-date'), v = input.value;
        if (!S.DATE_RE.test(v) || v > S.today()) { input.focus(); return; }
        done = [...done, new Date(`${v}T12:00:00`).toISOString()].sort((a, b) => new Date(a) - new Date(b));
        input.value = ''; el.dataset.dirty = '1'; sync(); return;
      }
      if (e.target.closest('[data-q-archive]')) {
        const value = { ...task, archived: !task.archived };
        save([put('queued', value)], value.archived ? `Archived ${task.title}.` : `Restored ${task.title}.`).then(() => closeDialog(el)).catch(err => { form.querySelector('.form-error').textContent = err.message; });
      }
    });
    sync();
    form.onsubmit = async e => {
      e.preventDefault();
      try {
        const title = f.title.value.trim();
        if (!title) { f.title.focus(); throw Error('Name the task.'); }
        const c = f.cycle.value, days = parseInt(f.days.value, 10);
        if (c !== 'none' && !(days >= 1 && days <= 3650)) { f.days.focus(); throw Error('Days must be a whole number from 1 to 3650.'); }
        if (c !== 'none' && !S.DATE_RE.test(f.countFrom.value)) { f.countFrom.focus(); throw Error('Choose the day the cycle counts from.'); }
        const ops = [];
        let sid = f.sectionId.value;
        if (sid === NEW_SECTION) {
          const name = f.newSection.value.trim();
          if (!name) { f.newSection.focus(); throw Error('Name the new section.'); }
          const existing = sections.find(s => s.name.toLowerCase() === name.toLowerCase());
          if (existing) sid = existing.id;
          else { sid = S.newId('qs'); ops.push(put('queueSection', { id: sid, name, sortOrder: sections.length })); }
        }
        const value = { ...(task || { id: S.newId('q'), archived: false, sortOrder: (doc.queued || []).length }), title, note: f.note.value.trim(), sectionId: sid, conditionId: f.conditionId.value, cycle: c, days: c === 'none' ? (task?.days || 0) : days, countFrom: c === 'none' ? (task?.countFrom || '') : f.countFrom.value, done };
        ops.push(put('queued', value));
        await save(ops, isNew ? `Added ${title}.` : `Saved ${title}.`);
        closeDialog(el);
        if (isCollapsed(sid || 'default')) setCollapsed(sid || 'default', false);
      } catch (err) { form.querySelector('.form-error').textContent = err.message; }
    };
  });
}

// ---- sections -----------------------------------------------------------------------------
function openSectionsDialog(focusSel = '#qs-new') {
  const doc = store.doc, sections = Q.sectionsOf(doc), count = id => (doc.queued || []).filter(q => q.sectionId === id).length;
  const rows = sections.map((s, i) => `<li data-qs="${esc(s.id)}"><input value="${esc(s.name)}" maxlength="60" data-qs-rename="${esc(s.id)}" aria-label="${esc(`Rename ${s.name}`)}"><small class="muted">${plural(count(s.id), 'task')}</small>
    <button type="button" data-qs-move="-1" data-id="${esc(s.id)}" aria-label="${esc(`Move ${s.name} up`)}"${i === 0 ? ' disabled' : ''}>↑</button><button type="button" data-qs-move="1" data-id="${esc(s.id)}" aria-label="${esc(`Move ${s.name} down`)}"${i === sections.length - 1 ? ' disabled' : ''}>↓</button>
    <button type="button" class="danger" data-qs-delete="${esc(s.id)}">Delete</button></li>`).join('');
  const html = `<div class="q-sections-dialog">${dialogHead('Sections', 'Queued')}<div class="dialog-body">
    <p class="muted">Group tasks by section. <strong>Default</strong> is always first and can't be renamed. Deleting a section moves its tasks to Default; archived tasks keep their section.</p>
    <ul class="q-sec-list"><li class="is-fixed"><span>${esc(Q.DEFAULT_SECTION.name)}</span><small class="muted">${plural((doc.queued || []).filter(q => !sections.some(s => s.id === q.sectionId)).length, 'task')}</small></li>${rows}</ul>
    <form class="q-sec-new"><label for="qs-new">New section</label><div class="q-add-done-row"><input id="qs-new" name="name" maxlength="60" placeholder="e.g. Insurance calls"><button type="submit" class="primary">Add section</button></div></form>
    <p class="form-error" role="alert"></p></div><div class="dialog-foot"><button type="button" data-close>Done</button></div></div>`;
  openDialog(html, el => {
    const err = m => { el.querySelector('.form-error').textContent = m; };
    const run = (ops, msg, focus) => save(ops, msg).then(() => openSectionsDialog(focus)).catch(e => err(e.message));
    el.querySelector('.q-sec-new').onsubmit = e => {
      e.preventDefault();
      const name = e.target.elements.name.value.trim(); if (!name) return e.target.elements.name.focus();
      if (sections.some(s => s.name.toLowerCase() === name.toLowerCase())) return err(`There is already a section called ${name}.`);
      run([put('queueSection', { id: S.newId('qs'), name, sortOrder: sections.length })], `Added the ${name} section.`, '#qs-new');
    };
    el.querySelectorAll('[data-qs-rename]').forEach(input => input.addEventListener('change', () => {
      const s = sections.find(x => x.id === input.dataset.qsRename), name = input.value.trim();
      if (!s || name === s.name) return;
      if (!name) { input.value = s.name; return err('A section needs a name.'); }
      run([put('queueSection', { ...s, name })], `Renamed to ${name}.`, `[data-qs-rename="${CSS.escape(s.id)}"]`);
    }));
    el.querySelectorAll('[data-qs-move]').forEach(b => b.onclick = () => {
      const i = sections.findIndex(s => s.id === b.dataset.id), j = i + Number(b.dataset.qsMove);
      if (i < 0 || j < 0 || j >= sections.length) return;
      const order = [...sections]; [order[i], order[j]] = [order[j], order[i]];
      run(order.map((s, k) => put('queueSection', { ...s, sortOrder: k })), 'Section order saved.', `[data-qs-move="${b.dataset.qsMove}"][data-id="${CSS.escape(b.dataset.id)}"]:not(:disabled), [data-qs-rename="${CSS.escape(b.dataset.id)}"]`);
    });
    el.querySelectorAll('[data-qs-delete]').forEach(b => b.onclick = () => {
      const s = sections.find(x => x.id === b.dataset.qsDelete); if (!s) return;
      const n = count(s.id);
      if (!confirm(`Delete the ${s.name} section?${n ? ` Its ${plural(n, 'task')} move to Default.` : ''}`)) return;
      run([remove('queueSection', s.id)], `Deleted the ${s.name} section.`, '#qs-new');
    });
  });
  if (focusSel) document.querySelector('#editor')?.querySelector(focusSel)?.focus();
}

