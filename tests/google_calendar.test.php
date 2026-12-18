<?php
declare(strict_types=1);
$dir = sys_get_temp_dir() . '/appts-gcal-' . bin2hex(random_bytes(4));
putenv("APPTS_STORAGE_DIR=$dir");
putenv('APPTS_ENV_FILE=' . $dir . '/no.env');
putenv('APP_BASE_URL');
putenv('APP_ENV');
require_once __DIR__ . '/../includes/google_calendar.php';
$checks = 0;
function ok(bool $cond, string $what): void { global $checks; $checks++; if (!$cond) { fwrite(STDERR, "FAIL: $what\n"); exit(1); } }
function throws(callable $fn, string $what): void { try { $fn(); } catch (InvalidArgumentException $e) { ok(true, $what); return; } ok(false, $what); }

$id = '1234567890-abcdefghijklmnopqrstuvwxyz.apps.googleusercontent.com';
$secret = 'GOCSPX-testsecretvalue';

throws(fn() => google_validate_client_id('http://evil.example/x'), 'non-Google client id rejected');
throws(fn() => google_validate_client_secret('short'), 'tiny secret rejected');
ok(google_validate_client_id($id) === $id, 'Google client id accepted');
ok(str_contains(google_mask_client_id($id), '…') && !str_contains(google_mask_client_id($id), 'abcdefghijklmnopqrstuvwxyz'), 'client id is masked');

$pub = google_save_app_config($id, $secret);
ok($pub['configured'] && $pub['hasSecret'] && $pub['clientId'] === $id && !isset($pub['clientSecret']), 'config saved without echoing the secret');
ok(str_starts_with((string) file_get_contents(google_oauth_path()), STORAGE_GUARD), 'oauth file is guarded');
$again = google_save_app_config($id, '');
ok($again['configured'] && google_app_config()['clientSecret'] === $secret, 'blank secret keeps the saved secret');

$allDay = google_event_body(['key' => 'e1:date', 'title' => 'Visit', 'date' => '2026-12-15']);
ok($allDay['start']['date'] === '2026-12-15' && $allDay['end']['date'] === '2026-12-16', 'all-day event ends the next day (Google exclusive end)');
$span = google_event_body(['key' => 'e1:span', 'title' => 'Auth', 'date' => '2026-12-01', 'end' => '2026-12-10']);
ok($span['end']['date'] === '2026-12-11', 'span all-day end is exclusive');
$timed = google_event_body(['key' => 'e1:date', 'title' => 'Visit', 'date' => '2026-12-15', 'time' => '2:00 PM', 'location' => 'Clinic']);
ok($timed['start']['dateTime'] === '2026-12-15T14:00:00' && $timed['end']['dateTime'] === '2026-12-15T15:00:00' && $timed['start']['timeZone'] === GOOGLE_CAL_TZ, 'timed event is one hour in Pacific time');
ok($timed['location'] === 'Clinic' && $timed['extendedProperties']['private']['apptsKey'] === 'e1:date', 'location and appts key stored on the event');
ok(google_parse_time('4:15 pm') === '16:15' && google_parse_time('09:05') === '09:05', 'clock times parse to 24h');

$calls = [];
$GLOBALS['APPTS_GOOGLE_HTTP'] = function ($method, $url, $headers, $body) use (&$calls) {
    $calls[] = [$method, $url, $body];
    if (strpos($url, '/calendarList') !== false) {
        return ['status' => 200, 'json' => ['items' => [
            ['id' => 'cal-1', 'summary' => 'Appts', 'accessRole' => 'owner', 'backgroundColor' => '#039be5'],
            ['id' => 'primary', 'summary' => 'Personal', 'primary' => true, 'accessRole' => 'owner', 'backgroundColor' => '#33b679'],
            ['id' => 'cal-2', 'summary' => 'Family', 'accessRole' => 'writer', 'backgroundColor' => '#f6bf26'],
            ['id' => 'cal-plain', 'summary' => 'Plain', 'accessRole' => 'writer'],
        ]], 'raw' => ''];
    }
    if (strpos($url, '/calendars/cal-2/events') !== false) {
        return ['status' => 200, 'json' => ['items' => [[
            'id' => 'fam-1',
            'summary' => 'Family dinner',
            'start' => ['dateTime' => '2026-12-18T18:00:00-08:00'],
            'end' => ['dateTime' => '2026-12-18T20:00:00-08:00'],
            'htmlLink' => 'https://calendar.google.com/event?eid=fam',
        ]]], 'raw' => ''];
    }
    if ($method === 'POST' && strpos($url, '/events') !== false && strpos($url, '/events/') === false) {
        return ['status' => 200, 'json' => ['id' => 'gcal-new-1'], 'raw' => ''];
    }
    if ($method === 'PATCH') {
        return ['status' => 200, 'json' => ['id' => 'gcal-new-1'], 'raw' => ''];
    }
    if (strpos($url, '/events?') !== false) {
        return ['status' => 200, 'json' => ['items' => [['id' => 'gcal-new-1', 'summary' => 'Visit', 'start' => ['date' => '2026-12-15'], 'end' => ['date' => '2026-12-16'], 'location' => 'Clinic', 'htmlLink' => 'https://calendar.google.com/event']]], 'raw' => ''];
    }
    return ['status' => 200, 'json' => ['access_token' => 'tok', 'expires_in' => 3600], 'raw' => ''];
};
google_save_account_state('wf', ['refreshToken' => 'rt', 'accessToken' => 'tok', 'expiresAt' => time() + 3600, 'calendarId' => '', 'events' => []]);
$picked = google_pick_calendar('wf', 'cal-1');
ok($picked['id'] === 'cal-1' && google_account_state('wf')['calendarId'] === 'cal-1', 'picked calendar is stored');
$sync = google_sync_items('wf', [['key' => 'e1:date', 'title' => 'Visit', 'date' => '2026-12-15', 'time' => '2:00 PM']]);
ok($sync['created'] === 1 && $sync['updated'] === 0 && google_account_state('wf')['events']['e1:date'] === 'gcal-new-1', 'first sync creates and remembers the Google event id');
$sync2 = google_sync_items('wf', [['key' => 'e1:date', 'title' => 'Visit (moved)', 'date' => '2026-12-16', 'time' => '3:00 PM']]);
ok($sync2['created'] === 0 && $sync2['updated'] === 1, 'second sync updates the same Google event');
$status = google_status('wf');
ok($status['connected'] && $status['calendarName'] === 'Appts' && $status['events'][0]['title'] === 'Visit' && $status['events'][0]['end'] === '2026-12-16' && $status['events'][0]['location'] === 'Clinic', 'status lists the selected calendar and its events');
$w = google_window(56);
$span = (new DateTime($w['start']))->diff(new DateTime($w['end']))->days;
ok($span === 55 && $w['spanDays'] === 56 && (new DateTime($w['start']))->format('w') === '0', 'refresh loads 56 days from the Sunday two weeks ago, and the last day is included');
ok($status['windowStart'] === $w['start'] && $status['windowEnd'] === $w['end'] && $status['spanDays'] === 56, 'status names the first and last day refresh loaded');
ok(google_window(12)['spanDays'] === 56 && google_window(180)['spanDays'] === 180 && google_window(365)['spanDays'] === 365, 'the load can be 56 days, 6 months, or 1 year');
ok($status['secondaryCalendars'] === [] && $status['events'][0]['secondary'] === false, 'no secondary calendars until one is added');
ok(!isset($status['clientSecret']) && $status['hasSecret'] === true, 'status never includes the client secret');

$listed = google_list_calendars('wf');
$byId = [];
foreach ($listed as $cal) $byId[$cal['id']] = $cal;
ok($byId['cal-2']['color'] === '#f6bf26' && $byId['cal-2']['ink'] === '#202124', 'a light calendar color keeps dark text');
ok($byId['cal-1']['color'] === '#039be5' && $byId['cal-1']['ink'] === '#ffffff', 'a dark calendar color uses white text');
ok($byId['cal-plain']['color'] === '#039be5', 'a calendar without a color falls back to a calendar blue');
ok(google_carry_calendar_prefs([
    'calendarId' => 'cal-1',
    'calendarName' => 'Appts',
    'events' => ['e1:date' => 'gcal-new-1'],
    'lastSync' => '2026-12-17T00:00:00Z',
    'secondaryCalendars' => ['cal-2', 'cal-2', '  ', 12],
])['secondaryCalendars'] === ['cal-2'], 'reconnect keeps secondary calendars and drops blanks');

google_save_account_state('sec', ['refreshToken' => 'rt', 'accessToken' => 'tok', 'expiresAt' => time() + 3600, 'calendarId' => '', 'events' => []]);
throws(fn() => google_add_secondary('sec', 'cal-2'), 'secondary requires the calendar that receives dates');
google_pick_calendar('sec', 'cal-1');
throws(fn() => google_add_secondary('sec', 'cal-1'), 'receiving calendar cannot be added as secondary');
throws(fn() => google_add_secondary('sec', 'nope'), 'unknown calendar rejected');
$added = google_add_secondary('sec', 'cal-2');
ok($added['name'] === 'Family' && $added['color'] === '#f6bf26', 'added secondary keeps the Google calendar color');
google_add_secondary('sec', 'primary');
throws(fn() => google_add_secondary('sec', 'cal-2'), 'a secondary calendar cannot be added twice');
$dirty = google_account_state('sec');
$dirty['secondaryCalendars'][] = 'missing-cal';
google_save_account_state('sec', $dirty);
$withSecondary = google_status('sec');
$secIds = array_column($withSecondary['secondaryCalendars'], 'id');
ok($secIds === ['cal-2', 'primary'] && google_account_state('sec')['secondaryCalendars'] === ['cal-2', 'primary'], 'unknown secondary calendars are dropped and the rest stay');
$family = null;
$primaryEvents = 0;
foreach ($withSecondary['events'] as $ev) {
    if (!empty($ev['secondary']) && ($ev['calendarId'] ?? '') === 'cal-2') $family = $ev;
    if (($ev['calendarId'] ?? '') === 'cal-1') { $primaryEvents++; ok(empty($ev['secondary']), 'receiving-calendar events are not marked secondary'); }
}
ok($family && $family['title'] === 'Family dinner' && $family['color'] === '#f6bf26' && $family['ink'] === '#202124', 'secondary events carry that calendar’s color');
ok($primaryEvents === 1 && $withSecondary['error'] === '', 'a secondary calendar does not replace the primary calendar’s events');
$before = count($calls);
google_sync_items('sec', [['key' => 'e9:date', 'title' => 'Only primary', 'date' => '2026-12-20']]);
$writes = 0;
foreach (array_slice($calls, $before) as $call) {
    if ($call[0] !== 'POST' && $call[0] !== 'PATCH') continue;
    $writes++;
    ok(strpos($call[1], '/calendars/cal-1/') !== false, 'sync writes the calendar that receives Upcoming dates');
    ok(strpos($call[1], '/calendars/cal-2/') === false && strpos($call[1], '/calendars/primary/') === false, 'sync does not write a secondary calendar');
}
ok($writes === 1, 'sync makes one write, on the primary calendar');
google_pick_calendar('sec', 'cal-2');
ok(google_account_state('sec')['calendarId'] === 'cal-2' && google_account_state('sec')['secondaryCalendars'] === ['primary'], 'choosing a secondary calendar as the receiver removes it from the secondary list');
google_remove_secondary('sec', 'primary');
ok(google_account_state('sec')['secondaryCalendars'] === [], 'removing a secondary calendar leaves the receiver in place');

google_disconnect('wf');
ok(!google_connected(google_account_state('wf')), 'disconnect clears this account\'s Google tokens');

echo "PASS: $checks Google Calendar checks.\n";
