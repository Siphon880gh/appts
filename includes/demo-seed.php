<?php
declare(strict_types=1);
require_once __DIR__ . '/domain.php';
require_once __DIR__ . '/uploads.php';

/**
 * Clearly synthetic records for the public demo account. Every person and condition is
 * labelled "(sample)" or uses an obviously fictional name. Dates are relative to $today
 * so the demo always has history and upcoming items. Never used for the wf account.
 */
function demo_doc(?string $today = null): array {
    $base = new DateTimeImmutable($today ?? date('Y-m-d'));
    $d = fn(int $days) => $base->modify(($days >= 0 ? '+' : '') . $days . ' days')->format('Y-m-d');
    $doc = new_doc();
    $doc['demoSeed'] = true;
    $notes = fn(string $html) => clean_notes(['html' => $html]);
    $doc['tags'] = [
        ['id' => 'tag-follow-up', 'label' => 'Follow-up needed', 'color' => '#a4541c'],
        ['id' => 'tag-paperwork', 'label' => 'Paperwork', 'color' => '#5b4a99'],
        ['id' => 'tag-billing', 'label' => 'Billing', 'color' => '#8f2f45'],
        ['id' => 'tag-ask', 'label' => 'Ask the doctor', 'color' => '#2f5d8a'],
        ['id' => 'tag-urgent', 'label' => 'Urgent', 'color' => '#b42318'],
    ];
    $doc['conditions'] = [
        ['id' => 'cond-knee', 'name' => 'Left knee osteoarthritis (sample)', 'status' => 'active', 'diagnosedOn' => $d(-210), 'color' => '#a4541c', 'summary' => 'Synthetic demo condition: ortho follow-ups, physical therapy, and an MRI appeal.', 'notes' => $notes('<p>Demo data only. Not a real patient.</p>'), 'sortOrder' => 0],
        ['id' => 'cond-skin', 'name' => 'Basal cell carcinoma, scalp (sample)', 'status' => 'active', 'diagnosedOn' => $d(-75), 'color' => '#245e6b', 'summary' => 'Synthetic demo condition: biopsy, radiation course, and daily wound care.', 'notes' => $notes('<p>Demo data only. Every name here is fictional.</p>'), 'sortOrder' => 1],
        ['id' => 'cond-diabetes', 'name' => 'Type 2 diabetes (sample)', 'status' => 'active', 'diagnosedOn' => $d(-900), 'color' => '#3f6b3a', 'summary' => 'Synthetic demo condition: quarterly labs and CGM supplies.', 'notes' => $notes(''), 'sortOrder' => 2],
    ];
    foreach ($doc['conditions'] as &$c) { $c['createdAt'] = gmdate('c'); $c['updatedAt'] = gmdate('c'); }
    unset($c);
    $e = function (string $id, string $cond, string $type, string $title, array $values, array $tags = [], string $html = '') use ($notes) {
        return ['id' => $id, 'conditionId' => $cond, 'typeId' => $type, 'title' => $title, 'values' => $values, 'tagIds' => $tags, 'notes' => $notes($html), 'attachments' => [], 'createdAt' => gmdate('c'), 'updatedAt' => gmdate('c')];
    };
    $doc['entries'] = [
        // Knee
        $e('doc-ortho', 'cond-knee', 'doctor', 'Dr. Avery Example (sample)', ['specialty' => 'Orthopedic surgery', 'role' => 'Surgeon', 'practice' => 'Example Bone & Joint Clinic', 'phone' => '555-0100', 'fax' => '555-0101', 'address' => "100 Sample Way, Suite 2\nDemo City, CA 90000", 'portal' => 'https://example.org/portal', 'in_network' => true]),
        $e('doc-pt', 'cond-knee', 'doctor', 'Morgan Placeholder, DPT (sample)', ['specialty' => 'Physical therapy', 'role' => 'Therapist', 'practice' => 'Demo Motion PT', 'phone' => '555-0110', 'in_network' => true]),
        $e('visit-knee-consult', 'cond-knee', 'visit', 'Ortho consult', ['date' => $d(-48), 'time' => '9:30 AM', 'doctor' => 'doc-ortho', 'visit_kind' => 'In person', 'location' => 'Example Bone & Joint Clinic', 'status' => 'Completed', 'outcome' => 'X-ray shows moderate narrowing. Start PT; MRI requested.', 'follow_up' => $d(6)], [], '<p>Bring the PT progress sheet next time.</p>'),
        $e('visit-knee-follow', 'cond-knee', 'visit', 'Ortho follow-up', ['date' => $d(6), 'time' => '10:15 AM', 'doctor' => 'doc-ortho', 'visit_kind' => 'In person', 'location' => 'Example Bone & Joint Clinic', 'status' => 'Scheduled', 'questions' => "Is an injection an option?\nCan I keep running short distances?"], ['tag-ask', 'tag-follow-up']),
        $e('letter-pt-ref', 'cond-knee', 'letter', 'Referral to physical therapy', ['letter_kind' => 'Referral', 'status' => 'Approved', 'issued' => $d(-46), 'valid_until' => $d(44), 'reference' => 'REF-DEMO-0042', 'visits_approved' => 12, 'doctor' => 'doc-ortho', 'visit' => 'visit-knee-consult'], ['tag-paperwork']),
        $e('appeal-mri', 'cond-knee', 'appeal', 'MRI denial — first-level appeal', ['insurer' => 'Sample Health Plan', 'case_number' => 'APL-DEMO-7781', 'status' => 'Submitted', 'opened' => $d(-20), 'deadline' => $d(12), 'amount' => 1850, 'contact' => 'Rep “Taylor” (demo), ext. 204', 'visit' => 'visit-knee-consult', 'call_log' => "Day 1: called, denial reason = conservative care first.\nDay 3: sent PT notes + letter of medical necessity."], ['tag-billing', 'tag-follow-up']),
        $e('supply-brace', 'cond-knee', 'supply', 'Hinged knee brace', ['supplier' => 'Demo DME Supply', 'quantity' => 1, 'status' => 'Delivered', 'ordered' => $d(-40), 'doctor' => 'doc-ortho', 'covered' => true]),
        $e('care-pt-home', 'cond-knee', 'care', 'Home PT exercise set', ['care_kind' => 'PT / OT exercises', 'date' => $d(-1), 'next_due' => $d(1), 'performed_by' => 'Self', 'doctor' => 'doc-pt', 'instructions' => "Quad sets 3×10\nStraight-leg raise 3×10\nHeel slides 2×15", 'done' => true]),
        $e('treat-pt', 'cond-knee', 'treatment', 'Physical therapy course', ['modality' => 'Physical therapy', 'status' => 'Active', 'start' => $d(-42), 'end' => $d(30), 'sessions_planned' => 12, 'sessions_done' => 7, 'doctor' => 'doc-pt', 'facility' => 'Demo Motion PT']),
        // Skin
        $e('doc-derm', 'cond-skin', 'doctor', 'Dr. Jordan Placeholder (sample)', ['specialty' => 'Dermatology', 'role' => 'Specialist', 'practice' => 'Sample Skin Center', 'phone' => '555-0120', 'in_network' => true]),
        $e('doc-radonc', 'cond-skin', 'doctor', 'Dr. Casey Sample (sample)', ['specialty' => 'Radiation oncology', 'role' => 'Specialist', 'practice' => 'Demo Cancer Institute', 'phone' => '555-0130', 'fax' => '555-0131', 'in_network' => true]),
        $e('visit-biopsy', 'cond-skin', 'visit', 'Shave biopsy', ['date' => $d(-75), 'doctor' => 'doc-derm', 'visit_kind' => 'Procedure', 'location' => 'Sample Skin Center', 'status' => 'Completed', 'outcome' => 'Pathology: nodular basal cell carcinoma (synthetic).']),
        $e('visit-rad-consult', 'cond-skin', 'visit', 'Radiation planning check', ['date' => $d(3), 'time' => '2:00 PM', 'doctor' => 'doc-radonc', 'visit_kind' => 'In person', 'location' => 'Demo Cancer Institute, Level B', 'status' => 'Scheduled', 'questions' => 'How long until the skin settles after the last session?'], ['tag-ask']),
        $e('letter-rad-auth', 'cond-skin', 'letter', 'Prior authorization — radiation', ['letter_kind' => 'Prior authorization', 'status' => 'Approved', 'issued' => $d(-30), 'valid_until' => $d(9), 'reference' => 'PA-DEMO-5512', 'visits_approved' => 20, 'doctor' => 'doc-radonc', 'visit' => 'visit-rad-consult'], ['tag-paperwork', 'tag-urgent'], '<p>Expires before the course ends — ask the office to extend.</p>'),
        $e('treat-rad', 'cond-skin', 'treatment', 'Superficial radiation therapy', ['modality' => 'Radiation', 'status' => 'Active', 'start' => $d(-16), 'end' => $d(14), 'sessions_planned' => 20, 'sessions_done' => 11, 'doctor' => 'doc-radonc', 'facility' => 'Demo Cancer Institute']),
        $e('care-wound', 'cond-skin', 'care', 'Scalp wound care', ['care_kind' => 'Wound care', 'date' => $d(0), 'next_due' => $d(1), 'performed_by' => 'Self', 'doctor' => 'doc-radonc', 'instructions' => "Rinse with saline, pat dry.\nThin layer of ointment, non-stick pad.", 'done' => false], ['tag-follow-up']),
        $e('supply-dressings', 'cond-skin', 'supply', 'Non-stick dressing pads (box of 50)', ['supplier' => 'Demo Pharmacy', 'quantity' => 2, 'status' => 'Backordered at pharmacy', 'ordered' => $d(-5), 'reorder' => $d(9), 'doctor' => 'doc-radonc', 'covered' => false]),
        // Diabetes
        $e('doc-endo', 'cond-diabetes', 'doctor', 'Dr. Riley Testcase (sample)', ['specialty' => 'Endocrinology', 'role' => 'Specialist', 'practice' => 'Example Metabolic Clinic', 'phone' => '555-0140', 'in_network' => true]),
        $e('visit-a1c', 'cond-diabetes', 'visit', 'Quarterly A1C review', ['date' => $d(21), 'time' => '8:00 AM', 'doctor' => 'doc-endo', 'visit_kind' => 'Telehealth', 'status' => 'Scheduled'], []),
        $e('visit-a1c-prev', 'cond-diabetes', 'visit', 'Quarterly A1C review', ['date' => $d(-70), 'doctor' => 'doc-endo', 'visit_kind' => 'Telehealth', 'status' => 'Completed', 'outcome' => 'A1C 6.9 (synthetic). Continue current plan.']),
        $e('supply-cgm', 'cond-diabetes', 'supply', 'CGM sensors (3-pack)', ['supplier' => 'Sample Diabetes Direct', 'quantity' => 1, 'status' => 'Delivered', 'ordered' => $d(-12), 'reorder' => $d(16), 'doctor' => 'doc-endo', 'covered' => true]),
        $e('appeal-cgm', 'cond-diabetes', 'appeal', 'CGM coverage', ['insurer' => 'Sample Health Plan', 'case_number' => 'APL-DEMO-3301', 'status' => 'Won', 'opened' => $d(-120), 'amount' => 960, 'call_log' => 'Approved after endocrinology letter.'], ['tag-billing']),
        // New event types (t5u-appts)
        $e('event-wound-worse', 'cond-skin', 'clinical_event', 'Wound edge redder and weeping', ['date' => $d(-2), 'what_changed' => 'More redness around the treated area and clear drainage overnight (synthetic).', 'severity' => 'Moderate', 'visit' => 'visit-rad-consult', 'doctor' => 'doc-radonc', 'resolved' => false], ['tag-ask', 'tag-follow-up']),
        $e('event-knee-swelling', 'cond-knee', 'clinical_event', 'Knee swelling after stairs', ['date' => $d(-9), 'what_changed' => 'Swelling after a long stair day; settled with ice in 24 h.', 'severity' => 'Mild', 'doctor' => 'doc-pt', 'resolved' => true]),
        $e('ins-mri-denied', 'cond-knee', 'insurance_event', 'MRI prior authorization denied', ['date' => $d(-22), 'event_kind' => 'Denied', 'reference' => 'DEN-DEMO-1203', 'amount' => 1850, 'appeal' => 'appeal-mri', 'respond_by' => $d(12)], ['tag-billing']),
        $e('ins-rad-approved', 'cond-skin', 'insurance_event', 'Radiation authorization approved', ['date' => $d(-29), 'event_kind' => 'Approved', 'reference' => 'PA-DEMO-5512', 'letter' => 'letter-rad-auth'], ['tag-paperwork']),
        $e('disrupt-machine', 'cond-skin', 'disruption', 'Radiation machine down for repair', ['date' => $d(-6), 'what_happened' => 'Clinic called: treatment unit offline for maintenance (synthetic).', 'impact' => 'Equipment down', 'rescheduled_to' => $d(2), 'treatment' => 'treat-rad', 'resolved' => false], ['tag-follow-up']),
        $e('disrupt-cancel', 'cond-diabetes', 'disruption', 'Telehealth visit cancelled by clinic', ['date' => $d(-14), 'what_happened' => 'Provider out sick; visit moved.', 'impact' => 'Rescheduled', 'rescheduled_to' => $d(21), 'visit' => 'visit-a1c', 'resolved' => true]),
        // Home health (t14u-appts): the first authorization ran out, a visit was missed while insurance
        // reviewed more visits, the case manager was called, and the new authorization is running low.
        $e('hh-auth-1', 'cond-skin', 'hh_auth', 'Wound care nursing: first 6 visits', ['agency' => 'Sample Home Health Agency', 'discipline' => 'Wound care nurse', 'visits_authorized' => 6, 'start' => $d(-40), 'end' => $d(-10), 'reference' => 'HH-DEMO-1101', 'status' => 'Used up', 'insurance_event' => 'ins-hh-approved'], ['tag-paperwork']),
        $e('ins-hh-approved', 'cond-skin', 'insurance_event', 'Home health nursing approved (6 visits)', ['date' => $d(-41), 'event_kind' => 'Approved', 'reference' => 'HH-DEMO-1101'], ['tag-paperwork']),
        $e('hh-v1', 'cond-skin', 'hh_visit', 'Wound check and dressing change', ['date' => $d(-39), 'time' => '10:00 AM', 'nurse' => 'Nurse Pat Sample, RN', 'authorization' => 'hh-auth-1', 'outcome' => 'Completed']),
        $e('hh-v2', 'cond-skin', 'hh_visit', 'Wound check and dressing change', ['date' => $d(-36), 'nurse' => 'Nurse Pat Sample, RN', 'authorization' => 'hh-auth-1', 'outcome' => 'Completed']),
        $e('hh-v3', 'cond-skin', 'hh_visit', 'Wound check and dressing change', ['date' => $d(-33), 'nurse' => 'Nurse Pat Sample, RN', 'authorization' => 'hh-auth-1', 'outcome' => 'Completed']),
        $e('hh-v4', 'cond-skin', 'hh_visit', 'Dressing change', ['date' => $d(-31), 'authorization' => 'hh-auth-1', 'outcome' => 'Missed: nurse unavailable'], [], '<p>Agency had no nurse free that day; they did not send a fill-in.</p>'),
        $e('hh-v5', 'cond-skin', 'hh_visit', 'Wound check and dressing change', ['date' => $d(-29), 'nurse' => 'Nurse Pat Sample, RN', 'authorization' => 'hh-auth-1', 'outcome' => 'Completed']),
        $e('hh-v6', 'cond-skin', 'hh_visit', 'Dressing change', ['date' => $d(-26), 'nurse' => 'Nurse Pat Sample, RN', 'authorization' => 'hh-auth-1', 'outcome' => 'Missed: patient at clinic'], [], '<p>Overlapped with a radiation session.</p>'),
        $e('hh-v7', 'cond-skin', 'hh_visit', 'Wound check and dressing change', ['date' => $d(-22), 'nurse' => 'Nurse Lee Example, RN', 'authorization' => 'hh-auth-1', 'outcome' => 'Completed']),
        $e('hh-v8', 'cond-skin', 'hh_visit', 'Wound check and dressing change', ['date' => $d(-19), 'nurse' => 'Nurse Pat Sample, RN', 'authorization' => 'hh-auth-1', 'outcome' => 'Completed']),
        $e('hh-ev-waiting', 'cond-skin', 'hh_event', 'Visits paused until insurance approves more', ['date' => $d(-18), 'event_kind' => 'Waiting for further approval', 'contact' => 'Agency scheduler (demo)', 'authorization' => 'hh-auth-1', 'follow_up' => $d(-15)], ['tag-follow-up']),
        $e('hh-v9', 'cond-skin', 'hh_visit', 'Dressing change', ['date' => $d(-16), 'authorization' => 'hh-auth-1', 'outcome' => 'Missed: waiting for insurance approval']),
        $e('hh-ev-case-mgr', 'cond-skin', 'hh_event', 'Called the home health case manager', ['date' => $d(-14), 'event_kind' => 'Spoke to home health case manager', 'contact' => 'Case manager Sam Demo', 'authorization' => 'hh-auth-1'], [], '<p>Re-authorization went to the plan on Monday; expect an answer in 2 to 3 business days.</p>'),
        $e('hh-auth-2', 'cond-skin', 'hh_auth', 'Wound care nursing: 5 more visits', ['agency' => 'Sample Home Health Agency', 'discipline' => 'Wound care nurse', 'visits_authorized' => 5, 'start' => $d(-12), 'end' => $d(18), 'reference' => 'HH-DEMO-1188', 'status' => 'Approved', 'letter' => 'letter-hh-auth-2', 'previous' => 'hh-auth-1'], ['tag-paperwork']),
        $e('letter-hh-auth-2', 'cond-skin', 'letter', 'Home health re-authorization notice', ['letter_kind' => 'Prior authorization', 'status' => 'Approved', 'issued' => $d(-13), 'valid_until' => $d(18), 'reference' => 'HH-DEMO-1188', 'visits_approved' => 5], ['tag-paperwork']),
        $e('hh-v10', 'cond-skin', 'hh_visit', 'Wound check and dressing change', ['date' => $d(-11), 'nurse' => 'Nurse Pat Sample, RN', 'authorization' => 'hh-auth-2', 'outcome' => 'Completed']),
        $e('hh-v11', 'cond-skin', 'hh_visit', 'Wound check and dressing change', ['date' => $d(-8), 'nurse' => 'Nurse Pat Sample, RN', 'authorization' => 'hh-auth-2', 'outcome' => 'Completed']),
        $e('hh-v12', 'cond-skin', 'hh_visit', 'Wound check and dressing change', ['date' => $d(-4), 'nurse' => 'Nurse Lee Example, RN', 'authorization' => 'hh-auth-2', 'outcome' => 'Completed']),
        $e('hh-v13', 'cond-skin', 'hh_visit', 'Wound check and dressing change', ['date' => $d(2), 'time' => '11:00 AM', 'nurse' => 'Nurse Pat Sample, RN', 'authorization' => 'hh-auth-2', 'outcome' => 'Scheduled'], ['tag-follow-up']),
        // Lab work is a visit kind too (t9u-appts): no doctor needed.
        $e('visit-lab', 'cond-diabetes', 'visit', 'Fasting lab draw', ['date' => $d(-72), 'time' => '7:30 AM', 'visit_kind' => 'Lab work', 'location' => 'Sample Lab Services', 'status' => 'Completed', 'outcome' => 'A1C and lipid panel drawn (synthetic).'], ['tag-paperwork']),
    ];
    // Synthetic documents (PDF + images) attached to entries and a condition.
    foreach (demo_files() as $file) {
        $info = inspect_file_bytes($file['bytes']);
        $attachment = ['id' => $info['id'], 'name' => $file['name'], 'mime' => $info['mime'], 'kind' => $info['kind'], 'bytes' => $info['bytes'], 'label' => $file['label'], 'addedAt' => $d($file['daysAgo']) . 'T17:00:00+00:00'];
        [$kind, $id] = $file['owner'];
        $list = $kind === 'condition' ? 'conditions' : 'entries';
        foreach ($doc[$list] as &$record) if ($record['id'] === $id) $record['attachments'][] = $attachment;
        unset($record);
    }
    foreach ($doc['conditions'] as &$c) $c += ['attachments' => []];
    unset($c);
    // Key highlights on two events (shown with the ★ icon in every list).
    foreach ($doc['entries'] as &$en) {
        $en += ['highlight' => ''];
        if ($en['id'] === 'letter-rad-auth') $en['highlight'] = 'Authorization ends before the radiation course does; the office must request an extension.';
        if ($en['id'] === 'event-wound-worse') $en['highlight'] = 'Redness and clear drainage increased overnight; ask at the planning check whether this needs a culture.';
    }
    unset($en);
    // Clinical Significance highlights (synthetic), as an AI would draft them from the reports.
    $rad = null; foreach ($doc['entries'] as $en) if ($en['id'] === 'letter-rad-auth') $rad = $en['attachments'][0]['id'] ?? '';
    $wound = null; foreach ($doc['entries'] as $en) if ($en['id'] === 'event-wound-worse') $wound = $en['attachments'][0]['id'] ?? '';
    $doc['highlights'] = [
        ['id' => 'hl-demo-biopsy', 'conditionId' => 'cond-skin', 'title' => 'Shave biopsy (sample)', 'summary' => 'Pathology: nodular basal cell carcinoma (synthetic).', 'detail' => "The shave biopsy result recorded on the visit reads \"nodular basal cell carcinoma\" (synthetic demo data).", 'quote' => 'Pathology: nodular basal cell carcinoma (synthetic).', 'date' => $d(-75), 'sourceEntryId' => 'visit-biopsy', 'links' => [['text' => 'nodular basal cell carcinoma', 'entryId' => 'visit-biopsy']], 'sourceFileId' => '', 'certainty' => 'documented', 'caveat' => '', 'origin' => 'ai', 'sortOrder' => 0, 'createdAt' => $d(-1) . 'T17:00:00+00:00', 'updatedAt' => $d(-1) . 'T17:00:00+00:00'],
        ['id' => 'hl-demo-auth', 'conditionId' => 'cond-skin', 'title' => 'Radiation authorization (sample)', 'summary' => 'PA-DEMO-5512 covers 20 sessions but ends before the course does.', 'detail' => "The authorization is valid until " . $d(9) . "; the treatment course is planned to end " . $d(14) . ".", 'quote' => 'Service: superficial radiation therapy, 20 sessions', 'date' => $d(-30), 'sourceEntryId' => 'letter-rad-auth', 'links' => [['text' => 'PA-DEMO-5512', 'entryId' => 'letter-rad-auth']], 'sourceFileId' => (string) $rad, 'certainty' => 'documented', 'caveat' => '', 'origin' => 'ai', 'sortOrder' => 1, 'createdAt' => $d(-1) . 'T17:00:00+00:00', 'updatedAt' => $d(-1) . 'T17:00:00+00:00'],
        ['id' => 'hl-demo-wound', 'conditionId' => 'cond-skin', 'title' => 'Wound change (sample)', 'summary' => 'Redder wound edge with clear drainage overnight.', 'detail' => '', 'quote' => '', 'date' => $d(-2), 'sourceEntryId' => 'event-wound-worse', 'links' => [['text' => 'clear drainage', 'entryId' => 'event-wound-worse']], 'sourceFileId' => (string) $wound, 'certainty' => 'uncertain', 'caveat' => 'Reported at home; not yet examined by the clinic.', 'origin' => 'ai', 'sortOrder' => 2, 'createdAt' => $d(-1) . 'T17:00:00+00:00', 'updatedAt' => $d(-1) . 'T17:00:00+00:00'],
    ];
    // Queued tasks (synthetic): one late, one due today, one soon, a one-time task, and one with no cycle.
    $at = fn(int $days) => $base->modify(($days >= 0 ? '+' : '') . $days . ' days')->setTime(10, 0)->format('Y-m-d\TH:i:s') . 'Z';
    $doc['queueSections'] = [
        ['id' => 'qs-demo-insurance', 'name' => 'Insurance calls', 'sortOrder' => 0, 'createdAt' => gmdate('c'), 'updatedAt' => gmdate('c')],
        ['id' => 'qs-demo-supplies', 'name' => 'Supplies & refills', 'sortOrder' => 1, 'createdAt' => gmdate('c'), 'updatedAt' => gmdate('c')],
    ];
    $q = function (string $id, string $title, string $section, string $cond, string $cycle, int $days, string $from, array $done, string $note = '') {
        return ['id' => $id, 'title' => $title, 'note' => $note, 'sectionId' => $section, 'conditionId' => $cond, 'cycle' => $cycle, 'days' => $days, 'countFrom' => $from, 'done' => $done, 'archived' => false, 'sortOrder' => 0, 'createdAt' => gmdate('c'), 'updatedAt' => gmdate('c')];
    };
    $doc['queued'] = [
        $q('q-demo-pa-status', 'Check the radiation authorization extension (sample)', 'qs-demo-insurance', 'cond-skin', 'repeat', 7, $d(-30), [$at(-24), $at(-11)], 'Ask for the reference number of the extension request.'),
        $q('q-demo-eob', 'Review new explanation of benefits (sample)', 'qs-demo-insurance', '', 'repeat', 30, $d(-60), [$at(-30)]),
        $q('q-demo-appeal-form', 'Mail the MRI appeal form (sample)', 'qs-demo-insurance', 'cond-knee', 'once', 10, $d(-4), []),
        $q('q-demo-strips', 'Reorder CGM sensors (sample)', 'qs-demo-supplies', 'cond-diabetes', 'repeat', 14, $d(-40), [$at(-26), $at(-12)]),
        $q('q-demo-gauze', 'Restock wound dressings (sample)', 'qs-demo-supplies', 'cond-skin', 'repeat', 10, $d(-20), [$at(-9)]),
        $q('q-demo-portal', 'Read new portal messages (sample)', '', '', 'none', 0, '', [$at(-3)]),
    ];
    // SOPs (synthetic): a new-clinic checklist, a travel buffer, and one sample clinic.
    $sop = function (string $id, string $title, array $sections, int $order) {
        return ['id' => $id, 'title' => $title, 'sections' => $sections, 'sortOrder' => $order, 'createdAt' => gmdate('c'), 'updatedAt' => gmdate('c')];
    };
    $doc['sops'] = [
        $sop('sop-demo-new-clinic', 'New clinic (sample)', [
            ['id' => 'ss-demo-new-clinic', 'title' => '', 'body' => "Save the appointment in Appts, and save the authorization there too.\nBring the authorization letter.\nBring insurance, ID, and medications."],
        ], 0),
        $sop('sop-demo-travel', 'Travel (sample)', [
            ['id' => 'ss-demo-travel', 'title' => '', 'body' => "Figure out driving times.\nLeave 15 minutes extra in case of a car accident on the freeway.\nLeave 15 minutes extra in case you take the wrong freeway or exit."],
        ], 1),
        $sop('sop-demo-clinic', 'Sample dermatology clinic (sample)', [
            ['id' => 'ss-demo-clinic-details', 'title' => 'Details', 'body' => "Sample dermatologist.\n555 010 2200 — line to book any sample location."],
            ['id' => 'ss-demo-clinic-travel', 'title' => 'Travel', 'body' => "For an 11:00 AM appointment, arrive at the pickup address at 9:30–9:45 AM.\nThen set GPS to the clinic."],
        ], 2),
    ];
    return $doc;
}

/** Minimal valid one-page PDF with plain text lines (Helvetica). */
function synthetic_pdf(string $title, array $lines): string {
    $esc = fn(string $t) => str_replace(['\\', '(', ')'], ['\\\\', '\\(', '\\)'], $t);
    $stream = "BT /F1 18 Tf 56 780 Td (" . $esc($title) . ") Tj ET\n";
    $y = 750;
    foreach ($lines as $line) { $stream .= "BT /F1 11 Tf 56 $y Td (" . $esc($line) . ") Tj ET\n"; $y -= 18; }
    $objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
        "<< /Length " . strlen($stream) . " >>\nstream\n" . $stream . "endstream",
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ];
    $pdf = "%PDF-1.4\n";
    $offsets = [];
    foreach ($objects as $i => $body) { $offsets[] = strlen($pdf); $pdf .= ($i + 1) . " 0 obj\n$body\nendobj\n"; }
    $xref = strlen($pdf);
    $pdf .= "xref\n0 " . (count($objects) + 1) . "\n0000000000 65535 f \n";
    foreach ($offsets as $o) $pdf .= sprintf("%010d 00000 n \n", $o);
    return $pdf . "trailer\n<< /Size " . (count($objects) + 1) . " /Root 1 0 R >>\nstartxref\n$xref\n%%EOF\n";
}

/** Synthetic PNG "photo" card drawn with GD (falls back to a 1px PNG without GD). */
function synthetic_png(string $caption, array $rgb): string {
    if (!function_exists('imagecreatetruecolor')) return base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZioAAAAASUVORK5CYII=');
    $im = imagecreatetruecolor(640, 420);
    imagefilledrectangle($im, 0, 0, 640, 420, imagecolorallocate($im, ...$rgb));
    imagefilledellipse($im, 320, 190, 300, 200, imagecolorallocate($im, min(255, $rgb[0] + 40), min(255, $rgb[1] + 30), min(255, $rgb[2] + 30)));
    $ink = imagecolorallocate($im, 255, 255, 255);
    imagestring($im, 5, 24, 360, $caption, $ink);
    imagestring($im, 3, 24, 384, 'SYNTHETIC DEMO IMAGE - NOT A REAL PATIENT', $ink);
    ob_start(); imagepng($im); $png = (string) ob_get_clean();
    imagedestroy($im);
    return $png;
}

function demo_files(): array {
    return [
        ['bytes' => synthetic_pdf('SAMPLE LAB REPORT (synthetic demo)', ['Patient: Demo Patient (not a real person)', 'Hemoglobin A1C: 6.9 %  (sample value)', 'LDL cholesterol: 96 mg/dL  (sample value)', 'Ordered by: Dr. Riley Testcase (sample)', 'This document is generated demo data.']), 'name' => 'Sample lab report.pdf', 'label' => 'lab', 'owner' => ['entry', 'visit-lab'], 'daysAgo' => -71],
        ['bytes' => synthetic_pdf('SAMPLE CONSULTATION NOTE (synthetic demo)', ['Provider: Dr. Avery Example (sample)', 'Assessment: moderate osteoarthritis, left knee (synthetic)', 'Plan: physical therapy x12, MRI if no improvement.', 'This document is generated demo data.']), 'name' => 'Ortho consultation note.pdf', 'label' => 'consultation', 'owner' => ['entry', 'visit-knee-consult'], 'daysAgo' => -47],
        ['bytes' => synthetic_pdf('SAMPLE PRIOR AUTHORIZATION (synthetic demo)', ['Reference: PA-DEMO-5512', 'Service: superficial radiation therapy, 20 sessions', 'Status: approved (synthetic)']), 'name' => 'Radiation prior auth.pdf', 'label' => 'insurance', 'owner' => ['entry', 'letter-rad-auth'], 'daysAgo' => -29],
        ['bytes' => synthetic_png('Wound check - day 14 (sample)', [150, 92, 84]), 'name' => 'Wound check day 14.png', 'label' => 'progress', 'owner' => ['entry', 'event-wound-worse'], 'daysAgo' => -2],
        ['bytes' => synthetic_png('Knee X-ray placeholder (sample)', [52, 64, 82]), 'name' => 'Knee x-ray (sample).png', 'label' => 'imaging', 'owner' => ['condition', 'cond-knee'], 'daysAgo' => -48],
    ];
}

/** Write the demo's synthetic files into the demo account's uploads. */
function write_demo_files(string $account): void {
    foreach (demo_files() as $file) store_bytes($account, $file['bytes']);
}
