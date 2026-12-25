# Appts

![Last Commit](https://img.shields.io/github/last-commit/Siphon880gh/appts/main)
<a target="_blank" href="https://github.com/Siphon880gh" rel="nofollow"><img src="https://img.shields.io/badge/GitHub--blue?style=social&logo=GitHub" alt="Github" data-canonical-src="https://img.shields.io/badge/GitHub--blue?style=social&logo=GitHub" style="max-width:8.5ch;"></a>
<a target="_blank" href="https://www.linkedin.com/in/weng-fung/" rel="nofollow"><img src="https://img.shields.io/badge/LinkedIn-blue?style=flat&logo=linkedin&labelColor=blue" alt="Linked-In" style="max-width:10ch;"></a>
<a target="_blank" href="https://www.youtube.com/@WengTeachesCode/" rel="nofollow"><img src="https://img.shields.io/badge/Youtube-red?style=flat&logo=youtube&labelColor=red" alt="Youtube" style="max-width:10ch;"></a>

By Weng (Weng Fei Fung)

**Appointments and insurance getting out of hand?** Some conditions mean many visits, scans, and insurance back-and-forth, for you or someone you care for. Appts keeps the appointments, insurance, and progress for each condition in one place.

Appts is a personal medical-visit tracker organized by **condition**. For each condition you keep the doctors and specialists, visits (including lab work), authorization and referral letters, insurance appeals, medical supplies, care routines, treatments, clinical events, insurance events, other care disruptions, and home health nursing (authorizations, visits, and events), all linked together. The Conditions page shows this week and what's next, the timeline shows everything that's dated, **Queued** keeps the calls, refills, and forms you need to keep doing (and turns them red when they're late), **SOPs** keeps clinic, travel, and visit procedures, and a Documents area collects every uploaded PDF and image.

The design keeps the accountability app's training-log look (navy ink, warm paper, condensed headings) with a sky-blue accent. It aims for patient-portal clarity: what's next, who you're seeing, and whether referrals and appeals are on track. The design rules are in [.impeccable.md](.impeccable.md).

## Run

```sh
sh tools/serve.sh          # http://127.0.0.1:8631
sh tools/serve.sh 8700     # or pick a port
```

**MAMP / Apache:** open http://localhost:8888/weng/app/healthcare/appts/ (MAMP's DocumentRoot is `~/dev/web`). The code runs on PHP **7.4** (MAMP's mod_php 7.4.33) and PHP 8.x. Apache needs `AllowOverride All`, which MAMP already sets: the root `.htaccess` raises the upload limits to 20 MB / 24 MB for mod_php (it ignores `.user.ini`), and `storage/`, `includes/`, `tools/`, and `tests/` each carry `Require all denied`. Check a live install with `python3 tests/live.check.py [url]`. It writes only to the demo account.

**php -S:** `tools/serve.sh` runs `php -S` with `upload_max_filesize=20M` and `post_max_size=24M` so PDF uploads up to 20 MB work. Plain `php -S` uses PHP's default 2 MB limit. Requires PHP 7.4+ with the `fileinfo`, `dom`, and `gd` extensions. There's no database, Composer, npm, or router: `index.php` is the page and `api.php` is the only endpoint.

## Accounts

| Account | Starts with | Notes |
| --- | --- | --- |
| `demo` | Three synthetic "(sample)" conditions, 29 entries, 5 documents | **… → Reset demo data** restores the seed. Click the **Demo-only credentials** row to fill the form. |
| `wf` | Nothing | Your real records. Its data is git-ignored under `storage/`. |

Both accounts start with the demo password shown on the sign-in screen. **Change `wf`'s password before entering real data:**

```sh
php tools/set-password.php wf     # prompts without echo; stores only a password_hash()
```

Only `password_hash()` values are stored (in `includes/accounts.php`, overridden by `storage/accounts.json.php`). Sessions use an HttpOnly, SameSite=Lax cookie, and every write needs a same-origin `X-Appts` header.

![Sign-in screen with the demo credentials row](docs/screenshots/sign-in.png)

## Conditions overview

The **Conditions** panel sits at the top: pick All or one condition. **Google Calendar** follows, collapsed until you open it (that choice is remembered on this device). Below that, the search box searches doctors, visits, reference numbers, and notes, and **Coming up** answers what's happening now and next. (This replaces the old Upcoming page; old `#/upcoming` links open Conditions.)

- **This week** is the current Sunday–Saturday week, including the days already past, with a **Today** line. Choose **2 weeks back** or **3 weeks back** to also see the weeks before it.
- **What's next** starts after this week. It shows the **next 30 days** at first; widen it to **60 days**, **90 days**, or **All**, or use the button under the list, which says how many more items the next step adds. Items are grouped as Next 30 days, Next 60 days, Next 90 days, and Later.
- Every deadline is its own row (for example a letter's *Valid until*), the same as the timeline's reminders.
- On a condition's page the same section sits in the sidebar, limited to that condition. The range you pick carries between pages while the app is open.

Each condition card counts its records by type and shows what's next.

![Overview with Coming up and three condition cards](docs/screenshots/overview.png)
![Coming up: This week and What's next](docs/screenshots/coming-up.png)

## A condition's workspace

Records are grouped by entry type, each with its own icon and color. You can filter by type, tag, or text. Every group has its own **+ Add** button, and **Add another kind of record** offers types that aren't in use yet. The sidebar shows this condition's next items and its rich-text notes.

![Condition workspace for the sample basal cell carcinoma](docs/screenshots/condition.png)

Open a record to see its details. Each record shows its link fields (for example, *Visit → Doctor* or *Appeal → Letter*), backlinks from other records that point to it, notes, tags, and attached documents.

![Entry detail for a prior authorization letter](docs/screenshots/entry-detail.png)
![Entry form with fields, tags, rich notes, and documents](docs/screenshots/entry-form.png)

### Built-in entry types

| Type | Tracks |
| --- | --- |
| Doctors & specialists | Name, specialty, role, clinic, contact |
| Visits | Date and time, kind (In person, **Lab work**, Imaging, Telehealth, Phone, Urgent / ER, Procedure), doctor (optional for lab work), follow-up |
| Authorization & referral letters | Kind, status, issued, valid from, valid until, reference number |
| Insurance appeals & coordination | Insurer, reference number, deadline, linked letter |
| Medical supplies | Supplier, quantity, status, reorder by |
| Care | Routine, who does it, next due |
| Treatment | Course, start and end dates, sessions |
| Clinical events | Severity, related visit (for example, "wound edges worse") |
| Insurance events | Outcome, reference, related letter (for example, "claim denied") |
| Other care disruptions | What broke, affected treatment, rescheduled date (for example, "radiation machine down") |
| Home health authorizations | Agency, nurse or discipline, authorized visit count, start and end dates, auth number, status, linked insurance event and letter, the authorization it continues |
| Home health visits | Date, nurse, linked authorization, outcome (Completed, Missed: waiting for insurance approval, Missed: nurse unavailable, Missed: patient at clinic, or your own) |
| Home health events | "Waiting for further approval", "Spoke to home health case manager", re-authorization requested, and so on (or your own), with who you spoke to and a follow-up date |

"Other care disruptions" is the name for the requested "logistics event" (renamed from "Care disruptions" in t11u). Every date field becomes a timeline event.

### Free-text statuses

Every built-in **Status** field (Visits, letters, appeals, supplies, Treatment) lets you pick a preset or choose **Free text…** and type your own, such as "Waiting on fax from PCP". Typed values are stored as the status. They show on rows, in details, and on the timeline, search and filter like presets, and come back under **Used before** next time. Any select field, including your own, can turn this on with **Allow free text** on the Entry types page.

### Home health

Home health nurses often stop coming while insurance reviews the next 5 to 7 visits, or miss a day because no nurse is free or you're at a clinic. Appts tracks this as three built-in types:

- An **authorization** shows a countdown such as **2 of 5 authorized visits left**. Only visits whose outcome is **Completed** count. Missed, scheduled, rescheduled, and typed outcomes are listed as "Not counted" with their reasons.
- The countdown appears on the authorization's row and detail, in a **Home health** box on the condition page, and in **Home health visits** on the overview.
- It warns when 2 or fewer visits are left, when all are used, and when an authorization is awaiting approval (status "Pending approval" or "Waiting for further approval", or a "Waiting for further approval" event linked to it).
- When a new authorization's **Continues authorization** field points at the old one, the old one reads "Continued" and leaves the overview.
- Home health visits and events are regular timeline entries, so the type chips and search filter them.

![Home health authorization with 2 of 5 visits left and a low-visits warning](docs/screenshots/home-health.png)

Existing accounts get the three types automatically (document version 3, appended after your own types, backed up first, records untouched). `php tools/migrate-dry-run.php <account>` shows what would change, using a temp copy.

### Authorization periods

An authorization or referral shows at the **start** of the period it covers, not at its expiry: the date reads **–Nov 4**. The hyphen is a button (click, tap, Enter, or Space): it expands the row to the whole range, **Nov 4 – Feb 4, 2027**, with an *Active · N days left* / *Not started* / *Ended* badge and the related dates (the letter's other dates, the visit it covers, home health visits that use it). Click it again to collapse back to the start date. It stays open while you move around the app.

The period runs from **Valid from** to **Valid until** on a letter (from **Start** to **End** on a home health authorization). When a letter has no Valid from, the row starts at its recorded **Issued** date and says *from Issued*; nothing is written to the record. Coming up on the Conditions page still lists *Valid until* as its own deadline. Printing shows every range in full.

Deadlines work the same way: an insurance event with **Respond by** runs from its notice **Date**, and an appeal with a **Deadline** runs from its **Opened** date (any type with a Valid until, Respond by, or Deadline date and its own start date). It sits at the start ("–Nov 9, 2026") and expands to "Nov 9, 2026 – Jan 13, 2027 · Open · 55 days left". Without a start date there is no span, and the entry is listed under Need your input instead.

Letters gained the optional **Valid from** date with document version 4 (added right after Issued in built-in letter types; backed up first, records untouched, a field you removed stays removed).

### Where a period shows, and reminder events

On **Entry types**, a type with a start and a last date can turn on **Show timeline adjustment**, **Spawn timeline**, or both. Leave both off and the period stays at its start date, as above. Letters, appeals, insurance events, and home health authorizations qualify, and so does a type of your own that has a start date plus Valid until, Respond by, or Deadline.

**Show timeline adjustment.** On the entry (or from the expanded date range on the timeline) choose the **last date**, the **start date**, or **25%**, **33%**, **50%**, **66%**, or **75%** of the way from the start to the last date. 75% is three quarters of the way across the period. The row is labeled with that basis, for example **75% before end date**. A point other than the start is marked **Needs attention**. The period's own start and last date fold into the rows you picked, and Coming up still lists the deadline itself.

**Spawn timeline.** Add as many extra events as you need at those same points, including more than one at the same point. Each has its own note, such as "Call the plan about this authorization". Each one is its own row on the timeline and in Coming up, labeled **Reminder · 75% before end date**, and marked **Needs attention**. Use them as follow-up reminders, for example when an authorization is running out. A percent or the last date waits until that last date is filled in.

Turning a switch off hides that behavior. What you already chose stays on the entry, and comes back if you turn the switch on again.

### Problem / Resolved

On **Entry types**, any type can turn on **Problem / Resolved**. Letters, appeals, insurance events, and home health authorizations start with it on. Each entry then shows a **Problem** badge with a chevron, beside the title on the timeline, in Coming up, and on the condition page. The chevron opens a popover under the badge, the same way a condition's status opens its resolved date. The date in that popover is labeled **Resolve**. Under it, **Associated Information** holds **Notes**, **Links**, and **Files/Docs**.

Set **Resolved** to a date and the flag becomes **Resolved** with that date. Clear the date and it is a problem again. The popover also keeps **notes**, **links** (http or https), and **files** with that resolution. Those stay if you clear the date. The entry's detail shows them too, and the files are listed with the entry on the Documents page.

### Need your input

When an approved referral or prior authorization (or a home health authorization) is missing its start or end date, the condition page lists it under **Need your input**, near the top. Each item names the record and the missing date (with the Issued date as a hint, never prefilled). Enter the date and choose **Save**: it saves like any other edit (Offline mode included) and the item disappears. The section is hidden when nothing is missing. New kinds of missing-information checks are added as rules in `S.NEEDS_INPUT_RULES` (`js/schema.js`).

### Document status

A second icon slot, right after the date status, tracks the paperwork for an entry. Click, tap, or press Enter on it to cycle:

| Icon | Status | Meaning |
| --- | --- | --- |
| dashed page | None | Nothing recorded about the paperwork yet. |
| ✓ green | OK | The document is captured and scanned. |
| printer, orange square | Need scan | There is a paper document that still needs to be scanned. |
| camera, indigo | Took pic | You took a photo of it, but it is not scanned yet. |

It behaves like the date status: label on hover or after a tap, its own **(i)**, shown in the entry's detail and in print, saved and synced per entry (Offline mode included).

### Tips

Some tiles carry a short, subtle tip computed only from dates already on the record (no tip without an end date):

- **Denied** (an insurance event with *Denied*, a letter or home health authorization with status *Denied*, or a *Denied* tag) with an end date (*Respond by*, *Valid until*, or *End*): "You have until Jan 9, 2027 to appeal."
- **Approved** referral, prior authorization, or home health authorization with an end date: "You have until Feb 3, 2027 to use this referral." / "...to use this authorization."

Once the date has passed, the tip says the window ended. Tips show on the tile, in the entry's detail, and in print. Add a row to `S.TIPS` (`js/schema.js`) for a new kind of tip.

### Date status

Every tile on the Timeline, Coming up, and condition pages has a small status icon for dates that depend on something else, such as a pending PET scan or radiology results. Click or tap the icon (or press Enter on it) to cycle the status without opening the entry:

| Icon | Status | Meaning |
| --- | --- | --- |
| dashed circle | None | The date is set; nothing is waiting. |
| ↗ blue | Will communicate to | Some clinics ask to be notified as soon as an imaging order (such as a PET scan or radiology) is authorized and scheduled so they can book the subsequent follow-up visit in advance. You let them know. |
| ↙ teal | Will communicate from | The clinic will contact you once they have the results or the scheduling. |
| ? amber square | Uncertain | The date may change. |
| hourglass purple | Pending | Waiting on results or an authorization. |
| ⊘ red | Blocked | Can't go ahead until something it depends on clears. |

With no status, both icons stay visible on every tile as dark dashed outlines. A set status always shows its label next to the icon, so hovering a tile never changes its size or moves anything. The small **(i)** beside each icon explains every status. Each tile reads top to bottom: the title (with its attachment and highlight icons), then the two status icons as one small group followed by the type and condition, then the details in a muted line (two lines at most; the full text is in the entry), then tags, then tips. The (i) buttons stay faint until you hover or focus the tile, and they're always there for touch and the keyboard. The entry's detail shows the status too, and printing shows the labels. The status saves and syncs per entry, Offline mode included.

## Queued

**Queued** (in the navbar, right after Timeline) is a list of tasks that need to be done: calls to the plan, refills, forms to mail, portal messages to read. It works like Daily Homepage's Status Checkers. A thin vertical rule sits after **SOPs**, before Documents.

![Queued with a late task, sections, and the late banner](docs/screenshots/queued.png)

**Cycle.** Each task has one of three cycles:

| Cycle | Due | After **Done** |
| --- | --- | --- |
| **Repeat** every N days | N days after the cycle starts | The next cycle starts from the day you marked it done. |
| **Once**, in N days | N days after **Count from** | It's complete ("✓ Done") and is never late again. |
| **No cycle** | Never | Only **Last done** changes. |

**Count from** is the day the current cycle counts from. It defaults to today for a new task, and switching the kind of cycle resets it to today (unless you picked a day yourself). For a repeating task, the cycle starts from whichever is later: Count from or the last time it was done. The form shows the resulting due date ("Due Jan 1, 2027 · In 14 days", or "2 days late") as you type.

**Late.** A task is late the day after its due date. Late shows four ways: the row turns red with a red rule on its left, its **Next** pill reads "3 days late" with an alert icon (the Done button turns red too), a banner at the top lists every late task (click a name to jump to it), and the **Queued** link in the navbar carries a red count, so you see it from every page. A task due today gets an amber rule and a "Due today" pill; due within 2 days is "Due tomorrow" / "In 2 days" in sky blue. Archived tasks are never late.

**Last done.** Each row shows when it was last done ("3 days ago", "Today", "Never"; hover for the date) and when it's next due. Press **Done** to mark it done now. The **⋯** menu has **Edit…**, **Undo last done**, **Archive** (or **Restore**), and **Delete…**. The edit form also lists the **Done history**: remove any mark, or add a done date in the past.

**Sections.** Tasks are grouped into sections. **Default** comes first and is hidden when it's empty and you have other sections. Pick a section in the task form, or choose **+ New section…** there. **Sections** (top right) renames sections, reorders them with ↑ ↓, adds new ones, and deletes them (their tasks move to Default). Click a section heading to collapse it; this is remembered on this device. Within a section, the most late task comes first, then due today, then soonest due, then tasks with no cycle (longest since done first), then completed one-time tasks.

**Archived.** Archived tasks leave their section and appear under **Archived** at the bottom (collapsed until you open it), keeping their section, cycle, and history. **Restore** puts a task back.

A task can optionally name a **condition**; the row then links to it. Deleting a condition only unlinks its tasks. Tasks save and sync like every other record, Offline mode included: done marks made offline and on the server are both kept.

## SOPs

**SOPs** sits in the navbar right after Queued. Each SOP has a title and one or more subsections of steps (for example Details and Travel). **+ Add SOP** creates one; **Edit…** changes it; **Delete…** removes it. SOPs save and sync like every other record, Offline mode included.

## Timeline

The timeline groups events by month and marks today. Filter by condition, past or upcoming, text, **entry type** (chips show only the types that appear in the timeline), and **one or more tags**. Type chips combine with OR; tag chips with AND.

On long Timeline and condition pages, once the **Quick preview** switch scrolls out of view a slim strip with the same switch stays at the top of the window (not in print). Both switches are the same setting.

### Quick preview

**Quick preview** shows an entry's key highlight and notes without opening it.

- **Turning it on and off:** the switch says **On** or **Off** in words. Press **P** anywhere to flip it (not while typing or in a dialog); a short message confirms the change. The setting is remembered on this device.
- **With it on, on a computer:** hover anywhere on a tile (or Tab to it) and the preview appears beside the tile on wide screens, or under or over it on narrower ones, never on the tile's title and details. Long notes fade out at the bottom. Any click dismisses it at once and goes through to what's underneath, so clicking the tile opens the entry.
- **👁 on a tile** (only tiles with notes or a key highlight, next to the status icons) opens a preview that stays open, whether the switch is on or off. You can scroll it, step to the previous or next entry with notes with **‹ ›** (or ← →), open the entry with **Open entry ›**, and close it with **×**, **Esc**, or a click elsewhere. Its tile is highlighted while it's open.
- **On iPad:** with the switch on, tapping a tile shows its preview as a bottom sheet (the tile stays in view above it) with ‹ ›, ×, and **Open entry ›**. Tapping the same tile again opens it; tapping anywhere else dismisses the sheet. Tapping 📎 still shows the gallery.
- Animations are skipped with reduced motion, and none of this prints.

**Date status** and **Document** rows filter by the two icons on each tile (Will communicate to/from, Uncertain, Pending, Blocked; OK, Need scan, Took pic). The chips use the tile icons and colors and show how many entries have each. Within a row they combine with OR; across rows, and with type, tag, and text filters, with AND. **All entries** and **Clear filters** reset them, and saved views keep them. Condition pages have the same two rows.

### Disruptions

**Disruptions** is a built-in filter at the top of the Timeline. It gathers insurance denials, missed, cancelled, or rescheduled visits, delays and backorders, approvals that are paused or pending, appeals, clinical events, and other care disruptions. It works across your own entry types too, because it reads the values you chose, free-text ones included.

To change what it includes, turn it on and choose **Edit Disruption mode**. Every event shows; those outside the filter are grayed out. Click a grayed event to add it, or click an included one to take it out. Changes save right away (also while Offline mode is on). The mode is only available for this filter.

![Disruptions filter](docs/screenshots/timeline-disruptions.png)
![Edit Disruption mode](docs/screenshots/disruption-edit.png)

### Saved views

Turn on any mix of type chips, tag chips, Disruptions, a condition, and past/upcoming, then choose **+ Save current view** and give it a name. It appears as a ★ chip in the **Saved views** row; one click brings back exactly those filters, and **×** deletes the view (entries are not affected). Views are saved per account and sync like any other change, Offline mode included. Deleting a tag removes it from saved views.

![Timeline filtered to the Follow-up needed tag](docs/screenshots/timeline-filtered.png)

### Condition descriptions

A condition can have a short name plus an optional **description**. Lists, cards, the condition header, and every condition picker show the short name; hover it (or use a screen reader) to get the description. The description sits at the top of **Edit condition**. Typing `Short name [longer description]` into the name box, with the description empty, splits it for you.

### Local settings (.env)

Copy `.example.env` to `.env` and keep one block: `APP_ENV=local` with `APP_BASE_URL=http://localhost:8888/weng/app/healthcare/appts/` (MAMP), or `APP_ENV=production` with `APP_BASE_URL=https://wengindustries.com/app/healthcare/appts/`. `.env` is git-ignored and blocked from the web (`.htaccess` on Apache, `tools/router.php` on `php -S`). The base URL is used where an absolute URL helps: the manifest id, the service worker scope, the live check's default target, and the intake helper's links. Without a `.env`, everything uses relative paths.

## Tags

Tags are optional. Type a new name in a record's tag picker and press Enter to create one on the fly. Records can have several tags.

## Rich notes and attachments

Every record and every condition has a rich-text note (bold, italic, underline, lists, links). Paste an image with **Ctrl/Cmd+V**, drag and drop it, or use the file picker. The server sanitizes HTML on save and the browser sanitizes it again on display. Only approved formatting, `http(s)`/`mailto` links, and this account's uploaded images survive.

### Link records with @

Type **@** in any note to link a document, an event, or a note you already wrote. A menu opens at the cursor with three libraries: **Documents**, **Events**, and **Notes**. Point at a library to see what's in it, or keep typing after the @ to search all of them at once (`@mri`, `@notes knee`). Use the arrow keys and Enter, or click; Escape closes the menu. In the saved note, the link opens the document or record. Links store only the record's id and the label you saw.

![The @ menu](docs/screenshots/mention-popover.png)
![Links in a saved note](docs/screenshots/mention-chips.png)

## Documents

Attach PDFs or images to any record or condition, each with a **document label**: Lab, Consultation Note, PCP Note, Progress Note, Imaging, Discharge Summary, Insurance Letter, or Other. Type a new label to create one; it's saved and offered again next time. The **Documents** page filters by condition, file type, label, and name, groups by label or file type, opens PDFs in an inline viewer, and links each file back to its record.

![Documents grouped by label](docs/screenshots/documents.png)
![PDF viewer](docs/screenshots/document-viewer.png)

Accepted: PDF up to 20 MB (it must really be a PDF), and PNG, JPEG, GIF, or WebP up to 8 MB and 40 megapixels. Files are stored under their SHA-256 hash, per account.

### PDF previews

PDFs show their first page instead of a plain "PDF" tile, in the Documents grid, entry attachments, and the 📎 hover gallery. When a PDF is uploaded (in the app or through `tools/intake.php`) the server saves a page-1 JPEG next to it (`<sha>.thumb.jpg`, guarded like every upload) using the first generator it finds: the Imagick extension, the Ghostscript `gs` CLI, or poppler's `pdftoppm`. Nothing breaks if none exists. `api.php?action=thumb&id=<id>` (or `api.php?thumb=<id>`) serves it and makes it on demand if it's missing. When the server has no generator, as on some shared hosting, the browser draws page 1 with the vendored pdf.js (`vendor/pdfjs`, static files with no build step) and caches it in IndexedDB, which is cleared on sign-out. Backfill existing PDFs with `php tools/thumbs.php <account> [...]`, or check which generator is available with `php tools/thumbs.php --check`.

Previews never go stale: every thumb URL carries `&v=<the stored preview's mtime>` (the list comes from `api.php?action=thumbs`), so a newly made preview is a new URL; a versioned URL is cached as immutable, an unversioned one revalidates by ETag, and a missing one is a 404 that is never cached. A browser-drawn preview is only cached when it is a real image. Turning Offline mode on, every sync, and every new release first drop **all** `appts-offline-*` caches and the IndexedDB preview cache, then save fresh copies, previews and pdf.js included.

Documents lists **one card per stored file** (files are named by their SHA-256), so a file attached to several records appears once and names every record it belongs to.

## Extensible entry types

**Entry types** lets you rename any type, choose its icon and color, add, remove, or reorder fields, and add new types. Field kinds are text, long text, date, number, select, checkbox, and link to another record. A custom type with no icon gets a placeholder icon. Badge text is always black or white, whichever reads better. For a type with a start and a last date, **Show timeline adjustment** and **Spawn timeline** can each be turned on, or both. Any type can also turn on **Problem / Resolved**. See [Where a period shows, and reminder events](#where-a-period-shows-and-reminder-events) and [Problem / Resolved](#problem--resolved).

Removing a field or archiving a type **never deletes data**. Removed fields' values stay visible on the record under "Removed fields". Archived types leave the Add menus, but their records stay.

![Entry types page](docs/screenshots/entry-types.png)
![Editing the Visits type](docs/screenshots/type-editor.png)

## Mobile

<img src="docs/screenshots/mobile-overview.png" width="260" alt="Overview at 390px"> <img src="docs/screenshots/mobile-condition.png" width="260" alt="Condition at 390px">

## Offline mode
For clinics that don't share their internet. **Turn it on first, while you're still online:** the **Offline Off/On** button at the left of the navbar opens a panel. On smaller screens, where it doesn't fit, it moves into the **…** menu as **Offline mode** (with its On/Off state) and **What is Offline mode?**. Your name, the demo options, and **Sign out** are always in **…**. Choose which conditions' documents to keep (records and the app are always saved), check the size against the free space shown, and press **Turn on Offline mode** (it shows "Saving n of N…"). After that every page, including the front page URL, every view, and the saved documents open from the copy on the device, even with no connection. Changes made there (edits, new entries, pasted photos, entry type edits) stay on the device. Back online, turn the mode off and press **Sync**: Appts merges them with anything changed on the server meanwhile, and a clash keeps the server value and writes yours into the notes. Signing out waits until everything is synced, then removes the copy. The (i) button explains it with a picture.

![Offline mode panel](docs/screenshots/offline-panel.png) ![What is Offline mode?](docs/screenshots/offline-info.png)

Needs a browser with service workers on `http://localhost` (MAMP or php -S) or https. Design and rules: [docs/OFFLINE_MODE.md](docs/OFFLINE_MODE.md).

## Where data lives

All data is stored on the server, per account, under `storage/` (or `APPTS_STORAGE_DIR`):

| Path | Contents |
| --- | --- |
| `storage/data/<account>.json.php` | Conditions, types, entries, tags, labels, sanitized notes, queued tasks and their sections, SOPs |
| `storage/backups/<account>/` | The last 20 versions, written before each save |
| `storage/uploads/<account>/` | Uploaded images and PDFs (`<sha256>.<ext>.php`) |
| `storage/locks/` | Per-account `flock` files |

Every stored file is a `.php` file that starts with `<?php http_response_code(404); exit; ?>`, so even `php -S` without a router returns 404 instead of the bytes. Apache also gets `storage/.htaccess` (`Require all denied`). Writes are atomic (temp file plus rename) under an exclusive lock. Files are served only through `api.php` after the session check, with `nosniff`. Images also get a sandbox CSP.

## Add / edit with AI

The **Add / edit with AI** button in the bottom-left corner is the entry point: it tells you how to open this folder in the AI tool you already use, so you can update the signed-in account's document at `storage/data/<account>.json.php` or run a skill such as `.agents/skills/clinical-significance`, then reload.

## Log updates with an AI agent

`.agents/skills/log-health-update/SKILL.md` lets an AI coding agent working in this folder (Cursor, Claude Code, and similar) turn whatever you drop in, such as photos, screenshots, PDFs, or a few sentences about what happened, into Appts records:

1. The agent asks which account (`demo` or `wf`) and which condition, or offers to create a new one. It never asks for a password, because it works on the files directly.
2. It reads the files, extracts the facts, and maps them to that account's own entry types, custom ones included.
3. It shows a short preview of the entries it will create or update and waits for you to confirm.
4. It saves them through `tools/intake.php`, which uses the same storage code as the app: locked, atomic writes with a backup first. Files are copied into uploads with a document label, and tags and cross-links are added. The helper never deletes anything and never overwrites a value that's already filled in.

Reload Appts to see the new entries. For the plan format and commands, see the skill, or run `php tools/intake.php help`.

## Tests

```sh
sh tests/run-all.sh                 # every gate
sh tests/run-all.sh --screens       # also regenerate docs/screenshots
```

| Test | Covers |
| --- | --- |
| `php -l` | Every PHP file |
| `tests/storage.test.php` | Guarded storage, atomic writes, locks, backups, sanitizer, domain ops, migrations |
| `tests/intake.test.php` | `tools/intake.php` on `demo` and a temporary account (never `wf`): listing, dry run, append-only apply, links, tags, labels, uploads, refusals, and the SKILL.md example. Runs on PHP 8 and 7.4. |
| `tests/schema.test.mjs` | Type, field, timeline, filter, tag, icon, contrast, and document helpers; home health countdown math |
| `tests/api.test.py` | Real `php -S`: logins, account isolation, blocked storage URLs, concurrent writes, restart persistence, uploads, labels |
| PHP 7.4 gate | `php -l` on every file with MAMP's 7.4 binary plus the storage tests on 7.4. Set `APPTS_PHP=<binary>` to run the whole suite on another PHP. |
| `tests/live.check.py` | Against a running MAMP/Apache: JSON API, `Cache-Control: no-cache` on JS/CSS, both logins, cookie path, uploads (including 17 MB), blocked storage and server-only dirs, isolation, paste, service worker scope under the subpath and Offline mode, screenshot |
| `tests/browser.test.py` | Playwright: sign-in, custom types and fields, paste and drag-drop uploads, tags, rich notes, XSS stripping, Documents filters, home health countdown and warnings, 390px layout |
| `tests/offline.test.py` | Playwright + `php -S`: Offline mode on with the server up, then the server stopped (every view, a PDF, an image, miss page), queued edits and a pasted image, restart, sync merged with a server edit, version update, full-disk stop, sign-out cleanup; demo plus a temp account, never `wf` |
| `tests/merge.test.mjs` | Offline sync merge rules: local apply, overlay, three-way merge, delete/restore cases, op order, id remap |
| `tests/queue.test.mjs` | Queued tasks: repeat / once / no cycle, Count from, late, due today, sorting, sections and Default fallback, archived; their offline apply, merge of done marks, and sync order |
| `tests/sops.test.mjs` | SOPs: listing order, subsection text, offline apply and sync |
| `tests/disruptions-mentions.test.mjs` | Disruptions rule (denials in, approvals out, custom types, free text), Edit Disruption toggles, filter sync merge; @ libraries, search, and trigger |
| `tests/thumbs.test.php` | PDF thumbnails: generator detection, each available generator, upload-time and lazy generation, no-generator path, backfill tool. Runs on PHP 8 and 7.4. |
| `tests/cache-refresh.test.py` | Playwright: versioned thumb URLs (`?v=`, ETag, 304), and Offline mode dropping every cache and the preview cache on turn-on, sync, and a new release, then re-saving previews |
| `tests/thumbs.test.py` | Playwright: server previews in Documents, entry attachments, and the 📎 gallery; the thumb endpoint; the pdf.js fallback with its IndexedDB cache |
| `tests/ui-extras.test.py` | Playwright: every modal and drawer closes on an outside click (with the unsaved-changes guard), Clinical significance (collapsed bar, bottom panel, key-phrase jumps, iPad), ★/📎 icons, Quick preview, gallery, filter panel, description popover, Memo |
| `tests/dates.test.py` | Playwright: authorization periods (–start, hyphen toggle by mouse and keyboard, aria-expanded, related dates, print), timeline adjustment and spawned reminders, Problem / Resolved, date status (cycle without opening, labels on hover, (i) explainer, iPad taps, reduced motion, persistence, Offline mode sync), document status (second slot, cycle, (i), detail, print, offline), Need your input (save, disappear, hidden when empty), and tips (appeal and use-by, none without an end date, detail, print) |
| `tests/disruptions-mentions.test.py` | Playwright: Disruptions preset, Edit Disruption mode (gray, add, remove, persist, server check), the @ menu (hover, search, keyboard, Escape), saved links opening their records, 375px |

The browser test needs Python Playwright with Chromium. `--screens` uses installed Google Chrome when it's present (`APPTS_BROWSER_CHANNEL=chrome`, temporary profile) because Playwright's headless shell can't render PDFs. Tests use temporary storage and never touch `storage/`.

## Files

- `index.php`, `includes/head.php`, `includes/layout.php`, `includes/footer.php`: the page shell and security headers.
- `api.php`: session, login, data, ops, uploads, and file serving.
- `includes/storage.php`, `includes/uploads.php`, `includes/sanitize.php`: guarded storage, upload validation, and the HTML allowlist.
- `includes/domain.php`, `includes/seed-types.json`, `includes/demo-seed.php`: types, validation, operations, and synthetic demo data.
- `includes/auth.php`, `includes/accounts.php`, `tools/set-password.php`: accounts.
- `js/app.js` (views), `js/forms.js` (forms and detail), `js/typesPage.js`, `js/schema.js` (pure domain), `js/documents.js`, `js/icons.js`, `js/richText.js`, `js/mentions.js` (@ links), `js/moreMenu.js` (header "…" menu), `js/store.js`, `js/api.js`, `js/images.js`, `js/ui.js`, `js/dateStatus.js` (authorization periods and date status on tiles), `js/queue.js` (Queued cycle and late rules), `js/queuePage.js` (the Queued page), `js/sops.js` (SOP listing) and `js/sopsPage.js` (the SOPs page).
- `tools/intake.php`, `.agents/skills/log-health-update/SKILL.md`: the AI intake helper and skill. `tools/migrate-dry-run.php`: preview a document migration on a copy.
- `sw.php` + `includes/sw.js`, `manifest.php`, `assets/`, `includes/version.php`, `includes/offline.php`, `js/offline.js`, `js/outbox.js`, `js/merge.js`: Offline mode (see `docs/OFFLINE_MODE.md`).
- `docs/`: epics, milestones, prompts, implementation notes, and the gauntlet contract and state.

Appts is a personal record-keeper, not a medical device or an official health record. Demo data is fictional.

## Dates

Every date that has a relative label (timeline, Coming up, documents, condition cards, home health) shows the date first, e.g. "Sep 11, 2026 · 11:00 AM", with "68 days ago" / "In 14 days" / "Today" in smaller muted text below it, in one `<time datetime>` element.
