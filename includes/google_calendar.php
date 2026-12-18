<?php
declare(strict_types=1);
require_once __DIR__ . '/domain.php';
require_once __DIR__ . '/env.php';

const GOOGLE_CAL_TZ = 'America/Los_Angeles';
const GOOGLE_CAL_SCOPES = 'https://www.googleapis.com/auth/calendar https://www.googleapis.com/auth/userinfo.email';
const GOOGLE_CAL_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_CAL_TOKEN = 'https://oauth2.googleapis.com/token';
const GOOGLE_CAL_API = 'https://www.googleapis.com/calendar/v3';
const GOOGLE_CAL_USERINFO = 'https://www.googleapis.com/oauth2/v2/userinfo';

function google_oauth_path(): string { return storage_dir('data') . '/google-oauth.json.php'; }
function google_account_path(string $account): string { return storage_dir('data') . '/' . $account . '.google.json.php'; }

/** @return mixed */
function google_lock(string $key, callable $fn) {
    if (!preg_match('/^[a-z0-9_-]{1,64}$/D', $key)) throw new InvalidArgumentException('Invalid lock.');
    $path = storage_dir('locks') . '/gcal-' . $key . '.lock.php';
    $handle = fopen($path, 'c');
    if ($handle === false) throw new RuntimeException('Could not open the Google Calendar lock.');
    try {
        if (!flock($handle, LOCK_EX)) throw new RuntimeException('Could not lock Google Calendar storage.');
        if (fstat($handle)['size'] === 0) { fwrite($handle, STORAGE_GUARD); fflush($handle); }
        return $fn();
    } finally {
        flock($handle, LOCK_UN);
        fclose($handle);
    }
}

function google_read_json(string $path): array {
    $raw = read_guarded($path);
    if ($raw === null) return [];
    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}

function google_write_json(string $path, array $data): void {
    $json = json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR);
    atomic_write($path, guarded_encode($json));
}

function google_request_base(): string {
    $https = !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
    $host = (string) ($_SERVER['HTTP_HOST'] ?? '');
    if ($host === '' || !preg_match('/^[A-Za-z0-9.-]+(?::\d+)?$/', $host)) return '';
    $script = str_replace('\\', '/', (string) dirname($_SERVER['SCRIPT_NAME'] ?? '/'));
    if ($script === '/' || $script === '\\' || $script === '.') $script = '';
    return ($https ? 'https' : 'http') . '://' . $host . rtrim($script, '/') . '/';
}

function google_app_home(): string {
    $base = app_base_url();
    if ($base === '') $base = google_request_base();
    return $base !== '' ? $base : './';
}

function google_redirect_uri(): string {
    return google_app_home() . 'api.php?action=google-callback';
}

function google_validate_client_id(string $id): string {
    $id = trim($id);
    if ($id === '' || strlen($id) > 200 || !preg_match('/^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/', $id)) {
        throw new InvalidArgumentException('Client ID should look like ….apps.googleusercontent.com');
    }
    return $id;
}

function google_validate_client_secret(string $secret): string {
    $secret = trim($secret);
    if (strlen($secret) < 8 || strlen($secret) > 200 || !preg_match('/^[A-Za-z0-9._~-]+$/', $secret)) {
        throw new InvalidArgumentException('That Client secret does not look like a Google Cloud secret.');
    }
    return $secret;
}

function google_mask_client_id(string $id): string {
    $id = trim($id);
    if (strlen($id) < 16) return $id === '' ? '' : '••••';
    return substr($id, 0, 10) . '…' . substr($id, -18);
}

function google_app_config(): array {
    $data = google_read_json(google_oauth_path());
    $id = is_string($data['clientId'] ?? null) ? $data['clientId'] : '';
    $secret = is_string($data['clientSecret'] ?? null) ? $data['clientSecret'] : '';
    return ['clientId' => $id, 'clientSecret' => $secret];
}

function google_save_app_config(string $clientId, string $clientSecret): array {
    $id = google_validate_client_id($clientId);
    $prev = google_app_config();
    $secret = trim($clientSecret);
    if ($secret === '' && $prev['clientSecret'] !== '' && $id === $prev['clientId']) $secret = $prev['clientSecret'];
    else $secret = google_validate_client_secret($secret);
    google_lock('oauth', function () use ($id, $secret) {
        google_write_json(google_oauth_path(), ['clientId' => $id, 'clientSecret' => $secret]);
    });
    if ($prev['clientId'] !== '' && $prev['clientId'] !== $id) {
        foreach (glob(storage_dir('data') . '/*.google.json.php') ?: [] as $file) @unlink($file);
    }
    return google_public_app_config();
}

function google_public_app_config(): array {
    $cfg = google_app_config();
    return [
        'configured' => $cfg['clientId'] !== '' && $cfg['clientSecret'] !== '',
        'clientId' => $cfg['clientId'],
        'clientIdMasked' => google_mask_client_id($cfg['clientId']),
        'hasSecret' => $cfg['clientSecret'] !== '',
        'redirectUri' => google_redirect_uri(),
    ];
}

function google_account_state(string $account): array {
    $data = google_read_json(google_account_path($account));
    return is_array($data) ? $data : [];
}

function google_save_account_state(string $account, array $data): void {
    google_lock('acct-' . $account, function () use ($account, $data) {
        google_write_json(google_account_path($account), $data);
    });
}

function google_connected(array $state): bool {
    return is_string($state['refreshToken'] ?? null) && $state['refreshToken'] !== '';
}

function google_parse_time(string $time): string {
    $time = trim($time);
    if (preg_match('/^(\d{1,2}):(\d{2})\s*$/', $time, $m)) {
        $h = (int) $m[1];
        $min = $m[2];
        return ($h < 24 && (int) $min < 60) ? sprintf('%02d:%s', $h, $min) : '';
    }
    if (preg_match('/^\s*(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m?\.?\s*$/i', $time, $m)) {
        $h = (int) $m[1];
        $min = isset($m[2]) && $m[2] !== '' ? $m[2] : '00';
        $ap = strtolower($m[3]);
        if ($ap === 'p' && $h < 12) $h += 12;
        if ($ap === 'a' && $h === 12) $h = 0;
        return ($h < 24 && (int) $min < 60) ? sprintf('%02d:%s', $h, $min) : '';
    }
    return '';
}

function google_add_day(string $date, int $days = 1): string {
    $dt = DateTime::createFromFormat('!Y-m-d', $date);
    if (!$dt) return $date;
    $dt->modify(($days >= 0 ? '+' : '') . $days . ' day');
    return $dt->format('Y-m-d');
}

function google_event_body(array $item): array {
    $title = trim((string) ($item['title'] ?? ''));
    $date = (string) ($item['date'] ?? '');
    $end = trim((string) ($item['end'] ?? ''));
    $time = google_parse_time((string) ($item['time'] ?? ''));
    $location = trim((string) ($item['location'] ?? ''));
    $description = trim((string) ($item['description'] ?? ''));
    $key = trim((string) ($item['key'] ?? ''));
    if ($title === '' || !preg_match(DATE_PATTERN, $date)) throw new InvalidArgumentException('Each upcoming item needs a title and a date.');
    $body = [
        'summary' => mb_substr($title, 0, 1024),
        'extendedProperties' => ['private' => ['apptsKey' => mb_substr($key !== '' ? $key : $title, 0, 128)]],
    ];
    if ($location !== '') $body['location'] = mb_substr($location, 0, 1024);
    if ($description !== '') $body['description'] = mb_substr($description, 0, 2048);
    if ($time !== '') {
        $start = $date . 'T' . $time . ':00';
        $endDt = DateTime::createFromFormat('!Y-m-d\TH:i:s', $start, new DateTimeZone(GOOGLE_CAL_TZ));
        if (!$endDt) $endDt = new DateTime($start, new DateTimeZone(GOOGLE_CAL_TZ));
        $endDt->modify('+1 hour');
        $body['start'] = ['dateTime' => $start, 'timeZone' => GOOGLE_CAL_TZ];
        $body['end'] = ['dateTime' => $endDt->format('Y-m-d\TH:i:s'), 'timeZone' => GOOGLE_CAL_TZ];
    } else {
        $endDate = preg_match(DATE_PATTERN, $end) && $end >= $date ? google_add_day($end, 1) : google_add_day($date, 1);
        $body['start'] = ['date' => $date];
        $body['end'] = ['date' => $endDate];
    }
    return $body;
}

function google_http(string $method, string $url, array $headers = [], $body = null): array {
    if (isset($GLOBALS['APPTS_GOOGLE_HTTP']) && is_callable($GLOBALS['APPTS_GOOGLE_HTTP'])) {
        return $GLOBALS['APPTS_GOOGLE_HTTP']($method, $url, $headers, $body);
    }
    $payload = null;
    if (is_array($body)) $payload = json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    elseif (is_string($body)) $payload = $body;
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        $opts = [
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HEADER => true,
            CURLOPT_TIMEOUT => 20,
            CURLOPT_HTTPHEADER => $headers,
        ];
        if ($payload !== null) $opts[CURLOPT_POSTFIELDS] = $payload;
        curl_setopt_array($ch, $opts);
        $raw = curl_exec($ch);
        $err = curl_error($ch);
        curl_close($ch);
        if ($raw === false) throw new RuntimeException($err !== '' ? $err : 'Could not reach Google Calendar.');
        $split = preg_split("/\r\n\r\n/", (string) $raw, 2);
        $head = $split[0];
        $respBody = $split[1] ?? '';
        $status = 0;
        if (preg_match('/HTTP\/\S+\s+(\d+)/', $head, $m)) $status = (int) $m[1];
        $json = json_decode($respBody, true);
        return ['status' => $status, 'json' => is_array($json) ? $json : null, 'raw' => $respBody];
    }
    $headerStr = implode("\r\n", $headers);
    $ctx = stream_context_create(['http' => [
        'method' => $method,
        'header' => $headerStr,
        'content' => $payload ?? '',
        'ignore_errors' => true,
        'timeout' => 20,
    ]]);
    $respBody = @file_get_contents($url, false, $ctx);
    if ($respBody === false) throw new RuntimeException('Could not reach Google Calendar.');
    $status = 0;
    foreach ($http_response_header ?? [] as $line) {
        if (preg_match('/HTTP\/\S+\s+(\d+)/', $line, $m)) $status = (int) $m[1];
    }
    $json = json_decode($respBody, true);
    return ['status' => $status, 'json' => is_array($json) ? $json : null, 'raw' => $respBody];
}

function google_google_error(array $res, string $fallback): string {
    $j = $res['json'] ?? null;
    if (is_array($j)) {
        if (isset($j['error_description']) && is_string($j['error_description'])) return $j['error_description'];
        if (isset($j['error']['message']) && is_string($j['error']['message'])) return $j['error']['message'];
        if (isset($j['error']) && is_string($j['error'])) return $j['error'];
    }
    return $fallback;
}

function google_access_token(string $account): string {
    $cfg = google_app_config();
    if ($cfg['clientId'] === '' || $cfg['clientSecret'] === '') throw new InvalidArgumentException('Add your Google Cloud Client ID and Client secret in the Google Calendar panel.');
    $state = google_account_state($account);
    if (!google_connected($state)) throw new InvalidArgumentException('Connect Google Calendar first.');
    $now = time();
    $token = is_string($state['accessToken'] ?? null) ? $state['accessToken'] : '';
    $expires = (int) ($state['expiresAt'] ?? 0);
    if ($token !== '' && $expires > $now + 60) return $token;
    $res = google_http('POST', GOOGLE_CAL_TOKEN, ['Content-Type: application/x-www-form-urlencoded'], http_build_query([
        'client_id' => $cfg['clientId'],
        'client_secret' => $cfg['clientSecret'],
        'refresh_token' => $state['refreshToken'],
        'grant_type' => 'refresh_token',
    ]));
    if (($res['status'] ?? 0) >= 400 || empty($res['json']['access_token'])) {
        throw new InvalidArgumentException('Google Calendar sign-in expired. Connect again.');
    }
    $state['accessToken'] = (string) $res['json']['access_token'];
    $state['expiresAt'] = $now + (int) ($res['json']['expires_in'] ?? 3600);
    google_save_account_state($account, $state);
    return $state['accessToken'];
}

function google_api(string $account, string $method, string $url, $body = null): array {
    $token = google_access_token($account);
    $headers = ['Authorization: Bearer ' . $token, 'Accept: application/json'];
    if ($body !== null) $headers[] = 'Content-Type: application/json';
    $res = google_http($method, $url, $headers, $body);
    if (($res['status'] ?? 0) === 401) {
        $state = google_account_state($account);
        $state['accessToken'] = '';
        $state['expiresAt'] = 0;
        google_save_account_state($account, $state);
        $token = google_access_token($account);
        $headers[0] = 'Authorization: Bearer ' . $token;
        $res = google_http($method, $url, $headers, $body);
    }
    return $res;
}

function google_start_connect(string $account): void {
    $cfg = google_app_config();
    if ($cfg['clientId'] === '' || $cfg['clientSecret'] === '') {
        throw new InvalidArgumentException('Add your Google Cloud Client ID and Client secret in the Google Calendar panel first.');
    }
    start_session();
    $state = bin2hex(random_bytes(16)) . ':' . $account;
    $_SESSION['google_oauth_state'] = $state;
    $qs = http_build_query([
        'client_id' => $cfg['clientId'],
        'redirect_uri' => google_redirect_uri(),
        'response_type' => 'code',
        'scope' => GOOGLE_CAL_SCOPES,
        'access_type' => 'offline',
        'prompt' => 'consent',
        'include_granted_scopes' => 'true',
        'state' => $state,
    ]);
    header('Location: ' . GOOGLE_CAL_AUTH . '?' . $qs);
    exit;
}

function google_finish_connect(): void {
    $home = google_app_home();
    $fail = function (string $code) use ($home): void {
        header('Location: ' . $home . '?gcal=' . rawurlencode($code) . '#/');
        exit;
    };
    $error = (string) ($_GET['error'] ?? '');
    if ($error === 'access_denied') $fail('denied');
    if ($error !== '') $fail('error');
    start_session();
    $expected = (string) ($_SESSION['google_oauth_state'] ?? '');
    $got = (string) ($_GET['state'] ?? '');
    unset($_SESSION['google_oauth_state']);
    if ($expected === '' || !hash_equals($expected, $got)) $fail('error');
    $parts = explode(':', $got, 2);
    $account = $parts[1] ?? '';
    $signedIn = current_account();
    if ($signedIn && $signedIn['username'] !== $account) $fail('error');
    if (!preg_match('/^[a-z0-9_-]{1,64}$/D', $account)) $fail('error');
    $code = (string) ($_GET['code'] ?? '');
    if ($code === '') $fail('error');
    $cfg = google_app_config();
    $res = google_http('POST', GOOGLE_CAL_TOKEN, ['Content-Type: application/x-www-form-urlencoded'], http_build_query([
        'code' => $code,
        'client_id' => $cfg['clientId'],
        'client_secret' => $cfg['clientSecret'],
        'redirect_uri' => google_redirect_uri(),
        'grant_type' => 'authorization_code',
    ]));
    if (($res['status'] ?? 0) >= 400 || empty($res['json']['access_token'])) $fail('error');
    $json = $res['json'];
    $prev = google_account_state($account);
    $refresh = (string) ($json['refresh_token'] ?? ($prev['refreshToken'] ?? ''));
    if ($refresh === '') $fail('error');
    $email = '';
    $info = google_http('GET', GOOGLE_CAL_USERINFO, ['Authorization: Bearer ' . $json['access_token'], 'Accept: application/json']);
    if (!empty($info['json']['email']) && is_string($info['json']['email'])) $email = $info['json']['email'];
    google_save_account_state($account, [
        'refreshToken' => $refresh,
        'accessToken' => (string) $json['access_token'],
        'expiresAt' => time() + (int) ($json['expires_in'] ?? 3600),
        'email' => $email,
    ] + google_carry_calendar_prefs($prev));
    header('Location: ' . $home . '?gcal=1#/');
    exit;
}

/** Calendar choice kept across a reconnect. Secondary calendars are display-only. */
function google_carry_calendar_prefs(array $prev): array {
    return [
        'calendarId' => (string) ($prev['calendarId'] ?? ''),
        'calendarName' => (string) ($prev['calendarName'] ?? ''),
        'events' => is_array($prev['events'] ?? null) ? $prev['events'] : [],
        'lastSync' => $prev['lastSync'] ?? null,
        'secondaryCalendars' => google_secondary_ids($prev),
    ];
}

function google_hex_color($value, string $fallback): string {
    $s = is_string($value) ? strtolower(trim($value)) : '';
    return preg_match('/^#[0-9a-f]{6}$/', $s) ? $s : $fallback;
}

function google_ink_for(string $hex): string {
    $r = hexdec(substr($hex, 1, 2));
    $g = hexdec(substr($hex, 3, 2));
    $b = hexdec(substr($hex, 5, 2));
    $luma = (0.299 * $r + 0.587 * $g + 0.114 * $b) / 255;
    return $luma > 0.62 ? '#202124' : '#ffffff';
}

/** @return list<string> */
function google_secondary_ids(array $state): array {
    $raw = $state['secondaryCalendars'] ?? [];
    if (!is_array($raw)) return [];
    $out = [];
    foreach ($raw as $id) {
        if (!is_string($id)) continue;
        $id = trim($id);
        if ($id === '' || strlen($id) > 256 || isset($out[$id])) continue;
        $out[$id] = $id;
    }
    return array_values($out);
}

/** Drop secondaries that are the receiving calendar or no longer on this account. */
function google_reconcile_secondaries(string $account, array $known): array {
    $state = google_account_state($account);
    $primary = (string) ($state['calendarId'] ?? '');
    $kept = [];
    foreach (google_secondary_ids($state) as $id) {
        if ($id === $primary || !isset($known[$id])) continue;
        $kept[] = $id;
    }
    if ($kept !== google_secondary_ids($state)) {
        $state['secondaryCalendars'] = $kept;
        google_save_account_state($account, $state);
    }
    return $kept;
}

function google_list_calendars(string $account): array {
    $res = google_api($account, 'GET', GOOGLE_CAL_API . '/users/me/calendarList?minAccessRole=writer&maxResults=250');
    if (($res['status'] ?? 0) >= 400) throw new InvalidArgumentException(google_google_error($res, 'Could not list calendars.'));
    $out = [];
    foreach ($res['json']['items'] ?? [] as $cal) {
        if (!is_array($cal) || empty($cal['id'])) continue;
        $color = google_hex_color($cal['backgroundColor'] ?? '', '#039be5');
        $out[] = [
            'id' => (string) $cal['id'],
            'name' => (string) ($cal['summary'] ?? $cal['id']),
            'primary' => !empty($cal['primary']),
            'color' => $color,
            'ink' => google_ink_for($color),
        ];
    }
    return $out;
}

/** How far Refresh may look. 56 days is the default; 180 and 365 extend it. */
function google_span_days(int $spanDays): int {
    return in_array($spanDays, [56, 180, 365], true) ? $spanDays : 56;
}

/** Inclusive dates Refresh will load: Sunday two weeks ago, through $spanDays after that (the last day is included). */
function google_window(int $spanDays = 56): array {
    $spanDays = google_span_days($spanDays);
    $tz = new DateTimeZone(GOOGLE_CAL_TZ);
    $start = new DateTime('today', $tz);
    $start->modify('-' . (int) $start->format('w') . ' days'); // Sunday of this week
    $start->modify('-14 days'); // previous 2-week page
    $start->setTime(0, 0, 0);
    $endExclusive = (clone $start)->modify('+' . $spanDays . ' days');
    $last = (clone $endExclusive)->modify('-1 day');
    return [
        'start' => $start->format('Y-m-d'),
        'end' => $last->format('Y-m-d'),
        'timeMin' => $start,
        'timeMax' => $endExclusive,
        'spanDays' => $spanDays,
    ];
}

function google_list_events(string $account, string $calendarId, ?array $window = null): array {
    $window = $window ?? google_window();
    $out = [];
    $page = '';
    for ($n = 0; $n < 10; $n++) {
        $query = [
            'singleEvents' => 'true',
            'orderBy' => 'startTime',
            'timeMin' => $window['timeMin']->format(DateTime::ATOM),
            'timeMax' => $window['timeMax']->format(DateTime::ATOM),
            'maxResults' => 250,
        ];
        if ($page !== '') $query['pageToken'] = $page;
        $res = google_api($account, 'GET', GOOGLE_CAL_API . '/calendars/' . rawurlencode($calendarId) . '/events?' . http_build_query($query));
        if (($res['status'] ?? 0) >= 400) throw new InvalidArgumentException(google_google_error($res, 'Could not load calendar events.'));
        foreach ($res['json']['items'] ?? [] as $ev) {
            if (!is_array($ev)) continue;
            $allDay = isset($ev['start']['date']);
            $when = $allDay ? (string) $ev['start']['date'] : (string) ($ev['start']['dateTime'] ?? '');
            $until = $allDay ? (string) ($ev['end']['date'] ?? '') : (string) ($ev['end']['dateTime'] ?? '');
            $out[] = [
                'id' => (string) ($ev['id'] ?? ''),
                'title' => (string) ($ev['summary'] ?? '(No title)'),
                'start' => $when,
                'end' => $until,
                'allDay' => $allDay,
                'location' => (string) ($ev['location'] ?? ''),
                'htmlLink' => (string) ($ev['htmlLink'] ?? ''),
            ];
        }
        $page = (string) ($res['json']['nextPageToken'] ?? '');
        if ($page === '') break;
    }
    return $out;
}

function google_pick_calendar(string $account, string $calendarId): array {
    $calendarId = trim($calendarId);
    if ($calendarId === '' || strlen($calendarId) > 256) throw new InvalidArgumentException('Choose a calendar.');
    $calendars = google_list_calendars($account);
    $picked = null;
    foreach ($calendars as $cal) if ($cal['id'] === $calendarId) { $picked = $cal; break; }
    if (!$picked) throw new InvalidArgumentException('That calendar is not in your Google account.');
    $state = google_account_state($account);
    if (($state['calendarId'] ?? '') !== $calendarId) $state['events'] = [];
    $state['calendarId'] = $picked['id'];
    $state['calendarName'] = $picked['name'];
    $state['secondaryCalendars'] = array_values(array_filter(
        google_secondary_ids($state),
        fn($id) => $id !== $picked['id']
    ));
    google_save_account_state($account, $state);
    return $picked;
}

function google_add_secondary(string $account, string $calendarId): array {
    $calendarId = trim($calendarId);
    if ($calendarId === '' || strlen($calendarId) > 256) throw new InvalidArgumentException('Choose a calendar.');
    $calendars = google_list_calendars($account);
    $found = null;
    foreach ($calendars as $cal) if ($cal['id'] === $calendarId) { $found = $cal; break; }
    if (!$found) throw new InvalidArgumentException('That calendar is not in your Google account.');
    $state = google_account_state($account);
    if (!google_connected($state)) throw new InvalidArgumentException('Connect Google Calendar first.');
    if (($state['calendarId'] ?? '') === '') throw new InvalidArgumentException('Pick the calendar that receives Upcoming dates first.');
    if (($state['calendarId'] ?? '') === $calendarId) throw new InvalidArgumentException('That calendar already receives Upcoming dates.');
    $ids = google_secondary_ids($state);
    if (in_array($calendarId, $ids, true)) throw new InvalidArgumentException('That calendar is already shown.');
    $ids[] = $calendarId;
    $state['secondaryCalendars'] = $ids;
    google_save_account_state($account, $state);
    return [
        'id' => $found['id'],
        'name' => $found['name'],
        'color' => $found['color'],
        'ink' => $found['ink'],
    ];
}

function google_remove_secondary(string $account, string $calendarId): void {
    $calendarId = trim($calendarId);
    $state = google_account_state($account);
    $state['secondaryCalendars'] = array_values(array_filter(
        google_secondary_ids($state),
        fn($id) => $id !== $calendarId
    ));
    google_save_account_state($account, $state);
}

function google_disconnect(string $account): void {
    $path = google_account_path($account);
    if (is_file($path)) @unlink($path);
}

function google_sync_items(string $account, array $items): array {
    // Writes only the calendar that receives Upcoming dates. Secondary calendars are never changed.
    $state = google_account_state($account);
    $calendarId = (string) ($state['calendarId'] ?? '');
    if ($calendarId === '') throw new InvalidArgumentException('Pick a Google Calendar first.');
    if (count($items) > 200) throw new InvalidArgumentException('Too many upcoming items to sync at once.');
    $map = is_array($state['events'] ?? null) ? $state['events'] : [];
    $created = 0;
    $updated = 0;
    foreach ($items as $item) {
        if (!is_array($item)) continue;
        $key = trim((string) ($item['key'] ?? ''));
        if ($key === '' || !preg_match('/^[A-Za-z0-9_.:-]{1,128}$/D', $key)) throw new InvalidArgumentException('An upcoming item was missing its id.');
        $body = google_event_body($item);
        $existing = is_string($map[$key] ?? null) ? $map[$key] : '';
        $url = GOOGLE_CAL_API . '/calendars/' . rawurlencode($calendarId) . '/events';
        if ($existing !== '') {
            $res = google_api($account, 'PATCH', $url . '/' . rawurlencode($existing), $body);
            if (($res['status'] ?? 0) === 404) $existing = '';
            elseif (($res['status'] ?? 0) >= 400) throw new InvalidArgumentException(google_google_error($res, 'Could not update a Google Calendar event.'));
            else { $updated++; continue; }
        }
        $res = google_api($account, 'POST', $url, $body);
        if (($res['status'] ?? 0) >= 400 || empty($res['json']['id'])) throw new InvalidArgumentException(google_google_error($res, 'Could not add a Google Calendar event.'));
        $map[$key] = (string) $res['json']['id'];
        $created++;
    }
    $state = google_account_state($account);
    $state['events'] = $map;
    $state['lastSync'] = gmdate('c');
    google_save_account_state($account, $state);
    return ['created' => $created, 'updated' => $updated, 'total' => count($items), 'lastSync' => $state['lastSync']];
}

function google_status(string $account, int $spanDays = 56): array {
    $pub = google_public_app_config();
    $state = google_account_state($account);
    $out = $pub + [
        'connected' => google_connected($state),
        'email' => (string) ($state['email'] ?? ''),
        'calendarId' => (string) ($state['calendarId'] ?? ''),
        'calendarName' => (string) ($state['calendarName'] ?? ''),
        'lastSync' => $state['lastSync'] ?? null,
        'calendars' => [],
        'secondaryCalendars' => [],
        'events' => [],
        'error' => '',
        'windowStart' => '',
        'windowEnd' => '',
        'spanDays' => google_span_days($spanDays),
    ];
    if (!$out['connected'] || !$out['configured']) return $out;
    try {
        $out['calendars'] = google_list_calendars($account);
    } catch (InvalidArgumentException $e) {
        return google_status_failed($out, $e);
    }
    $known = [];
    foreach ($out['calendars'] as $cal) $known[$cal['id']] = $cal;
    foreach (google_reconcile_secondaries($account, $known) as $id) {
        $cal = $known[$id];
        $out['secondaryCalendars'][] = [
            'id' => $cal['id'],
            'name' => $cal['name'],
            'color' => $cal['color'],
            'ink' => $cal['ink'],
            'error' => '',
        ];
    }
    $window = google_window($spanDays);
    $out['windowStart'] = $window['start'];
    $out['windowEnd'] = $window['end'];
    $out['spanDays'] = $window['spanDays'];
    if ($out['calendarId'] !== '') {
        try {
            foreach (google_list_events($account, $out['calendarId'], $window) as $ev) {
                $ev['secondary'] = false;
                $ev['calendarId'] = $out['calendarId'];
                $ev['calendarName'] = $out['calendarName'];
                $out['events'][] = $ev;
            }
        } catch (InvalidArgumentException $e) {
            return google_status_failed($out, $e);
        }
    }
    foreach ($out['secondaryCalendars'] as $i => $sec) {
        try {
            foreach (google_list_events($account, $sec['id'], $window) as $ev) {
                $ev['secondary'] = true;
                $ev['calendarId'] = $sec['id'];
                $ev['calendarName'] = $sec['name'];
                $ev['color'] = $sec['color'];
                $ev['ink'] = $sec['ink'];
                $out['events'][] = $ev;
            }
        } catch (InvalidArgumentException $e) {
            $out['secondaryCalendars'][$i]['error'] = $e->getMessage();
        }
    }
    return $out;
}

function google_status_failed(array $out, InvalidArgumentException $e): array {
    $out['error'] = $e->getMessage();
    if (strpos($e->getMessage(), 'Connect again') !== false) {
        $out['connected'] = false;
        $out['calendars'] = [];
        $out['secondaryCalendars'] = [];
        $out['events'] = [];
    }
    return $out;
}
