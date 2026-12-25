<?php
declare(strict_types=1);
// Storage, sanitizer, and server-side domain rules. Run: php tests/storage.test.php
$dir = sys_get_temp_dir() . '/appts-storage-' . bin2hex(random_bytes(4));
putenv("APPTS_STORAGE_DIR=$dir");
require_once __DIR__ . '/../includes/domain.php';
require_once __DIR__ . '/../includes/demo-seed.php';
require_once __DIR__ . '/../includes/uploads.php';
$checks = 0;
function ok(bool $cond, string $what): void { global $checks; $checks++; if (!$cond) { fwrite(STDERR, "FAIL: $what\n"); exit(1); } }
function throws(callable $fn, string $what): void { try { $fn(); } catch (InvalidArgumentException $e) { ok(true, $what); return; } ok(false, $what); }

// Guarded round trip and atomic writes
ok(guarded_decode(guarded_encode("abc\0")) === "abc\0", 'guard round trip');
$doc = new_doc();
write_doc('wf', $doc);
ok(str_starts_with((string) file_get_contents(doc_path('wf')), STORAGE_GUARD), 'doc file starts with guard');
ok(read_doc('wf')['types'] === $doc['types'], 'doc round trip');
for ($i = 0; $i < 25; $i++) { $doc['revision'] = $i; write_doc('wf', $doc); }
ok(count(list_backups('wf')) === BACKUP_KEEP, 'backups capped at ' . BACKUP_KEEP);
ok(!glob(storage_dir('data') . '/*.tmp.php'), 'no temp files left behind');
ok(is_file(storage_dir('data') . '/index.php') && is_file(storage_dir('data') . '/.htaccess'), 'every storage dir gets guards');
ok(with_lock('wf', fn() => 42) === 42, 'lock returns callback value');
throws(fn() => storage_dir('../x'), 'storage path traversal rejected');

// Images are guarded files too
$png = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZioAAAAASUVORK5CYII=');
$tmp = tempnam(sys_get_temp_dir(), 'png'); file_put_contents($tmp, $png);
$img = store_upload('wf', $tmp);
ok($img['id'] === hash('sha256', $png) . '.png', 'image is content addressed');
ok(str_starts_with((string) file_get_contents(upload_file('wf', $img['id'])), STORAGE_GUARD), 'image file guarded');
ok(read_upload('wf', $img['id']) === $png, 'image round trip');
ok(read_upload('demo', $img['id']) === null, 'image isolated per account');
$pdf = synthetic_pdf('Test', ['line']);
$pdfInfo = store_bytes('wf', $pdf);
ok($pdfInfo['kind'] === 'pdf' && str_ends_with($pdfInfo['id'], '.pdf') && read_upload('wf', $pdfInfo['id']) === $pdf, 'PDF stored and read back');
ok((new finfo(FILEINFO_MIME_TYPE))->buffer($pdf) === 'application/pdf', 'synthetic PDF is a real PDF');
throws(fn() => store_bytes('wf', '%PDF-' . str_repeat('x', 10)), 'fake PDF rejected');
ok(count(list_uploads('wf')) === 2 && count(list_uploads('wf', true)) === 1, 'uploads listed; images-only filter');
file_put_contents($tmp, '<?php echo 1; ?>');
throws(fn() => store_upload('wf', $tmp), 'non-image rejected');
throws(fn() => upload_file('wf', '../api.php'), 'file traversal rejected');

// Sanitizer
$clean = sanitize_html('<p onclick="x()">Hi <script>alert(1)</script><a href="javascript:alert(1)">bad</a><a href="https://example.org">ok</a><img src="https://evil" onerror="x"><img data-image-id="' . $img['id'] . '" src="x"></p><iframe src="x"></iframe>');
ok(!str_contains($clean, 'script') && !str_contains($clean, 'onclick') && !str_contains($clean, 'javascript') && !str_contains($clean, 'iframe') && !str_contains($clean, 'onerror'), 'sanitizer strips dangerous markup');
ok(str_contains($clean, 'href="https://example.org"') && str_contains($clean, 'data-image-id="' . $img['id'] . '"') && !str_contains($clean, 'evil'), 'sanitizer keeps safe links and stored images only');
ok(image_ids_in($clean) === [$img['id']], 'image ids extracted');

// Domain rules
$doc = new_doc();
ok(count($doc['types']) === 13, 'thirteen built-in types seeded');
ok(array_column($doc['docLabels'], 'label') === ['Lab', 'Consultation Note', 'PCP Note', 'Progress Note', 'Imaging', 'Discharge Summary', 'Insurance Letter', 'Other'], 'document labels seeded');
ok(in_array('Lab work', $doc['types'][1]['fields'][3]['options'], true), 'visit kind includes Lab work');
$doc = apply_ops($doc, [['op' => 'put', 'kind' => 'condition', 'value' => ['id' => 'c1', 'name' => 'Test condition']]]);
$type = ['id' => 'custom-1', 'name' => 'Lab results', 'icon' => '', 'color' => '#123456', 'fields' => [
    ['id' => 'f-date', 'label' => 'Drawn', 'kind' => 'date'], ['id' => 'f-val', 'label' => 'Value', 'kind' => 'number'], ['id' => 'f-note', 'label' => 'Note', 'kind' => 'text']]];
$doc = apply_ops($doc, [['op' => 'put', 'kind' => 'type', 'value' => $type]]);
$doc = apply_ops($doc, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e1', 'conditionId' => 'c1', 'typeId' => 'custom-1', 'title' => 'A1C', 'values' => ['f-date' => '2026-11-01', 'f-val' => '6.8', 'f-note' => 'fasting']]]]);
ok($doc['entries'][0]['values']['f-val'] === 6.8, 'numbers stored as numbers');
$type['fields'] = [$type['fields'][1], $type['fields'][0]];   // reorder + drop f-note
$doc = apply_ops($doc, [['op' => 'put', 'kind' => 'type', 'value' => $type]]);
$t = $doc['types'][find_index($doc['types'], 'custom-1')];
ok(array_column($t['fields'], 'id') === ['f-val', 'f-date'], 'fields reordered');
ok(array_column($t['retiredFields'], 'id') === ['f-note'], 'removed field kept in retiredFields');
ok($doc['entries'][0]['values']['f-note'] === 'fasting', 'value of removed field kept');
$doc = apply_ops($doc, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e1', 'conditionId' => 'c1', 'typeId' => 'custom-1', 'title' => 'A1C', 'values' => ['f-val' => 7]]]]);
ok($doc['entries'][0]['values']['f-note'] === 'fasting', 'editing an entry keeps retired values');
$doc = apply_ops($doc, [['op' => 'put', 'kind' => 'type', 'value' => ['archived' => true] + $type]]);
ok(count($doc['entries']) === 1, 'archiving a type keeps entries');
throws(fn() => apply_ops($doc, [['op' => 'delete', 'kind' => 'type', 'id' => 'custom-1']]), 'types cannot be deleted');
throws(fn() => apply_ops($doc, [['op' => 'delete', 'kind' => 'condition', 'id' => 'c1']]), 'non-empty condition cannot be deleted');
throws(fn() => apply_ops($doc, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e2', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'No date']]]), 'required field enforced');
throws(fn() => apply_ops($doc, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e2', 'conditionId' => 'nope', 'typeId' => 'visit', 'title' => 'x', 'values' => ['date' => '2026-01-01']]]]), 'unknown condition rejected');
$doc = apply_ops($doc, [['op' => 'put', 'kind' => 'tag', 'value' => ['id' => 't1', 'label' => 'Paperwork']], ['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e1', 'conditionId' => 'c1', 'typeId' => 'custom-1', 'title' => 'A1C', 'tagIds' => ['t1', 'ghost']]]]);
ok($doc['entries'][0]['tagIds'] === ['t1'], 'tag created in same batch; unknown tag ids dropped');
$doc = apply_ops($doc, [['op' => 'delete', 'kind' => 'tag', 'id' => 't1']]);
$doc = apply_ops($doc, [['op' => 'put', 'kind' => 'docLabel', 'value' => ['id' => 'lbl-path', 'label' => 'Pathology report']], ['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e1', 'conditionId' => 'c1', 'typeId' => 'custom-1', 'title' => 'A1C', 'attachments' => [['id' => $pdfInfo['id'], 'name' => 'path.pdf', 'label' => 'lbl-path'], ['id' => $img['id'], 'label' => 'ghost'], ['id' => '../x.pdf']]]]]);
$att = $doc['entries'][0]['attachments'];
ok(count($att) === 2 && $att[0]['label'] === 'lbl-path' && $att[0]['kind'] === 'pdf' && $att[1]['label'] === 'other' && $att[1]['mime'] === 'image/png', 'attachments cleaned; custom label kept; unknown label -> Other');
throws(fn() => apply_ops($doc, [['op' => 'delete', 'kind' => 'docLabel', 'id' => 'lbl-path']]), 'doc labels cannot be deleted');
ok($doc['entries'][0]['tagIds'] === [] && count($doc['entries']) === 1, 'deleting a tag keeps the entry');
$typeIcon = $doc['types'][find_index($doc['types'], 'doctor')];
$doc = apply_ops($doc, [['op' => 'put', 'kind' => 'type', 'value' => ['icon' => '<svg>', 'color' => 'red'] + $typeIcon]]);
$typeIcon = $doc['types'][find_index($doc['types'], 'doctor')];
ok($typeIcon['icon'] === '' && $typeIcon['color'] === '#5c6674' && $typeIcon['builtin'] === true, 'bad icon/color normalized, builtin preserved');

// Demo seed passes the same validation as user edits
$demo = demo_doc('2026-11-17');
$rebuilt = new_doc();
$ops = [];
foreach ($demo['tags'] as $v) $ops[] = ['op' => 'put', 'kind' => 'tag', 'value' => $v];
foreach ($demo['conditions'] as $v) $ops[] = ['op' => 'put', 'kind' => 'condition', 'value' => $v];
foreach ($demo['entries'] as $v) $ops[] = ['op' => 'put', 'kind' => 'entry', 'value' => $v];
$rebuilt = apply_ops($rebuilt, $ops);
ok(count($rebuilt['entries']) === count($demo['entries']), 'every demo entry validates');
ok(count(array_unique(array_column($demo['entries'], 'typeId'))) === 13, 'demo covers all 13 types');
$demoAtt = array_merge(...array_map(fn($r) => $r['attachments'] ?? [], array_merge($demo['entries'], $demo['conditions'])));
ok(count(array_filter($demoAtt, fn($a) => $a['kind'] === 'pdf')) === 3 && count(array_filter($demoAtt, fn($a) => $a['kind'] === 'image')) === 2, 'demo has synthetic PDFs and images');
ok(count($rebuilt['entries'][find_index($rebuilt['entries'], 'visit-lab')]['attachments']) === 1, 'demo attachments validate');
$ids = array_column($demo['entries'], 'id');
$linkCount = 0;
foreach ($demo['types'] as $t) foreach ($t['fields'] as $f) if ($f['kind'] === 'link') {
    $used = false;
    foreach ($demo['entries'] as $e) if ($e['typeId'] === $t['id'] && ($e['values'][$f['id']] ?? '') !== '') { $used = true; ok(in_array($e['values'][$f['id']], $ids, true), "demo link {$t['id']}.{$f['id']} resolves"); }
    ok($used, "demo exercises link field {$t['id']}.{$f['id']}"); $linkCount++;
}
foreach ($demo['conditions'] as $c) ok(str_contains($c['name'], '(sample)'), 'demo condition labelled sample');
foreach ($demo['entries'] as $e) if ($e['typeId'] === 'doctor') ok(str_contains($e['title'], '(sample)'), 'demo doctor labelled sample');

// ---- v2: free-text selects, "Other care disruptions", and the v1 -> v2 migration (G29-G31)
$seedTypes = seed_types();
$byId = [];
foreach ($seedTypes as $t) $byId[$t['id']] = $t;
ok($byId['disruption']['name'] === 'Other care disruptions' && $byId['disruption']['singular'] === 'Other care disruption', 'seed renames the disruption type');
$statusTypes = [];
foreach ($seedTypes as $t) foreach ($t['fields'] as $f) if ($f['label'] === 'Status') { ok($f['kind'] === 'select' && $f['allowCustom'] === true, "{$t['id']} status allows free text"); $statusTypes[] = $t['id']; }
ok($statusTypes === ['visit', 'letter', 'appeal', 'supply', 'treatment', 'hh_auth'], 'all 6 built-in status fields found');
ok($byId['doctor']['fields'][array_search('role', array_column($byId['doctor']['fields'], 'id'), true)]['allowCustom'] === false, 'non-status selects stay preset-only');
ok(new_doc()['version'] === DOC_VERSION && DOC_VERSION === 4, 'new documents are version 4');

/** Build what a version-1 document looked like: old name, no allowCustom flags. */
function without_home_health(array $doc): array {
    $doc['types'] = array_values(array_filter($doc['types'], function ($t) { return !in_array($t['id'], HOME_HEALTH_TYPE_IDS, true); }));
    $doc['entries'] = array_values(array_filter($doc['entries'], function ($e) { return !in_array($e['typeId'], HOME_HEALTH_TYPE_IDS, true); }));
    return $doc;
}
function as_v1(array $doc): array {
    $doc = without_home_health($doc);
    $doc['version'] = 1;
    foreach ($doc['types'] as &$t) {
        if ($t['id'] === 'disruption') { $t['name'] = 'Care disruptions'; $t['singular'] = 'Care disruption'; }
        foreach ($t['fields'] as &$f) unset($f['allowCustom']);
        unset($f);
    }
    unset($t);
    return $doc;
}
$v1 = as_v1(demo_doc('2026-11-17'));
$v1['types'][] = ['id' => 'custom-sel', 'name' => 'Custom', 'singular' => 'Custom', 'icon' => '', 'color' => '#336699', 'titleLabel' => 'Title', 'primaryDateField' => '', 'fields' => [['id' => 'status', 'label' => 'Status', 'kind' => 'select', 'options' => ['A'], 'required' => false, 'target' => '']], 'retiredFields' => [], 'builtin' => false, 'archived' => false, 'sortOrder' => 20];
$v1['entries'][0]['values']['status'] = 'Some typed status';
$m = migrate_doc($v1);
$mt = [];
foreach ($m['types'] as $t) $mt[$t['id']] = $t;
ok($m['version'] === DOC_VERSION, 'migration sets the current version');
ok($mt['disruption']['name'] === 'Other care disruptions' && $mt['disruption']['singular'] === 'Other care disruption', 'migration renames a default-named disruption type');
foreach ($statusTypes as $id) { $f = $mt[$id]['fields'][array_search('status', array_column($mt[$id]['fields'], 'id'), true)]; ok(($f['allowCustom'] ?? null) === true, "migration enables free text on $id status"); }
ok(!array_key_exists('allowCustom', $mt['doctor']['fields'][array_search('role', array_column($mt['doctor']['fields'], 'id'), true)]), 'migration leaves non-status selects alone');
ok(json_encode($mt['custom-sel']) === json_encode(end($v1['types'])), 'migration leaves custom types alone');
$enc = function ($x): string { return json_encode($x, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT); };
foreach (array_keys($v1) as $k) if ($k !== 'types' && $k !== 'version') ok($enc($m[$k]) === $enc($v1[$k]), "migration leaves '$k' byte-identical");
ok(array_column($m['types'], 'id') === array_merge(array_column($v1['types'], 'id'), HOME_HEALTH_TYPE_IDS), 'migration keeps every type in order and appends the home health types');
ok($enc(migrate_doc($m)) === $enc($m) && $enc(normalize_doc($m)) === $enc(normalize_doc(migrate_doc($m))), 'migration is idempotent');
// A user's own rename and an explicit allowCustom=false are kept.
$renamed = $v1;
foreach ($renamed['types'] as &$t) {
    if ($t['id'] === 'disruption') { $t['name'] = 'Equipment problems'; $t['singular'] = 'Equipment problem'; }
    if ($t['id'] === 'visit') foreach ($t['fields'] as &$f) if ($f['id'] === 'status') $f['allowCustom'] = false;
    unset($f);
}
unset($t);
$rm = migrate_doc($renamed);
$rt = [];
foreach ($rm['types'] as $t) $rt[$t['id']] = $t;
ok($rt['disruption']['name'] === 'Equipment problems' && $rt['disruption']['singular'] === 'Equipment problem', 'migration keeps a user-renamed disruption type');
ok($rt['visit']['fields'][array_search('status', array_column($rt['visit']['fields'], 'id'), true)]['allowCustom'] === false, 'migration keeps an explicit allowCustom=false');
// Stored document: migrated once, under the lock, after a backup of the v1 file.
write_doc('mig', $v1);
$before = (string) file_get_contents(doc_path('mig'));
$backups = count(list_backups('mig'));
$stored = migrate_stored_doc('mig');
ok($stored['version'] === DOC_VERSION && read_doc('mig')['version'] === DOC_VERSION, 'stored v1 document migrated on load');
ok(count(list_backups('mig')) === $backups + 1, 'migration backs up first');
$latest = list_backups('mig'); sort($latest);
ok(file_get_contents(end($latest)) === $before, 'backup holds the exact v1 bytes');
$after = read_doc('mig');
foreach (['conditions', 'entries', 'tags', 'docLabels'] as $k) ok($enc($after[$k]) === $enc($v1[$k]), "stored '$k' unchanged by migration");
migrate_stored_doc('mig');
ok(count(list_backups('mig')) === $backups + 1, 'already-migrated document is not rewritten');
ok(migrate_stored_doc('nobody') === null, 'missing account document stays missing');
// ---- v3: home health built-ins (t14u). A v2 account gets the three types appended; nothing else moves.
$v2 = without_home_health(demo_doc('2026-11-17'));
$v2['version'] = 2;
foreach ($v2['types'] as &$t) {
    if ($t['id'] === 'disruption') { $t['name'] = 'Care disruptions'; $t['singular'] = 'Care disruption'; } // a user's own (re)naming after v2
    if ($t['id'] === 'visit') foreach ($t['fields'] as &$f) if ($f['id'] === 'status') $f['allowCustom'] = false;
    unset($f);
}
unset($t);
$v2['types'][] = ['id' => 'custom-hh', 'name' => 'Nurse notes', 'singular' => 'Nurse note', 'icon' => '', 'color' => '#336699', 'titleLabel' => 'Title', 'primaryDateField' => '', 'fields' => [], 'builtin' => false, 'archived' => false, 'sortOrder' => 40, 'retiredFields' => []];
$m3 = migrate_doc($v2);
$m3t = [];
foreach ($m3['types'] as $t) $m3t[$t['id']] = $t;
ok($m3['version'] === DOC_VERSION, 'v2 document migrates to the current version');
$noValidFrom = function (array $types): array { foreach ($types as &$t) if ($t['id'] === 'letter') $t['fields'] = array_values(array_filter($t['fields'], function ($f) { return $f['id'] !== 'valid_from'; })); unset($t); return $types; };
ok(array_column($m3['types'], 'id') === array_merge(array_column($v2['types'], 'id'), HOME_HEALTH_TYPE_IDS), 'v3 appends hh_auth, hh_visit, hh_event after the existing types');
ok($enc($noValidFrom(array_slice($m3['types'], 0, count($v2['types'])))) === $enc($noValidFrom($v2['types'])), 'v3 leaves every existing type byte-identical (no re-run of the v2 rename)');
ok($m3t['hh_auth']['sortOrder'] === 41 && $m3t['hh_visit']['sortOrder'] === 42 && $m3t['hh_event']['sortOrder'] === 43, 'new types sort after the account\'s own types');
ok($m3t['hh_auth']['builtin'] === true && $m3t['hh_visit']['fields'][4]['allowCustom'] === true, 'new types arrive as built-ins with free-text outcome');
foreach (array_keys($v2) as $k) if ($k !== 'types' && $k !== 'version') ok($enc($m3[$k]) === $enc($v2[$k]), "v3 leaves '$k' byte-identical");
ok($enc(migrate_doc($m3)) === $enc($m3), 'v3 migration is idempotent');
$clash = $v2;
$clash['types'][] = ['id' => 'hh_visit', 'name' => 'My own visits', 'singular' => 'Mine', 'icon' => '', 'color' => '#123456', 'titleLabel' => 'T', 'primaryDateField' => '', 'fields' => [], 'builtin' => false, 'archived' => true, 'sortOrder' => 7, 'retiredFields' => []];
$mc = migrate_doc($clash);
ok(count(array_keys(array_column($mc['types'], 'id'), 'hh_visit')) === 1 && $enc(array_values(array_filter($mc['types'], function ($t) { return $t['id'] === 'hh_visit'; }))[0]) === $enc(end($clash['types'])), 'an existing type with a home health id is kept as is, not duplicated');
write_doc('mig3', $v2);
$b3 = count(list_backups('mig3'));
$s3 = migrate_stored_doc('mig3');
ok($s3['version'] === DOC_VERSION && count(list_backups('mig3')) === $b3 + 1, 'stored v2 document backed up, then migrated');
ok($enc(read_doc('mig3')['entries']) === $enc($v2['entries']), 'stored v2 entries unchanged by the v3 migration');
// Free-text values are stored as-is; the flag survives type edits.
$fx = apply_ops(new_doc(), [['op' => 'put', 'kind' => 'condition', 'value' => ['id' => 'c1', 'name' => 'Heel']], ['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e1', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'Wound check', 'values' => ['date' => '2026-11-20', 'status' => 'Waiting on fax']]]]);
ok($fx['entries'][0]['values']['status'] === 'Waiting on fax', 'free-text status saved verbatim');
// ---- v4 (t76u): letters gain an optional "Valid from" date right after "Issued"; nothing else changes.
$v3 = demo_doc('2026-11-17');
$v3['version'] = 3;
foreach ($v3['types'] as &$t) if ($t['id'] === 'letter') $t['fields'] = array_values(array_filter($t['fields'], function ($f) { return $f['id'] !== 'valid_from'; }));
unset($t);
$m4 = migrate_doc($v3);
$m4t = [];
foreach ($m4['types'] as $t) $m4t[$t['id']] = $t;
$lf = array_column($m4t['letter']['fields'], 'id');
ok($m4['version'] === 4 && $lf[array_search('issued', $lf, true) + 1] === 'valid_from', 'v4 adds Valid from right after Issued');
ok($m4t['letter']['fields'][array_search('valid_from', $lf, true)]['kind'] === 'date' && $m4t['letter']['fields'][array_search('valid_from', $lf, true)]['required'] === false, 'Valid from is an optional date');
ok($enc($noValidFrom($m4['types'])) === $enc($v3['types']), 'v4 leaves every other type and field byte-identical');
foreach (array_keys($v3) as $k) if ($k !== 'types' && $k !== 'version') ok($enc($m4[$k]) === $enc($v3[$k]), "v4 leaves '$k' byte-identical (no dates invented)");
ok($enc(migrate_doc($m4)) === $enc($m4), 'v4 migration is idempotent');
$own = $v3;
foreach ($own['types'] as &$t) if ($t['id'] === 'letter') { $t['retiredFields'][] = ['id' => 'valid_from', 'label' => 'Starts', 'kind' => 'date', 'options' => [], 'required' => false, 'target' => '']; }
unset($t);
$mo = migrate_doc($own);
ok(!in_array('valid_from', array_column(array_values(array_filter($mo['types'], function ($t) { return $t['id'] === 'letter'; }))[0]['fields'], 'id'), true), 'a removed Valid from field stays removed');
$custom = $v3;
foreach ($custom['types'] as &$t) if ($t['id'] === 'letter') $t['builtin'] = false;
unset($t);
ok($enc(migrate_doc($custom)['types']) === $enc($custom['types']), 'a non-built-in letter type is left alone');
// Date status (dependency): one of six states, kept when a save omits it, cleared with ''.
$dp = apply_ops(new_doc(), [['op' => 'put', 'kind' => 'condition', 'value' => ['id' => 'c1', 'name' => 'Heel']], ['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e1', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'Follow-up', 'values' => ['date' => '2026-12-01'], 'dependency' => 'communicate-to']]]);
ok($dp['entries'][0]['dependency'] === 'communicate-to', 'date status saved');
$dp2 = apply_ops($dp, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e1', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'Follow-up, edited', 'values' => ['date' => '2026-12-01']]]]);
ok($dp2['entries'][0]['dependency'] === 'communicate-to', 'an edit without a date status keeps it');
foreach (['communicate-from', 'uncertain', 'pending', 'blocked', ''] as $st) { $d = apply_ops($dp, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e1', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'F', 'values' => [], 'dependency' => $st]]]); ok($d['entries'][0]['dependency'] === $st, "date status '$st' accepted"); }
throws(function () use ($dp) { apply_ops($dp, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e1', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'F', 'values' => [], 'dependency' => 'maybe']]]); }, 'unknown date status rejected');
throws(function () use ($dp) { apply_ops($dp, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e1', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'F', 'values' => [], 'dependency' => ['pending']]]]); }, 'non-string date status rejected');
ok(($fx['entries'][0]['dependency'] ?? null) === '', 'entries without a date status store an empty one');
// Document state (t80u): '', ok, need-scan, took-pic; kept when an edit omits it.
$ds = apply_ops($dp, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e1', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'F', 'values' => [], 'docState' => 'took-pic']]]);
ok($ds['entries'][0]['docState'] === 'took-pic' && $ds['entries'][0]['dependency'] === 'communicate-to', 'document state saved next to the date status');
ok(apply_ops($ds, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e1', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'G', 'values' => []]]])['entries'][0]['docState'] === 'took-pic', 'an edit without a document state keeps it');
foreach (['ok', 'need-scan', ''] as $st) ok(apply_ops($ds, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e1', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'F', 'values' => [], 'docState' => $st]]])['entries'][0]['docState'] === $st, "document state '$st' accepted");
throws(function () use ($ds) { apply_ops($ds, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e1', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'F', 'values' => [], 'docState' => 'faxed']]]); }, 'unknown document state rejected');
ok(($fx['entries'][0]['docState'] ?? null) === '', 'entries without a document state store an empty one');
// Timeline points on a period: absent means the start date; a list is the chosen points, in order.
$sm = apply_ops(new_doc(), [['op' => 'put', 'kind' => 'condition', 'value' => ['id' => 'c1', 'name' => 'Heel']], ['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e-span', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'Follow-up', 'values' => ['date' => '2026-12-01']]]]);
ok(!array_key_exists('spanMarks', $sm['entries'][0]), 'an entry with no timeline choice does not store one');
$sm2 = apply_ops($sm, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e-span', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'Follow-up', 'values' => ['date' => '2026-12-01'], 'spanMarks' => ['75', 'end', '75', 'start']]]]);
ok($sm2['entries'][0]['spanMarks'] === ['end', 'start', '75'], 'timeline dates keep last, start, and 75% in order');
ok(apply_ops($sm2, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e-span', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'Follow-up', 'values' => []]]])['entries'][0]['spanMarks'] === ['end', 'start', '75'], 'an edit that omits timeline dates keeps them');
ok(apply_ops($sm2, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e-span', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'Follow-up', 'values' => [], 'spanMarks' => []]]])['entries'][0]['spanMarks'] === [], 'clearing timeline dates stores none');
throws(function () use ($sm) { apply_ops($sm, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e-span', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'F', 'values' => [], 'spanMarks' => ['10']]]]); }, 'unknown timeline date rejected');
throws(function () use ($sm) { apply_ops($sm, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e-span', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'F', 'values' => [], 'spanMarks' => 'start']]]); }, 'timeline dates must be a list');
// Timeline switches live on the type: either, both, or neither. An edit that omits them keeps them.
$tlBase = apply_ops(new_doc(), [['op' => 'put', 'kind' => 'condition', 'value' => ['id' => 'c1', 'name' => 'Heel']]]);
$letter = null; foreach ($tlBase['types'] as $t) if ($t['id'] === 'letter') $letter = $t;
$letter['timelineAdjust'] = true; $letter['timelineSpawn'] = false;
$tlOn = apply_ops($tlBase, [['op' => 'put', 'kind' => 'type', 'value' => $letter]]);
$tlLetter = null; foreach ($tlOn['types'] as $t) if ($t['id'] === 'letter') $tlLetter = $t;
ok($tlLetter['timelineAdjust'] === true && $tlLetter['timelineSpawn'] === false, 'a type can turn on timeline adjustment alone');
$omit = $tlLetter; unset($omit['timelineAdjust'], $omit['timelineSpawn']);
$tlKept = apply_ops($tlOn, [['op' => 'put', 'kind' => 'type', 'value' => $omit]]);
$tlLetter = null; foreach ($tlKept['types'] as $t) if ($t['id'] === 'letter') $tlLetter = $t;
ok($tlLetter['timelineAdjust'] === true && $tlLetter['timelineSpawn'] === false, 'an edit that omits the timeline switches keeps them');
$tlLetter['timelineAdjust'] = false; $tlLetter['timelineSpawn'] = true;
$tlSpawn = apply_ops($tlKept, [['op' => 'put', 'kind' => 'type', 'value' => $tlLetter]]);
$tlLetter = null; foreach ($tlSpawn['types'] as $t) if ($t['id'] === 'letter') $tlLetter = $t;
ok($tlLetter['timelineAdjust'] === false && $tlLetter['timelineSpawn'] === true, 'a type can turn on spawned reminders alone');
$fresh = clean_type(['id' => 'type-new', 'name' => 'Labs', 'fields' => []], null);
ok($fresh['timelineAdjust'] === false && $fresh['timelineSpawn'] === false, 'a new type has both timeline switches off');
$sp = apply_ops($tlSpawn, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e-sp', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'Follow-up', 'values' => ['date' => '2026-12-01'], 'spawns' => [['id' => 'sp-1', 'point' => '75', 'note' => 'Call the plan'], ['id' => 'sp-2', 'point' => '75', 'note' => "Ask\nclinic"]]]]]);
ok($sp['entries'][0]['spawns'] === [['id' => 'sp-1', 'point' => '75', 'note' => 'Call the plan'], ['id' => 'sp-2', 'point' => '75', 'note' => 'Ask clinic']], 'two reminders can share 75%, and a note stays one line');
ok(apply_ops($sp, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e-sp', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'Follow-up', 'values' => []]]])['entries'][0]['spawns'][1]['note'] === 'Ask clinic', 'an edit that omits reminders keeps them');
ok(apply_ops($sp, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e-sp', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'Follow-up', 'values' => [], 'spawns' => []]]])['entries'][0]['spawns'] === [], 'clearing reminders stores none');
$spawnPut = function ($spawns) use ($tlSpawn) { apply_ops($tlSpawn, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e-bad', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'F', 'values' => ['date' => '2026-12-01'], 'spawns' => $spawns]]]); };
throws(function () use ($spawnPut) { $spawnPut([['id' => 'sp-1', 'point' => '10', 'note' => '']]); }, 'unknown reminder date rejected');
throws(function () use ($spawnPut) { $spawnPut('75'); }, 'reminders must be a list');
throws(function () use ($spawnPut) { $spawnPut([['id' => 'sp-1', 'point' => 'start', 'note' => ''], ['id' => 'sp-1', 'point' => 'end', 'note' => '']]); }, 'reminder ids must be unique');
throws(function () use ($spawnPut) { $spawnPut([['id' => 'sp-1', 'point' => 'end', 'note' => str_repeat('a', 201)]]); }, 'a reminder note is at most 200 characters');
$tooMany = []; for ($i = 0; $i < 41; $i++) $tooMany[] = ['id' => 'sp-' . $i, 'point' => 'start', 'note' => ''];
throws(function () use ($spawnPut, $tooMany) { $spawnPut($tooMany); }, 'at most 40 reminders');
// Problem / Resolved: the type switch, then a resolved date with notes, links, and files.
$prType = $tlLetter; $prType['problemResolve'] = true;
$prDoc = apply_ops($tlSpawn, [['op' => 'put', 'kind' => 'type', 'value' => $prType]]);
$prLetter = null; foreach ($prDoc['types'] as $t) if ($t['id'] === 'letter') $prLetter = $t;
ok($prLetter['problemResolve'] === true && $prLetter['timelineSpawn'] === true, 'a type can turn on Problem / Resolved without dropping the other switches');
$prOmit = $prLetter; unset($prOmit['problemResolve']);
$prKept = apply_ops($prDoc, [['op' => 'put', 'kind' => 'type', 'value' => $prOmit]]);
$prLetter = null; foreach ($prKept['types'] as $t) if ($t['id'] === 'letter') $prLetter = $t;
ok($prLetter['problemResolve'] === true, 'an edit that omits Problem / Resolved keeps it');
$fid = str_repeat('ab', 32) . '.png';
$pr = apply_ops($prKept, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e-pr', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'Follow-up', 'values' => ['date' => '2026-12-01'], 'resolution' => ['resolvedOn' => '2026-12-20', 'note' => "Plan approved\nthe visits", 'urls' => [' https://example.com/auth ', 'https://example.com/auth', ''], 'attachments' => [['id' => $fid, 'name' => 'Letter.png']]]]]]);
$got = $pr['entries'][0]['resolution'];
ok($got['resolvedOn'] === '2026-12-20' && $got['note'] === "Plan approved\nthe visits" && $got['urls'] === ['https://example.com/auth'] && $got['attachments'][0]['id'] === $fid, 'resolution keeps the date, note, one link, and the file');
ok(!array_key_exists('resolution', apply_ops($pr, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e-pr', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'Follow-up', 'values' => ['date' => '2026-12-01'], 'resolution' => null]]])['entries'][0]), 'a null resolution clears it');
ok(apply_ops($pr, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e-pr', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'Follow-up', 'values' => ['date' => '2026-12-01']]]])['entries'][0]['resolution']['note'] === "Plan approved\nthe visits", 'an edit that omits the resolution keeps it');
$open = apply_ops($pr, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e-pr', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'Follow-up', 'values' => ['date' => '2026-12-01'], 'resolution' => ['resolvedOn' => '', 'note' => 'Still waiting', 'urls' => [], 'attachments' => []]]]]);
ok($open['entries'][0]['resolution']['resolvedOn'] === '' && $open['entries'][0]['resolution']['note'] === 'Still waiting', 'clearing the date keeps the note and leaves it unresolved');
throws(function () use ($prKept) { apply_ops($prKept, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e-pr2', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'F', 'values' => ['date' => '2026-12-01'], 'resolution' => ['urls' => ['javascript:alert(1)']]]]]); }, 'a resolution link must be http or https');
throws(function () use ($prKept) { apply_ops($prKept, [['op' => 'put', 'kind' => 'entry', 'value' => ['id' => 'e-pr3', 'conditionId' => 'c1', 'typeId' => 'visit', 'title' => 'F', 'values' => ['date' => '2026-12-01'], 'resolution' => ['resolvedOn' => '2026-13-40', 'note' => '']]]]); }, 'resolved date must be valid');
// Saved views keep status filters (t82u), known states only.
$vw = apply_ops(new_doc(), [['op' => 'put', 'kind' => 'filter', 'value' => ['id' => 'view-x-1', 'kind' => 'view', 'name' => 'Scans', 'depIds' => ['pending', 'nope', 'pending', ''], 'docIds' => ['need-scan', 5]]]]);
$vv = array_values(array_filter($vw['filters'], function ($f) { return $f['id'] === 'view-x-1'; }))[0];
ok($vv['depIds'] === ['pending'] && $vv['docIds'] === ['need-scan'], 'saved view status filters sanitized');
ok(($vv = clean_filter(['id' => 'view-y-1', 'kind' => 'view', 'name' => 'Old'])) && $vv['depIds'] === [] && $vv['docIds'] === [], 'older views get empty status filters');
$ct = clean_type(['id' => 'ct', 'name' => 'Labs', 'fields' => [['id' => 'res', 'label' => 'Result', 'kind' => 'select', 'options' => ['Low', 'High'], 'allowCustom' => true], ['id' => 'n', 'label' => 'Note', 'kind' => 'text', 'allowCustom' => true]]], null);
ok($ct['fields'][0]['allowCustom'] === true && !array_key_exists('allowCustom', $ct['fields'][1]), 'allowCustom kept on selects only');

// t18u: @mention chips keep only kind, id, and label; anything else is plain text.
$fid = str_repeat('a', 64) . '.pdf';
$m = sanitize_html('<p>See <span data-mention="file" data-ref="' . $fid . '" onclick="x()" style="color:red" class="evil">@MRI report</span> and <span data-mention="entry" data-ref="e-1">@Appeal</span></p>');
ok($m === '<p>See <span class="mention" data-mention="file" data-ref="' . $fid . '" contenteditable="false">@MRI report</span> and <span class="mention" data-mention="entry" data-ref="e-1" contenteditable="false">@Appeal</span></p>', 'mention chips kept as id references, handlers and styles stripped');
ok(sanitize_html('<p><span data-mention="file" data-ref="../../etc/passwd">@x</span><span data-mention="script" data-ref="a">@y</span><span style="x">z</span></p>') === '<p>@x@yz</p>', 'invalid mention kinds or ids become plain text');
ok(strpos(sanitize_html('<p><span data-mention="entry" data-ref="e1"><b onclick="x">@<img src=x onerror=y>Hi</b></span></p>'), 'onerror') === false, 'markup inside a chip is reduced to its text');
// t18u: the built-in Disruptions filter record.
$fd = apply_ops($fx, [['op' => 'put', 'kind' => 'filter', 'value' => ['id' => 'disruptions', 'include' => ['e1', 'e1', 'bad id!'], 'exclude' => ['e1', 'e2']]]]);
ok($fd['filters'][0]['include'] === ['e1'] && $fd['filters'][0]['exclude'] === ['e2'], 'Disruptions filter: unique valid ids, an id is never both in and out');
throws(function () use ($fx) { apply_ops($fx, [['op' => 'put', 'kind' => 'filter', 'value' => ['id' => 'favorites', 'include' => []]]]); }, 'only the built-in Disruptions filter can be saved');
ok(new_doc()['filters'] === [] && normalize_doc(['version' => 3])['filters'] === [], 'documents start with no filter edits');

// t27u: Saved views are filter records with view-… ids; deletable; tag deletes strip them.
$fv = apply_ops($fx, [['op' => 'put', 'kind' => 'tag', 'value' => ['id' => 'tv', 'label' => 'Blocked']], ['op' => 'put', 'kind' => 'filter', 'value' => ['id' => 'view-blocked', 'name' => ' <b>Blocked</b> ', 'tagIds' => ['tv', 'bad id!'], 'typeIds' => ['visit'], 'disruptions' => 1, 'range' => 'later', 'conditionId' => '../x', 'include' => ['e1']]]]);
$vw = $fv['filters'][find_index($fv['filters'], 'view-blocked')];
ok($vw['kind'] === 'view' && $vw['name'] === '<b>Blocked</b>' && $vw['tagIds'] === ['tv'] && $vw['typeIds'] === ['visit'] && $vw['disruptions'] === true && $vw['range'] === 'all' && $vw['conditionId'] === '' && !isset($vw['include']), 'saved view: name, ids, and options cleaned');
throws(function () use ($fv) { apply_ops($fv, [['op' => 'put', 'kind' => 'filter', 'value' => ['id' => 'view-x', 'name' => '']]]); }, 'saved view needs a name');
$fv2 = apply_ops($fv, [['op' => 'delete', 'kind' => 'tag', 'id' => 'tv']]);
ok($fv2['filters'][find_index($fv2['filters'], 'view-blocked')]['tagIds'] === [], 'deleting a tag strips it from saved views');
$fv3 = apply_ops($fv2, [['op' => 'delete', 'kind' => 'filter', 'id' => 'view-blocked']]);
ok(find_index($fv3['filters'], 'view-blocked') === null, 'a saved view can be deleted');
throws(function () use ($fd) { apply_ops($fd, [['op' => 'delete', 'kind' => 'filter', 'id' => 'disruptions']]); }, 'the built-in Disruptions filter cannot be deleted');
// t30u: optional condition description; older records without one stay valid.
$cd = apply_ops($fx, [['op' => 'put', 'kind' => 'condition', 'value' => ['id' => 'c-desc', 'name' => 'Left Lateral Heel (ALM)', 'description' => "  Acral lentiginous melanoma\u{0000}, rare  "]]]);
$cc = $cd['conditions'][find_index($cd['conditions'], 'c-desc')];
ok($cc['name'] === 'Left Lateral Heel (ALM)' && strpos($cc['description'], 'Acral lentiginous melanoma') === 0 && strpos($cc['description'], "\0") === false, 'condition description saved and cleaned');
throws(function () use ($fx) { apply_ops($fx, [['op' => 'put', 'kind' => 'condition', 'value' => ['id' => 'c-long', 'name' => 'X', 'description' => str_repeat('a', 1001)]]]); }, 'condition description is capped at 1000 characters');
// Clinical Significance highlights: plain text, validated sources, cascade with the condition.
ok(new_doc()['highlights'] === [] && normalize_doc(['version' => 3])['highlights'] === [], 'documents start with no highlights');
$hx = apply_ops($fx, [['op' => 'put', 'kind' => 'highlight', 'value' => ['id' => 'hl-1', 'conditionId' => 'c1', 'title' => ' CT Left Foot ', 'summary' => "A <script>x</script> 5mm\u{0007} margin", 'detail' => "Line 1\nLine 2", 'quote' => 'up to 5 mm', 'date' => '2026-10-11', 'sourceEntryId' => 'e1', 'sourceFileId' => str_repeat('a', 64) . '.pdf', 'certainty' => 'maybe', 'origin' => 'robot', 'caveat' => 'Exam 10/09']]]);
$hh = $hx['highlights'][0];
ok($hh['title'] === 'CT Left Foot' && $hh['summary'] === 'A <script>x</script> 5mm  margin' && $hh['detail'] === "Line 1\nLine 2" && $hh['certainty'] === 'documented' && $hh['origin'] === 'manual' && $hh['date'] === '2026-10-11', 'highlight: text kept plain (shown escaped), control characters removed, enums defaulted');
throws(function () use ($fx) { apply_ops($fx, [['op' => 'put', 'kind' => 'highlight', 'value' => ['id' => 'hl-2', 'conditionId' => 'nope', 'title' => 'T', 'summary' => 'S']]]); }, 'highlight needs an existing condition');
throws(function () use ($fx) { apply_ops($fx, [['op' => 'put', 'kind' => 'highlight', 'value' => ['id' => 'hl-2', 'conditionId' => 'c1', 'title' => 'T', 'summary' => '']]]); }, 'highlight needs a summary');
throws(function () use ($fx) { apply_ops($fx, [['op' => 'put', 'kind' => 'highlight', 'value' => ['id' => 'hl-2', 'conditionId' => 'c1', 'title' => 'T', 'summary' => 'S', 'sourceFileId' => '../../etc/passwd']]]); }, 'highlight source document must be a file id');
throws(function () use ($fx) { apply_ops($fx, [['op' => 'put', 'kind' => 'highlight', 'value' => ['id' => 'hl-2', 'conditionId' => 'c1', 'title' => 'T', 'summary' => 'S', 'date' => '2026-13-40']]]); }, 'highlight date must be valid');
$hd = apply_ops($hx, [['op' => 'delete', 'kind' => 'highlight', 'id' => 'hl-1']]);
ok($hd['highlights'] === [], 'a highlight can be deleted');
$hc = apply_ops(apply_ops(new_doc(), [['op' => 'put', 'kind' => 'condition', 'value' => ['id' => 'c9', 'name' => 'Empty']], ['op' => 'put', 'kind' => 'highlight', 'value' => ['id' => 'hl-9', 'conditionId' => 'c9', 'title' => 'T', 'summary' => 'S']]]), [['op' => 'delete', 'kind' => 'condition', 'id' => 'c9']]);
ok($hc['highlights'] === [], "deleting a condition deletes its highlights");
$co = apply_ops($fx, [['op' => 'put', 'kind' => 'condition', 'value' => ['id' => 'c-old', 'name' => 'Old']]]);
ok($co['conditions'][find_index($co['conditions'], 'c-old')]['description'] === '', 'a condition saved without a description gets an empty one');

// Memo (t61u): plain text notes to self per condition; kept when a client does not send it.
$mm = apply_ops($fx, [['op' => 'put', 'kind' => 'condition', 'value' => ['id' => 'c-memo', 'name' => 'M', 'memo' => "To add: MRI\n\n    - indented\u{0007}"]]]);
$mc = $mm['conditions'][find_index($mm['conditions'], 'c-memo')];
ok($mc['memo'] === "To add: MRI\n\n    - indented " || $mc['memo'] === "To add: MRI\n\n    - indented", 'memo keeps line breaks and indentation, strips control characters');
$mk = apply_ops($mm, [['op' => 'put', 'kind' => 'condition', 'value' => ['id' => 'c-memo', 'name' => 'M2']]]);
ok($mk['conditions'][find_index($mk['conditions'], 'c-memo')]['memo'] === $mc['memo'], 'an update without a memo field keeps the stored memo');
ok($co['conditions'][find_index($co['conditions'], 'c-old')]['memo'] === '', 'older conditions get an empty memo');

// Google Calendar shorthand: optional prefix for Upcoming dates; an omitted field keeps the stored choice.
$gs = apply_ops($fx, [['op' => 'put', 'kind' => 'condition', 'value' => ['id' => 'c-gs', 'name' => 'Left knee', 'gcalShorthand' => "  Knee \n OA\u{0007}", 'gcalPrecede' => false]]]);
$gsc = $gs['conditions'][find_index($gs['conditions'], 'c-gs')];
ok($gsc['gcalShorthand'] === 'Knee OA' && $gsc['gcalPrecede'] === false, 'shorthand is one line and can be set to not precede');
$gs2 = apply_ops($gs, [['op' => 'put', 'kind' => 'condition', 'value' => ['id' => 'c-gs', 'name' => 'Left knee 2']]]);
$gsc2 = $gs2['conditions'][find_index($gs2['conditions'], 'c-gs')];
ok($gsc2['gcalShorthand'] === 'Knee OA' && $gsc2['gcalPrecede'] === false, 'an update that omits the shorthand keeps it');
$gs3 = apply_ops($fx, [['op' => 'put', 'kind' => 'condition', 'value' => ['id' => 'c-gs2', 'name' => 'Plain', 'gcalShorthand' => '  Heel  ']]]);
$gsc3 = $gs3['conditions'][find_index($gs3['conditions'], 'c-gs2')];
ok($gsc3['gcalShorthand'] === 'Heel' && $gsc3['gcalPrecede'] === true, 'a shorthand precedes unless turned off');
$gs4 = apply_ops($fx, [['op' => 'put', 'kind' => 'condition', 'value' => ['id' => 'c-gs3', 'name' => 'Bare']]]);
$gsc4 = $gs4['conditions'][find_index($gs4['conditions'], 'c-gs3')];
ok($gsc4['gcalShorthand'] === '' && $gsc4['gcalPrecede'] === true, 'a condition without a shorthand still precedes with its name');
throws(function () use ($fx) { apply_ops($fx, [['op' => 'put', 'kind' => 'condition', 'value' => ['id' => 'c-gs5', 'name' => 'X', 'gcalShorthand' => str_repeat('a', 41)]]]); }, 'Google Calendar shorthand is capped at 40 characters');
throws(function () use ($fx) { apply_ops($fx, [['op' => 'put', 'kind' => 'condition', 'value' => ['id' => 'c-gs6', 'name' => 'X', 'gcalShorthand' => 12]]]); }, 'Google Calendar shorthand must be text');
throws(function () use ($fx) { apply_ops($fx, [['op' => 'put', 'kind' => 'condition', 'value' => ['id' => 'c-m', 'name' => 'X', 'memo' => str_repeat('a', 20001)]]]); }, 'memo is capped at 20000 characters');

// A resolved date is when the condition was finished. The date marks it resolved; clearing it marks it active.
$rs = apply_ops($fx, [['op' => 'put', 'kind' => 'condition', 'value' => ['id' => 'c-rs', 'name' => 'Done', 'status' => 'active', 'resolvedOn' => '2026-03-15']]]);
$rsc = $rs['conditions'][find_index($rs['conditions'], 'c-rs')];
ok($rsc['status'] === 'resolved' && $rsc['resolvedOn'] === '2026-03-15', 'a resolved date marks the condition resolved');
$rs2 = apply_ops($rs, [['op' => 'put', 'kind' => 'condition', 'value' => ['id' => 'c-rs', 'name' => 'Done', 'status' => 'resolved']]]);
ok($rs2['conditions'][find_index($rs2['conditions'], 'c-rs')]['resolvedOn'] === '2026-03-15', 'an update that omits the resolved date keeps it');
$rs3 = apply_ops($rs, [['op' => 'put', 'kind' => 'condition', 'value' => ['id' => 'c-rs', 'name' => 'Done', 'status' => 'active', 'resolvedOn' => '']]]);
$rsc3 = $rs3['conditions'][find_index($rs3['conditions'], 'c-rs')];
ok($rsc3['status'] === 'active' && $rsc3['resolvedOn'] === '', 'clearing the resolved date marks the condition active');
$rs4 = apply_ops($fx, [['op' => 'put', 'kind' => 'condition', 'value' => ['id' => 'c-rs2', 'name' => 'Open', 'status' => 'resolved']]]);
ok($rs4['conditions'][find_index($rs4['conditions'], 'c-rs2')]['status'] === 'resolved' && $rs4['conditions'][find_index($rs4['conditions'], 'c-rs2')]['resolvedOn'] === '', 'resolved without a date is allowed');
$rs5 = apply_ops($rs, [['op' => 'put', 'kind' => 'condition', 'value' => ['id' => 'c-rs', 'name' => 'Done', 'status' => 'archived']]]);
$rsc5 = $rs5['conditions'][find_index($rs5['conditions'], 'c-rs')];
ok($rsc5['status'] === 'archived' && $rsc5['resolvedOn'] === '', 'archiving clears the resolved date');
throws(function () use ($fx) { apply_ops($fx, [['op' => 'put', 'kind' => 'condition', 'value' => ['id' => 'c-rs3', 'name' => 'X', 'resolvedOn' => '2026-13-40']]]); }, 'resolved date must be valid');

// Queued tasks and their sections (the Queued page).
ok(new_doc()['queued'] === [] && normalize_doc(['version' => 3])['queueSections'] === [], 'documents start with an empty queue');
$qx = apply_ops($fx, [
    ['op' => 'put', 'kind' => 'queueSection', 'value' => ['id' => 'qs-1', 'name' => ' Insurance ', 'sortOrder' => 0]],
    ['op' => 'put', 'kind' => 'queued', 'value' => ['id' => 'q-1', 'title' => " Call the plan\u{0007} ", 'sectionId' => 'qs-1', 'conditionId' => 'c1', 'cycle' => 'repeat', 'days' => '14', 'countFrom' => '2026-12-01', 'done' => ['2026-12-10T17:00:00.000Z', 'nope', '2026-12-02T09:00:00Z', '2026-12-10T17:00:00.000Z']]],
]);
$q1 = $qx['queued'][0];
ok($qx['queueSections'][0]['name'] === 'Insurance' && $q1['title'] === 'Call the plan' && $q1['days'] === 14 && $q1['sectionId'] === 'qs-1' && $q1['conditionId'] === 'c1', 'queued: text cleaned, days a whole number, section and condition kept');
ok($q1['done'] === ['2026-12-02T09:00:00Z', '2026-12-10T17:00:00.000Z'], 'queued: done times validated, de-duplicated, oldest first');
throws(function () use ($fx) { apply_ops($fx, [['op' => 'put', 'kind' => 'queued', 'value' => ['id' => 'q-2', 'title' => 'X', 'cycle' => 'repeat', 'days' => 0]]]); }, 'queued: a repeating cycle needs days');
throws(function () use ($fx) { apply_ops($fx, [['op' => 'put', 'kind' => 'queued', 'value' => ['id' => 'q-2', 'title' => ' ', 'cycle' => 'none']]]); }, 'queued: a task needs a title');
$q3 = apply_ops($fx, [['op' => 'put', 'kind' => 'queued', 'value' => ['id' => 'q-3', 'title' => 'X', 'cycle' => 'weird', 'sectionId' => 'gone', 'conditionId' => 'gone']]])['queued'][0];
ok($q3['cycle'] === 'none' && $q3['sectionId'] === '' && $q3['conditionId'] === '' && $q3['archived'] === false, 'queued: unknown cycle, section, or condition fall back to none / Default');
$qd = apply_ops($qx, [['op' => 'delete', 'kind' => 'queueSection', 'id' => 'qs-1']]);
ok($qd['queueSections'] === [] && $qd['queued'][0]['sectionId'] === '', 'deleting a queue section moves its tasks to Default');
ok(apply_ops($qx, [['op' => 'delete', 'kind' => 'queued', 'id' => 'q-1']])['queued'] === [], 'a queued task can be deleted');

// SOPs (the SOPs page).
ok(new_doc()['sops'] === [] && normalize_doc(['version' => 3])['sops'] === [], 'documents start with no SOPs');
$sx = apply_ops($fx, [['op' => 'put', 'kind' => 'sop', 'value' => ['id' => 'sop-1', 'title' => " New clinic\u{0007} ", 'sections' => [
    ['id' => 'ss-1', 'title' => ' Steps ', 'body' => "Save the appointment.\nSave the authorization."],
    ['id' => 'ss-empty', 'title' => ' ', 'body' => ''],
    ['title' => 'Bring', 'body' => 'Insurance, ID, meds'],
]]]]);
$s1 = $sx['sops'][0];
ok($s1['title'] === 'New clinic' && count($s1['sections']) === 2 && $s1['sections'][0]['title'] === 'Steps' && strpos($s1['sections'][0]['body'], "\n") !== false, 'sop: title and subsection text cleaned; empty subsections dropped; newlines kept');
ok(preg_match(ID_PATTERN, $s1['sections'][1]['id']) === 1, 'sop: a subsection without an id gets one');
throws(function () use ($fx) { apply_ops($fx, [['op' => 'put', 'kind' => 'sop', 'value' => ['id' => 'sop-2', 'title' => ' ', 'sections' => [['title' => 'A', 'body' => 'B']]]]]); }, 'sop: a title is required');
throws(function () use ($fx) { apply_ops($fx, [['op' => 'put', 'kind' => 'sop', 'value' => ['id' => 'sop-2', 'title' => 'X', 'sections' => []]]]); }, 'sop: at least one subsection is required');
ok(apply_ops($sx, [['op' => 'delete', 'kind' => 'sop', 'id' => 'sop-1']])['sops'] === [], 'an SOP can be deleted');

exec('rm -rf ' . escapeshellarg($dir));
echo "PASS: $checks storage, sanitizer, and domain checks ($linkCount link fields exercised by demo seed).\n";
