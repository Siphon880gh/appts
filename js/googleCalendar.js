// Google Calendar on the overview: two-week grid in a Google Calendar frame.
// OAuth Client ID/secret live in the gear. Send writes this app's Upcoming dates
// onto the one calendar that receives them. Secondary calendars on the same
// Google account are shown in their own color and are not changed. The panel
// starts collapsed; expanded/collapsed is remembered on this device.
import { api } from './api.js';
import * as S from './schema.js';
import { store, notice } from './store.js';
import { esc, eventTime, gcalShorthandList, bindGcalShorthand, gcalShorthandFrom, saveConditionShorthand } from './ui.js';
import { queueing } from './outbox.js';

const TZ = 'America/Los_Angeles';
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MAX_CELL_EVENTS = 3;
const SPAN_KEY = 'appts.gcal.span';
const SPAN_DAYS = [56, 180, 365];
const longDate = ymd => new Date(ymd + 'T12:00:00').toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
const savedSpan = () => {
  try {
    const n = Number(localStorage.getItem(SPAN_KEY));
    return SPAN_DAYS.includes(n) ? n : 56;
  } catch { return 56; }
};

export function upcomingForCalendar(doc) {
  return S.upcoming(doc).map(ev => {
    const entry = S.entryById(doc, ev.entryId);
    const cond = doc.conditions.find(c => c.id === ev.conditionId);
    const type = S.typeById(doc, ev.typeId);
    const extra = ev.primary ? '' : ` (${ev.label})`;
    const loc = String(entry?.values?.location || entry?.values?.facility || '').trim();
    return {
      key: ev.key,
      title: S.calendarEventTitle(cond, ev.title, extra),
      date: ev.date,
      end: ev.end || '',
      time: eventTime(entry, ev),
      location: loc.slice(0, 1024),
      description: [type?.singular, ev.label && ev.label !== type?.singular ? ev.label : '', ev.spawnNote || '', 'From Appts'].filter(Boolean).join(' · '),
    };
  });
}

const ico = (paths, cls = 'gcal-ico') =>
  `<svg class="${cls}" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const ICO = {
  refresh: ico('<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>'),
  send: ico('<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>'),
  gear: ico('<path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H8.6a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V8.6a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  chevL: ico('<path d="m15 18-6-6 6-6"/>'),
  chevR: ico('<path d="m9 18 6-6-6-6"/>'),
};
const GCAL_MARK = `<svg class="gcal-product" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false">
  <rect x="3" y="4.5" width="18" height="16.5" rx="3" fill="#fff" stroke="#dadce0"/>
  <path d="M3 8h18v2.2H3z" fill="#d93025"/>
  <rect x="3" y="4.5" width="18" height="5.5" rx="3" fill="#d93025"/>
  <rect x="3" y="7.5" width="18" height="2.5" fill="#d93025"/>
  <circle cx="7.1" cy="6.4" r="1.05" fill="#fff"/>
  <circle cx="16.9" cy="6.4" r="1.05" fill="#fff"/>
  <rect x="7" y="12.2" width="3.2" height="2.4" rx=".4" fill="#1a73e8"/>
  <rect x="11.4" y="12.2" width="3.2" height="2.4" rx=".4" fill="#1a73e8"/>
  <rect x="15.8" y="12.2" width="1.4" height="2.4" rx=".4" fill="#1a73e8"/>
  <rect x="7" y="15.6" width="3.2" height="2.4" rx=".4" fill="#1a73e8"/>
  <rect x="11.4" y="15.6" width="3.2" height="2.4" rx=".4" fill="#1a73e8"/>
</svg>`;

const pad2 = n => String(n).padStart(2, '0');
const ymdInTz = date => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const o = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return `${o.year}-${o.month}-${o.day}`;
};
const todayLocal = () => ymdInTz(new Date());
const ymdAdd = (date, days) => {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const sundayOf = date => ymdAdd(date, -new Date(date + 'T12:00:00Z').getUTCDay());
const eventDay = ev => (ev.allDay || /^\d{4}-\d{2}-\d{2}$/.test(ev.start || '')) ? String(ev.start || '').slice(0, 10) : ymdInTz(new Date(ev.start));
const startTimeShort = iso => new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit', timeZone: TZ })
  .format(new Date(iso)).replace(':00', '').replace(' ', '').toLowerCase();
const rangeTitle = (start, end) => {
  const s = new Date(start + 'T12:00:00');
  const e = new Date(end + 'T12:00:00');
  const md = { month: 'short', day: 'numeric' };
  const sameYear = s.getFullYear() === e.getFullYear();
  const left = s.toLocaleDateString(undefined, sameYear ? md : { ...md, year: 'numeric' });
  return `${left} – ${e.toLocaleDateString(undefined, { ...md, year: 'numeric' })}`;
};
const dayTitle = date => new Date(date + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const gcalParam = () => {
  try { return new URLSearchParams(location.search).get('gcal'); } catch { return null; }
};

const OPEN_KEY = 'appts.gcal.open';
const SEND_LABEL = 'Send Upcoming → Google Calendar';
const SEND_TITLE = 'Writes this app’s Upcoming dates onto the primary calendar only. Secondary calendars are not changed.';
const HEX = /^#[0-9a-fA-F]{6}$/;
const PURPOSE = 'Sends this app’s Upcoming dates to Google Calendar. Open to connect, or to check they landed.';
const gcalOpen = () => { try { return localStorage.getItem(OPEN_KEY) === '1'; } catch { return false; } };
const setGcalOpen = on => { try { localStorage.setItem(OPEN_KEY, on ? '1' : '0'); } catch { /* private mode: session only */ } };

function applyOpen(panel, open) {
  if (!panel) return;
  panel.classList.toggle('is-collapsed', !open);
  const main = panel.querySelector('#gcal-panel-main');
  const toggle = panel.querySelector('#gcal-toggle');
  const chev = toggle?.querySelector('.gcal-chev');
  if (main) main.hidden = !open;
  if (toggle) {
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    toggle.setAttribute('aria-label', open ? 'Collapse Google Calendar' : 'Expand Google Calendar');
  }
  if (chev) chev.textContent = open ? '▾' : '▸';
}

export function googleCalendarHTML() {
  const open = gcalOpen();
  return `<section class="gcal${open ? '' : ' is-collapsed'}" id="gcal-panel" aria-labelledby="gcal-h" data-view="weeks">
    <div class="gcal-head">
      <button type="button" class="gcal-toggle" id="gcal-toggle" aria-expanded="${open ? 'true' : 'false'}" aria-controls="gcal-panel-main" aria-label="${open ? 'Collapse Google Calendar' : 'Expand Google Calendar'}">
        <span class="gcal-chev" aria-hidden="true">${open ? '▾' : '▸'}</span>
        <span class="gcal-head-text">
          <span class="gcal-title" id="gcal-h">Google Calendar</span>
          <span class="gcal-purpose">${PURPOSE}</span>
        </span>
      </button>
      <div class="gcal-tools" id="gcal-tools"></div>
    </div>
    <div id="gcal-panel-main"${open ? '' : ' hidden'}>
      <div class="gcal-settings" id="gcal-settings" hidden></div>
      <div class="gcal-body" id="gcal-body"><p class="muted">Opening Google Calendar…</p></div>
    </div>
  </section>`;
}

function setupForm(st) {
  const idVal = st.clientId || '';
  return `<form class="gcal-setup" id="gcal-setup">
    <p class="gcal-intro">Connect Google Calendar so you can send this app’s Upcoming dates onto it, then check they landed.</p>
    <p>Paste a Google Cloud OAuth client (Web application). Enable the <b>Google Calendar API</b>, then add this redirect URL:</p>
    <p class="gcal-redirect"><code id="gcal-redirect">${esc(st.redirectUri || '')}</code>
      <button type="button" class="link" id="gcal-copy-redirect">Copy</button></p>
    <ol class="fine gcal-steps">
      <li>Google Cloud Console → APIs &amp; Services → enable Google Calendar API</li>
      <li>Credentials → Create credentials → OAuth client ID → Web application</li>
      <li>Authorized redirect URIs: paste the URL above</li>
      <li>Paste the Client ID and Client secret below and Save</li>
    </ol>
    <label>Client ID<input id="gcal-client-id" name="clientId" autocomplete="off" spellcheck="false" required
      placeholder="….apps.googleusercontent.com" value="${esc(idVal)}"></label>
    <label>Client secret<input id="gcal-client-secret" name="clientSecret" type="password" autocomplete="off" spellcheck="false"
      ${st.hasSecret ? '' : 'required '}placeholder="${st.hasSecret ? 'Saved · leave blank to keep it' : 'GOCSPX-…'}"></label>
    <p class="form-error" role="alert"></p>
    <div class="gcal-actions"><button class="primary" type="submit">Save</button></div>
  </form>`;
}

function eventChip(ev) {
  const title = esc(ev.title);
  const time = ev.allDay || !ev.start ? '' : `<span class="gcal-chip-time">${esc(startTimeShort(ev.start))}</span> `;
  const inner = `${time}<span class="gcal-chip-title">${title}</span>`;
  const colored = !!(ev.secondary && HEX.test(ev.color || ''));
  const ink = HEX.test(ev.ink || '') ? ev.ink : '#202124';
  const cls = `gcal-chip${ev.allDay ? ' is-allday' : ''}${colored ? ' is-secondary' : ''}`;
  const style = colored ? ` style="--chip:${ev.color};--chip-ink:${ink}"` : '';
  const tip = ev.calendarName ? ` title="${esc(ev.calendarName)}"` : '';
  return ev.htmlLink
    ? `<a class="${cls}"${style}${tip} href="${esc(ev.htmlLink)}" target="_blank" rel="noopener">${inner}</a>`
    : `<span class="${cls}"${style}${tip}>${inner}</span>`;
}

function twoWeekFrame(events, weeksStart, window = {}) {
  const today = todayLocal();
  const start = weeksStart || sundayOf(today);
  const end = ymdAdd(start, 13);
  const loadedFrom = window.start || '';
  const loadedThrough = window.end || '';
  const outside = date => !!(loadedFrom && loadedThrough && (date < loadedFrom || date > loadedThrough));
  const prevBlocked = !!(loadedFrom && ymdAdd(start, -1) < loadedFrom);
  const nextBlocked = !!(loadedThrough && ymdAdd(start, 14) > loadedThrough);
  const byDate = new Map();
  for (const ev of events || []) {
    const date = eventDay(ev);
    if (!date) continue;
    if (!byDate.has(date)) byDate.set(date, []);
    byDate.get(date).push(ev);
  }
  const cells = [];
  for (let i = 0; i < 14; i++) {
    const date = ymdAdd(start, i);
    const dayEvents = (byDate.get(date) || []).slice().sort((a, b) => {
      if (!!a.allDay !== !!b.allDay) return a.allDay ? -1 : 1;
      return String(a.start || '').localeCompare(String(b.start || ''));
    });
    const shown = dayEvents.slice(0, MAX_CELL_EVENTS);
    const more = dayEvents.length - shown.length;
    const isToday = date === today;
    const isWeekend = i % 7 === 0 || i % 7 === 6;
    const unloaded = outside(date);
    const num = String(Number(date.slice(8, 10)));
    const monthTick = date.slice(8, 10) === '01' ? new Date(date + 'T12:00:00').toLocaleDateString(undefined, { month: 'short' }) + ' ' : '';
    const dayLabel = unloaded
      ? `${dayTitle(date)}, not loaded`
      : `${dayTitle(date)}, ${dayEvents.length} event${dayEvents.length === 1 ? '' : 's'}`;
    cells.push(`<div class="gcal-cell${isToday ? ' is-today' : ''}${isWeekend ? ' is-weekend' : ''}${unloaded ? ' is-outside' : ''}" data-date="${esc(date)}" aria-label="${esc(dayLabel)}">
      <div class="gcal-cell-head"><span class="gcal-daynum${isToday ? ' is-today' : ''}">${esc(monthTick + num)}</span></div>
      <div class="gcal-cell-events">${unloaded ? '' : `${shown.map(eventChip).join('')}${more > 0 ? `<span class="gcal-more">+${more} more</span>` : ''}`}</div>
    </div>`);
  }
  return `<div class="gcal-frame" role="region" aria-label="Google Calendar, two weeks">
    <div class="gcal-frame-bar">
      <div class="gcal-brand">${GCAL_MARK}<span>Calendar</span></div>
      <h3 class="gcal-range">${esc(rangeTitle(start, end))}</h3>
      <div class="gcal-nav">
        <button type="button" class="gcal-nav-btn" id="gcal-prev" aria-label="Previous 2 weeks"${prevBlocked ? ` disabled title="Not loaded before ${esc(longDate(loadedFrom))}"` : ''}>${ICO.chevL}</button>
        <button type="button" class="gcal-nav-btn" id="gcal-next" aria-label="Next 2 weeks"${nextBlocked ? ` disabled title="Not loaded past ${esc(longDate(loadedThrough))}"` : ''}>${ICO.chevR}</button>
        <button type="button" class="gcal-today-btn" id="gcal-today">Today</button>
      </div>
    </div>
    <div class="gcal-frame-scroll">
      <div class="gcal-weekdays">${WEEKDAYS.map((w, i) => `<span class="${i === 0 || i === 6 ? 'is-weekend' : ''}">${w}</span>`).join('')}</div>
      <div class="gcal-weeks">${cells.join('')}</div>
    </div>
  </div>`;
}

function pickForm(st) {
  const cals = st.calendars || [];
  const body = !cals.length
    ? '<p class="muted">No writable calendars on this Google account.</p>'
    : `<form class="gcal-pick" id="gcal-pick"><label>Google Calendar that receives Upcoming dates
    <select id="gcal-calendar" name="calendarId" required>${cals.map(c => `<option value="${esc(c.id)}"${c.id === st.calendarId ? ' selected' : ''}>${esc(c.name)}${c.primary ? ' (primary)' : ''}</option>`).join('')}</select></label>
    <button class="primary" type="submit">Use this calendar</button></form>`;
  return `<section class="gcal-primary" aria-label="Primary Calendar"><h3>Primary Calendar</h3>${body}</section>`;
}

function swatch(color) {
  const chip = HEX.test(color || '') ? color : '#1a73e8';
  return `<i class="gcal-swatch" style="--chip:${chip}" aria-hidden="true"></i>`;
}

function secondaryPanel(st) {
  if (!st.connected || !st.calendarId) return '';
  const secs = st.secondaryCalendars || [];
  const used = new Set([st.calendarId, ...secs.map(c => c.id)]);
  const available = (st.calendars || []).filter(c => c.id && !used.has(c.id));
  const rows = secs.map(c => `<li>${swatch(c.color)}<span>${esc(c.name)}${c.error ? ` <span class="fine">${esc(c.error)}</span>` : ''}</span><button type="button" class="link" data-gcal-remove="${esc(c.id)}" aria-label="Remove ${esc(c.name)}">Remove</button></li>`).join('');
  const add = available.length
    ? `<form class="gcal-pick" id="gcal-secondary"><label>Add a calendar from this account<select name="calendarId" required>${available.map(c => `<option value="${esc(c.id)}">${esc(c.name)}${c.primary ? ' (primary)' : ''}</option>`).join('')}</select></label><button class="primary" type="submit">Add calendar</button></form>`
    : ((st.calendars || []).length > 1 ? '<p class="fine">Every calendar on this account is already shown.</p>' : '');
  return `<div class="gcal-secondary">
    <h3>Secondary Calendars</h3>
    <p class="fine" id="gcal-secondary-note">Add other calendars from this same Google account. You can add as many as the account has. They show on the grid in that calendar’s color. Sending Upcoming dates writes only to the calendar selected above. Secondary calendars are not changed.</p>
    ${secs.length ? `<ul class="gcal-sec-list">${rows}</ul>` : '<p class="fine">None added yet.</p>'}
    ${add}
  </div>`;
}

function accountBar(st) {
  const who = st.connected ? (st.email ? `Connected as ${esc(st.email)}` : 'Connected') : 'Not connected';
  const note = st.connected ? '' : '<p class="fine">Connect the Google account that owns the calendar you want.</p>';
  const actions = st.connected
    ? '<button type="button" class="link" id="gcal-disconnect">Disconnect</button><button type="button" class="link" id="gcal-edit-creds">Change Client ID</button>'
    : '<a class="button primary" id="gcal-connect" href="api.php?action=google-connect">Connect Google Calendar</a><button type="button" class="link" id="gcal-edit-creds">Change Client ID</button>';
  return `<div class="gcal-account"><p class="gcal-who">${who}</p>${note}<div class="gcal-actions">${actions}</div></div>`;
}
function settingsPanel(st, { showSetup = false } = {}) {
  if (showSetup || !st.configured) return setupForm(st) + (st.configured ? '<p class="fine"><button type="button" class="link" id="gcal-cancel-creds">Back</button></p>' : '');
  return `<div class="gcal-manage">
    ${accountBar(st)}
    ${st.connected ? pickForm(st) : ''}
    ${secondaryPanel(st)}
  </div>${gcalShorthandList(store.doc)}`;
}

function windowNote(st, spanDays) {
  if (!st.windowStart || !st.windowEnd) return '';
  const opts = SPAN_DAYS.map(n => {
    const through = longDate(ymdAdd(st.windowStart, n - 1));
    return `<option value="${n}"${n === spanDays ? ' selected' : ''}>Through ${esc(through)}</option>`;
  }).join('');
  return `<p class="gcal-window" id="gcal-window">Refresh loads through <b>${esc(longDate(st.windowEnd))}</b>. <label>Load further <select id="gcal-span">${opts}</select></label></p>`;
}
const tipBtn = (id, tip, label, icon, { aria = label, cls = '', attrs = '' } = {}) =>
  `<button type="button" class="gcal-tip${cls}" id="${id}" data-gcal-tip="${tip}" aria-label="${esc(aria)}"${attrs}>${icon}<span class="gcal-tip-label" aria-hidden="true">${esc(label)}</span></button>`;
function toolsHTML(st, { settingsOpen, ready, spanDays, windowOpen }) {
  const sync = [];
  if (ready) {
    const through = st.windowEnd ? longDate(st.windowEnd) : '';
    const rangeLabel = windowOpen ? 'Hide how far refresh loads' : 'How far refresh loads';
    const chevron = st.windowEnd
      ? tipBtn('gcal-window-toggle', 'window', rangeLabel, `<span class="gcal-tip-chev" aria-hidden="true">${windowOpen ? '▾' : '▸'}</span>`, { cls: ` gcal-window-toggle${windowOpen ? ' is-on' : ''}`, attrs: ` aria-expanded="${windowOpen ? 'true' : 'false'}" aria-controls="gcal-window"` })
      : '';
    sync.push(`<div class="gcal-refresh-group"><div class="gcal-refresh-pair">${tipBtn('gcal-refresh', 'refresh', 'Refresh', ICO.refresh, { aria: through ? `Refresh calendar. Loads through ${through}` : 'Refresh calendar' })}${chevron}</div>${windowOpen ? windowNote(st, spanDays) : ''}</div>`);
    sync.push(tipBtn('gcal-sync', 'send', SEND_LABEL, ICO.send, { cls: ' primary gcal-send', attrs: ` title="${esc(SEND_TITLE)}"` }));
  }
  const gear = st.configured
    ? `<div class="gcal-settings-row"><button type="button" class="gcal-icon-btn${settingsOpen ? ' is-on' : ''}" id="gcal-gear" aria-pressed="${settingsOpen ? 'true' : 'false'}" aria-label="Google Calendar settings">${ICO.gear}</button></div>`
    : '';
  return `${sync.length ? `<div class="gcal-sync-row">${sync.join('')}</div>` : ''}${gear}`;
}
function mainBody(st, weeksStart) {
  if (!st.configured) return setupForm(st);
  if (!st.connected) {
    return `<p class="gcal-intro">Connect Google Calendar so you can send this app’s Upcoming dates onto it, then check they landed.</p>
      <div class="gcal-actions">
        <a class="button primary" id="gcal-connect" href="api.php?action=google-connect">Connect Google Calendar</a>
        <button type="button" class="link" id="gcal-edit-creds">Change Client ID</button>
      </div>`;
  }
  if (!st.calendarId) {
    return `<p class="gcal-intro">Pick the Google Calendar that should receive this app’s Upcoming dates.</p>${pickForm(st)}`;
  }
  if (st.error) return `<p class="form-error" role="alert">${esc(st.error)}</p><p class="fine"><button type="button" class="link" id="gcal-refresh">Retry</button></p>`;
  return `${calendarNote(st)}${twoWeekFrame(st.events || [], weeksStart, { start: st.windowStart, end: st.windowEnd })}`;
}

function calendarNote(st) {
  const secs = st.secondaryCalendars || [];
  if (!secs.length) return '<p class="gcal-check">This grid is your Google Calendar. Upcoming dates you send from this app should appear here.</p>';
  const items = [`<li>${swatch('#1a73e8')}<span>${esc(st.calendarName || 'Primary')} <span class="fine">receives Upcoming dates</span></span></li>`]
    .concat(secs.map(c => `<li>${swatch(c.color)}<span>${esc(c.name)}${c.error ? ` <span class="fine">${esc(c.error)}</span>` : ''}</span></li>`));
  const name = esc(st.calendarName || 'the primary calendar');
  return `<p class="gcal-check">Sending Upcoming dates writes only to <b>${name}</b>. Secondary calendars are shown in their own color and are not changed.</p><ul class="gcal-legend">${items.join('')}</ul>`;
}

let noticedGcal = false;
export function bindGoogleCalendar() {
  const panel = document.querySelector('#gcal-panel');
  if (!panel) return;
  const body = panel.querySelector('#gcal-body');
  const tools = panel.querySelector('#gcal-tools');
  const settingsEl = panel.querySelector('#gcal-settings');
  let status = null;
  let showSetup = false;
  let settingsOpen = false;
  let weeksStart = sundayOf(todayLocal());
  let spanDays = savedSpan();
  let windowOpen = false;
  let hoverTip = '';
  let pinnedTip = '';
  const paintTips = () => {
    const id = hoverTip || pinnedTip;
    tools.querySelectorAll('.gcal-tip').forEach(el => el.classList.toggle('is-labeled', !!id && el.dataset.gcalTip === id));
  };

  const ready = () => !!(status && status.configured && status.connected && status.calendarId && !status.error);
  const expand = () => { setGcalOpen(true); applyOpen(panel, true); };
  const loadStatus = () => api('google-status', { query: { span: spanDays } });
  const clampWeeks = () => {
    const from = status?.windowStart, through = status?.windowEnd;
    if (!from || !through) return;
    if (weeksStart > through) weeksStart = sundayOf(through);
    if (ymdAdd(weeksStart, 13) < from) weeksStart = sundayOf(from);
  };
  const draw = () => {
    if (!status) return;
    clampWeeks();
    panel.dataset.view = 'weeks';
    tools.innerHTML = toolsHTML(status, { settingsOpen: settingsOpen || showSetup, ready: ready(), spanDays, windowOpen });
    settingsEl.hidden = !status.configured || !(settingsOpen || showSetup);
    if (!settingsEl.hidden) {
      settingsEl.innerHTML = settingsPanel(status, { showSetup });
      bindGcalShorthand(settingsEl);
    } else settingsEl.innerHTML = '';
    body.innerHTML = mainBody(status, weeksStart);
    paintTips();
  };
  const refresh = async ({ announce = false } = {}) => {
    body.innerHTML = '<p class="muted">Opening Google Calendar…</p>';
    try {
      status = await loadStatus();
      draw();
      if (announce && status.windowEnd) notice(`Refresh loads through ${longDate(status.windowEnd)}.`);
    } catch (err) {
      body.innerHTML = `<p class="form-error" role="alert">${esc(err.message)}</p>`;
    }
  };
  refresh();

  if (!noticedGcal) {
    const gcal = gcalParam();
    if (gcal != null) {
      noticedGcal = true;
      history.replaceState({}, '', location.pathname + (location.hash || '#/'));
      if (gcal === '1') {
        expand();
        notice('Google Calendar connected. Pick the calendar that should receive Upcoming dates.');
      } else if (gcal === 'denied') notice('Google Calendar sign-in was cancelled.');
      else if (gcal) notice('Could not connect Google Calendar. Try Connect again.');
    }
  }

  panel.addEventListener('change', e => {
    if (e.target.id !== 'gcal-span') return;
    const n = Number(e.target.value);
    if (!SPAN_DAYS.includes(n) || n === spanDays) return;
    spanDays = n;
    try { localStorage.setItem(SPAN_KEY, String(n)); } catch { /* private mode: this visit only */ }
    refresh({ announce: true });
  });
  tools.addEventListener('pointerover', e => {
    const tip = e.target.closest?.('.gcal-tip');
    if (!tip || !tools.contains(tip) || hoverTip === tip.dataset.gcalTip) return;
    hoverTip = tip.dataset.gcalTip;
    paintTips();
  });
  tools.addEventListener('pointerleave', () => { hoverTip = ''; paintTips(); });
  tools.addEventListener('focusin', e => {
    const tip = e.target.closest?.('.gcal-tip');
    if (!tip) return;
    hoverTip = tip.dataset.gcalTip;
    paintTips();
  });
  tools.addEventListener('focusout', e => {
    if (e.relatedTarget && tools.contains(e.relatedTarget)) return;
    hoverTip = '';
    paintTips();
  });
  panel.addEventListener('click', async e => {
    const tip = e.target.closest?.('.gcal-tip');
    if (tip && tools.contains(tip)) { pinnedTip = tip.dataset.gcalTip || ''; hoverTip = pinnedTip; paintTips(); }
    if (e.target.closest('#gcal-toggle')) {
      const next = !gcalOpen();
      setGcalOpen(next);
      applyOpen(panel, next);
      return;
    }
    if (e.target.closest('#gcal-copy-redirect')) {
      const text = document.querySelector('#gcal-redirect')?.textContent || '';
      try { await navigator.clipboard.writeText(text); notice('Redirect URL copied.'); }
      catch { notice('Copy the redirect URL from the box.'); }
      return;
    }
    if (e.target.closest('#gcal-gear')) {
      settingsOpen = !settingsOpen;
      showSetup = false;
      if (settingsOpen) expand();
      draw();
      return;
    }
    const prev = e.target.closest('#gcal-prev');
    if (prev) { if (!prev.disabled) { weeksStart = ymdAdd(weeksStart, -14); draw(); } return; }
    const next = e.target.closest('#gcal-next');
    if (next) { if (!next.disabled) { weeksStart = ymdAdd(weeksStart, 14); draw(); } return; }
    if (e.target.closest('#gcal-today')) { weeksStart = sundayOf(todayLocal()); draw(); return; }
    if (e.target.closest('#gcal-window-toggle')) { windowOpen = !windowOpen; draw(); return; }
    if (e.target.closest('#gcal-refresh')) { refresh({ announce: true }); return; }
    if (e.target.closest('#gcal-edit-creds')) { showSetup = true; settingsOpen = true; expand(); draw(); return; }
    if (e.target.closest('#gcal-cancel-creds')) { showSetup = false; draw(); return; }
    const removeBtn = e.target.closest('[data-gcal-remove]');
    if (removeBtn) {
      removeBtn.disabled = true;
      try {
        await api('google-calendar', { body: { remove: removeBtn.dataset.gcalRemove } });
        status = await loadStatus();
        settingsOpen = true;
        draw();
        notice('Secondary calendar removed. The primary calendar is unchanged.');
      } catch (err) { notice(err.message); if (removeBtn.isConnected) removeBtn.disabled = false; }
      return;
    }
    if (e.target.closest('#gcal-disconnect')) {
      e.target.disabled = true;
      try { await api('google-disconnect', { body: {} }); status = await loadStatus(); showSetup = false; settingsOpen = true; draw(); notice('Google Calendar disconnected.'); }
      catch (err) { notice(err.message); e.target.disabled = false; }
      return;
    }
    if (e.target.closest('#gcal-sync')) {
      if (queueing()) return notice('Turn Offline mode off before sending Upcoming dates to Google Calendar.');
      const btn = e.target.closest('#gcal-sync');
      const items = upcomingForCalendar(store.doc);
      if (!items.length) return notice('Nothing upcoming to send to Google Calendar.');
      btn.disabled = true;
      btn.classList.add('is-labeled');
      const label = btn.querySelector('.gcal-tip-label');
      if (label) label.textContent = `Sending ${items.length}…`;
      try {
        const result = await api('google-sync', { body: { items } });
        status = await loadStatus();
        expand();
        draw();
        notice(`Sent ${result.total} Upcoming date${result.total === 1 ? '' : 's'} to Google Calendar (${result.created} new, ${result.updated} updated).`);
      } catch (err) {
        notice(err.message);
        if (btn.isConnected) {
          btn.disabled = false;
          if (label) label.textContent = SEND_LABEL;
        }
      }
    }
  });
  panel.addEventListener('submit', async e => {
    const shorts = e.target.closest('#gcal-shorthand');
    if (shorts) {
      e.preventDefault();
      const submit = shorts.querySelector('[type=submit]');
      const pairs = [...shorts.querySelectorAll('.gcal-short-row')].map(row => {
        const condition = store.doc.conditions.find(c => c.id === row.dataset.id);
        return condition ? { condition, ...gcalShorthandFrom(row) } : null;
      }).filter(Boolean);
      submit.disabled = true;
      try { await saveConditionShorthand(pairs); }
      catch (err) { notice(err.message); }
      finally { if (submit.isConnected) submit.disabled = false; }
      return;
    }
    const setup = e.target.closest('#gcal-setup');
    const pick = e.target.closest('#gcal-pick');
    const secondary = e.target.closest('#gcal-secondary');
    if (!setup && !pick && !secondary) return;
    e.preventDefault();
    if (setup) {
      const err = setup.querySelector('.form-error');
      const submit = setup.querySelector('[type=submit]');
      submit.disabled = true; err.textContent = '';
      try {
        status = await api('google-config', { body: { clientId: setup.elements.clientId.value, clientSecret: setup.elements.clientSecret.value } });
        showSetup = false;
        settingsOpen = false;
        expand();
        draw();
        notice('Google Cloud client saved. Connect Google Calendar next.');
      } catch (ex) { err.textContent = ex.message; submit.disabled = false; }
      return;
    }
    if (secondary) {
      const submit = secondary.querySelector('[type=submit]');
      submit.disabled = true;
      try {
        await api('google-calendar', { body: { role: 'secondary', calendarId: secondary.elements.calendarId.value } });
        status = await loadStatus();
        settingsOpen = true;
        expand();
        draw();
        notice('Secondary calendar added. Sending Upcoming dates still writes only to the primary calendar.');
      } catch (ex) { notice(ex.message); if (submit.isConnected) submit.disabled = false; }
      return;
    }
    if (pick) {
      const submit = pick.querySelector('[type=submit]');
      submit.disabled = true;
      try {
        await api('google-calendar', { body: { calendarId: pick.elements.calendarId.value } });
        status = await loadStatus();
        settingsOpen = false;
        draw();
        expand();
        notice('Calendar selected. Send Upcoming dates to Google Calendar when you are ready.');
      } catch (ex) { notice(ex.message); submit.disabled = false; }
    }
  });
}
