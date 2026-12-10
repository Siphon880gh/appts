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
        return ['status' => 200, 'json' => ['items' => [['id' => 'cal-1', 'summary' => 'Appts', 'accessRole' => 'owner'], ['id' => 'primary', 'summary' => 'Personal', 'primary' => true, 'accessRole' => 'owner']]], 'raw' => ''];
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
ok(!isset($status['clientSecret']) && $status['hasSecret'] === true, 'status never includes the client secret');
google_disconnect('wf');
ok(!google_connected(google_account_state('wf')), 'disconnect clears this account\'s Google tokens');

echo "PASS: $checks Google Calendar checks.\n";
