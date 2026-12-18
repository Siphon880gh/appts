"""Playwright gates for t76u/t77u: authorization periods shown at their start as "–Nov 4" (the hyphen toggles
the full range), the per-entry date status (cycle icon, label on hover/selection, (i) explainer, iPad taps,
keyboard, reduced motion, print, Offline mode), and the "Need your input" section on a condition page.
Run: python3 tests/dates.test.py [--no-screens]   Screenshots go to $APPTS_SHOTS (default docs/screenshots/dates)."""
import os, pathlib, sys, tempfile, time
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from serve import ROOT, Server, Client, demo_password
from playwright.sync_api import sync_playwright

WANT = '--no-screens' not in sys.argv
SHOTS = pathlib.Path(os.environ.get('APPTS_SHOTS') or (ROOT / 'docs' / 'screenshots' / 'dates'))
checks = 0
def ok(cond, what):
    global checks; checks += 1
    if not cond: print('FAIL:', what); raise SystemExit(1)
    print('  ok -', what)
def shot(target, name, **kw):
    if WANT: SHOTS.mkdir(parents=True, exist_ok=True); target.screenshot(path=str(SHOTS / name), **kw)
def wait_js(pg, expr, timeout=8000):
    end = time.time() + timeout / 1000
    while time.time() < end:
        if pg.evaluate(expr): return True
        pg.wait_for_timeout(80)
    return False

tmp = pathlib.Path(tempfile.mkdtemp(prefix='appts-dates-'))
server = Server(tmp).start()
pw = demo_password()
srv = Client(server); srv.login('demo', pw)
doc = srv.api('data')[1]['doc']
# Two letters that need dates: an approved referral with none, and one with only an end date.
srv.api('ops', {'ops': [
    {'op': 'put', 'kind': 'entry', 'value': {'id': 'letter-nodates', 'conditionId': 'cond-knee', 'typeId': 'letter', 'title': 'Referral approved - imaging', 'values': {'letter_kind': 'Referral', 'status': 'Approved'}, 'tagIds': []}},
    {'op': 'put', 'kind': 'entry', 'value': {'id': 'ins-denied', 'conditionId': 'cond-knee', 'typeId': 'insurance_event', 'title': 'MRI denied by insurance', 'values': {'date': '2026-11-10', 'event_kind': 'Denied', 'respond_by': '2027-01-09'}, 'tagIds': ['tag-urgent', 'tag-paperwork']}},
    {'op': 'put', 'kind': 'entry', 'value': {'id': 'ins-denied-noend', 'conditionId': 'cond-knee', 'typeId': 'insurance_event', 'title': 'PT visits denied', 'values': {'date': '2026-11-11', 'event_kind': 'Denied'}, 'tagIds': []}},
    {'op': 'put', 'kind': 'entry', 'value': {'id': 'letter-endonly', 'conditionId': 'cond-knee', 'typeId': 'letter', 'title': 'Authorization - PET scan', 'values': {'letter_kind': 'Prior authorization', 'status': 'Pending', 'valid_until': '2027-01-15'}, 'tagIds': []}},
]})
import datetime
fmt = lambda d: (lambda x: f"{x.strftime('%b')} {x.day}, {x.year}")(datetime.date.fromisoformat(d))
REF = next(e for e in doc['entries'] if e['id'] == 'letter-pt-ref')['values']
ISSUED, UNTIL = fmt(REF['issued']), fmt(REF['valid_until'])
server_entry = lambda i: next(e for e in srv.api('data')[1]['doc']['entries'] if e['id'] == i)
try:
    with sync_playwright() as p:
        channel = os.environ.get('APPTS_BROWSER_CHANNEL')
        browser = p.chromium.launch(**({'channel': channel} if channel else {}))
        errors = []
        def page_for(width=1440, height=1000, **ctx):
            pg = browser.new_context(viewport={'width': width, 'height': height}, **ctx).new_page()
            pg.on('pageerror', lambda e: errors.append(str(e)))
            return pg
        def login(pg):
            pg.goto(server.url('')); pg.click('#fill-demo'); pg.click('#login-form [type=submit]'); pg.wait_for_selector('.condition-card')
        go = lambda pg, h: (pg.evaluate(f"location.hash = '{h}'"), pg.wait_for_timeout(350))
        def reveal_narrow(pg):
            pg.wait_for_selector('[data-action=tl-more]')
            if pg.locator('[data-action=tl-more]').get_attribute('aria-expanded') != 'true':
                pg.click('[data-action=tl-more]')
            pg.wait_for_selector('#tl-more:not([hidden])')
        dialog_open = lambda pg: pg.evaluate("[...document.querySelectorAll('dialog')].some(d => d.open)")
        pg = page_for(); login(pg)

        # ---- Feature 1: authorization periods at their start, hyphen toggle
        go(pg, '#/timeline'); pg.wait_for_selector('.span-date')
        sd = pg.locator('.event[data-id="letter-pt-ref"] .span-date').first
        tg = sd.locator('[data-span-toggle]')
        ok(sd.count() == 1 and tg.inner_text() == '–' and ISSUED in sd.locator('.span-start').inner_text(), f'the referral sits at the start of its period as "–{ISSUED}"')
        ok(pg.locator('.event[data-id="letter-pt-ref"]').count() == 1, 'one timeline row for the period (the Valid until row folds into it)')
        ok(tg.get_attribute('role') == 'button' and tg.get_attribute('tabindex') == '0' and tg.get_attribute('aria-expanded') == 'false', 'the hyphen is a keyboard button, aria-expanded=false')
        ok(sd.locator('.span-full').bounding_box()['width'] < 1 and sd.locator('.span-related').bounding_box()['height'] < 1, 'collapsed: only the start date shows')
        sd.scroll_into_view_if_needed(); shot(pg.locator('.event[data-id="letter-pt-ref"]'), 'span-collapsed.png')
        tg.click(); pg.wait_for_timeout(350)
        ok(not dialog_open(pg), 'clicking the hyphen does not open the entry')
        ok(tg.get_attribute('aria-expanded') == 'true' and sd.locator('.span-full').bounding_box()['width'] > 40 and UNTIL in sd.locator('.span-full').inner_text(), f'expanded: the full range {ISSUED} – {UNTIL}')
        rel = sd.locator('.span-related').inner_text()
        ok('Visit' in rel and sd.locator('.span-related li').count() >= 1, f'expanded: related dates in the period (the visit it covers): {rel!r}')
        ok(sd.locator('.span-state').count() == 1, 'period state badge shown')
        shot(pg.locator('.event[data-id="letter-pt-ref"]'), 'span-expanded.png')
        go(pg, '#/'); go(pg, '#/timeline')
        ok(pg.locator('.event[data-id="letter-pt-ref"] [data-span-toggle]').get_attribute('aria-expanded') == 'true', 'stays expanded across re-renders')
        tg = pg.locator('.event[data-id="letter-pt-ref"] [data-span-toggle]')
        tg.focus(); pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
        ok(tg.get_attribute('aria-expanded') == 'false' and not dialog_open(pg), 'Enter collapses it back to the start date (entry not opened)')
        pg.keyboard.press(' '); pg.wait_for_timeout(300)
        ok(tg.get_attribute('aria-expanded') == 'true', 'Space toggles it too'); pg.keyboard.press(' '); pg.wait_for_timeout(200)
        go(pg, '#/'); pg.click('.next-up [data-action=agenda-ahead][data-id=all]'); pg.wait_for_timeout(200)
        ok('Valid until' in pg.locator('.next-up').text_content(), "What's next (All) still lists the Valid until deadline")
        # A period can also show its last date, or a point such as 75% of the way, labeled by what the date is.
        # Show timeline adjustment stays off until the entry type turns it on.
        s, end = datetime.date.fromisoformat(REF['issued']), datetime.date.fromisoformat(REF['valid_until'])
        pct75 = fmt((s + datetime.timedelta(days=round((end - s).days * 0.75))).isoformat())
        go(pg, '#/types'); pg.wait_for_selector('[data-action=edit-type][data-id=letter]')
        pg.locator('[data-action=edit-type][data-id=letter]').click(); pg.wait_for_selector('dialog[open] #t-adjust')
        ok(pg.locator('#t-adjust').is_checked() is False and pg.locator('#t-spawn').is_checked() is False, 'Letters start with neither timeline adjustment nor spawned reminders')
        pg.locator('#t-adjust').check()
        pg.locator('dialog[open] form [type=submit]').click()
        ok(wait_js(pg, "!document.querySelector('dialog[open]')"), 'timeline adjustment saved on the type')
        saved_type = next(t for t in srv.api('data')[1]['doc']['types'] if t['id'] == 'letter')
        ok(saved_type.get('timelineAdjust') is True and saved_type.get('timelineSpawn') is False, 'the type has adjustment only')
        go(pg, '#/timeline'); pg.wait_for_selector('.event[data-id="letter-pt-ref"]')
        pg.locator('.event[data-id="letter-pt-ref"] [data-span-toggle]').click(); pg.wait_for_timeout(250)
        pg.locator('.event[data-id="letter-pt-ref"] [data-span-mark="75"]').click(); pg.wait_for_timeout(500)
        ok(not dialog_open(pg), 'choosing a timeline point does not open the entry')
        def row_for(label):
            rows = pg.locator('.event[data-id="letter-pt-ref"]')
            for i in range(rows.count()):
                if rows.nth(i).locator('.span-basis').inner_text().strip().lower() == label: return rows.nth(i)
            return None
        hit = row_for('75% before end date')
        start = row_for('start date')
        ok(hit is not None and pct75 in hit.locator('.span-start').inner_text() and hit.locator('.attn-chip').inner_text() == 'Needs attention' and 'needs-attention' in (hit.get_attribute('class') or ''), f'the 75% point is its own row, labeled, on {pct75}, and marked Needs attention')
        ok(start is not None and start.locator('.attn-chip').count() == 0, 'the start date stays unmarked')
        pg.locator('.event[data-id="letter-pt-ref"] [data-span-mark="end"]').first.click(); pg.wait_for_timeout(500)
        last = row_for('last date')
        ok(last is not None and UNTIL in last.locator('.span-start').inner_text() and last.locator('.attn-chip').count() == 1, 'the last date is its own row, labeled Last date, and marked Needs attention')
        go(pg, '#/'); pg.wait_for_timeout(300)
        up = pg.locator('.next-up .event').filter(has=pg.locator('.span-basis', has_text='75% before end date'))
        ok(up.count() == 1 and up.locator('.attn-chip').count() == 1, "What's next shows the 75% point with Needs attention")
        go(pg, '#/timeline'); pg.wait_for_timeout(300)
        for mid in ('75', 'end'):
            pg.locator(f'.event[data-id="letter-pt-ref"] [data-span-mark="{mid}"]').first.click(); pg.wait_for_timeout(400)
        ok(pg.locator('.event[data-id="letter-pt-ref"]').count() == 1, 'clearing the extra points leaves the start date')
        # Spawn timeline is the other switch. Both can be on. Two reminders may share 75%.
        go(pg, '#/types'); pg.locator('[data-action=edit-type][data-id=letter]').click(); pg.wait_for_selector('dialog[open] #t-spawn')
        ok(pg.locator('#t-adjust').is_checked() is True, 'adjustment stays on while spawn is added')
        pg.locator('#t-spawn').check()
        pg.locator('dialog[open] form [type=submit]').click()
        ok(wait_js(pg, "!document.querySelector('dialog[open]')"), 'spawn timeline saved on the type')
        go(pg, '#/timeline'); pg.wait_for_selector('.event[data-id="letter-pt-ref"]')
        pg.locator('.event[data-id="letter-pt-ref"] strong').first.click(); pg.wait_for_selector('dialog[open] [data-action=edit-entry]')
        pg.locator('dialog[open] [data-action=edit-entry]').click(); pg.wait_for_selector('#spawn-add')
        ok(pg.locator('input[name=spanMarks]').count() == 7, 'the entry can adjust its timeline date and spawn reminders')
        pg.locator('#spawn-add').click(); pg.locator('#spawn-add').click()
        rows = pg.locator('.spawn-row')
        ok(rows.count() == 2, 'two reminders')
        rows.nth(0).locator('select').select_option('75'); rows.nth(0).locator('input').fill('Call the plan about this authorization')
        rows.nth(1).locator('select').select_option('75'); rows.nth(1).locator('input').fill('Ask the clinic if the visits are booked')
        pg.locator('#entry-form [type=submit]').click()
        ok(wait_js(pg, "(document.querySelector('dialog[open]')?.innerText || '').includes('Call the plan about this authorization')"), 'the entry lists both reminders')
        pg.keyboard.press('Escape'); pg.wait_for_timeout(250)
        go(pg, '#/timeline'); pg.wait_for_selector('.spawn-event')
        rems = pg.locator('.spawn-event[data-id="letter-pt-ref"]')
        texts = [rems.nth(i).inner_text() for i in range(rems.count())]
        low = [t.lower() for t in texts]
        ok(rems.count() == 2 and all('75% before end date' in t and 'needs attention' in t for t in low), 'two reminders at 75%, each labeled and marked Needs attention')
        ok(any('Call the plan about this authorization' in t for t in texts) and any('Ask the clinic if the visits are booked' in t for t in texts), 'each reminder keeps its own note')
        ok(pct75 in rems.first.inner_text() and pg.locator('.event[data-id="letter-pt-ref"]:not(.spawn-event)').count() == 1, 'the period itself still has its own row')
        stored = server_entry('letter-pt-ref').get('spawns') or []
        ok(len(stored) == 2 and stored[0]['point'] == '75' and stored[1]['point'] == '75' and stored[0]['id'] != stored[1]['id'], 'both reminders are stored, and the same point can be used twice')
        # Problem / Resolved: the type turns it on. The flag stays Problem until a Resolved date is saved.
        go(pg, '#/types'); pg.locator('[data-action=edit-type][data-id=letter]').click(); pg.wait_for_selector('dialog[open] #t-problem')
        ok(pg.locator('#t-problem').is_checked() is True, 'letters start with Problem / Resolved on')
        pg.locator('#t-problem').check()
        pg.locator('dialog[open] form [type=submit]').click()
        ok(wait_js(pg, "!document.querySelector('dialog[open]')"), 'Problem / Resolved saved on the type')
        ok(next(t for t in srv.api('data')[1]['doc']['types'] if t['id'] == 'letter').get('problemResolve') is True, 'the type stores the switch')
        go(pg, '#/timeline'); pg.wait_for_selector('.event[data-id="letter-pt-ref"] .prob')
        flag = pg.locator('.event[data-id="letter-pt-ref"] .prob').first
        ok('problem' in flag.inner_text().lower() and 'is-problem' in (flag.get_attribute('class') or ''), 'the entry shows a Problem flag')
        flag.click(); pg.wait_for_timeout(250)
        ok(not dialog_open(pg) and pg.locator('#problem-pop').is_visible(), 'clicking Problem opens the popover and not the entry')
        pop = pg.locator('#problem-pop')
        pop.locator('#problem-date').fill('2026-12-20')
        pop.locator('#problem-note').fill('Plan approved the extra visits')
        pop.locator('[data-problem-url]').click()
        pop.locator('input[type=url]').fill('https://example.com/auth-letter')
        pop.locator('[data-problem-save]').click()
        ok(wait_js(pg, "document.querySelector('.event[data-id=\"letter-pt-ref\"] .prob')?.classList.contains('is-resolved')"), 'the flag becomes Resolved')
        saved = server_entry('letter-pt-ref').get('resolution') or {}
        ok(saved.get('resolvedOn') == '2026-12-20' and saved.get('note') == 'Plan approved the extra visits' and saved.get('urls') == ['https://example.com/auth-letter'], 'the resolved date, note, and link are stored')
        pg.locator('.event[data-id="letter-pt-ref"] .prob').first.click(); pg.wait_for_selector('#problem-pop')
        pg.locator('#problem-date').fill('')
        pg.locator('[data-problem-save]').click()
        ok(wait_js(pg, "document.querySelector('.event[data-id=\"letter-pt-ref\"] .prob')?.classList.contains('is-problem')"), 'clearing the date makes it a problem again')
        again = server_entry('letter-pt-ref').get('resolution') or {}
        ok(again.get('resolvedOn') == '' and again.get('note') == 'Plan approved the extra visits', 'the note stays with the open problem')
        # t81u: deadline-bearing entries (denial Respond by, appeal Deadline) are spans at their own start, in the month-grouped Timeline
        go(pg, '#/timeline'); pg.wait_for_selector('.span-date'); pg.mouse.move(2, 2); pg.wait_for_timeout(300)
        dr = pg.locator('.event[data-id="ins-denied"]')
        ok(dr.count() == 1 and dr.locator('[data-span-toggle]').inner_text() == '–' and 'Nov 10, 2026' in dr.locator('.span-start').inner_text(), 'denial notice sits at its notice date as "–Nov 10, 2026" (one row; Respond by folds in)')
        ok(dr.locator('.span-date').evaluate('e => e.closest("section.month").querySelector("h3").textContent').upper().startswith('NOVEMBER 2026'), 'listed under November 2026, its start')
        dr.locator('[data-span-toggle]').click(); pg.wait_for_timeout(350)
        ok('Jan 9, 2027' in dr.locator('.span-full').inner_text() and dr.locator('.span-full').bounding_box()['width'] > 40 and 'days left' in dr.locator('.span-state').inner_text(), 'hyphen expands to Nov 10, 2026 – Jan 9, 2027 with days left')
        dr.locator('[data-span-toggle]').click(); pg.wait_for_timeout(350)
        ok(dr.locator('.span-full').bounding_box()['width'] < 1, 'and collapses back')
        vis = pg.evaluate("[...document.querySelectorAll('section.month .event .st-btn')].map(b => +getComputedStyle(b).opacity)")
        ok(vis and min(vis) == 1 and len(vis) == 2 * pg.locator('section.month .event').count(), f'every Timeline tile shows both icons at rest ({len(vis)} icons)')
        shot(pg.locator('.event[data-id="ins-denied"]'), 'denial-span.png')
        # t83u: tags and tips on their own lines; hovering never moves anything
        def no_reflow(p, sel, tag):
            p.mouse.move(2, 2); p.wait_for_timeout(300); t = p.locator(sel); t.scroll_into_view_if_needed(); p.mouse.move(2, 2); p.wait_for_timeout(300)
            m = "e => { const r = x => x && (b => [b.x, b.y, b.width, b.height].map(Math.round))(x.getBoundingClientRect()); return { tile: r(e), meta: r(e.querySelector('.meta')), tags: r(e.querySelector('.tile-tags')), tip: r(e.querySelector('.tile-tips')), next: r(e.closest('li').nextElementSibling) } }"
            a = t.evaluate(m); t.hover(); p.wait_for_timeout(450); b = t.evaluate(m)
            t.locator('.dep-btn').hover(); p.wait_for_timeout(300); c = t.evaluate(m)
            ok(a['tags'] and a['tags'][1] >= a['meta'][1] + a['meta'][3] - 1, f'{tag}: tags sit on their own line under the meta row')
            ok(a == b == c, f'{tag}: hovering the tile or its status icon moves nothing (tile, meta, tags, tip, next tile) {a} {b} {c}')
        no_reflow(pg, '.event[data-id="ins-denied"]', 'desktop denial tile')
        # t85u: tile anatomy keeps every control: title + icons, one status cluster with both (i), quiet meta, details, tags, tip
        dt = pg.locator('.event[data-id="ins-denied"]')
        ok(dt.locator('.tile-head strong').count() == 1 and dt.locator('.st-group .dep-btn').count() == 1 and dt.locator('.st-group .docst-btn').count() == 1 and dt.locator('.st-group .st-info').count() == 2, 'one status cluster holds both icons and both (i)')
        ok(dt.locator('.meta .event-field').count() == 1 and dt.locator('.tile-tags .tag').count() == 2 and dt.locator('.tile-tips .entry-tip').count() == 1 and dt.locator('[data-span-toggle]').count() == 1, 'type label, tags, tip and the range hyphen all still there')
        ok(dt.locator('.tile-head').bounding_box()['y'] < dt.locator('.meta').bounding_box()['y'] < dt.locator('.tile-tags').bounding_box()['y'] < dt.locator('.tile-tips').bounding_box()['y'], 'order: title, meta, tags, tip')
        pg.evaluate('document.activeElement?.blur()'); pg.mouse.move(2, 2); pg.wait_for_timeout(300)
        ok(dt.locator('.dep-info').evaluate('e => +getComputedStyle(e).opacity') < 0.6, 'the (i) recedes at rest (progressive disclosure) ...')
        dt.hover(); pg.wait_for_timeout(300)
        ok(dt.locator('.dep-info').evaluate('e => +getComputedStyle(e).opacity') == 1, '... and comes up on hover')
        dt.locator('.dep-info').focus(); ok(dt.locator('.dep-info').evaluate('e => document.activeElement === e'), 'the (i) is still keyboard-reachable')
        pg.keyboard.press('Escape'); pg.mouse.move(2, 2)
        ipw = page_for(820, 1180); login(ipw); go(ipw, '#/timeline'); ipw.wait_for_selector('.span-date')
        no_reflow(ipw, '.event[data-id="ins-denied"]', 'iPad-width denial tile'); ipw.context.close()
        go(pg, '#/c/cond-knee'); pg.wait_for_selector('.type-section')
        ok(pg.locator('.entry-row[data-id="letter-pt-ref"] .span-date').count() == 1, 'condition page rows show the period too')

        # ---- t77u: Need your input
        ni = pg.locator('.needs-input')
        ok(ni.count() == 1 and ni.locator('.ni-item').count() == 4, f'Need your input lists the 4 missing authorization dates ({ni.locator(".ni-item").count()})')
        ok(ni.locator('[data-needs-input="letter-nodates:valid_from"]').count() == 1 and ni.locator('[data-needs-input="letter-nodates:valid_until"]').count() == 1 and ni.locator('[data-needs-input="letter-endonly:valid_from"]').count() == 1, 'start and end items per letter')
        ok(ni.locator('[data-needs-input="letter-pt-ref:valid_from"]').count() == 1 and f'Issued {ISSUED}' in ni.locator('[data-needs-input="letter-pt-ref:valid_from"]').inner_text(), 'a letter with only Issued..Valid until asks for its start, showing the Issued date as a hint')
        ok(all(v == '' for v in ni.locator('input[type=date]').evaluate_all('xs => xs.map(x => x.value)')), 'date inputs start empty (nothing guessed)')
        box_ni, box_f = ni.bounding_box(), pg.locator('.filters').bounding_box()
        ok(box_ni['y'] < box_f['y'], 'the section sits near the top, above the entries')
        shot(ni, 'needs-input.png')
        f = ni.locator('[data-needs-input="letter-endonly:valid_from"]')
        f.locator('input').fill('2026-11-20'); f.locator('button[type=submit]').click()
        ok(wait_js(pg, "!document.querySelector('[data-needs-input=\"letter-endonly:valid_from\"]')"), 'saved item disappears')
        ok(server_entry('letter-endonly')['values'].get('valid_from') == '2026-11-20', 'saved through the normal path (on the server)')
        ok(pg.locator('.needs-input .ni-item').count() == 3 and pg.locator('#ni-h small').inner_text() == '3', 'count updates')
        f = pg.locator('[data-needs-input="letter-nodates:valid_from"]'); f.locator('button[type=submit]').click(); pg.wait_for_timeout(200)
        ok(pg.locator('[data-needs-input="letter-nodates:valid_from"]').count() == 1 and 'valid_from' not in server_entry('letter-nodates')['values'], 'an empty date is not saved')
        go(pg, '#/c/cond-diabetes'); pg.wait_for_selector('.type-section')
        ok(pg.locator('.needs-input').count() == 0, 'hidden when nothing is missing')
        go(pg, '#/c/cond-knee'); pg.wait_for_selector('.type-section')

        # ---- t79u: tips from the entry's own dates
        tip = pg.locator('.entry-row[data-id="letter-pt-ref"] .entry-tip')
        ok(tip.count() == 1 and tip.text_content().strip() == f'Tip: You have until {UNTIL} to use this referral.', f'approved referral tile: "You have until {UNTIL} to use this referral." ({tip.inner_text() if tip.count() else None})')
        dt = pg.locator('.entry-row[data-id="ins-denied"] .entry-tip')
        ok(dt.count() == 1 and dt.text_content().strip() == 'Tip: You have until Jan 9, 2027 to appeal.', 'insurance denial with Respond by: "You have until Jan 9, 2027 to appeal."')
        ok(pg.locator('.entry-row[data-id="ins-denied-noend"] .entry-tip').count() == 0 and pg.locator('.entry-row[data-id="letter-nodates"] .entry-tip').count() == 0, 'no end date: no tip')
        ok('to appeal' in (pg.locator('.entry-row[data-id="ins-denied"]').get_attribute('aria-label') or pg.locator('.entry-row[data-id="ins-denied"]').inner_text()), 'tip is read with the tile')
        pg.locator('.entry-row[data-id="ins-denied"]').scroll_into_view_if_needed(); shot(pg.locator('.entry-row[data-id="ins-denied"]'), 'tip-appeal.png'); shot(pg.locator('.entry-row[data-id="letter-pt-ref"]'), 'tip-use-by.png')
        pg.locator('.entry-row[data-id="ins-denied"] strong').click(); pg.wait_for_selector('dialog[open] .entry-tip.block')
        ok('You have until Jan 9, 2027 to appeal.' in pg.locator('dialog[open] .entry-tip').inner_text(), 'the entry detail shows the tip')
        shot(pg.locator('dialog[open]'), 'tip-in-detail.png')
        pg.keyboard.press('Escape'); pg.wait_for_timeout(250)
        pg.emulate_media(media='print'); pg.wait_for_timeout(150)
        ok(pg.locator('.entry-row[data-id="ins-denied"] .entry-tip').is_visible(), 'print shows tips'); pg.emulate_media(media='screen')
        # ---- Feature 2: date status
        row = lambda: pg.locator('.entry-row[data-id="visit-knee-follow"]')
        dep = lambda: row().locator('.dep')
        ok(dep().get_attribute('data-dep') == 'none', 'tiles start with no status')
        pg.mouse.move(5, 5); pg.wait_for_timeout(350)
        ok(dep().locator('.dep-btn').evaluate('e => +getComputedStyle(e).opacity') == 1 and dep().locator('.dep-btn').bounding_box()['width'] >= 20 and dep().locator('.dep-btn').evaluate('e => getComputedStyle(e).borderTopColor') == 'rgb(75, 85, 99)', 'the no-status icon is clearly visible at rest (dark dashed outline), not only on hover')
        pg.mouse.move(5, 5); pg.wait_for_timeout(350)
        ok(not dep().locator('.dep-label').is_visible() and dep().locator('.dep-info').bounding_box()['width'] > 10, 'no status: just the dashed icon and a quiet (i), no label')
        before = row().bounding_box(); row().hover(); pg.wait_for_timeout(400)
        ok((lambda b: (b['width'], b['height']) == (before['width'], before['height']))(row().bounding_box()) and dep().locator('.dep-info').evaluate('e => +getComputedStyle(e).opacity') == 1, 'hover only brightens the (i); the tile does not change size')
        order, colors = [], set()
        for want in ['communicate-to', 'communicate-from', 'uncertain', 'pending', 'blocked', 'none']:
            row().locator('.dep-btn').click(); ok(wait_js(pg, f"document.querySelector('.entry-row[data-id=\"visit-knee-follow\"] .dep')?.dataset.dep === '{want}'"), f'tap cycles to {want}')
            ok(not dialog_open(pg), f'cycling to {want} does not open the entry')
            colors.add(row().locator('.dep-btn').evaluate('e => getComputedStyle(e).color'))
            if want != 'none':
                lab = row().locator('.dep-label').inner_text()
                order.append(lab)
                if want in ('communicate-to', 'pending', 'blocked'): row().hover(); pg.wait_for_timeout(300); shot(row(), f'status-{want}.png')
        ok(order == ['Will communicate to', 'Will communicate from', 'Uncertain', 'Pending', 'Blocked'], f'labels in cycle order {order}')
        ok(len(colors) == 6, f'each state has its own color ({len(colors)})')
        row().locator('.dep-btn').click(); wait_js(pg, "document.querySelector('.entry-row[data-id=\"visit-knee-follow\"] .dep')?.dataset.dep === 'communicate-to'")
        ok(server_entry('visit-knee-follow').get('dependency') == 'communicate-to', 'status saved on the server')
        pg.reload(); pg.wait_for_selector('.type-section')
        ok(dep().get_attribute('data-dep') == 'communicate-to', 'status persists after reload')
        row().locator('.dep-btn').focus(); pg.keyboard.press('Enter')
        ok(wait_js(pg, "document.querySelector('.entry-row[data-id=\"visit-knee-follow\"] .dep')?.dataset.dep === 'communicate-from'") and not dialog_open(pg), 'Enter on the icon cycles it (keyboard), entry not opened')
        ok(pg.evaluate("document.activeElement?.dataset.depCycle === 'visit-knee-follow'"), 'focus stays on the icon after the re-render')
        row().click(position={'x': 300, 'y': 10}); pg.wait_for_selector('dialog[open]')
        ok('Date status' in pg.locator('dialog[open]').inner_text() and 'Will communicate from' in pg.locator('dialog[open]').inner_text(), 'clicking the tile still opens the entry, which shows the date status')
        shot(pg.locator('dialog[open]'), 'status-in-detail.png')
        pg.keyboard.press('Escape'); pg.wait_for_timeout(250)
        # (i) explainer
        row().hover(); pg.wait_for_timeout(300); row().locator('.dep-info').click(); pg.wait_for_timeout(200)
        popt = pg.locator('#dep-pop')
        ok(popt.is_visible() and not dialog_open(pg), '(i) opens the explainer without opening the entry')
        txt = popt.inner_text()
        ok(all(s in txt for s in ['Will communicate to', 'Some clinics ask to be notified as soon as an imaging order (such as a PET scan or radiology) is authorized and scheduled so they can book the subsequent follow-up visit in advance', 'Will communicate from', 'Uncertain', 'Pending', 'Blocked']), 'explainer covers every state, with the "Will communicate to" text')
        bb = [row().bounding_box(), popt.bounding_box()]
        x0, y0 = min(b['x'] for b in bb) - 8, min(b['y'] for b in bb) - 8
        shot(pg, 'status-info.png', clip={'x': max(0, x0), 'y': max(0, y0), 'width': max(b['x'] + b['width'] for b in bb) - x0 + 8, 'height': max(b['y'] + b['height'] for b in bb) - y0 + 8})
        pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
        ok(not popt.is_visible(), 'Escape closes the explainer')
        # ---- t80u: document state, a second icon slot
        go(pg, '#/c/cond-knee'); pg.wait_for_selector('.type-section'); pg.evaluate('document.activeElement?.blur()'); pg.mouse.move(5, 5); pg.wait_for_timeout(350)
        ds = lambda: row().locator('.docst')
        ok(ds().count() == 1 and ds().get_attribute('data-docst') == 'none' and row().locator('.st').count() == 2, 'each tile has a second icon slot for the document, starting at none')
        ok(ds().locator('.docst-btn').evaluate('e => +getComputedStyle(e).opacity') == 1, 'the empty document icon is clearly visible at rest')
        ok(not ds().locator('.docst-label').is_visible(), 'no document label while there is no document state')
        dlabels, dcolors = [], set()
        for want in ['ok', 'need-scan', 'took-pic', 'none']:
            row().locator('.docst-btn').click()
            ok(wait_js(pg, f"document.querySelector('.entry-row[data-id=\"visit-knee-follow\"] .docst')?.dataset.docst === '{want}'") and not dialog_open(pg), f'document slot cycles to {want} without opening the entry')
            dcolors.add(row().locator('.docst-btn').evaluate('e => getComputedStyle(e).color'))
            if want != 'none':
                dlabels.append(row().locator('.docst-label').inner_text())
                row().hover(); pg.wait_for_timeout(300); shot(row(), f'doc-{want}.png')
        ok(dlabels == ['OK', 'Need scan', 'Took pic'], f'document labels {dlabels}')
        ok(len(dcolors) == 4, 'each document state has its own color')
        ok(server_entry('visit-knee-follow').get('dependency') == 'communicate-from', 'the document slot leaves the date status alone')
        row().locator('.docst-btn').click(); row().locator('.docst-btn').click()
        ok(wait_js(pg, "document.querySelector('.entry-row[data-id=\"visit-knee-follow\"] .docst')?.dataset.docst === 'need-scan'") and server_entry('visit-knee-follow').get('docState') == 'need-scan', 'document state saved on the server')
        pg.reload(); pg.wait_for_selector('.type-section')
        ok(ds().get_attribute('data-docst') == 'need-scan', 'document state persists after reload')
        row().locator('.docst-btn').focus(); pg.keyboard.press('Enter')
        ok(wait_js(pg, "document.querySelector('.entry-row[data-id=\"visit-knee-follow\"] .docst')?.dataset.docst === 'took-pic'") and not dialog_open(pg), 'Enter cycles the document state')
        row().hover(); pg.wait_for_timeout(300); row().locator('.docst-info').click(); pg.wait_for_timeout(200)
        dtxt = pg.locator('#dep-pop').inner_text()
        ok(pg.locator('#dep-pop').is_visible() and 'Document status' in dtxt and 'captured and scanned' in dtxt and 'Need scan' in dtxt and 'not scanned yet' in dtxt and 'Will communicate to' not in dtxt, 'document (i) explains OK / Need scan / Took pic')
        bb = [row().bounding_box(), pg.locator('#dep-pop').bounding_box()]
        x0, y0 = min(b['x'] for b in bb) - 8, min(b['y'] for b in bb) - 8
        shot(pg, 'doc-info.png', clip={'x': max(0, x0), 'y': max(0, y0), 'width': max(b['x'] + b['width'] for b in bb) - x0 + 8, 'height': max(b['y'] + b['height'] for b in bb) - y0 + 8})
        pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
        row().locator('.dep-info').click(); pg.wait_for_timeout(200)
        ok('Will communicate to' in pg.locator('#dep-pop').inner_text(), 'the date (i) still explains date statuses'); pg.keyboard.press('Escape')
        for _ in range(3): row().locator('.docst-btn').click(); pg.wait_for_timeout(350)
        ok(ds().get_attribute('data-docst') == 'need-scan', 'back to Need scan')
        row().click(position={'x': 300, 'y': 10}); pg.wait_for_selector('dialog[open]')
        ok('Document status' in pg.locator('dialog[open]').inner_text() and 'Need scan' in pg.locator('dialog[open]').inner_text(), 'the entry detail shows the document state')
        shot(pg.locator('dialog[open]'), 'doc-in-detail.png'); pg.keyboard.press('Escape'); pg.wait_for_timeout(250)
        # print
        go(pg, '#/timeline'); pg.wait_for_selector('.span-date')
        pg.emulate_media(media='print'); pg.wait_for_timeout(200)
        pr = pg.locator('.event[data-id="letter-pt-ref"] .span-date')
        ok(pr.locator('.span-full').bounding_box()['width'] > 40 and pr.locator('.span-related').bounding_box()['height'] > 5, 'print shows the full range and related dates')
        ok(pg.locator('.event[data-id="visit-knee-follow"] .dep-label').first.bounding_box()['width'] > 20 and pg.locator('.event[data-id="visit-knee-follow"] .docst-label').first.bounding_box()['width'] > 20, 'print shows status and document labels')
        pg.emulate_media(media='screen')
        # reduced motion
        rm = page_for(reduced_motion='reduce'); login(rm); go(rm, '#/c/cond-knee'); rm.wait_for_selector('.type-section')
        ok(rm.locator('.dep-label').first.evaluate('e => getComputedStyle(e).transitionDuration').split(',')[0].strip() in ('0s', '0ms'), 'prefers-reduced-motion: no label transition')
        rm.context.close()

        # ---- iPad: tap the icon cycles (label shows briefly), tap the tile opens it
        ip = page_for(820, 1180, has_touch=True, is_mobile=True); login(ip); go(ip, '#/c/cond-knee'); ip.wait_for_selector('.type-section')
        r2 = ip.locator('.entry-row[data-id="visit-knee-consult"]')
        ok(r2.locator('.dep-btn').evaluate('e => +getComputedStyle(e).opacity') > 0.3, 'touch: the empty status icon is faintly visible')
        r2.locator('.dep-btn').tap()
        ok(wait_js(ip, "document.querySelector('.entry-row[data-id=\"visit-knee-consult\"] .dep')?.dataset.dep === 'communicate-to'"), 'iPad tap cycles the status')
        ok(not dialog_open(ip) and ip.locator('.entry-row[data-id="visit-knee-consult"] .dep.show').count() == 1, 'iPad: entry not opened; label shown after the tap')
        ip.wait_for_timeout(400); shot(ip.locator('.entry-row[data-id="visit-knee-consult"]'), 'status-ipad.png')
        ip.locator('.entry-row[data-id="visit-knee-consult"] .dep-info').tap(); ip.wait_for_timeout(200)
        ok(ip.locator('#dep-pop').is_visible(), 'iPad: tapping (i) shows the explainer')
        shot(ip, 'status-info-ipad.png')
        ip.locator('h1').first.tap(); ip.wait_for_timeout(200)
        ok(not ip.locator('#dep-pop').is_visible(), 'iPad: tapping elsewhere closes it')
        ip.locator('.entry-row[data-id="visit-knee-consult"] strong').tap(); ip.wait_for_timeout(500)
        ok(dialog_open(ip) or ip.locator('.qp, .quick-preview').count() > 0, 'iPad: tapping the tile still opens it')
        ip.context.close()

        # ---- Offline mode: status and Need your input save on the device, then sync
        pg.goto(server.url('') + '#/c/cond-knee'); pg.wait_for_selector('.type-section')
        pg.click('#offline-slot .offline-pill'); pg.wait_for_selector('#offline-dialog[open] [data-offline=on]')
        pg.click('#offline-dialog [data-offline=on]'); pg.wait_for_selector('#offline-dialog .offline-onoff.on', timeout=30000)
        pg.click('#offline-dialog [data-offline-close]'); pg.wait_for_timeout(200)
        go(pg, '#/c/cond-knee'); pg.wait_for_selector('.type-section')
        pg.locator('.entry-row[data-id="visit-knee-follow"] .dep-btn').click()
        ok(wait_js(pg, "document.querySelector('.entry-row[data-id=\"visit-knee-follow\"] .dep')?.dataset.dep === 'uncertain'"), 'offline: status cycles')
        ok('Kept on this device' in pg.locator('#status').inner_text() and server_entry('visit-knee-follow').get('dependency') == 'communicate-from', 'offline: kept on the device, not yet on the server')
        pg.locator('.entry-row[data-id="visit-knee-follow"] .docst-btn').click()
        ok(wait_js(pg, "document.querySelector('.entry-row[data-id=\"visit-knee-follow\"] .docst')?.dataset.docst === 'took-pic'"), 'offline: document state cycles')
        f = pg.locator('[data-needs-input="letter-nodates:valid_from"]'); f.locator('input').fill('2026-11-02'); f.locator('button[type=submit]').click()
        ok(wait_js(pg, "!document.querySelector('[data-needs-input=\"letter-nodates:valid_from\"]')"), 'offline: Need your input saves and the item disappears')
        pg.click('#offline-slot .offline-pill'); pg.wait_for_selector('#offline-dialog[open] [data-offline=off]')
        pg.click('#offline-dialog [data-offline=off]'); pg.wait_for_selector('#offline-dialog [data-offline=sync]')
        pg.click('#offline-dialog [data-offline=sync]'); wait_js(pg, "document.querySelector('#status').textContent.includes('Synced')", 15000)
        ok(server_entry('visit-knee-follow').get('dependency') == 'uncertain' and server_entry('visit-knee-follow').get('docState') == 'took-pic' and server_entry('letter-nodates')['values'].get('valid_from') == '2026-11-02', 'after sync: status, document state, and date all on the server')

        # ---- t82u: filter the Timeline and condition pages by the two icon sets
        if pg.locator('#offline-dialog[open]').count(): pg.click('#offline-dialog [data-offline-close]'); pg.wait_for_timeout(200)
        go(pg, '#/timeline'); reveal_narrow(pg); pg.wait_for_selector('#tl-deps'); pg.mouse.move(2, 2)
        deps = pg.locator('#tl-deps .status-chip'); docs = pg.locator('#tl-docs .status-chip')
        ok([deps.nth(i).get_attribute('data-id') for i in range(deps.count())] == ['communicate-to', 'communicate-from', 'uncertain', 'pending', 'blocked'] and [docs.nth(i).get_attribute('data-id') for i in range(docs.count())] == ['ok', 'need-scan', 'took-pic'], 'Status rows: a chip per date status and per document state')
        ok(deps.locator('.st-btn svg').count() == 5 and 'dep-uncertain' in pg.locator('#tl-deps [data-id=uncertain] .st').get_attribute('class') and 'docst-took-pic' in pg.locator('#tl-docs [data-id=took-pic] .st').get_attribute('class'), 'chips carry the tile icons and colors')
        total = pg.locator('section.month .event').count()
        pg.click('#tl-deps [data-id=uncertain]'); pg.wait_for_timeout(200)
        sel = lambda: pg.evaluate("[...document.querySelectorAll('section.month .event')].map(e => [e.querySelector('.dep')?.dataset.dep, e.querySelector('.docst')?.dataset.docst])")
        rows = sel()
        ok(rows and len(rows) < total and all(d == 'uncertain' for d, _ in rows) and pg.locator('#tl-deps [data-id=uncertain]').get_attribute('aria-pressed') == 'true', f'date status chip narrows the Timeline ({len(rows)} of {total})')
        ok('date status Uncertain' in pg.locator('#tl-count').inner_text(), 'result line names the status filter')
        pg.click('#tl-docs [data-id=took-pic]'); pg.wait_for_timeout(200); rows = sel()
        ok(rows and all(d == 'uncertain' and k == 'took-pic' for d, k in rows), 'combines with the document state filter (AND)')
        shot(pg.locator('.filters.fp'), 'status-filter.png')
        pg.locator('#tl-types .chip').first.click(); pg.wait_for_timeout(200)
        ok(pg.locator('#tl-types [aria-pressed=true]').count() == 1 and all(d == 'uncertain' for d, _ in sel()), 'combines with a type filter')
        pg.locator('#tl-types [aria-pressed=true]').click(); pg.wait_for_timeout(150)
        pg.once('dialog', lambda d: d.accept('Uncertain pics')); pg.click('[data-action=tl-view-save]')
        ok(wait_js(pg, "!!document.querySelector('.view-chip[aria-pressed=true]')"), 'saving the view keeps the status filters (view on)')
        pg.click('[data-action=tl-all]'); pg.wait_for_timeout(200)
        ok(pg.locator('.status-chip[aria-pressed=true]').count() == 0 and pg.locator('section.month .event').count() == total, 'All entries clears the status filters')
        pg.locator('.view-chip', has_text='Uncertain pics').click(); pg.wait_for_timeout(200)
        ok(pg.locator('#tl-deps [data-id=uncertain]').get_attribute('aria-pressed') == 'true' and pg.locator('#tl-docs [data-id=took-pic]').get_attribute('aria-pressed') == 'true', 'the saved view restores both status filters')
        go(pg, '#/c/cond-knee'); pg.wait_for_selector('#cond-deps')
        allr = pg.locator('.entry-row').count(); pg.click('#cond-deps [data-id=uncertain]'); pg.wait_for_timeout(200)
        rr = pg.evaluate("[...document.querySelectorAll('.entry-row')].map(e => e.querySelector('.dep')?.dataset.dep)")
        ok(rr and len(rr) < allr and all(d == 'uncertain' for d in rr), f'condition page filters by date status ({len(rr)} of {allr})')
        pg.click('[data-action=clear-cond-filters]'); pg.wait_for_timeout(200)
        ok(pg.locator('.entry-row').count() == allr, 'Clear filters resets it')

        # ---- t89u: Quick preview stays reachable far down long pages
        def qp_sticky(p, tag, tap=False):
            go(p, '#/timeline'); p.wait_for_selector('section.month'); p.click('[data-action=tl-all]'); p.evaluate('scrollTo(0, 0)'); p.wait_for_timeout(200)
            ok(p.locator('#qp-float:not([hidden])').count() == 0, f'{tag}: no floating toggle while the page toggle is in view')
            p.evaluate('scrollTo(0, document.documentElement.scrollHeight)'); p.wait_for_timeout(300)
            fl = p.locator('#qp-float .qp-toggle'); ok(fl.is_visible() and fl.bounding_box()['y'] >= 0 and fl.bounding_box()['y'] < 80, f'{tag}: scrolled far down, Quick preview floats at the top')
            was = p.evaluate("document.documentElement.classList.contains('qp-on')")
            (fl.tap() if tap else fl.click()); p.wait_for_timeout(200)
            ok(p.evaluate("document.documentElement.classList.contains('qp-on')") != was and fl.get_attribute('aria-pressed') == p.locator('#app .qp-toggle').first.get_attribute('aria-pressed') == str(not was).lower(), f'{tag}: toggling from the floating copy works and the page toggle stays in sync')
            (fl.tap() if tap else fl.click()); p.wait_for_timeout(200)
            ok(p.evaluate("document.documentElement.classList.contains('qp-on')") == was, f'{tag}: and back')
            p.evaluate('scrollTo(0, 0)'); p.wait_for_timeout(300)
            ok(p.locator('#qp-float:not([hidden])').count() == 0, f'{tag}: back at the top it tucks away again')
            p.emulate_media(media='print'); p.evaluate('scrollTo(0, document.documentElement.scrollHeight)'); p.wait_for_timeout(300)
            ok(not p.locator('#qp-float .qp-toggle').is_visible(), f'{tag}: never printed'); p.emulate_media(media='screen'); p.evaluate('scrollTo(0, 0)')
        qp_sticky(pg, 'desktop')
        ipq = page_for(820, 1180, has_touch=True, is_mobile=True); login(ipq); qp_sticky(ipq, 'iPad', tap=True); ipq.context.close()
        go(pg, '#/c/cond-knee'); pg.wait_for_selector('.type-section'); pg.evaluate('scrollTo(0, document.documentElement.scrollHeight)'); pg.wait_for_timeout(300)
        ok(pg.locator('#qp-float .qp-toggle').is_visible(), 'condition page: the floating toggle shows when scrolled down too')
        go(pg, '#/'); pg.wait_for_timeout(300)
        ok(pg.locator('#qp-float:not([hidden])').count() == 0, 'pages without Quick preview never show it')

        ok(not errors, f'no page errors: {errors[:3]}')
        browser.close()
finally:
    server.stop()
print(f'PASS: {checks} date range, date status, and Need your input checks')
