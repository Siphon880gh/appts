// "This week" and "What's next" on the Conditions pages (they replace the old Upcoming page).
// This week is the current Sun–Sat week, past days included, and can reach back 2 or 3 weeks.
// What's next starts after this week and widens 30 → 60 → 90 days → All. The choice holds while the app is open.
import * as S from './schema.js';
import { store } from './store.js';
import { esc, eventRow, plural } from './ui.js';

const state = { back: 0, ahead: 30 };
const short = d => S.formatDate(d, { month: 'short', day: 'numeric' });
const span = (a, b) => `${short(a)} – ${a.slice(0, 7) === b.slice(0, 7) ? new Date(`${b}T12:00:00`).getDate() : short(b)}`;
const weekName = ago => ago === 0 ? 'This week' : ago === 1 ? 'Last week' : `${ago} weeks ago`;
const aheadName = v => v === 'all' ? 'All' : `${v} days`;
const bandName = b => b.days === Infinity ? 'Later' : `Next ${b.days} days`;

export function agendaAction(name, id) {
  if (name === 'agenda-back') state.back = S.AGENDA_BACK.includes(Number(id)) ? Number(id) : 0;
  else if (name === 'agenda-ahead') state.ahead = id === 'all' ? 'all' : S.AGENDA_AHEAD.includes(Number(id)) ? Number(id) : 30;
  else return false;
  store.render();
  // The page re-renders; keep the keyboard where it was.
  document.querySelector(`[data-action="${name}"][data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  return true;
}

/** scope: "all conditions" or a condition name, for headings. */
export function agendaHTML({ conditionId = '', scope = 'all conditions', compact = false } = {}) {
  const today = S.today(), a = S.agenda(store.doc, { from: today, back: state.back, ahead: state.ahead, conditionId });
  const row = ev => eventRow(ev, compact ? { compact: true } : {});
  const group = (title, sub, events, { marker = false, empty = '' } = {}) => {
    let rows = events.map(row).join('');
    if (marker) {
      // Today sits between what already happened this week and what is still to come.
      const i = events.findIndex(e => e.date >= today), mark = '<li class="today-marker" aria-label="Today">Today</li>';
      rows = i < 0 ? rows + mark : events.map((ev, j) => (j === i ? mark : '') + row(ev)).join('');
    }
    return `<section class="month agenda-group"><h4><span>${title}${sub ? ` <small>${sub}</small>` : ''}</span><span>${plural(events.length, 'item')}</span></h4>${events.length || marker ? `<ul class="event-list">${rows}</ul>` : ''}${!events.length && empty ? `<p class="muted agenda-empty">${empty}</p>` : ''}</section>`;
  };
  const seg = (action, label, opts, cur, name) => `<div class="segmented agenda-seg" role="group" aria-label="${label}">${opts.map(v => `<button type="button" data-action="${action}" data-id="${v}" aria-pressed="${v === cur}">${name(v)}</button>`).join('')}</div>`;

  const weeks = a.weeks.map(w => group(weekName(w.ago), span(w.start, w.end), w.events, { marker: w.ago === 0, empty: w.ago === 0 ? '' : 'Nothing that week.' })).join('');
  const backSeg = seg('agenda-back', 'How far back', S.AGENDA_BACK, state.back, v => v === 0 ? 'This week' : `${v} weeks back`);
  const aheadSeg = seg('agenda-ahead', 'How far ahead', S.AGENDA_AHEAD, state.ahead, aheadName);

  const shown = a.bands.filter(b => b.events.length);
  const bands = shown.map(b => group(bandName(b), b.days === Infinity ? `after ${short(b.from)}` : `through ${short(b.to)}`, b.events)).join('');
  const reach = state.ahead === 'all' ? 'anything after this week' : `the next ${state.ahead} days`;
  const empty = shown.length ? '' : `<p class="muted agenda-empty">${a.more.count ? `Nothing in ${reach}.` : `Nothing else upcoming for ${esc(scope)}.`}</p>`;
  const more = a.more.step ? `<button type="button" class="agenda-more" data-action="agenda-ahead" data-id="${a.more.step}">${a.more.step === 'all' ? `Show all ${plural(a.more.count, 'later item')}` : `Show the next ${a.more.step} days${a.more.stepCount ? ` (+${a.more.stepCount})` : ''}`}</button>` : '';

  return `<div class="agenda${compact ? ' compact' : ''}">
    <div class="agenda-block agenda-week"><div class="agenda-head"><h3>This week</h3>${backSeg}</div>${weeks}</div>
    <div class="agenda-block agenda-ahead"><div class="agenda-head"><h3>What's next <small>after this week</small></h3>${aheadSeg}</div>${bands}${empty}${a.more.count && a.more.step ? more : ''}</div>
  </div>`;
}
