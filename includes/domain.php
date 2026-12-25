<?php
declare(strict_types=1);
require_once __DIR__ . '/sanitize.php';
require_once __DIR__ . '/storage.php';

/*
 * The per-account document:
 *   { version, revision, updatedAt, conditions[], types[], entries[], tags[], docLabels[], filters[],
 *     highlights[], queued[], queueSections[], sops[] }
 * Entry types are data, not code: the seven built-ins are only seeds copied into each
 * account. Changing a type never deletes entry values: fields that disappear from a type
 * are moved to its retiredFields list, and values stay in every entry.
 */
const FIELD_KINDS = ['text', 'longtext', 'date', 'number', 'select', 'checkbox', 'link'];
const CONDITION_STATUSES = ['active', 'resolved', 'archived'];
const ID_PATTERN = '/^[A-Za-z0-9_-]{1,64}$/D';
const IMAGE_TYPES_BY_EXT = ['image/png' => 'png', 'image/jpeg' => 'jpg', 'image/gif' => 'gif', 'image/webp' => 'webp'];
const DOC_LABEL_SEEDS = ['lab' => 'Lab', 'consultation' => 'Consultation Note', 'pcp' => 'PCP Note', 'progress' => 'Progress Note', 'imaging' => 'Imaging', 'discharge' => 'Discharge Summary', 'insurance' => 'Insurance Letter', 'other' => 'Other'];
/** Document format version. 2 = select fields may allow free text; disruption type renamed (t11u). */
const DOC_VERSION = 4;
const HOME_HEALTH_TYPE_IDS = ['hh_auth', 'hh_visit', 'hh_event'];
const DATE_PATTERN = '/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/D';

function seed_types(): array {
    $types = json_decode((string) file_get_contents(__DIR__ . '/seed-types.json'), true, 64, JSON_THROW_ON_ERROR);
    foreach ($types as $i => &$type) {
        $type += ['builtin' => true, 'archived' => false, 'sortOrder' => $i, 'retiredFields' => []];
        foreach ($type['fields'] as &$field) {
            $field += ['options' => [], 'required' => false, 'target' => ''];
            if ($field['kind'] === 'select') $field += ['allowCustom' => false];
        }
        unset($field);
    }
    return $types;
}

function seed_doc_labels(): array {
    $out = [];
    foreach (DOC_LABEL_SEEDS as $id => $label) $out[] = ['id' => $id, 'label' => $label, 'builtin' => true];
    return $out;
}

function new_doc(): array {
    return ['version' => DOC_VERSION, 'revision' => 0, 'updatedAt' => gmdate('c'), 'conditions' => [], 'types' => seed_types(), 'entries' => [], 'tags' => [], 'docLabels' => seed_doc_labels(), 'filters' => [], 'highlights' => [], 'queued' => [], 'queueSections' => [], 'sops' => []];
}

/** Fill in collections added after a document was first written. */
function normalize_doc(array $doc): array {
    $doc += ['conditions' => [], 'types' => [], 'entries' => [], 'tags' => [], 'docLabels' => seed_doc_labels(), 'filters' => [], 'highlights' => [], 'queued' => [], 'queueSections' => [], 'sops' => []];
    return migrate_doc($doc);
}

function doc_needs_migration(array $doc): bool { return (int) ($doc['version'] ?? 1) < DOC_VERSION; }

/**
 * Upgrade an older account document. Idempotent, and it only touches type definitions (plus `version`):
 *  - v2: the built-in "Care disruptions" type becomes "Other care disruptions", but only while its
 *    name/singular still equal the old defaults (a user's own rename is kept); built-in select fields
 *    that the seed marks allowCustom (the Status fields) get allowCustom=true unless already set.
 *  - v3: the home health built-ins (authorizations, visits, events) are appended when missing.
 *  - v4: the built-in letter type gets an optional "Valid from" date (start of an authorization period),
 *    after "Issued", unless a field with that id already exists (t76u).
 *  Each step runs only for documents older than that step, so a later user rename is never undone.
 * Conditions, entries, tags, labels, and attachments are never read or changed.
 */
function migrate_doc(array $doc): array {
    if (!doc_needs_migration($doc)) return $doc;
    $from = (int) ($doc['version'] ?? 1);
    $seed = [];
    foreach (seed_types() as $t) $seed[$t['id']] = $t;
    if (!is_array($doc['types'] ?? null)) $doc['types'] = [];
    if ($from < 2) {
        foreach ($doc['types'] as &$type) {
            if (!is_array($type) || empty($type['builtin']) || !isset($seed[$type['id'] ?? ''])) continue;
            if ($type['id'] === 'disruption') {
                if (($type['name'] ?? '') === 'Care disruptions') $type['name'] = 'Other care disruptions';
                if (($type['singular'] ?? '') === 'Care disruption') $type['singular'] = 'Other care disruption';
            }
            $seedFields = [];
            foreach ($seed[$type['id']]['fields'] as $f) $seedFields[$f['id']] = $f;
            foreach ($type['fields'] ?? [] as $i => $f) {
                if (is_array($f) && ($f['kind'] ?? '') === 'select' && !array_key_exists('allowCustom', $f) && !empty($seedFields[$f['id'] ?? '']['allowCustom'])) {
                    $type['fields'][$i]['allowCustom'] = true;
                }
            }
        }
        unset($type);
    }
    if ($from < 3) {
        // v3: add the home health built-ins. Only types whose id is missing are appended, after the
        // account's own ordering; an existing type with the same id is left exactly as it is.
        $have = [];
        $maxOrder = -1;
        foreach ($doc['types'] as $type) {
            if (!is_array($type)) continue;
            $have[$type['id'] ?? ''] = true;
            $maxOrder = max($maxOrder, (int) ($type['sortOrder'] ?? 0));
        }
        foreach (HOME_HEALTH_TYPE_IDS as $id) {
            if (isset($have[$id]) || !isset($seed[$id])) continue;
            $type = $seed[$id];
            $type['sortOrder'] = ++$maxOrder;
            $doc['types'][] = $type;
        }
    }
    if ($from < 4) {
        foreach ($doc['types'] as &$type) {
            if (!is_array($type) || ($type['id'] ?? '') !== 'letter' || empty($type['builtin']) || !is_array($type['fields'] ?? null)) continue;
            $ids = array_column(array_merge($type['fields'], is_array($type['retiredFields'] ?? null) ? $type['retiredFields'] : []), 'id');
            if (in_array('valid_from', $ids, true)) continue;
            $at = array_search('issued', array_column($type['fields'], 'id'), true);
            array_splice($type['fields'], $at === false ? count($type['fields']) : $at + 1, 0, [['id' => 'valid_from', 'label' => 'Valid from', 'kind' => 'date', 'options' => [], 'required' => false, 'target' => '']]);
        }
        unset($type);
    }
    $doc['version'] = DOC_VERSION;
    return $doc;
}

/**
 * Persist the migration for a stored account document (under the account lock; write_doc backs up
 * the current file first). Returns the up-to-date document, or null when the account has none yet.
 */
function migrate_stored_doc(string $account): ?array {
    $doc = read_doc($account);
    if ($doc === null || !doc_needs_migration($doc)) return $doc;
    return with_lock($account, function () use ($account) {
        $doc = read_doc($account);
        if ($doc === null || !doc_needs_migration($doc)) return $doc;
        $doc = migrate_doc($doc);
        write_doc($account, $doc);
        return $doc;
    });
}

/** Throws; never returns. */
function fail(string $message): void { throw new InvalidArgumentException($message); }

function str_field(array $v, string $key, int $max, bool $required = false, string $label = ''): string {
    $s = $v[$key] ?? '';
    if (!is_string($s)) fail(($label ?: $key) . ' must be text.');
    $s = trim($s);
    if ($required && $s === '') fail(($label ?: $key) . ' is required.');
    if (mb_strlen($s) > $max) fail(($label ?: $key) . " must be at most $max characters.");
    return $s;
}

function valid_id($id): string {
    if (!is_string($id) || !preg_match(ID_PATTERN, $id)) fail('Invalid id.');
    return $id;
}

function valid_color($c): string {
    return is_string($c) && preg_match('/^#[0-9a-fA-F]{6}$/D', $c) ? strtolower($c) : '#5c6674';
}

function valid_date_or_empty($d, string $label): string {
    if ($d === null || $d === '') return '';
    if (!is_string($d) || !preg_match(DATE_PATTERN, $d) || !checkdate((int) substr($d, 5, 2), (int) substr($d, 8, 2), (int) substr($d, 0, 4))) fail("$label must be a valid date.");
    return $d;
}

function clean_notes($notes): array {
    if (!is_array($notes)) return ['html' => '', 'text' => '', 'imageIds' => []];
    $html = sanitize_html(is_string($notes['html'] ?? null) ? $notes['html'] : '');
    if (strlen($html) > 200000) fail('Notes are too long.');
    $text = trim(html_entity_decode(strip_tags(str_replace(['<br>', '</p>', '</div>', '</li>'], "\n", $html)), ENT_QUOTES | ENT_HTML5));
    return ['html' => $html, 'text' => mb_substr($text, 0, 20000), 'imageIds' => image_ids_in($html)];
}

/** Documents attached to an entry or condition: {id, name, mime, kind, bytes, label, addedAt}. */
function clean_attachments($list, array $doc): array {
    $labels = array_column($doc['docLabels'] ?? [], 'id');
    $out = [];
    $seen = [];
    foreach (is_array($list) ? $list : [] as $a) {
        if (is_string($a)) $a = ['id' => $a];
        if (!is_array($a) || !is_string($a['id'] ?? null) || !preg_match(FILE_ID_PATTERN, $a['id']) || isset($seen[$a['id']])) continue;
        $seen[$a['id']] = true;
        $ext = substr($a['id'], strrpos($a['id'], '.') + 1);
        $name = is_string($a['name'] ?? null) && trim($a['name']) !== '' ? mb_substr(trim($a['name']), 0, 200) : ($ext === 'pdf' ? 'Document.pdf' : 'Image.' . $ext);
        $label = is_string($a['label'] ?? null) && in_array($a['label'], $labels, true) ? $a['label'] : 'other';
        $added = is_string($a['addedAt'] ?? null) && preg_match('/^\d{4}-\d{2}-\d{2}/', $a['addedAt']) ? substr($a['addedAt'], 0, 25) : gmdate('c');
        $out[] = ['id' => $a['id'], 'name' => $name, 'mime' => $ext === 'pdf' ? 'application/pdf' : (array_search($ext, IMAGE_TYPES_BY_EXT, true) ?: 'image/' . $ext), 'kind' => $ext === 'pdf' ? 'pdf' : 'image', 'bytes' => is_int($a['bytes'] ?? null) ? $a['bytes'] : 0, 'label' => $label, 'addedAt' => $added];
    }
    if (count($out) > 100) fail('Attach at most 100 documents to one record.');
    return $out;
}

function clean_field($f): array {
    if (!is_array($f)) fail('Invalid field.');
    $kind = $f['kind'] ?? '';
    if (!in_array($kind, FIELD_KINDS, true)) fail('Unknown field kind.');
    $field = ['id' => valid_id($f['id'] ?? null), 'label' => str_field($f, 'label', 60, true, 'Field label'), 'kind' => $kind, 'options' => [], 'required' => !empty($f['required']), 'target' => ''];
    if ($kind === 'select') {
        foreach (is_array($f['options'] ?? null) ? $f['options'] : [] as $o) {
            if (is_string($o) && trim($o) !== '' && !in_array(trim($o), $field['options'], true)) $field['options'][] = mb_substr(trim($o), 0, 60);
        }
        if (count($field['options']) > 40) fail('A select field can have at most 40 options.');
    }
    if ($kind === 'select') $field['allowCustom'] = !empty($f['allowCustom']);
    if ($kind === 'link') $field['target'] = ($f['target'] ?? '') === 'any' ? 'any' : valid_id($f['target'] ?? 'doctor');
    return $field;
}

function clean_type(array $v, ?array $old): array {
    $fields = [];
    $seen = [];
    foreach (is_array($v['fields'] ?? null) ? $v['fields'] : [] as $f) {
        $field = clean_field($f);
        if (isset($seen[$field['id']])) fail('Field ids must be unique.');
        $seen[$field['id']] = true;
        $fields[] = $field;
    }
    if (count($fields) > 40) fail('A type can have at most 40 fields.');
    $retired = [];
    foreach (is_array($v['retiredFields'] ?? null) ? $v['retiredFields'] : [] as $f) {
        $field = clean_field($f);
        if (!isset($seen[$field['id']])) { $retired[$field['id']] = $field; }
    }
    // Never lose a field definition: anything dropped from the old type becomes retired.
    foreach (array_merge($old['fields'] ?? [], $old['retiredFields'] ?? []) as $f) {
        if (!isset($seen[$f['id']]) && !isset($retired[$f['id']])) $retired[$f['id']] = $f;
    }
    $primary = is_string($v['primaryDateField'] ?? null) ? $v['primaryDateField'] : '';
    $dateIds = array_column(array_filter($fields, fn($f) => $f['kind'] === 'date'), 'id');
    if ($primary !== '' && !in_array($primary, $dateIds, true)) $primary = $dateIds[0] ?? '';
    return [
        'id' => valid_id($v['id'] ?? null),
        'name' => str_field($v, 'name', 60, true, 'Type name'),
        'singular' => str_field($v, 'singular', 40) ?: str_field($v, 'name', 60),
        'icon' => is_string($v['icon'] ?? null) && preg_match('/^[a-z0-9-]{0,32}$/D', $v['icon']) ? $v['icon'] : '',
        'color' => valid_color($v['color'] ?? ''),
        'titleLabel' => str_field($v, 'titleLabel', 40) ?: 'Title',
        'primaryDateField' => $primary,
        // Show timeline adjustment / spawn timeline. Either, both, or neither. An older client that
        // omits the keys keeps what was stored.
        'timelineAdjust' => array_key_exists('timelineAdjust', $v) ? !empty($v['timelineAdjust']) : (is_array($old) && !empty($old['timelineAdjust'])),
        'timelineSpawn' => array_key_exists('timelineSpawn', $v) ? !empty($v['timelineSpawn']) : (is_array($old) && !empty($old['timelineSpawn'])),
        // Problem / Resolved. An older client that omits the key keeps what was stored.
        'problemResolve' => array_key_exists('problemResolve', $v) ? !empty($v['problemResolve']) : (is_array($old) && !empty($old['problemResolve'])),
        'fields' => $fields,
        'retiredFields' => array_values($retired),
        'builtin' => (bool) ($old['builtin'] ?? false),
        'archived' => !empty($v['archived']),
        'sortOrder' => is_int($v['sortOrder'] ?? null) ? $v['sortOrder'] : (int) ($old['sortOrder'] ?? 999),
    ];
}

/** Short label placed in front of Upcoming dates sent to Google Calendar. One line, 40 characters. */
function clean_gcal_shorthand($value): string {
    if (!is_string($value)) fail('Google Calendar shorthand must be text.');
    $s = preg_replace('/[\x00-\x1F\x7F]+/', ' ', $value);
    $s = trim((string) preg_replace('/\s+/', ' ', (string) $s));
    if (mb_strlen($s) > 40) fail('Google Calendar shorthand must be at most 40 characters.');
    return $s;
}

function clean_condition(array $v, ?array $old, array $doc): array {
    $status = in_array($v['status'] ?? 'active', CONDITION_STATUSES, true) ? $v['status'] ?? 'active' : 'active';
    // A date says when the condition was finished. Sending one marks it resolved.
    // Any other status drops the date. An older client that omits the key keeps a stored date
    // only while the condition stays resolved.
    $resolvedOn = array_key_exists('resolvedOn', $v)
        ? valid_date_or_empty($v['resolvedOn'] ?? '', 'Resolved date')
        : (is_array($old) ? (string) ($old['resolvedOn'] ?? '') : '');
    if (array_key_exists('resolvedOn', $v) && $resolvedOn !== '') $status = 'resolved';
    if ($status !== 'resolved') $resolvedOn = '';
    // Missing keys keep the stored choice, so an older client does not wipe a shorthand.
    // A condition that has never chosen precedes with its name until a shorthand is set.
    $precede = array_key_exists('gcalPrecede', $v)
        ? !empty($v['gcalPrecede'])
        : (!is_array($old) || !array_key_exists('gcalPrecede', $old) || !empty($old['gcalPrecede']));
    return [
        'id' => valid_id($v['id'] ?? null),
        'name' => str_field($v, 'name', 120, true, 'Condition name'),
        // Optional longer description (t30u): shown on hover wherever the short name is listed,
        // and at the top of the edit form. Older records simply have none.
        'description' => trim((string) preg_replace('/[\x00-\x1F\x7F]+/', ' ', str_field($v, 'description', 1000))),
        'status' => $status,
        'diagnosedOn' => valid_date_or_empty($v['diagnosedOn'] ?? '', 'Diagnosed date'),
        'resolvedOn' => $resolvedOn,
        'color' => valid_color($v['color'] ?? ''),
        'summary' => str_field($v, 'summary', 400),
        'notes' => clean_notes($v['notes'] ?? null),
        // Memo (t61u): plain-text notes to self (documents to add, to-dos). A client that does not
        // send it keeps the stored memo.
        'memo' => array_key_exists('memo', $v) ? plain_field($v, 'memo', 20000, false, 'Memo') : (string) ($old['memo'] ?? ''),
        'gcalShorthand' => array_key_exists('gcalShorthand', $v) ? clean_gcal_shorthand($v['gcalShorthand']) : (is_array($old) ? (string) ($old['gcalShorthand'] ?? '') : ''),
        'gcalPrecede' => $precede,
        'attachments' => clean_attachments($v['attachments'] ?? [], $doc),
        'sortOrder' => is_int($v['sortOrder'] ?? null) ? $v['sortOrder'] : (int) ($old['sortOrder'] ?? 0),
        'createdAt' => $old['createdAt'] ?? gmdate('c'),
        'updatedAt' => gmdate('c'),
    ];
}

/** Plain text, control characters (except newlines) removed; for highlight text that is shown escaped. */
function plain_field(array $v, string $key, int $max, bool $required = false, string $label = ''): string {
    $s = str_field($v, $key, $max, $required, $label);
    return trim((string) preg_replace('/[\x00-\x09\x0B-\x1F\x7F]+/', ' ', str_replace("\r\n", "\n", $s)));
}

/** Clinical Significance highlights (one record per highlight, per condition). Written by an AI from
 *  the condition's reports (tools/intake.php "highlights") or by hand in the app. All text is plain
 *  and always shown escaped. sourceEntryId / sourceFileId point at the record and document the
 *  highlight is drawn from; ones that no longer exist are kept harmlessly and shown as missing. */
const HIGHLIGHT_CERTAINTY = ['documented', 'uncertain', 'reported'];
const HIGHLIGHT_ORIGINS = ['ai', 'manual'];
function clean_highlight(array $v, ?array $old, array $doc): array {
    $conditionId = valid_id($v['conditionId'] ?? null);
    if (find_index($doc['conditions'], $conditionId) === null) fail('Choose an existing condition for this highlight.');
    $entryId = $v['sourceEntryId'] ?? '';
    if ($entryId !== '' && (!is_string($entryId) || !preg_match(ID_PATTERN, $entryId))) fail('Invalid source entry.');
    $fileId = $v['sourceFileId'] ?? '';
    if ($fileId !== '' && (!is_string($fileId) || !preg_match(FILE_ID_PATTERN, $fileId))) fail('Invalid source document.');
    return [
        'id' => valid_id($v['id'] ?? null),
        'conditionId' => $conditionId,
        'title' => plain_field($v, 'title', 160, true, 'Highlight title'),
        'summary' => plain_field($v, 'summary', 600, true, 'Highlight summary'),
        'detail' => plain_field($v, 'detail', 8000),
        'quote' => plain_field($v, 'quote', 3000),
        'date' => valid_date_or_empty($v['date'] ?? '', 'Highlight date'),
        'sourceEntryId' => (string) $entryId,
        'sourceFileId' => (string) $fileId,
        'certainty' => in_array($v['certainty'] ?? '', HIGHLIGHT_CERTAINTY, true) ? $v['certainty'] : 'documented',
        'caveat' => plain_field($v, 'caveat', 2000),
        'links' => clean_highlight_links($v['links'] ?? []),
        'origin' => in_array($v['origin'] ?? '', HIGHLIGHT_ORIGINS, true) ? $v['origin'] : 'manual',
        'sortOrder' => is_int($v['sortOrder'] ?? null) ? $v['sortOrder'] : (int) ($old['sortOrder'] ?? 0),
        'createdAt' => $old['createdAt'] ?? gmdate('c'),
        'updatedAt' => gmdate('c'),
    ];
}

/** Key-phrase links (t67u): [{text, entryId}], a phrase in the summary/detail that jumps to an entry. */
function clean_highlight_links($links): array {
    if (!is_array($links)) return [];
    $out = []; $seen = [];
    foreach (array_slice($links, 0, 40) as $l) {
        if (!is_array($l)) continue;
        $text = trim((string) preg_replace('/[\x00-\x1F\x7F]+/', ' ', mb_substr((string) ($l['text'] ?? ''), 0, 200)));
        $entryId = $l['entryId'] ?? '';
        if ($text === '' || !is_string($entryId) || !preg_match(ID_PATTERN, $entryId) || isset($seen[mb_strtolower($text)])) continue;
        $seen[mb_strtolower($text)] = true;
        $out[] = ['text' => $text, 'entryId' => $entryId];
    }
    return $out;
}

function clean_doc_label(array $v, ?array $old): array {
    return ['id' => valid_id($v['id'] ?? null), 'label' => str_field($v, 'label', 40, true, 'Document label'), 'builtin' => (bool) ($old['builtin'] ?? false)];
}

function clean_tag(array $v): array {
    return ['id' => valid_id($v['id'] ?? null), 'label' => str_field($v, 'label', 40, true, 'Tag'), 'color' => valid_color($v['color'] ?? '')];
}

/** Saved filters. "disruptions" is the built-in one: the entries added to or removed from its rule.
 *  "view-…" records are Saved views (named Timeline filter sets; t27u): a name plus the type ids,
 *  tag ids, Disruptions toggle, condition, and range to restore. Ids that no longer exist are kept
 *  harmlessly; the Timeline ignores them. */
const FILTER_IDS = ['disruptions'];
const VIEW_ID_PATTERN = '/^view-[A-Za-z0-9_-]{1,59}$/D';
const VIEW_RANGES = ['all', 'upcoming', 'past'];
function is_view_id(string $id): bool { return (bool) preg_match(VIEW_ID_PATTERN, $id); }
function clean_filter(array $v): array {
    $id = valid_id($v['id'] ?? null);
    $ids = function ($list, int $max = 5000): array {
        $out = [];
        foreach (is_array($list) ? $list : [] as $x) if (is_string($x) && preg_match(ID_PATTERN, $x)) $out[$x] = true;
        if (count($out) > $max) fail('Too many entries in one filter.');
        return array_keys($out);
    };
    if (is_view_id($id)) {
        $range = in_array($v['range'] ?? 'all', VIEW_RANGES, true) ? $v['range'] ?? 'all' : 'all';
        $cond = $v['conditionId'] ?? '';
        if (!is_string($cond) || ($cond !== '' && !preg_match(ID_PATTERN, $cond))) $cond = '';
        return ['id' => $id, 'kind' => 'view', 'name' => str_field($v, 'name', 60, true, 'View name'),
            'typeIds' => $ids($v['typeIds'] ?? [], 100), 'tagIds' => $ids($v['tagIds'] ?? [], 100),
            'depIds' => array_values(array_intersect(array_unique(array_filter(is_array($v['depIds'] ?? null) ? $v['depIds'] : [], 'is_string')), array_slice(DEPENDENCY_STATES, 1))),
            'docIds' => array_values(array_intersect(array_unique(array_filter(is_array($v['docIds'] ?? null) ? $v['docIds'] : [], 'is_string')), array_slice(DOC_STATES, 1))),
            'disruptions' => !empty($v['disruptions']), 'conditionId' => $cond, 'range' => $range,
            'sortOrder' => is_int($v['sortOrder'] ?? null) ? $v['sortOrder'] : 0, 'updatedAt' => gmdate('c')];
    }
    if (!in_array($id, FILTER_IDS, true)) fail('Unknown filter.');
    $include = $ids($v['include'] ?? []);
    $exclude = array_values(array_diff($ids($v['exclude'] ?? []), $include));
    return ['id' => $id, 'include' => $include, 'exclude' => $exclude, 'updatedAt' => gmdate('c')];
}

/** Queued tasks (the Queued page): things to get done, each with an optional cycle in days.
 *  cycle: 'repeat' (due `days` after the last time it was done, or after countFrom), 'once' (due
 *  `days` after countFrom, then complete once done), or 'none' (no due date; only "last done").
 *  countFrom is the day the current cycle counts from. done[] holds ISO timestamps of each time it
 *  was marked done (newest 100 kept). A section or condition that no longer exists falls back to
 *  none, so an offline edit never fails to sync. Archived tasks keep their section. */
const QUEUE_CYCLES = ['none', 'once', 'repeat'];
const QUEUE_DONE_PATTERN = '/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:?\d{2})$/D';
function clean_queued(array $v, ?array $old, array $doc): array {
    $cycle = in_array($v['cycle'] ?? 'none', QUEUE_CYCLES, true) ? $v['cycle'] ?? 'none' : 'none';
    $days = $v['days'] ?? null;
    if (is_string($days) && ctype_digit($days)) $days = (int) $days;
    if ($cycle !== 'none' && (!is_int($days) || $days < 1 || $days > 3650)) fail('Days must be a whole number from 1 to 3650.');
    $section = $v['sectionId'] ?? '';
    if (!is_string($section) || $section === '' || find_index($doc['queueSections'], $section) === null) $section = '';
    $cond = $v['conditionId'] ?? '';
    if (!is_string($cond) || $cond === '' || find_index($doc['conditions'], $cond) === null) $cond = '';
    $done = [];
    foreach (is_array($v['done'] ?? null) ? $v['done'] : [] as $at) if (is_string($at) && preg_match(QUEUE_DONE_PATTERN, $at) && strtotime($at) !== false) $done[$at] = strtotime($at);
    asort($done);
    return [
        'id' => valid_id($v['id'] ?? null),
        'title' => plain_field($v, 'title', 160, true, 'Task'),
        'note' => plain_field($v, 'note', 2000),
        'sectionId' => $section,
        'conditionId' => $cond,
        'cycle' => $cycle,
        'days' => $cycle === 'none' ? (is_int($days) && $days >= 1 && $days <= 3650 ? $days : 0) : $days,
        'countFrom' => valid_date_or_empty($v['countFrom'] ?? '', 'Count from'),
        'done' => array_slice(array_keys($done), -100),
        'archived' => !empty($v['archived']),
        'sortOrder' => is_int($v['sortOrder'] ?? null) ? $v['sortOrder'] : (int) ($old['sortOrder'] ?? 0),
        'createdAt' => $old['createdAt'] ?? gmdate('c'),
        'updatedAt' => gmdate('c'),
    ];
}
function clean_queue_section(array $v, ?array $old): array {
    return ['id' => valid_id($v['id'] ?? null), 'name' => plain_field($v, 'name', 60, true, 'Section name'),
        'sortOrder' => is_int($v['sortOrder'] ?? null) ? $v['sortOrder'] : (int) ($old['sortOrder'] ?? 0),
        'createdAt' => $old['createdAt'] ?? gmdate('c'), 'updatedAt' => gmdate('c')];
}

/** SOPs (the SOPs page): titled procedures, each with one or more subsections of plain text. */
function clean_sop_section_id($id): string {
    if (is_string($id) && preg_match(ID_PATTERN, $id)) return $id;
    return 'ss-' . bin2hex(random_bytes(8));
}
function clean_sop(array $v, ?array $old): array {
    $sections = [];
    $seen = [];
    foreach (array_slice(is_array($v['sections'] ?? null) ? $v['sections'] : [], 0, 20) as $s) {
        if (!is_array($s)) continue;
        $title = plain_field($s, 'title', 80);
        $body = plain_field($s, 'body', 8000);
        if ($title === '' && $body === '') continue;
        $id = clean_sop_section_id($s['id'] ?? '');
        if (isset($seen[$id])) $id = 'ss-' . bin2hex(random_bytes(8));
        $seen[$id] = true;
        $sections[] = ['id' => $id, 'title' => $title, 'body' => $body];
    }
    if (!$sections) fail('Add at least one subsection with a title or steps.');
    return [
        'id' => valid_id($v['id'] ?? null),
        'title' => plain_field($v, 'title', 160, true, 'SOP title'),
        'sections' => $sections,
        'sortOrder' => is_int($v['sortOrder'] ?? null) ? $v['sortOrder'] : (int) ($old['sortOrder'] ?? 0),
        'createdAt' => $old['createdAt'] ?? gmdate('c'),
        'updatedAt' => gmdate('c'),
    ];
}

function find_index(array $list, string $id): ?int {
    foreach ($list as $i => $item) if (($item['id'] ?? null) === $id) return $i;
    return null;
}

/** Paper trail of an entry (t80u): '' none, 'ok' captured and scanned, 'need-scan', 'took-pic' (photo, not scanned yet). */
const DOC_STATES = ['', 'ok', 'need-scan', 'took-pic'];
function clean_doc_state($v): string {
    if ($v === null) $v = '';
    if (!is_string($v) || !in_array($v, DOC_STATES, true)) fail('Unknown document state.');
    return $v;
}
const DEPENDENCY_STATES = ['', 'communicate-to', 'communicate-from', 'uncertain', 'pending', 'blocked'];
function clean_dependency($v): string {
    if ($v === null) $v = '';
    if (!is_string($v)) fail('Unknown date status.');
    if (!in_array($v, DEPENDENCY_STATES, true)) fail('Unknown date status.');
    return $v;
}
const SPAN_MARKS = ['end', 'start', '25', '33', '50', '66', '75'];
function clean_span_marks($v): array {
    if (!is_array($v)) fail('Timeline dates must be a list.');
    $out = [];
    foreach ($v as $id) {
        if (!is_string($id) || !in_array($id, SPAN_MARKS, true)) fail('Unknown timeline date.');
        if (!in_array($id, $out, true)) $out[] = $id;
    }
    return array_values(array_filter(SPAN_MARKS, function ($id) use ($out) { return in_array($id, $out, true); }));
}

/** Spawned timeline reminders: as many as you want, including several at the same point, each with an optional note. */
function clean_spawns($v): array {
    if (!is_array($v)) fail('Timeline reminders must be a list.');
    if (count($v) > 40) fail('An entry can have at most 40 timeline reminders.');
    $out = [];
    $seen = [];
    foreach ($v as $item) {
        if (!is_array($item)) fail('Each timeline reminder needs a date.');
        $id = valid_id($item['id'] ?? null);
        if (isset($seen[$id])) fail('Timeline reminder ids must be unique.');
        $seen[$id] = true;
        $point = $item['point'] ?? '';
        if (!is_string($point) || !in_array($point, SPAN_MARKS, true)) fail('Unknown timeline date.');
        $note = $item['note'] ?? '';
        if (!is_string($note)) fail('A timeline reminder note must be text.');
        $note = trim((string) preg_replace('/[\x00-\x1F\x7F]+/', ' ', $note));
        if (mb_strlen($note) > 200) fail('A timeline reminder note must be at most 200 characters.');
        $out[] = ['id' => $id, 'point' => $point, 'note' => $note];
    }
    return $out;
}

/** Problem / Resolved on an entry: a resolved date, notes, http(s) links, and files. Empty means no resolution stored. */
function clean_resolution($v, array $doc): ?array {
    if ($v === null || $v === '') return null;
    if (!is_array($v)) fail('A resolution must be a record.');
    $resolvedOn = valid_date_or_empty($v['resolvedOn'] ?? '', 'Resolved date');
    $note = array_key_exists('note', $v) ? plain_field($v, 'note', 4000, false, 'Resolution notes') : '';
    if (array_key_exists('urls', $v) && !is_array($v['urls'])) fail('Resolution links must be a list.');
    $raw = is_array($v['urls'] ?? null) ? $v['urls'] : [];
    if (count($raw) > 20) fail('A resolution can have at most 20 links.');
    $urls = [];
    foreach ($raw as $u) {
        if (!is_string($u)) fail('A resolution link must be text.');
        $u = trim($u);
        if ($u === '') continue;
        if (!preg_match('#\Ahttps?://\S{1,480}\z#i', $u)) fail('A resolution link must be an http or https URL.');
        if (!in_array($u, $urls, true)) $urls[] = $u;
    }
    $attachments = clean_attachments($v['attachments'] ?? [], $doc);
    if ($resolvedOn === '' && $note === '' && !$urls && !$attachments) return null;
    return ['resolvedOn' => $resolvedOn, 'note' => $note, 'urls' => $urls, 'attachments' => $attachments];
}

function clean_entry(array $v, ?array $old, array $doc): array {
    $conditionId = valid_id($v['conditionId'] ?? null);
    $typeId = valid_id($v['typeId'] ?? null);
    if (find_index($doc['conditions'], $conditionId) === null) fail('Choose an existing condition.');
    $typeIndex = find_index($doc['types'], $typeId);
    if ($typeIndex === null) fail('Choose an existing entry type.');
    $type = $doc['types'][$typeIndex];
    $kinds = [];
    foreach (array_merge($type['fields'], $type['retiredFields']) as $f) $kinds[$f['id']] = $f;
    // Start from the old values so values of retired or unknown fields are never dropped.
    $values = is_array($old['values'] ?? null) ? $old['values'] : [];
    foreach (is_array($v['values'] ?? null) ? $v['values'] : [] as $key => $value) {
        if (!is_string($key) || !preg_match(ID_PATTERN, $key)) continue;
        $kind = $kinds[$key]['kind'] ?? 'text';
        $label = $kinds[$key]['label'] ?? $key;
        if ($value === null || $value === '') { $values[$key] = ''; continue; }
        switch ($kind) {
            case 'checkbox': $values[$key] = (bool) $value; break;
            case 'number':
                if (!is_numeric($value)) fail("$label must be a number.");
                $values[$key] = $value + 0; break;
            case 'date': $values[$key] = valid_date_or_empty($value, $label); break;
            case 'link': $values[$key] = valid_id($value); break;
            case 'longtext':
                if (!is_string($value) || mb_strlen($value) > 20000) fail("$label is too long.");
                $values[$key] = $value; break;
            default:
                if (!is_string($value) || mb_strlen($value) > 500) fail("$label must be text under 500 characters.");
                $values[$key] = trim($value);
        }
    }
    foreach ($type['fields'] as $f) {
        if ($f['required'] && ($values[$f['id']] ?? '') === '') fail($f['label'] . ' is required.');
    }
    $tagIds = [];
    foreach (is_array($v['tagIds'] ?? null) ? $v['tagIds'] : [] as $id) {
        if (is_string($id) && find_index($doc['tags'], $id) !== null && !in_array($id, $tagIds, true)) $tagIds[] = $id;
    }
    $entry = [
        'id' => valid_id($v['id'] ?? null),
        'conditionId' => $conditionId,
        'typeId' => $typeId,
        'title' => str_field($v, 'title', 200, true, $type['titleLabel'] ?? 'Title'),
        'values' => $values,
        'tagIds' => $tagIds,
        'notes' => clean_notes($v['notes'] ?? null),
        // Key highlight: one plain-text line that stands out in every list (hover/focus the ★ icon).
        // An edit that does not send it keeps the old one, so older clients never erase it.
        'highlight' => array_key_exists('highlight', $v) ? plain_field($v, 'highlight', 2000, false, 'Key highlight') : (string) ($old['highlight'] ?? ''),
        // Date status (t76u): is this date firm, or waiting on something (e.g. a PET scan)? An edit that
        // does not send it keeps the old one.
        'dependency' => array_key_exists('dependency', $v) ? clean_dependency($v['dependency']) : (string) ($old['dependency'] ?? ''),
        'docState' => array_key_exists('docState', $v) ? clean_doc_state($v['docState']) : (string) ($old['docState'] ?? ''),
        'attachments' => clean_attachments($v['attachments'] ?? [], $doc),
        'createdAt' => $old['createdAt'] ?? gmdate('c'),
        'updatedAt' => gmdate('c'),
    ];
    // Timeline points for a period. Absent means "the start date". An empty list means none.
    if (array_key_exists('spanMarks', $v)) $entry['spanMarks'] = clean_span_marks($v['spanMarks']);
    elseif (is_array($old) && is_array($old['spanMarks'] ?? null)) $entry['spanMarks'] = clean_span_marks($old['spanMarks']);
    // Spawned reminders. Absent until the first save that sends them; an edit that omits them keeps them.
    if (array_key_exists('spawns', $v)) $entry['spawns'] = clean_spawns($v['spawns']);
    elseif (is_array($old) && is_array($old['spawns'] ?? null)) $entry['spawns'] = clean_spawns($old['spawns']);
    // Resolution. Null clears it. An edit that omits it keeps the stored one.
    if (array_key_exists('resolution', $v)) {
        $res = clean_resolution($v['resolution'], $doc);
        if ($res) $entry['resolution'] = $res;
    } elseif (is_array($old) && is_array($old['resolution'] ?? null)) {
        $res = clean_resolution($old['resolution'], $doc);
        if ($res) $entry['resolution'] = $res;
    }
    return $entry;
}

/** Apply a batch of operations. Order matters: tags and types before the entries that use them. */
function apply_ops(array $doc, $ops): array {
    if (!is_array($ops) || !$ops || count($ops) > 200) fail('Send between 1 and 200 changes.');
    $doc = normalize_doc($doc);
    $collections = ['condition' => 'conditions', 'type' => 'types', 'entry' => 'entries', 'tag' => 'tags', 'docLabel' => 'docLabels', 'filter' => 'filters', 'highlight' => 'highlights', 'queued' => 'queued', 'queueSection' => 'queueSections', 'sop' => 'sops'];
    foreach ($ops as $op) {
        if (!is_array($op)) fail('Invalid change.');
        $kind = $op['kind'] ?? '';
        if (!isset($collections[$kind])) fail('Unknown record kind.');
        $col = $collections[$kind];
        if (($op['op'] ?? '') === 'put') {
            $value = $op['value'] ?? null;
            if (!is_array($value)) fail('Invalid record.');
            $index = find_index($doc[$col], valid_id($value['id'] ?? null));
            $old = $index === null ? null : $doc[$col][$index];
            switch ($kind) {
                case 'condition': $clean = clean_condition($value, $old, $doc); break;
                case 'docLabel': $clean = clean_doc_label($value, $old); break;
                case 'type': $clean = clean_type($value, $old); break;
                case 'tag': $clean = clean_tag($value); break;
                case 'filter': $clean = clean_filter($value); break;
                case 'highlight': $clean = clean_highlight($value, $old, $doc); break;
                case 'queued': $clean = clean_queued($value, $old, $doc); break;
                case 'queueSection': $clean = clean_queue_section($value, $old); break;
                case 'sop': $clean = clean_sop($value, $old); break;
                default: $clean = clean_entry($value, $old, $doc);
            }
            if ($index === null) $doc[$col][] = $clean; else $doc[$col][$index] = $clean;
        } elseif (($op['op'] ?? '') === 'delete') {
            $id = valid_id($op['id'] ?? null);
            $index = find_index($doc[$col], $id);
            if ($index === null) fail('That record no longer exists.');
            if ($kind === 'type') fail('Entry types cannot be deleted. Archive the type instead; its entries stay.');
            if ($kind === 'docLabel') fail('Document labels stay so older uploads keep their label. Rename it instead.');
            if ($kind === 'filter' && !is_view_id($id)) fail('The built-in Disruptions filter cannot be deleted.');
            if ($kind === 'condition') {
                foreach ($doc['entries'] as $e) if ($e['conditionId'] === $id) fail('Move or delete this condition’s entries first, or archive the condition.');
                // Its Clinical Significance highlights go with it.
                $doc['highlights'] = array_values(array_filter($doc['highlights'], function ($h) use ($id) { return ($h['conditionId'] ?? '') !== $id; }));
            }
            if ($kind === 'queueSection') {
                // Its tasks move to Default (never deleted).
                foreach ($doc['queued'] as &$q) if (($q['sectionId'] ?? '') === $id) $q['sectionId'] = '';
                unset($q);
            }
            if ($kind === 'condition') foreach ($doc['queued'] as &$q) { if (($q['conditionId'] ?? '') === $id) $q['conditionId'] = ''; }
            unset($q);
            if ($kind === 'tag') {
                foreach ($doc['entries'] as &$e) $e['tagIds'] = array_values(array_filter($e['tagIds'] ?? [], fn($t) => $t !== $id));
                unset($e);
                foreach ($doc['filters'] as &$f) if (isset($f['tagIds'])) $f['tagIds'] = array_values(array_filter($f['tagIds'], fn($t) => $t !== $id));
                unset($f);
            }
            array_splice($doc[$col], $index, 1);
        } else fail('Unknown change.');
    }
    $doc['revision'] = (int) ($doc['revision'] ?? 0) + 1;
    $doc['updatedAt'] = gmdate('c');
    return $doc;
}
