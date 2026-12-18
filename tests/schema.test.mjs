// Domain tests for every built-in entry type plus custom types, tags, timeline filters,
// icons, and contrast. Run: node tests/schema.test.mjs   (seed data comes from PHP, the source of truth)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as S from '../js/schema.js';
import { ICON_KEYS, iconSVG, typeBadge, hasIcon } from '../js/icons.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const TODAY = '2026-11-17';
const php = code => JSON.parse(execFileSync(process.env.APPTS_PHP || 'php', ['-r', `require "includes/demo-seed.php"; echo json_encode(${code});`], { cwd: root }).toString());
const demo = php(`demo_doc("${TODAY}")`);
const blank = php('new_doc()');
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); checks++; };

const BUILTINS = ['doctor', 'visit', 'letter', 'appeal', 'supply', 'care', 'treatment', 'clinical_event', 'insurance_event', 'disruption', 'hh_auth', 'hh_visit', 'hh_event'];
eq(S.sortTypes(blank.types).map(t => t.id), BUILTINS, 'thirteen built-in seeds, in order');
eq(new Set(blank.types.map(t => t.icon)).size, 13, 'every built-in has a distinct icon');
ok(blank.types.every(t => hasIcon(t.icon)), 'every built-in icon exists in the SVG set');
eq(new Set(blank.types.map(t => t.color)).size, 13, 'every built-in has a distinct color');

// ---- every built-in type: valid entry, required title/fields, events, links, search, filter
const sampleValue = (doc, f, condId) => ({ text: 'Sample text', longtext: 'Line one\nLine two', date: '2026-12-01', number: 3, select: f.options[0], checkbox: true, link: S.linkTargets(doc, f, condId)[0]?.id ?? '' })[f.kind];
for (const typeId of BUILTINS) {
  const doc = structuredClone(demo);
  const type = S.typeById(doc, typeId);
  const condId = 'cond-knee';
  const entry = { id: `t-${typeId}`, conditionId: condId, typeId, title: `Zebra ${type.singular}`, values: {}, tagIds: ['tag-paperwork'] };
  for (const f of type.fields) entry.values[f.id] = sampleValue(doc, f, condId);
  eq(S.validateEntry(doc, type, entry), [], `${typeId}: fully filled entry is valid`);
  eq(S.validateEntry(doc, type, { ...entry, title: ' ' }).length, 1, `${typeId}: title required`);
  for (const f of type.fields.filter(f => f.required)) ok(S.validateEntry(doc, type, { ...entry, values: { ...entry.values, [f.id]: '' } }).some(e => e.includes(f.label)), `${typeId}: ${f.label} required`);
  for (const f of type.fields.filter(f => f.kind === 'date')) ok(S.validateEntry(doc, type, { ...entry, values: { ...entry.values, [f.id]: '2026-13-01' } }).length === 1, `${typeId}: bad ${f.label} rejected`);
  for (const f of type.fields.filter(f => f.kind === 'number')) ok(S.validateEntry(doc, type, { ...entry, values: { ...entry.values, [f.id]: 'abc' } }).length === 1, `${typeId}: bad ${f.label} rejected`);
  for (const f of type.fields.filter(f => f.kind === 'link')) {
    ok(S.linkTargets(doc, f, condId).every(e => e.typeId === f.target), `${typeId}.${f.id}: link targets are ${f.target}s`);
    ok(S.validateEntry(doc, type, { ...entry, values: { ...entry.values, [f.id]: 'ghost' } }).length === 1, `${typeId}.${f.id}: dangling link rejected`);
  }
  doc.entries.push(entry);
  const events = S.entryEvents(doc, entry, { spans: false });
  eq(events.length, type.fields.filter(f => f.kind === 'date').length, `${typeId}: one event per date field`);
  ok(type.primaryDateField === '' || events.some(e => e.primary), `${typeId}: primary date marked`);
  ok(S.filterEntries(doc, { query: `zebra ${type.singular.split(' ')[0]}` }).some(e => e.id === entry.id), `${typeId}: found by search`);
  ok(S.filterEntries(doc, { typeIds: [typeId] }).every(e => e.typeId === typeId), `${typeId}: type filter exact`);
  ok(S.filterEntries(doc, { typeIds: [typeId], conditionId: condId }).some(e => e.id === entry.id), `${typeId}: condition + type filter`);
  for (const f of type.fields.filter(f => f.kind === 'link' && entry.values[f.id])) ok(S.backlinks(doc, entry.values[f.id]).some(b => b.entry.id === entry.id), `${typeId}.${f.id}: backlink computed`);
  // Every built-in is used by the demo seed and renders a badge
  ok(demo.entries.some(e => e.typeId === typeId), `${typeId}: demo seed uses it`);
  ok(typeBadge(type).includes(`data-icon="${type.icon}"`), `${typeId}: badge renders its icon`);
}

// ---- cross-links in demo: visit→doctor, letter→visit
const backs = S.backlinks(demo, 'doc-ortho').map(b => b.entry.id);
ok(backs.includes('visit-knee-follow') && backs.includes('letter-pt-ref'), 'doctor backlinks include visits and letters');
ok(S.backlinks(demo, 'visit-rad-consult').some(b => b.entry.typeId === 'letter'), 'letter links to visit');

// ---- custom type: create, every field kind, use, reorder, remove (data kept), archive
let custom = S.newType(blank, 'Lab results');
ok(!hasIcon(custom.icon) && iconSVG(custom.icon).includes('data-icon="placeholder"'), 'custom type without icon shows placeholder (G18)');
ok(iconSVG('not-a-real-icon').includes('data-icon="placeholder"'), 'unknown icon key falls back to placeholder (G18)');
for (const kind of S.FIELD_KINDS.map(k => k.kind)) custom = S.addField(custom, { label: `My ${kind}`, kind, options: ['Low', 'Normal'], target: 'visit' });
eq(custom.fields.map(f => f.kind), ['text', 'longtext', 'date', 'number', 'select', 'checkbox', 'link'], 'every field kind added');
assert.throws(() => S.addField(custom, { label: 'my TEXT', kind: 'text' }), /already has/); checks++;
assert.throws(() => S.addField(custom, { label: 'Empty select', kind: 'select', options: [] }), /option/); checks++;
custom = { ...custom, primaryDateField: custom.fields[2].id };
const doc = structuredClone(demo); doc.types.push(custom);
const values = Object.fromEntries(custom.fields.map(f => [f.id, sampleValue(doc, f, 'cond-knee')]));
const labEntry = { id: 'lab-1', conditionId: 'cond-knee', typeId: custom.id, title: 'A1C panel', values, tagIds: [] };
eq(S.validateEntry(doc, custom, labEntry), [], 'custom entry valid'); doc.entries.push(labEntry);
ok(S.allEvents(doc).some(e => e.entryId === 'lab-1' && e.primary), 'custom entry on timeline');
const reloaded = JSON.parse(JSON.stringify(doc));
ok(S.typeById(reloaded, custom.id).fields.length === 7 && S.entryById(reloaded, 'lab-1').values[custom.fields[3].id] === 3, 'custom type + entry survive JSON round trip (G4)');
const moved = S.moveField(custom, custom.fields[6].id, -6);
eq(moved.fields[0].kind, 'link', 'field reordered to top');
const textId = custom.fields[0].id;
const removed = S.removeField(custom, textId);
ok(!removed.fields.some(f => f.id === textId) && removed.retiredFields.some(f => f.id === textId), 'removed field retired');
eq(S.retiredValues(removed, labEntry).map(r => r.value), ['Sample text'], 'retired value still readable');
ok(S.matchesSearch({ ...doc, types: doc.types.map(t => t.id === custom.id ? removed : t) }, labEntry, 'sample text'), 'retired values remain searchable');
eq(S.restoreField(removed, textId).fields.at(-1).id, textId, 'retired field restorable');
const noPrimary = S.removeField(custom, custom.primaryDateField);
eq(noPrimary.primaryDateField, '', 'removing the primary date clears it safely');
ok(S.archiveType(custom).archived && S.activeTypes({ types: [S.archiveType(custom)] }).length === 0, 'archived type hidden from active list');
ok(S.allEvents({ ...doc, types: doc.types.map(t => t.id === custom.id ? S.archiveType(custom) : t) }).some(e => e.entryId === 'lab-1'), 'archived type entries stay on timeline');

// ---- timeline type filter derives from present types (G14)
const knee = S.allEvents(demo, { conditionId: 'cond-knee' });
const kneeTypes = S.timelineTypes(demo, knee).map(x => x.type.id);
eq(new Set(kneeTypes), new Set(knee.map(e => e.typeId)), 'type chips = types present in timeline');
ok(!kneeTypes.includes('doctor'), 'types without date events (doctors) are not offered');
const diabetes = S.allEvents(demo, { conditionId: 'cond-diabetes' });
eq(S.timelineTypes(demo, diabetes).map(x => x.type.id).sort(), ['appeal', 'disruption', 'supply', 'visit'], 'per-condition chips reflect only that condition');
const visitsAndAppeals = S.filterEvents(demo, knee, { typeIds: ['visit', 'appeal'] });
ok(visitsAndAppeals.length && visitsAndAppeals.every(e => ['visit', 'appeal'].includes(e.typeId)) && visitsAndAppeals.length === knee.filter(e => ['visit', 'appeal'].includes(e.typeId)).length, 'type filter (OR) exact');
eq(S.timelineTypes(demo, knee).reduce((n, x) => n + x.count, 0), knee.length, 'type counts add up');

// ---- tags: create on the fly, AND filter (G15, G16)
const pending = [];
const first = S.findOrCreateTag(demo, '  Needs  callback ', pending); pending.push(first.tag);
ok(first.created && first.tag.label === 'Needs callback', 'tag created on the fly, whitespace normalised');
ok(!S.findOrCreateTag(demo, 'needs CALLBACK', pending).created, 'case-insensitive reuse of pending tag');
ok(!S.findOrCreateTag(demo, 'paperwork').created, 'existing tag reused');
const all = S.allEvents(demo);
const one = S.filterEvents(demo, all, { tagIds: ['tag-follow-up'] });
const two = S.filterEvents(demo, all, { tagIds: ['tag-follow-up', 'tag-billing'] });
ok(one.length > two.length && two.length > 0, 'two tags narrow more than one');
ok(two.every(e => e.tagIds.includes('tag-follow-up') && e.tagIds.includes('tag-billing')), 'multi-tag filter is AND');
eq(new Set(S.timelineTags(demo, all).map(x => x.tag.id)), new Set(all.flatMap(e => e.tagIds)), 'tag chips = tags present in timeline');
ok(S.filterEvents(demo, all, { typeIds: ['appeal'], tagIds: ['tag-billing'] }).every(e => e.typeId === 'appeal'), 'type + tag combine');

// ---- upcoming + relative days
const next = S.upcoming(demo, { from: TODAY });
ok(next.every((e, i) => e.date >= TODAY && (i === 0 || next[i - 1].date <= e.date)), 'upcoming sorted, future only');
ok(next.some(e => e.fieldId === 'valid_until'), 'authorization expiry shows as upcoming');
eq([S.relativeDay(TODAY, TODAY), S.relativeDay('2026-11-18', TODAY), S.relativeDay('2026-11-20', TODAY), S.relativeDay('2026-11-15', TODAY)], ['Today', 'Tomorrow', 'In 3 days', '2 days ago'], 'relative day labels');
eq(S.conditionStats(demo, 'cond-skin').next.date >= TODAY, true, 'condition next item');

// ---- contrast (G19)
for (const t of blank.types) ok(S.contrastRatio(t.color, S.readableText(t.color)) >= 4.5, `${t.id} badge ink contrast`);
let seed = 7; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let i = 0; i < 500; i++) { const c = '#' + Math.floor(rand() * 0xffffff).toString(16).padStart(6, '0'); ok(S.contrastRatio(c, S.readableText(c)) >= 4.5, `random ${c} contrast`); }
for (const c of S.TYPE_COLORS) ok(S.contrastRatio(c, S.readableText(c)) >= 4.5, `swatch ${c} contrast`);
eq(ICON_KEYS.length >= 20, true, 'icon picker offers at least 20 icons');

console.log(`PASS: ${checks} domain checks across ${BUILTINS.length} built-in types, custom types, tags, timeline filters, icons, contrast.`);

// ---- documents (G24, G25)
const D = await import('../js/documents.js');
const docs = D.documentList(demo);
ok(docs.length === 5 && docs.some(d => d.owner.kind === 'condition'), 'documents gathered from entries and conditions');
{ // t69u: one file (same sha id) linked to two entries is ONE document listing both records
  const shared = structuredClone(demo), att = shared.entries.find(e => (e.attachments || []).length).attachments[0];
  const other = shared.entries.find(e => !(e.attachments || []).some(a => a.id === att.id));
  other.attachments = [...(other.attachments || []), { ...att, addedAt: '2000-01-01T00:00:00Z' }];
  const list = D.documentList(shared), one = list.filter(d => d.file.id === att.id);
  ok(list.length === docs.length && one.length === 1 && one[0].owners.length === 2 && one[0].owners.some(o => o.id === other.id), 'Documents dedupes by file sha: one card, both linked entries kept');
  ok(D.filterDocuments(list, { query: other.title.split(' ')[0] }).some(d => d.file.id === att.id), 'searching either linked record finds the shared document');
}
eq(D.documentKinds(docs).map(k => [k.kind, k.count]), [['pdf', 3], ['image', 2]], 'file-type chips derived from uploads');
eq(new Set(D.documentLabels(demo, docs).map(x => x.label.id)), new Set(docs.map(d => d.labelId)), 'label chips derived from uploads');
ok(D.filterDocuments(docs, { kinds: ['pdf'] }).every(d => d.kind === 'pdf') && D.filterDocuments(docs, { kinds: ['pdf'] }).length === 3, 'filter by file type');
eq(D.filterDocuments(docs, { labelIds: ['lab'] }).map(d => d.file.name), ['Sample lab report.pdf'], 'filter by label');
eq(D.filterDocuments(docs, { kinds: ['image'], labelIds: ['imaging'] }).length, 1, 'type + label combine');
eq(D.filterDocuments(docs, { conditionId: 'cond-diabetes' }).length, 1, 'filter by condition');
eq(D.groupDocuments(demo, docs, 'kind').map(g => g.title), ['PDF', 'Image'], 'group by file type');
ok(D.groupDocuments(demo, docs, 'label')[0].key === 'lab', 'group by label in label order');
const lbl = D.findOrCreateLabel(demo, 'Pathology'); ok(lbl.created, 'custom label created on the fly');
const withLabel = { ...demo, docLabels: [...demo.docLabels, lbl.label] };
ok(!D.findOrCreateLabel(withLabel, 'pathology').created, 'custom label reused');
eq([D.defaultLabelFor({ id: 'visit' }, { visit_kind: 'Lab work' }), D.defaultLabelFor({ id: 'visit' }, {}), D.defaultLabelFor({ id: 'letter' })], ['lab', 'consultation', 'insurance'], 'default labels');
console.log('PASS: document helpers (types, labels, filters, grouping).');
{
  const all = S.upcoming(demo, { from: TODAY }), one = S.upcoming(demo, { from: TODAY, onePerEntry: true });
  const ids = one.map(e => e.entryId);
  ok(ids.length === new Set(ids).size && one.length < all.length, 'Next up shows one event per entry');
  ok(one.every((e, i) => i === 0 || one[i - 1].date <= e.date), 'Next up stays in date order');
  console.log('PASS: next-up dedupe.');
}
{
  // This week + What's next (Conditions page; replaces Upcoming). TODAY 2026-11-17 is a Tuesday.
  eq([S.weekStart(TODAY), S.weekStart('2026-11-15'), S.weekStart('2026-11-21')], ['2026-11-15', '2026-11-15', '2026-11-15'], 'weeks start on Sunday');
  const all = S.allEvents(demo, { spans: false });
  const a = S.agenda(demo, { from: TODAY });
  eq(a.weeks.map(w => [w.start, w.end]), [['2026-11-15', '2026-11-21']], 'default: this week only');
  eq(a.weeks[0].events, all.filter(e => e.date >= '2026-11-15' && e.date <= '2026-11-21'), 'this week keeps its past days');
  eq(a.bands.map(b => b.days), [30], 'default reaches 30 days');
  ok(a.bands[0].events.every(e => e.date > '2026-11-21' && e.date <= '2026-12-17'), 'next 30 days starts after this week');
  const b3 = S.agenda(demo, { from: TODAY, back: 3 });
  eq(b3.weeks.map(w => w.ago), [3, 2, 1, 0], 'three weeks back, oldest first');
  eq(b3.weeks[0].start, '2026-10-25', 'three weeks back starts on that Sunday');
  const full = S.agenda(demo, { from: TODAY, ahead: 'all' });
  eq(full.bands.map(b => b.days), [30, 60, 90, Infinity], 'All adds every band, then Later');
  eq(full.bands.flatMap(b => b.events), all.filter(e => e.date > '2026-11-21'), 'bands cover everything after this week once, in order');
  eq(full.more, { count: 0, step: null, stepCount: 0 }, 'nothing past All');
  const later = all.filter(e => e.date > '2026-12-17').length;
  eq([a.more.count, a.more.step], [later, 60], '30 days says how much is past it and offers 60');
  eq(S.agenda(demo, { from: TODAY, ahead: 90 }).more.step, 'all', '90 days offers All next');
  console.log('PASS: this week + what\'s next.');
}
{
  // G29/G30: built-in status fields allow free text; the disruption type is "Other care disruptions".
  const dis = S.typeById(demo, 'disruption');
  ok(dis.name === 'Other care disruptions' && dis.singular === 'Other care disruption', 'disruption type renamed');
  const statusFields = demo.types.flatMap(t => t.fields.filter(f => f.label === 'Status').map(f => [t.id, f]));
  ok(statusFields.length === 6 && statusFields.every(([, f]) => f.kind === 'select' && f.allowCustom === true), 'all 6 built-in Status fields allow free text');
  ok(S.typeById(demo, 'doctor').fields.find(f => f.id === 'role').allowCustom === false, 'other built-in selects stay preset-only');
  // G28: typed values are offered again; presets-only fields keep an odd stored value visible.
  const supply = S.typeById(demo, 'supply'), st = supply.fields.find(f => f.id === 'status');
  const ch = S.selectChoices(demo, 'supply', st);
  ok(ch.used.includes('Backordered at pharmacy') && !ch.used.some(v => st.options.includes(v)), 'typed status offered under Used before');
  ok(S.selectChoices(demo, 'supply', st, 'Brand new text').used[0] === 'Brand new text', 'current custom value listed first');
  const role = S.typeById(demo, 'doctor').fields.find(f => f.id === 'role');
  const rc = S.selectChoices(demo, 'doctor', role, 'Odd legacy');
  ok(rc.used.length === 0 && rc.presets.includes('Odd legacy'), 'presets-only select keeps a legacy value without offering free text');
  ok(S.FREE_TEXT && !st.options.includes(S.FREE_TEXT), 'free-text sentinel never collides with an option');
  const t2 = S.addField({ id: 'x', fields: [], retiredFields: [] }, { label: 'Result', kind: 'select', options: ['Low', 'High'], allowCustom: true });
  const t3 = S.addField(t2, { label: 'Note', kind: 'text', allowCustom: true });
  ok(t2.fields[0].allowCustom === true && !('allowCustom' in t3.fields[1]), 'custom select fields can allow free text');
  ok(S.updateField(t2, t2.fields[0].id, { allowCustom: false }).fields[0].allowCustom === false, 'free text can be switched off');
  // A typed status is found by search and by the timeline filter.
  const entry = demo.entries.find(e => e.values?.status === 'Backordered at pharmacy');
  ok(S.matchesSearch(demo, entry, 'backordered'), 'search finds a typed status');
  const evs = S.filterEvents(demo, S.allEvents(demo), { query: 'backordered at pharmacy' });
  ok(evs.length > 0 && evs.every(ev => ev.entryId === entry.id), 'timeline filter finds a typed status');
  console.log('PASS: free-text statuses and Other care disruptions.');
}

// ---- home health countdown (G33, G34) --------------------------------------------------------
{
  const doc = structuredClone(demo);
  const auth1 = S.entryById(doc, 'hh-auth-1'), auth2 = S.entryById(doc, 'hh-auth-2');
  const u1 = S.authUsage(doc, auth1, TODAY), u2 = S.authUsage(doc, auth2, TODAY);
  eq([u1.used, u1.left, u1.state], [6, 0, 'superseded'], 'demo: first authorization used 6 of 6 and is continued by the second');
  eq(u1.notCounted, { 'Missed: nurse unavailable': 1, 'Missed: patient at clinic': 1, 'Missed: waiting for insurance approval': 1 }, 'demo: each missed reason listed, none counted');
  eq([u2.authorized, u2.used, u2.left, u2.state, u2.attention], [5, 3, 2, 'low', true], 'demo: second authorization has 2 of 5 left and warns');
  eq(S.authCountdown(u2), '2 of 5 authorized visits left', 'countdown text');
  ok(/Only 2 visits left/.test(S.authMessage(u2)), 'low warning text');
  eq(S.homeHealthAuths(doc).map(a => a.entry.id), ['hh-auth-2'], 'overview lists only the current authorization');
  eq(S.homeHealthAuths(doc, { conditionId: 'cond-knee' }), [], 'condition filter applies');
  // Countdown math on a fresh authorization.
  const auth = { id: 'a', conditionId: 'cond-skin', typeId: 'hh_auth', title: 'Auth', values: { visits_authorized: 4, status: 'Approved', end: '2026-12-31' } };
  const visit = (id, outcome, authorization = 'a') => ({ id, conditionId: 'cond-skin', typeId: 'hh_visit', title: 'Visit', values: { date: '2026-11-10', authorization, outcome } });
  const d = { ...structuredClone(demo), entries: [auth] };
  const usage = () => S.authUsage(d, auth, TODAY);
  eq([usage().left, usage().state], [4, 'ok'], 'no visits: 4 of 4 left');
  d.entries.push(visit('v1', 'Completed'), visit('v2', 'completed '));
  eq([usage().used, usage().left, usage().state], [2, 2, 'low'], 'completed visits count (any case), low at 2 left');
  for (const [id, o] of [['m1', 'Missed: waiting for insurance approval'], ['m2', 'Missed: nurse unavailable'], ['m3', 'Missed: patient at clinic'], ['m4', 'Nurse stuck in traffic'], ['s1', 'Scheduled'], ['s2', 'Rescheduled'], ['s3', '']]) d.entries.push(visit(id, o));
  eq(usage().used, 2, 'missed, typed, scheduled, rescheduled, and blank outcomes never count');
  eq(Object.keys(usage().notCounted).sort(), ['Missed: nurse unavailable', 'Missed: patient at clinic', 'Missed: waiting for insurance approval', 'Nurse stuck in traffic'], 'missed and typed reasons are listed');
  d.entries.push(visit('o1', 'Completed', 'other-auth'));
  eq(usage().used, 2, 'visits linked to another authorization do not count');
  d.entries.push(visit('v3', 'Completed'));
  eq([usage().left, usage().state], [1, 'low'], '1 left still warns');
  d.entries.push(visit('v4', 'Completed'));
  eq([usage().left, usage().state, usage().attention], [0, 'used-up', true], 'all used: used up');
  d.entries.push(visit('v5', 'Completed'));
  eq([usage().left, usage().over], [0, 1], 'an extra completed visit shows as over, never negative');
  ok(/1 over/.test(S.authMessage(usage())), 'over count in the message');
  d.entries.push({ id: 'ev', conditionId: 'cond-skin', typeId: 'hh_event', title: 'Waiting', values: { date: '2026-11-12', event_kind: 'Waiting for further approval', authorization: 'a' } });
  eq(usage().state, 'awaiting', 'a "Waiting for further approval" event marks the authorization as awaiting');
  d.entries.pop();
  auth.values.status = 'Pending approval';
  eq(usage().state, 'awaiting', 'Pending approval status is awaiting');
  auth.values.status = 'Approved';
  d.entries = [auth, visit('v1', 'Completed')];
  auth.values.end = '2026-11-01';
  eq(usage().state, 'ended', 'past end date with visits left: ended, no warning');
  eq(S.homeHealthAuths(d, { from: TODAY }).length, 0, 'ended authorizations drop off the overview');
  d.entries.push({ id: 'b', conditionId: 'cond-skin', typeId: 'hh_auth', title: 'Next', values: { visits_authorized: 6, previous: 'a' } });
  eq(usage().state, 'superseded', 'a newer authorization that continues this one supersedes it');
  // Home health events and outcomes filter on the timeline like any type.
  const evs = S.filterEvents(demo, S.allEvents(demo), { typeIds: ['hh_event'] });
  eq([...new Set(evs.map(e => e.entryId))].sort(), ['hh-ev-case-mgr', 'hh-ev-waiting'], 'timeline type filter shows exactly the home health events');
  ok(S.filterEvents(demo, S.allEvents(demo), { query: 'case manager' }).some(e => e.entryId === 'hh-ev-case-mgr'), 'search finds "Spoke to home health case manager"');
  ok(S.filterEvents(demo, S.allEvents(demo), { query: 'patient at clinic' }).some(e => e.entryId === 'hh-v6'), 'search finds a missed-visit reason');
  console.log('PASS: home health countdown.');
}

{ // Saved views (t27u) and condition short name + description (t30u)
  const d = { ...demo, filters: [] };
  const tag = d.tags[0], type = d.types[0];
  const state = { typeIds: new Set([type.id]), tagIds: new Set([tag.id]), disruptions: false, conditionId: '', range: 'all' };
  const v = S.viewFromState(d, 'Blocked / hiccups', state);
  ok(S.isViewId(v.id) && v.name === 'Blocked / hiccups', 'a view gets a view-… id and its name');
  d.filters.push(v, { ...v, id: 'view-gone', name: 'Old', tagIds: ['tag-missing'], typeIds: [], range: 'bogus' });
  eq(S.savedViews(d).map(x => x.name), ['Blocked / hiccups', 'Old'], 'savedViews lists views (not the Disruptions record)');
  ok(S.viewIsActive(d, v, state), 'a view is active when the Timeline shows exactly its filters');
  ok(!S.viewIsActive(d, v, { ...state, disruptions: true }), 'turning Disruptions on means the view is no longer the one showing');
  const restored = S.stateFromView(d, d.filters[1]);
  ok(restored.tagIds.size === 0 && restored.range === 'all', 'ids that no longer exist and bad ranges are dropped when a view is applied');
  eq(S.splitConditionName('Left Lateral Heel (ALM*)[Acral lentiginous melanoma, rare]'), { name: 'Left Lateral Heel (ALM)', description: 'Acral lentiginous melanoma, rare' }, 'Name[description] splits, and the * hint is dropped from the name');
  eq(S.splitConditionName('Knee pain'), { name: 'Knee pain', description: '' }, 'a plain name stays whole');
  eq(S.conditionDescription({ name: 'x' }), '', 'older conditions without a description read as empty');
  ok(S.timelineIsDefault(S.defaultTimelineState()), 't45u: the default Timeline state has no view or filter on');
  ok(!S.timelineIsDefault({ ...S.defaultTimelineState(), disruptions: true }) && !S.timelineIsDefault({ ...S.defaultTimelineState(), tagIds: new Set(['x']) }) && !S.timelineIsDefault({ ...S.defaultTimelineState(), conditionId: 'c1' }), 't45u: any view, preset, or filter counts as on');
  console.log('PASS: saved views and condition descriptions.');
}

// ---- t76u / t77u: authorization periods, date status, Need your input
{
  const doc = structuredClone(blank);
  doc.conditions.push({ id: 'c1', name: 'Heel', status: 'active', color: '#336699' });
  const L = (id, values, extra = {}) => ({ id, conditionId: 'c1', typeId: 'letter', title: id, values, tagIds: [], ...extra });
  doc.entries.push(
    L('ref-full', { letter_kind: 'Referral', status: 'Approved', issued: '2026-11-01', valid_from: '2026-11-04', valid_until: '2027-02-04', visit: 'v1' }),
    L('ref-issued', { letter_kind: 'Prior authorization', status: 'Approved', issued: '2026-09-27', valid_until: '2027-03-26' }),
    L('ref-nodates', { letter_kind: 'Referral', status: 'Approved' }),
    L('ref-denied', { letter_kind: 'Referral', status: 'Denied', issued: '2026-10-14' }),
    L('records', { letter_kind: 'Records request', status: 'Requested', issued: '2026-09-17' }),
    { id: 'v1', conditionId: 'c1', typeId: 'visit', title: 'Consult', values: { date: '2026-12-02' }, tagIds: [] },
    { id: 'hh1', conditionId: 'c1', typeId: 'hh_auth', title: 'HH auth', values: { start: '2026-11-10' }, tagIds: [] },
    { id: 'hv1', conditionId: 'c1', typeId: 'hh_visit', title: 'Nurse visit', values: { date: '2026-11-12', authorization: 'hh1' }, tagIds: [] },
  );
  const type = S.typeById(doc, 'letter'), e = id => S.entryById(doc, id);
  ok(type.fields.some(f => f.id === 'valid_from' && f.kind === 'date' && !f.required), 'letters have an optional Valid from date');
  eq(S.spanFor(type, e('ref-full')), { start: '2026-11-04', startField: 'valid_from', end: '2027-02-04', endField: 'valid_until' }, 'span uses Valid from .. Valid until');
  eq(S.spanFor(type, e('ref-issued')).start, '2026-09-27', 'no Valid from: the period starts at the recorded Issued date');
  ok(S.spanFor(type, e('ref-issued')).fromIssued === true && !('valid_from' in e('ref-issued').values), 'the Issued fallback is display only, nothing is stored');
  ok(S.spanFor(type, e('ref-nodates')) === null && S.spanFor(type, e('ref-denied')) === null, 'no end date or no dates: no span (nothing guessed)');
  eq(S.displayDate(type, e('ref-full')), '2026-11-04', 'an authorization sits at its start date');
  eq(S.displayDate(type, e('records')), '2026-09-17', 'other letters sit at their main date');
  const evs = S.entryEvents(doc, e('ref-full'));
  eq(evs.map(x => [x.date, !!x.span, x.end || '']), [['2026-11-04', true, '2027-02-04'], ['2026-11-01', false, '']], 'timeline: one span event at the start (the end folds in), Issued kept');
  eq(S.entryEvents(doc, e('ref-issued')).length, 1, 'Issued anchor folds into the span event');
  ok(S.allEvents(doc).some(x => x.key === 'ref-full:span') && !S.allEvents(doc).some(x => x.key === 'ref-full:valid_until'), 'allEvents uses spans');
  ok(S.upcoming(doc, { from: '2026-11-17' }).some(x => x.key === 'ref-full:valid_until'), 'Upcoming still reminds of the Valid until deadline');
  eq(S.spanRelated(doc, e('ref-full')).map(r => [r.date, r.entryId]), [['2026-11-01', 'ref-full'], ['2026-12-02', 'v1']], 'related dates: other dates of the entry and visits using it');
  eq(S.spanFor(S.typeById(doc, 'hh_auth'), e('hh1')), { start: '2026-11-10', startField: 'start', end: '', endField: 'end' }, 'home health authorization span start..end');
  eq(S.spanRelated(doc, e('hh1')).map(r => r.entryId), ['hv1'], 'related dates include visits that use the authorization');
  // Date status
  eq(S.DEPENDENCY.map(d => d.id), ['', 'communicate-to', 'communicate-from', 'uncertain', 'pending', 'blocked'], 'six date statuses, in cycle order');
  eq(S.DEPENDENCY.map(d => d.label), ['No status', 'Will communicate to', 'Will communicate from', 'Uncertain', 'Pending', 'Blocked'], 'status labels');
  eq(new Set(S.DEPENDENCY.map(d => d.icon)).size, 6, 'each status has its own icon');
  ok(S.DEPENDENCY[1].help.startsWith('Some clinics ask to be notified as soon as an imaging order (such as a PET scan or radiology) is authorized and scheduled'), "Weng's Will communicate to text");
  let id = '', seen = [];
  for (let i = 0; i < 6; i++) { id = S.nextDependency(id); seen.push(id); }
  eq(seen, ['communicate-to', 'communicate-from', 'uncertain', 'pending', 'blocked', ''], 'tapping cycles through every state back to none');
  eq(S.dependencyOf({}).id, '', 'entries without a status read as none');
  eq(S.DOC_STATES.map(d => [d.id, d.label]), [['', 'No document status'], ['ok', 'OK'], ['need-scan', 'Need scan'], ['took-pic', 'Took pic']], 'document states, in cycle order');
  let ds = '', dseen = []; for (let i = 0; i < 4; i++) { ds = S.nextDocState(ds); dseen.push(ds); }
  eq(dseen, ['ok', 'need-scan', 'took-pic', ''], 'document state cycles back to none');
  ok(/scanned/.test(S.DOC_STATES[1].help) && /not scanned/.test(S.DOC_STATES[3].help), 'OK = captured and scanned; Took pic = not scanned yet');
  eq(S.docStateOf({}).id, '', 'entries without a document state read as none');
  // Need your input
  const need = S.needsInput(doc, { conditionId: 'c1' }).map(i => i.key);
  eq(need, ['ref-issued:valid_from', 'ref-nodates:valid_from', 'ref-nodates:valid_until', 'hh1:end'], 'Need your input: authorizations missing a start or end date only');
  ok(S.needsInput(doc, { conditionId: 'c1' }).every(i => i.kind === 'date' && i.title && i.label), 'items carry title, field label and kind');
  eq(S.needsInput(doc, { conditionId: 'c1' })[0].hint, 'Issued Sep 27, 2026', 'hint shows the recorded Issued date, never a prefilled value');
  e('ref-issued').values.valid_from = '2026-09-27';
  ok(!S.needsInput(doc).some(i => i.entryId === 'ref-issued'), 'an answered item drops out');
  eq(S.needsInput(doc, { conditionId: 'other' }), [], 'scoped to the condition');
  ok(Array.isArray(S.NEEDS_INPUT_RULES) && S.NEEDS_INPUT_RULES.length >= 1, 'rules are an extensible list');
  console.log('PASS: authorization periods, date status, Need your input.');
}

// ---- t79u: tips from the entry's own dates
{
  const doc = structuredClone(blank);
  doc.conditions.push({ id: 'c1', name: 'Heel', status: 'active', color: '#336699' });
  doc.tags.push({ id: 'tag-den', label: 'Denied', color: '#aa0000' });
  const add = (id, typeId, values, extra = {}) => { const e = { id, conditionId: 'c1', typeId, title: id, values, tagIds: [], ...extra }; doc.entries.push(e); return e; };
  const tip = (e, from = '2026-11-17') => S.tipsFor(doc, e, { from });
  eq(tip(add('ref', 'letter', { letter_kind: 'Referral', status: 'Approved', issued: '2026-08-07', valid_until: '2027-02-03' })).map(t => t.text), ['You have until Feb 3, 2027 to use this referral.'], 'approved referral with a range: use-by tip');
  eq(tip(add('pa', 'letter', { letter_kind: 'Prior authorization', status: 'Approved', valid_from: '2026-09-27', valid_until: '2027-03-26' }))[0].text, 'You have until Mar 26, 2027 to use this authorization.', 'approved prior authorization: use-by tip');
  eq(tip(add('pa-noend', 'letter', { letter_kind: 'Prior authorization', status: 'Approved', issued: '2026-09-27' })), [], 'no end date: no tip (nothing invented)');
  eq(tip(add('den', 'insurance_event', { date: '2026-11-01', event_kind: 'Denied', respond_by: '2026-12-31' }))[0].text, 'You have until Dec 31, 2026 to appeal.', 'insurance denial with Respond by: appeal tip');
  eq(tip(add('den-noend', 'insurance_event', { date: '2026-11-01', event_kind: 'Denied' })), [], 'denial without an end date: no tip');
  eq(tip(add('den-letter', 'letter', { letter_kind: 'Referral', status: 'Denied', issued: '2026-10-14', valid_until: '2027-01-12' }))[0].id, 'appeal-by', 'a denied letter with a range gets the appeal tip, not use-by');
  eq(tip(add('hh', 'hh_auth', { start: '2026-11-07', end: '2026-12-07', status: 'Approved' }))[0].text, 'You have until Dec 7, 2026 to use this authorization and its visits.', 'home health authorization: use-by tip');
  eq(tip(add('hh-den', 'hh_auth', { start: '2026-11-07', end: '2026-12-07', status: 'Denied' }))[0].id, 'appeal-by', 'denied home health authorization: appeal tip');
  eq(tip(add('tagged', 'letter', { letter_kind: 'Other', status: 'Pending', issued: '2026-10-01', valid_until: '2026-12-01' }, { tagIds: ['tag-den'] }))[0].id, 'appeal-by', 'a Denied tag counts as a denial');
  eq(tip(doc.entries.find(e => e.id === 'ref'), '2027-03-01')[0], { id: 'use-by', end: '2027-02-03', past: true, text: 'This referral ended Feb 3, 2027.' }, 'past the end: says it ended');
  eq(tip(add('pending', 'letter', { letter_kind: 'Referral', status: 'Pending', issued: '2026-10-01', valid_until: '2026-12-01' })), [], 'pending: no tip');
  eq(tip(add('visit', 'visit', { date: '2026-12-01' })), [], 'other entries: no tip');
  ok(Array.isArray(S.TIPS) && S.TIPS.every(t => t.id && typeof t.applies === 'function' && typeof t.text === 'function'), 'tips are an extensible table');
  console.log('PASS: tips.');
}

// ---- t81u: deadline-bearing entries are spans from their own start date
{
  const doc = structuredClone(blank);
  doc.conditions.push({ id: 'c1', name: 'Heel', status: 'active', color: '#336699' });
  const add = (id, typeId, values) => { const e = { id, conditionId: 'c1', typeId, title: id, values, tagIds: [] }; doc.entries.push(e); return e; };
  const den = add('den', 'insurance_event', { date: '2026-11-09', event_kind: 'Denied', respond_by: '2027-01-13' });
  const ap = add('ap', 'appeal', { status: 'Open', opened: '2026-11-18', deadline: '2027-01-13' });
  const ap2 = add('ap2', 'appeal', { status: 'Open', deadline: '2027-01-13' });
  const bad = add('bad', 'appeal', { status: 'Open', opened: '2027-02-01', deadline: '2027-01-13' });
  const T = id => S.typeById(doc, id);
  eq(S.spanFor(T('insurance_event'), den), { start: '2026-11-09', startField: 'date', end: '2027-01-13', endField: 'respond_by' }, 'denial notice: notice date .. Respond by');
  eq(S.spanFor(T('appeal'), ap), { start: '2026-11-18', startField: 'opened', end: '2027-01-13', endField: 'deadline' }, 'appeal: Opened .. Deadline');
  ok(S.spanFor(T('appeal'), ap2) === null && S.spanFor(T('appeal'), bad) === null, 'no start, or start after the end: no span');
  eq(S.entryEvents(doc, den).map(e => [e.date, !!e.span]), [['2026-11-09', true]], 'timeline: the denial sits at its notice date, the Respond by folds in');
  ok(S.upcoming(doc, { from: '2026-11-19' }).some(e => e.key === 'den:respond_by') && S.upcoming(doc, { from: '2026-11-19' }).some(e => e.key === 'ap:deadline'), 'Upcoming still lists Respond by and Deadline');
  eq(S.needsInput(doc).map(i => i.key), ['ap2:opened'], 'an appeal with a deadline but no Opened date asks for it');
  eq(S.tipsFor(doc, den, { from: '2026-11-19' })[0].text, 'You have until Jan 13, 2027 to appeal.', 'denial tip still from Respond by');
  ok(S.spanFields(T('visit')) === null && S.spanFields(T('supply')) === null, 'types without a deadline field have no span');
  console.log('PASS: deadline spans.');
}

// ---- t82u: filter by date status and document state
{
  const doc = structuredClone(demo);
  const ids = doc.entries.slice(0, 4).map(e => e.id);
  Object.assign(S.entryById(doc, ids[0]), { dependency: 'pending', docState: 'ok' });
  Object.assign(S.entryById(doc, ids[1]), { dependency: 'blocked', docState: 'need-scan' });
  Object.assign(S.entryById(doc, ids[2]), { dependency: 'pending' });
  const got = o => S.filterEntries(doc, o).map(e => e.id).sort();
  eq(got({ depIds: ['pending'] }), [ids[0], ids[2]].sort(), 'date status filter');
  eq(got({ depIds: ['pending', 'blocked'] }), [ids[0], ids[1], ids[2]].sort(), 'statuses in one set combine with OR');
  eq(got({ depIds: ['pending'], docIds: ['ok'] }), [ids[0]], 'date status AND document state');
  eq(got({ docIds: ['need-scan'], typeIds: [S.entryById(doc, ids[1]).typeId] }), [ids[1]], 'combines with type filters');
  ok(S.filterEvents(doc, S.allEvents(doc), { depIds: ['blocked'] }).every(ev => ev.entryId === ids[1]), 'timeline events filter by their entry status');
  eq(S.statusCounts(doc.entries, 'dependency', S.DEPENDENCY).map(x => [x.state.id, x.count]), [['communicate-to', 0], ['communicate-from', 0], ['uncertain', 0], ['pending', 2], ['blocked', 1]], 'chip counts for every state, none excluded');
  const st = { ...S.defaultTimelineState(), depIds: new Set(['pending']), docIds: new Set(['ok']) };
  ok(!S.timelineIsDefault(st) && S.timelineIsDefault(S.defaultTimelineState()), 'status filters count as filters; All entries clears them');
  const v = S.viewFromState(doc, 'Pending scans', st);
  eq([v.depIds, v.docIds], [['pending'], ['ok']], 'saved views keep the status filters');
  doc.filters = [...(doc.filters || []), v];
  ok(S.viewIsActive(doc, v, st) && !S.viewIsActive(doc, v, S.defaultTimelineState()), 'view active only with the same status filters');
  eq([...S.stateFromView(doc, { ...v, depIds: ['pending', 'bogus'], docIds: undefined }).depIds], ['pending'], 'unknown statuses dropped; older views without them work');
  console.log('PASS: status filters.');
}

// Google Calendar shorthand: precedes Upcoming titles, or sends the title alone.
{
  const named = { name: 'Left knee osteoarthritis' };
  eq(S.calendarPrefix(named), 'Left knee osteoarthritis', 'no shorthand: the condition name precedes');
  eq(S.calendarPrefix({ ...named, gcalShorthand: '  Knee \n OA ' }), 'Knee OA', 'a shorthand replaces the name');
  eq(S.calendarPrefix({ ...named, gcalShorthand: 'Knee', gcalPrecede: false }), '', 'turning precede off sends nothing in front');
  eq(S.calendarPrefix(null), '', 'a missing condition has no prefix');
  eq(S.calendarEventTitle({ name: 'Knee', gcalShorthand: 'OA' }, 'MRI', ' (scan)'), 'OA: MRI (scan)', 'shorthand, title, and extra label');
  eq(S.calendarEventTitle({ name: 'Knee', gcalPrecede: false }, 'MRI'), 'MRI', 'event title alone when precede is off');
  eq(S.calendarShorthand({ gcalShorthand: 'x'.repeat(50) }).length, 40, 'shorthand is capped at 40 characters');
  console.log('PASS: Google Calendar shorthand.');
}

// Timeline adjustment and spawned reminders. A type turns on either, both, or neither.
{
  const doc = structuredClone(blank);
  doc.conditions.push({ id: 'c1', name: 'Heel', status: 'active', color: '#336699' });
  const letter = S.typeById(doc, 'letter');
  const entry = { id: 'ref', conditionId: 'c1', typeId: 'letter', title: 'Referral', values: { issued: '2026-11-04', valid_from: '2026-11-04', valid_until: '2027-02-04' }, tagIds: [], spanMarks: ['75', 'end'], spawns: [
    { id: 'sp-1', point: '75', note: 'Call the plan about this authorization' },
    { id: 'sp-2', point: '75', note: 'Ask the clinic if the visits are booked' },
  ] };
  doc.entries.push(entry);
  const at75 = S.addDays('2026-11-04', Math.round(S.daysBetween('2026-11-04', '2027-02-04') * 0.75));
  eq(S.spanMarkDate(S.spanFor(letter, entry), '75'), at75, '75% is three quarters of the way from the start to the last date');
  eq(S.spanMarkLabel('75'), '75% before end date', 'the 75% point is labeled 75% before end date');
  eq(S.entryEvents(doc, entry).filter(e => e.span || e.spawn).map(e => e.key), ['ref:span'], 'with neither switch, the period stays at its start');
  ok(!S.eventNeedsAttention(doc, S.entryEvents(doc, entry).find(e => e.span)), 'the start date is not marked needs attention');
  letter.timelineAdjust = true;
  eq(S.entryEvents(doc, entry).filter(e => e.span).map(e => [e.spanMark, e.date, e.label]), [['end', '2027-02-04', 'Last date'], ['75', at75, '75% before end date']], 'adjustment shows the last date and 75%');
  ok(S.entryEvents(doc, entry).filter(e => e.span).every(e => S.eventNeedsAttention(doc, e)), 'a point other than the start needs attention');
  ok(!S.entryEvents(doc, entry).some(e => e.spawn), 'stored reminders stay hidden until spawn timeline is on');
  letter.timelineAdjust = false; letter.timelineSpawn = true;
  const spawned = S.entryEvents(doc, entry);
  eq(spawned.filter(e => e.span).map(e => e.key), ['ref:span'], 'spawn alone leaves the period at its start');
  eq(spawned.filter(e => e.spawn).map(e => [e.date, e.label, e.spawnNote]), [[at75, '75% before end date', 'Call the plan about this authorization'], [at75, '75% before end date', 'Ask the clinic if the visits are booked']], 'two reminders can share 75%');
  ok(spawned.filter(e => e.spawn).every(e => S.eventNeedsAttention(doc, e)) && spawned.some(e => e.span && !S.eventNeedsAttention(doc, e)), 'reminders need attention; the start date does not');
  ok(S.upcoming(doc, { from: '2026-11-04' }).some(e => e.spawn && e.spawnNote.startsWith('Call the plan')), 'Upcoming lists the reminder');
  ok(S.matchesSearch(doc, entry, 'call the plan'), 'the reminder note is searchable');
  letter.timelineAdjust = true;
  ok(S.entryEvents(doc, entry).some(e => e.span && e.spanMark === 'end') && S.entryEvents(doc, entry).filter(e => e.spawn).length === 2, 'a type can have both');
  entry.values = { issued: '2026-11-04', valid_from: '2026-11-04' };
  ok(S.entryEvents(doc, entry).every(e => !e.spawn), 'a percent reminder waits until the last date exists');
  eq(S.normalizeSpawns([{ id: 'sp-1', point: '75', note: '  hi \n there ' }, { id: 'sp-1', point: 'end', note: 'dup' }, { id: 'bad id', point: 'end', note: '' }, { id: 'sp-3', point: 'nope', note: '' }]), [{ id: 'sp-1', point: '75', note: 'hi   there' }], 'reminders keep the first id, drop a bad point, and flatten the note');
  console.log('PASS: timeline adjustment and spawned reminders.');
}

// Problem / Resolved. The type turns it on. A resolved date is what changes the flag.
{
  const doc = structuredClone(blank);
  doc.conditions.push({ id: 'c1', name: 'Heel', status: 'active', color: '#336699' });
  const letter = S.typeById(doc, 'letter');
  const entry = { id: 'ref', conditionId: 'c1', typeId: 'letter', title: 'Referral', values: { issued: '2026-11-04' }, tagIds: [], resolution: { resolvedOn: '', note: 'Called the plan', urls: ['https://example.com/a', 'not a url'], attachments: [] } };
  doc.entries.push(entry);
  ok(S.typeHasProblem(letter) && !S.typeHasProblem(S.typeById(doc, 'visit')) && !S.problemResolved(entry), 'letters start with Problem / Resolved; a visit does not; no date means it is still a problem');
  eq(S.resolutionOf(entry).urls, ['https://example.com/a'], 'only http(s) links are kept for display');
  entry.resolution.resolvedOn = '2026-12-20';
  ok(S.problemResolved(entry) && S.resolutionOf(entry).resolvedOn === '2026-12-20', 'a resolved date marks it resolved');
  ok(S.matchesSearch(doc, entry, 'called the plan'), 'the resolution note is searchable');
  console.log('PASS: problem / resolved.');
}
