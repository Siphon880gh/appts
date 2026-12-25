// Prototype interface (shared feature "Prototyping Interface"): a floating button at the bottom left.
// Appts saves every record on the server as files, so this panel has no sync buttons. It tells the
// developer that no sync is needed because all saving is file-based, and lists what this browser
// keeps (Offline mode copies and its queue of offline changes, caches, display choices).
import { readState } from './outbox.js';

const FLASK = '<svg class="proto-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 3h6M10 3v6l-5 10a1.5 1.5 0 0 0 1.3 2h11.4a1.5 1.5 0 0 0 1.3-2L14 9V3M7 15h10"/></svg>';

const btn = document.createElement('button');
btn.type = 'button';
btn.id = 'prototype-toggle';
btn.className = 'prototype-toggle';
btn.setAttribute('aria-haspopup', 'dialog');
btn.setAttribute('aria-expanded', 'false');
btn.setAttribute('aria-controls', 'prototype-panel');
btn.setAttribute('aria-label', 'Prototype: where Appts saves data');
btn.title = 'Prototype';
btn.innerHTML = FLASK;

const panel = document.createElement('div');
panel.id = 'prototype-panel';
panel.className = 'prototype-panel';
panel.setAttribute('role', 'dialog');
panel.setAttribute('aria-labelledby', 'prototype-title');
panel.tabIndex = -1;
panel.hidden = true;
panel.innerHTML = `<div class="prototype-head"><p class="prototype-heading" id="prototype-title">${FLASK}<span>Prototype stage</span></p><button type="button" class="prototype-close" data-prototype-close aria-label="Close prototype panel">✕</button></div>
<p class="prototype-text"><strong>No sync needed: all saving in Appts is file-based.</strong> Outside Offline mode, every change is written to files on the server as soon as it is saved.</p>
<ul class="prototype-list">
<li>Records for each account: <code>storage/data/&lt;username&gt;.json.php</code></li>
<li>Uploaded pictures and documents: <code>storage/uploads/&lt;username&gt;/</code></li>
<li>Backups made before each write: <code>storage/backups/&lt;username&gt;/</code></li>
<li>Google Calendar connection: <code>storage/data/&lt;username&gt;.google.json.php</code></li>
</ul>
<p class="prototype-text">This browser keeps no records of its own. It only keeps:</p>
<ul class="prototype-list">
<li>Offline mode: a saved copy of the app and this account's records for reading offline (Cache Storage), plus changes made offline, queued in IndexedDB <code>appts-offline</code> until they sync to the server files.</li>
<li>PDF preview thumbnails, cached in IndexedDB <code>appts-thumbs</code>.</li>
<li>Display choices in localStorage, such as Quick preview on or off.</li>
</ul>
<p class="prototype-status" id="prototype-offline" role="status">Checking for changes waiting to sync…</p>`;

document.body.append(btn, panel);

const isOpen = () => !panel.hidden;

function place() {
  // Sit above the corner "Add / edit with AI" button (bottom left), and above the Clinical significance
  // panel when it is open. Only moves when those change, never on hover.
  let bottom = 16;
  const ai = document.querySelector('.hai-float');
  if (ai) {
    // Always leave the AI button's spot free, even while it is slid away, so the corner stays its own
    // and this button never moves when the AI button slides in or out.
    const fab = ai.querySelector('.hai-fab') || ai;
    const h = fab.offsetHeight || 44;
    const aiBottom = parseFloat(ai.style.bottom) || 16;
    bottom = Math.max(bottom, aiBottom + h + 12);
  }
  const cs = document.querySelector('#cs-panel');
  if (cs) {
    const r = cs.getBoundingClientRect();
    if (r.height > 0 && r.left < 16 + btn.offsetWidth) bottom = Math.max(bottom, window.innerHeight - r.top + 12);
  }
  const want = `calc(${Math.round(bottom)}px + env(safe-area-inset-bottom, 0px))`;
  if (btn.style.bottom !== want) btn.style.bottom = want;
  const b = btn.getBoundingClientRect();
  const pb = `${Math.round(window.innerHeight - b.top + 10)}px`, pm = `${Math.max(160, Math.round(b.top - 20))}px`;
  if (panel.style.bottom !== pb) panel.style.bottom = pb;
  if (panel.style.maxHeight !== pm) panel.style.maxHeight = pm;
}

async function offlineStatus() {
  const el = panel.querySelector('#prototype-offline');
  const on = !!readState().on;
  let waiting = 0;
  try {
    // Count every account's queued offline changes in this browser.
    const dbs = indexedDB.databases ? await indexedDB.databases() : [];
    if (!indexedDB.databases || dbs.some(d => d.name === 'appts-offline')) {
      const db = await new Promise((res, rej) => { const q = indexedDB.open('appts-offline'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
      for (const s of ['pending', 'files']) {
        if (!db.objectStoreNames.contains(s)) continue;
        waiting += await new Promise((res, rej) => { const q = db.transaction(s).objectStore(s).count(); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
      }
      db.close();
    }
  } catch { /* IndexedDB unavailable: report the mode only */ }
  const mode = on ? 'Offline mode is on in this browser.' : 'Offline mode is off in this browser.';
  el.textContent = waiting
    ? `${mode} ${waiting} change${waiting === 1 ? '' : 's'} made offline ${waiting === 1 ? 'is' : 'are'} waiting on this device. Open Offline in the header to sync ${waiting === 1 ? 'it' : 'them'} to the server files.`
    : `${mode} No changes made offline are waiting to sync.`;
}

function open() {
  panel.hidden = false;
  document.body.classList.add('prototype-open'); // t99u: the AI button steps under the open panel
  btn.setAttribute('aria-expanded', 'true');
  place();
  panel.focus({ preventScroll: true });
  offlineStatus();
}
function close(refocus = true) {
  if (!isOpen()) return;
  panel.hidden = true;
  document.body.classList.remove('prototype-open');
  btn.setAttribute('aria-expanded', 'false');
  if (refocus) btn.focus({ preventScroll: true });
}

btn.addEventListener('click', () => { isOpen() ? close() : open(); });
panel.addEventListener('click', e => { if (e.target.closest('[data-prototype-close]')) close(); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && isOpen()) { e.preventDefault(); e.stopPropagation(); close(); }
}, true);
document.addEventListener('pointerdown', e => {
  if (isOpen() && !panel.contains(e.target) && !btn.contains(e.target)) close(false);
}, true);
window.addEventListener('resize', place);

// Follow the AI button as it slides in or away, and the Clinical significance panel as it opens.
let queued = false;
const watch = new MutationObserver(records => {
  if (records.every(r => r.target === btn || r.target === panel || btn.contains(r.target) || panel.contains(r.target))) return;
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; place(); });
});
watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'style'] });
place();
