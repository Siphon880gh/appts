// Queued tasks (js/queue.js): cycles, late, sorting, sections; plus their offline merge rules.
// Run: node tests/queue.test.mjs
import assert from 'node:assert/strict';
import * as Q from '../js/queue.js';
import { applyLocal, planSync, mergeRecord } from '../js/merge.js';
let checks = 0;
const ok = (cond, what) => { checks++; assert.ok(cond, what); console.log('  ok -', what); };
const at = day => new Date(`${day}T09:30:00`).toISOString(); // a local morning on that day
const task = (over = {}) => ({ id: 'q1', title: 'Call the plan', note: '', sectionId: '', conditionId: '', cycle: 'repeat', days: 7, countFrom: '2026-12-01', done: [], archived: false, sortOrder: 0, createdAt: '2026-11-20T10:00:00Z', ...over });
const ON = '2026-12-18';

// repeat
ok(Q.dueDate(task()) === '2026-12-08', 'repeat, never done: due N days after countFrom');
ok(Q.status(task(), ON).kind === 'late' && Q.status(task(), ON).days === 10, 'repeat: 10 days past due is late by 10 days');
ok(Q.nextLabel(Q.status(task(), ON)) === '10 days late', 'late label reads "10 days late"');
ok(Q.dueDate(task({ done: [at('2026-12-15')] })) === '2026-12-22', 'repeat: doing it starts the next cycle from that day');
ok(Q.status(task({ done: [at('2026-12-15')] }), ON).kind === 'later' && Q.nextLabel(Q.status(task({ done: [at('2026-12-15')] }), ON)) === 'In 4 days', 'repeat: done 3 days ago, 4 days left');
ok(Q.dueDate(task({ done: [at('2026-11-25')] })) === '2026-12-08', 'repeat: a done before countFrom (cycle changed later) does not move the cycle back');
ok(Q.status(task({ done: [at('2026-12-11')] }), ON).kind === 'today', 'repeat: due today');
ok(Q.status(task({ done: [at('2026-12-12')] }), ON).kind === 'soon' && Q.nextLabel(Q.status(task({ done: [at('2026-12-12')] }), ON)) === 'Due tomorrow', 'repeat: due tomorrow is soon');
ok(Q.lastLabel(task({ done: [at('2026-12-01'), at('2026-12-16')] }), ON) === '2 days ago' && Q.lastLabel(task(), ON) === 'Never' && Q.lastLabel(task({ done: [at(ON)] }), ON) === 'Today', 'last done: relative days, Today, Never');
ok(Q.lastDone(task({ done: [at('2026-12-16'), at('2026-12-01')] })) === at('2026-12-16'), 'last done is the newest, whatever the stored order');

// once
const once = task({ cycle: 'once', days: 30, countFrom: '2026-12-01' });
ok(Q.dueDate(once) === '2026-12-31' && Q.status(once, ON).kind === 'later', 'once: due N days after countFrom');
ok(Q.status(task({ cycle: 'once', days: 5, countFrom: '2026-12-01' }), ON).kind === 'late', 'once: late like a repeat');
ok(Q.status({ ...once, done: [at('2026-12-10')] }, ON).kind === 'complete' && Q.dueDate({ ...once, done: [at('2026-12-10')] }) === '', 'once: done after countFrom is complete, never late again');
ok(Q.status({ ...once, done: [at('2026-11-10')] }, ON).kind === 'later', 'once: an older done (before this cycle) does not complete it');
ok(Q.cycleLabel(once) === 'Once, in 30 days' && Q.cycleLabel(task({ days: 1 })) === 'Every day' && Q.cycleLabel(task({ cycle: 'none' })) === 'No cycle', 'cycle labels');

// none, archived, defaults
ok(Q.status(task({ cycle: 'none' }), ON).kind === 'none' && Q.nextLabel(Q.status(task({ cycle: 'none' }), ON)) === '—', 'no cycle: no due date, never late');
ok(Q.status(task({ archived: true }), ON).kind === 'archived' && !Q.isLate(task({ archived: true }), ON), 'archived tasks are never late');
ok(Q.countFrom(task({ countFrom: '' })) === Q.localDay('2026-11-20T10:00:00Z'), 'countFrom falls back to the day the task was added');
ok(Q.dueDate(task({ days: 0 })) === '', 'a cycle without days has no due date');

// sorting and grouping
const doc = { queueSections: [{ id: 's2', name: 'Pharmacy', sortOrder: 1 }, { id: 's1', name: 'Insurance', sortOrder: 0 }], queued: [
  task({ id: 'a', title: 'Later', done: [at('2026-12-17')] }),
  task({ id: 'b', title: 'Very late', countFrom: '2026-11-01' }),
  task({ id: 'c', title: 'Bit late' }),
  task({ id: 'd', title: 'Free', cycle: 'none' }),
  task({ id: 'e', title: 'Complete', cycle: 'once', done: [at('2026-12-02')] }),
  task({ id: 'f', title: 'Due today', done: [at('2026-12-11')] }),
  task({ id: 'g', title: 'In Insurance', sectionId: 's1' }),
  task({ id: 'h', title: 'Lost section', sectionId: 'gone' }),
  task({ id: 'i', title: 'Old', archived: true }),
] };
const groups = Q.grouped(doc, ON);
ok(groups.map(g => g.section.name).join(',') === 'Default,Insurance,Pharmacy', 'sections: Default first, then by sortOrder');
ok(groups[0].items.map(q => q.id).join(',') === 'b,c,h,f,a,d,e', 'Default: most late first, then due today, soonest, no cycle, complete last; an unknown section falls back to Default');
ok(groups[1].items.map(q => q.id).join() === 'g' && groups[2].items.length === 0, 'tasks land in their section; empty sections stay listed');
ok(Q.archived(doc).map(q => q.id).join() === 'i' && !groups.some(g => g.items.some(q => q.id === 'i')), 'archived tasks are kept apart');
ok(Q.lateTasks(doc, ON).map(q => q.id).join(',') === 'b,c,g,h', 'late list: every active late task, most late first');

// offline: applyLocal and sync
const base = { revision: 1, conditions: [{ id: 'c1' }], entries: [], queued: [task({ id: 'x', sectionId: 's1', conditionId: 'c1' })], queueSections: [{ id: 's1', name: 'Insurance' }] };
let d = applyLocal(base, [{ op: 'delete', kind: 'queueSection', id: 's1' }]);
ok(d.queueSections.length === 0 && d.queued[0].sectionId === '', 'applyLocal: deleting a section moves its tasks to Default (like the server)');
d = applyLocal({ ...base, entries: [] }, [{ op: 'delete', kind: 'condition', id: 'c1' }]);
ok(d.queued[0].conditionId === '', 'applyLocal: deleting a condition unlinks its tasks');
d = applyLocal({ revision: 1 }, [{ op: 'put', kind: 'queued', value: task({ id: 'n' }) }]);
ok(d.queued.length === 1 && d.queued[0].createdAt, 'applyLocal: a new task on a document that had no queue yet');
const t0 = task({ id: 'x', done: [at('2026-12-01')] });
const m = mergeRecord('queued', t0, { ...t0, done: [...t0.done, at('2026-12-10')] }, { ...t0, done: [...t0.done, at('2026-12-12')] });
ok(m.value.done.length === 3 && !m.conflicts.length, 'merge: done marks made offline and on the server are both kept');
const plan = planSync([
  { key: 'k1', kind: 'queued', id: 'n', base: null, ours: task({ id: 'n', sectionId: 'sNew' }) },
  { key: 'k2', kind: 'queueSection', id: 'sNew', base: null, ours: { id: 'sNew', name: 'New' } },
  { key: 'k3', kind: 'queueSection', id: 's1', base: { id: 's1', name: 'Insurance' }, ours: null },
], base);
ok(plan.ops.map(o => `${o.op.op}:${o.op.kind}`).join() === 'put:queueSection,put:queued,delete:queueSection', 'sync order: a new section before its tasks; section deletes last');

console.log(`queue.test.mjs: ${checks} checks passed`);
