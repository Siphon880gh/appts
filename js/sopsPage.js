// SOPs page (#/sops): clinic and travel procedures, each with subsections.
import * as S from './schema.js';
import * as P from './sops.js';
import { store, save, put, remove } from './store.js';
import { esc, plural, openDialog, closeDialog, dialogHead } from './ui.js';

const sopById = id => (store.doc.sops || []).find(s => s.id === id);

export function renderSops() {
  const items = P.list(store.doc);
  const heading = `<div class="page-heading"><div><p class="eyebrow">How to get ready</p><h1>SOPs</h1><p class="muted">Clinic, travel, and visit procedures. Open one to read the steps, or add another SOP.</p></div>
    <div class="actions"><button class="primary" type="button" data-action="sop-add">+ Add SOP</button></div></div>`;
  if (!items.length) {
    return `${heading}<div class="empty"><h2>No SOPs yet</h2><p class="muted">Add a procedure you want to follow, like what to save, bring, and how to leave time for the drive.</p><button class="primary" type="button" data-action="sop-add">+ Add your first SOP</button></div>`;
  }
  return `${heading}<p class="sop-summary">${plural(items.length, 'SOP')}</p>${items.map(sopHTML).join('')}`;
}

function sopHTML(sop) {
  const sections = (sop.sections || []).map(sec => `<section class="sop-sec">${sec.title ? `<h3>${esc(sec.title)}</h3>` : ''}${P.bodyHTML(sec.body, esc)}</section>`).join('');
  return `<article class="sop-card" data-sop="${esc(sop.id)}"><div class="sop-card-head"><h2>${esc(sop.title)}</h2>
    <div class="sop-acts"><button type="button" data-action="sop-edit" data-id="${esc(sop.id)}">Edit…</button><button type="button" class="danger" data-action="sop-delete" data-id="${esc(sop.id)}">Delete…</button></div></div>${sections}</article>`;
}

export async function sopAction(name, id) {
  const sop = id ? sopById(id) : null;
  switch (name) {
    case 'sop-add': return openSopForm(null);
    case 'sop-edit': return sop && openSopForm(sop);
    case 'sop-delete':
      if (!sop || !confirm(`Delete “${sop.title}”?`)) return;
      closeDialog();
      await save([remove('sop', id)], `Deleted ${sop.title}.`);
      return;
  }
}

function sectionFields(sec, i) {
  return `<fieldset class="sop-edit-sec" data-sop-sec="${i}" data-sec-id="${esc(sec?.id || '')}"><legend>Subsection ${i + 1}</legend>
    <label>Subsection title <small class="muted">— optional</small><input name="secTitle" maxlength="80" value="${esc(sec?.title)}" placeholder="e.g. Travel"></label>
    <label>Steps<textarea name="secBody" rows="5" maxlength="8000" placeholder="One step per line">${esc(sec?.body)}</textarea></label>
    <button type="button" class="link" data-sop-remove-sec>Remove subsection</button></fieldset>`;
}

function openSopForm(sop) {
  const isNew = !sop;
  const sections = (sop?.sections?.length ? sop.sections : [{ title: '', body: '' }]);
  const html = `<form novalidate class="sop-form">${dialogHead(isNew ? 'Add an SOP' : 'Edit SOP', 'SOPs')}<div class="dialog-body">
    <label for="sop-title">Title <span class="req" aria-hidden="true">*</span></label>
    <input id="sop-title" name="title" required maxlength="160" value="${esc(sop?.title)}" placeholder="e.g. New clinic" autofocus>
    <div class="sop-edit-secs">${sections.map(sectionFields).join('')}</div>
    <button type="button" data-sop-add-sec>+ Add subsection</button>
    <p class="form-error" role="alert"></p></div>
    <div class="dialog-foot">${isNew ? '' : `<button type="button" class="danger" data-action="sop-delete" data-id="${esc(sop.id)}">Delete…</button>`}<button type="button" data-close>Cancel</button><button class="primary" type="submit">${isNew ? 'Add SOP' : 'Save SOP'}</button></div></form>`;
  openDialog(html, el => {
    const form = el.querySelector('form');
    const secs = () => [...form.querySelectorAll('.sop-edit-sec')];
    const renumber = () => secs().forEach((fs, i) => { fs.dataset.sopSec = String(i); fs.querySelector('legend').textContent = `Subsection ${i + 1}`; });
    form.addEventListener('click', e => {
      if (e.target.closest('[data-sop-add-sec]')) {
        form.querySelector('.sop-edit-secs').insertAdjacentHTML('beforeend', sectionFields({ title: '', body: '' }, secs().length));
        el.dataset.dirty = '1';
        secs().at(-1)?.querySelector('input')?.focus();
        return;
      }
      const rm = e.target.closest('[data-sop-remove-sec]');
      if (!rm) return;
      if (secs().length === 1) { form.querySelector('.form-error').textContent = 'Keep at least one subsection.'; return; }
      rm.closest('.sop-edit-sec').remove();
      el.dataset.dirty = '1';
      renumber();
    });
    form.onsubmit = async e => {
      e.preventDefault();
      try {
        const title = form.elements.title.value.trim();
        if (!title) { form.elements.title.focus(); throw Error('Name the SOP.'); }
        const next = secs().map(fs => ({
          id: fs.dataset.secId || S.newId('ss'),
          title: fs.querySelector('[name=secTitle]').value.trim(),
          body: fs.querySelector('[name=secBody]').value.trim(),
        })).filter(s => s.title || s.body);
        if (!next.length) throw Error('Add at least one subsection with a title or steps.');
        const value = { ...(sop || { id: S.newId('sop'), sortOrder: (store.doc.sops || []).length }), title, sections: next };
        await save([put('sop', value)], isNew ? `Added ${title}.` : `Saved ${title}.`);
        closeDialog(el);
      } catch (err) { form.querySelector('.form-error').textContent = err.message; }
    };
  });
}
