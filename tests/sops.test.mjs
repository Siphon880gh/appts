// SOPs (js/sops.js): listing order and body rendering; plus their offline apply and sync order.
// Run: node tests/sops.test.mjs
import assert from 'node:assert/strict';
import * as P from '../js/sops.js';
import { applyLocal, planSync } from '../js/merge.js';
let checks = 0;
const ok = (cond, what) => { checks++; assert.ok(cond, what); console.log('  ok -', what); };
const sop = (over = {}) => ({ id: 'sop1', title: 'New clinic', sections: [{ id: 'ss1', title: '', body: 'Save the appointment.' }], sortOrder: 0, ...over });
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

ok(P.list({ sops: [sop({ id: 'b', title: 'Travel', sortOrder: 1 }), sop({ id: 'a', title: 'Clinic', sortOrder: 0 })] }).map(s => s.id).join() === 'a,b', 'SOPs list by sortOrder');
ok(P.bodyHTML('Save the appointment.\nSave the authorization.', esc).includes('<br>'), 'a single newline becomes a line break');
ok(P.bodyHTML('One.\n\nTwo.', esc) === '<p>One.</p><p>Two.</p>', 'a blank line starts a new paragraph');
ok(P.bodyHTML('<script>x</script>', esc).includes('&lt;script&gt;'), 'body text is escaped');

const base = { revision: 1, sops: [sop()] };
let d = applyLocal(base, [{ op: 'put', kind: 'sop', value: sop({ title: 'Travel' }) }]);
ok(d.sops[0].title === 'Travel', 'applyLocal: an SOP edit replaces the stored SOP');
d = applyLocal({ revision: 1 }, [{ op: 'put', kind: 'sop', value: sop({ id: 'n' }) }]);
ok(d.sops.length === 1 && d.sops[0].createdAt, 'applyLocal: a new SOP on a document that had none yet');
d = applyLocal(base, [{ op: 'delete', kind: 'sop', id: 'sop1' }]);
ok(d.sops.length === 0, 'applyLocal: an SOP can be deleted');
const plan = planSync([{ key: 'k1', kind: 'sop', id: 'n', base: null, ours: sop({ id: 'n' }) }], { sops: [] });
ok(plan.ops.map(o => `${o.op.op}:${o.op.kind}`).join() === 'put:sop', 'sync: a new SOP is sent as a put');

console.log(`sops.test.mjs: ${checks} checks passed`);
