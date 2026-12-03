# Messages archive: independent review

Reviewed 2026-12-01 on the laptop (`Steel`) against the working tree of `motherbox` (branch `main`, uncommitted and untracked files included).

## Verdict

The core export path works and the publish step is properly atomic. The project is not ready for unattended deployment on the mini, for three reasons:

1. **The archive mirrors Messages instead of accumulating.** A rebuilt month replaces the old one wholesale, so anything deleted from Messages before a rebuild disappears from the "permanent" archive.
2. **Any single failure stops everything, silently and indefinitely.** One unrecoverable attachment, or one Contacts-list member with no Messages handle, blocks that month and every later month. Nothing reports it except a log file.
3. **The unattended attachment recovery the mini depends on is unproven, and the fallback that made the laptop run succeed does not transfer to the mini.** Recovery from prior archive copies is keyed on a machine-local row ID.

About half the code (GUI scripting, pilot scaffolding, snapshot rewriting, swap publishing) exists to serve the rule "publish only when every attachment is present". Relaxing that one rule to "publish what exists, record what is missing, never shrink" removes most of the complexity and all three blockers. Details in [Simplest credible architecture](#simplest-credible-architecture).

## How this was checked

| Kind | What |
|---|---|
| Read | `scripts/apps/imessage-exporter/{archive.py,download-missing.py,pilot-month.py,backup-jim.sh}`, the LaunchAgent template, `run_onchange_after_50-launchagents.sh.tmpl`, `executable_maintenance.sh.tmpl`, `scripts/utils/launchagents.sh`, `docs/apps-notes.md`, the Brewfile entry, `imessage-exporter --help` (5.0.1) |
| Synthetic tests | A fake Messages database and fake home under `/private/tmp/messages-archive-review.Wb28SR/synth/`. The exporter was run directly against it, and `archive.export_month` was run with `HOME` redirected and the `download-missing.py` call stubbed. Scripts are `mk.py` and `t.py` there. |
| Metadata only | Archive folder: dotfile contents, file counts, attachment extension counts, extended attributes on `~/Documents`. No transcript was opened and transcript filenames were not listed. |
| Disclosed | The synthetic database uses table definitions copied from the live `chat.db` (`.schema` only, no rows). |
| Not done | No live export, no GUI scripting, no Contacts query, no deployment, nothing run on the mini. |

Each finding is marked **Evidence** (observed in a test or on disk), **Code** (follows directly from reading the code), or **Inference** (depends on macOS, iCloud or Messages behavior I did not test).

## Success criteria as understood

| Criterion | Status |
|---|---|
| Runs unattended on the personal mini | Unproven. TCC and GUI recovery untested there (F3, F8) |
| Selects by the `@auto - archive` Contacts list | Works, with over-match and fail-closed problems (F4, F9) |
| Every other day, through yesterday, Chicago time | Correct (verified boundaries and time zone) |
| Portable monthly HTML, one copy per group | One copy per group: yes. Portable: HEIC does not render in Chrome (F10) |
| People index | Per month only; lists an empty page (F11) |
| Permanent archive and attachments | Not met (F1, F5, F7) |

## Findings

Ordered by priority.

### F1. A rebuild deletes archived content that is no longer in Messages — High

- **Where:** `archive.py:185-195` (`publish`), `archive.py:207` (staging directory cleanup), `archive.py:319`.
- **Trigger:** A message or conversation is deleted from Messages (by hand on any device, or by a "Keep Messages" retention setting), then the month is rebuilt. The current month is rebuilt on every scheduled run; any month is rebuilt by `archive.py YYYY-MM`.
- **Effect:** The new export is swapped in and the previous one is deleted with the staging directory. Removing someone from the Contacts list has the same effect on their current-month transcripts. A manual rebuild of an old month years later would rebuild from whatever Messages still holds.
- **Evidence:** Synthetic test T3. Published a month, deleted one message from the fake database, rebuilt: the message was gone from the archive.
- **Remedy:** Before publishing over an existing month, compare message GUIDs (already scraped at `archive.py:252`) and attachment files, old against new. If the old export has anything the new one lacks, do not replace: either refuse and report, or keep the old folder beside the new one. Simplest form: never delete a previous export automatically; move it to `YYYY-MM.prev-<date>` when it is not a subset.
- **Validation:** Repeat T3 and confirm the deleted message is still readable after the rebuild.

### F2. One failure blocks every later month, and nothing reports it — High

- **Where:** `archive.py:240-242` (any attachment error aborts), `archive.py:218-219` (any unmatched person aborts), `archive.py:316-323` (months run in order from `FIRST_MONTH`), plist lines 28-31 (log file is the only output).
- **Trigger:** Any one of: an attachment that cannot be retrieved (sender's upload expired, file purged from iCloud, GUI recovery fails); a person added to the list before any message exists on the mini; a contact with no phone or email; a transcript name conflict (`archive.py:177`).
- **Effect:** The run exits. `.last-success` is not written, so the job retries daily and fails the same way. The blocked month never finalizes and no later month is ever exported. The existing archive stops advancing with no visible signal. A permanently missing attachment makes this permanent.
- **Evidence:** T1 (missing attachment: nothing published), T4 (unmatched person: run aborted). The head-of-line effect is from the loop structure (**Code**).
- **Remedy:**
  - Publish with missing attachments. Write the missing list to a `MISSING.txt` in the month folder and show it on the index. Retry on later runs while the month is open.
  - Warn and continue for a person with no handles.
  - Catch per-month failures so later months still run.
  - Add a staleness check to `motherbox-status` (already run nightly at `executable_maintenance.sh.tmpl:25`): alert when `.last-success` is more than 4 days old.
- **Validation:** Synthetic run with one missing attachment and one unmatched person publishes the month, lists the gap, and advances `.last-success`.

### F3. Attachment recovery on the mini rests on two mechanisms that do not work there — High

- **Where:** `archive.py:51-76` and `archive.py:105` (recovery from prior archive copies, keyed on `(message GUID, attachment ROWID)`), `download-missing.py:46-90` (GUI scripting).
- **Trigger:** An attachment is not on the mini's disk when the export runs.
- **Effect, prior-copy recovery:** `attachment.ROWID` is assigned locally by each Mac's database. Copies archived by the laptop do not match the mini's row IDs, so the lookup misses and the run falls through to GUI scripting. The laptop's successful November run therefore says nothing about the mini.
- **Evidence:** T5a/T5b. With the same row ID the evicted file was recovered from the archive; after changing only the row ID (as another Mac would have), recovery failed and the run aborted. The exporter names copies `attachments/<chat>/<rowid>.<ext>` (observed).
- **Effect, GUI scripting:** Already failed once on the laptop ("no window"). On the mini from launchd it additionally needs Accessibility and Automation grants for a background process, a Messages window in a logged-in session, and macOS UI element descriptions that match `", <name>, "` (`download-missing.py:48,54`). It scans `entire contents of front window`, which is slow on long conversations, and gives all downloads a single 45-second budget (`download-missing.py:91`). **Inference:** opening each conversation at 4 AM also marks it read and, if read receipts are on, sends them.
- **Remedy:** Key prior-copy recovery on something stable across Macs: `attachment.guid`, or `(message GUID, transfer_name, total_bytes)`. Take GUI scripting out of the scheduled path and keep `download-missing.py` as a manual tool to run when `MISSING.txt` is non-empty. With F2's remedy, a missed download costs nothing but a retry.
- **Validation:** Repeat T5b after the key change. On the mini, check how often attachments are actually absent: an always-on Mac that receives messages live normally has them (see Open questions).

### F4. A listed email address also selects any address that contains it — Medium

- **Where:** `archive.py:233` (`-t` filter built from raw handle strings).
- **Trigger:** A listed contact's handle is a substring of another handle, for example `ann@example.com` and `joann@example.com`.
- **Effect:** The other person's conversations are archived. They appear under "All transcripts" and under no person.
- **Evidence:** Synthetic export. Filter `alice@example.com` exported the conversation with `malice@example.com` ("Filtering for 3 handles").
- **Remedy:** After export, drop any transcript whose participants (already computed at `archive.py:256-262`) include no listed person, or fail on it. Phone numbers in full `+1…` form are effectively safe.
- **Validation:** The `malice` fixture transcript is absent from the published month.

### F5. The archive folder is in iCloud Drive and is shared by both Macs — Medium

- **Where:** `archive.py:280` (`~/Documents/100. Topics/Messages backups`), `archive.py:207` (staging inside it), `archive.py:298` (lock file inside it).
- **Evidence:** `~/Documents` on the laptop carries `com.apple.icloud.desktop` and a file-provider domain. The folder already holds `.last-success` = `2026-12-01` and `2026-11/.through` = `2026-12-01`, written by the laptop.
- **Effects (Inference, assuming the mini uses the same iCloud Documents):**
  - The mini will see November as finished and December as not due until Dec 3. It will never export November itself. That is fine only if the laptop's copy is complete.
  - `flock` does not cross machines. A manual run on the laptop and the scheduled run on the mini can write the same month and produce iCloud conflict copies.
  - The current month's media is rewritten as new files every other day, so iCloud re-uploads the whole month each time. Staging directories (`tmpXXXXXXXX`) sync while being written.
  - If "Optimize Mac Storage" is on, archived files can be evicted. `archived_media` reads one byte of every prior file (`archive.py:71-73`), which forces a download of the whole month or stalls offline.
  - iCloud Drive is sync, not backup: a deletion or a bad rebuild propagates to every device.
- **Remedy:** Decide on one writer (the mini) and make scheduled mode refuse to run elsewhere; the plist is already mini-only, so this only needs a guard for no-argument runs. Stage outside the synced folder if it is on the same volume (`~/Library/Caches/...`), since the swap needs the same volume, not the same parent. Confirm a real backup (Time Machine or similar) covers the folder.
- **Validation:** On the mini, `xattr -l ~/Documents` and `cat` of the two checkpoint files before first deployment.

### F6. Finished months are never revisited — Medium

- **Where:** `archive.py:319`.
- **Trigger:** Messages reach the mini after the first run of the new month: the mini was offline or asleep over month end, or iCloud sync delivered history late.
- **Effect:** `.through` already equals the first of the next month, so the month is skipped forever and the late messages are never archived. Likewise, someone added to the Contacts list is archived only from the current month forward.
- **Basis:** Code. How often sync lags on the mini is unknown.
- **Remedy:** Keep rebuilding the previous month until about the 7th. With F1's never-shrink check in place this is safe.
- **Validation:** Synthetic: publish a month, add a message dated inside it, run on a simulated day 3, confirm it appears.

### F7. A changed exporter output format would publish incomplete months as complete — Medium

- **Where:** `archive.py:54`, `archive.py:114-115`, `archive.py:129-130`, `archive.py:252`; `download-missing.py:15-17`.
- **Trigger:** Homebrew upgrades `imessage-exporter` and the HTML changes (class name `attachment_error`, the `sms://open?message-guid=` link, `attachments/` paths, handle-based filenames).
- **Effect:** `attachment_errors` returns nothing, so the completeness gate passes with attachments missing. The people index can also come out empty. Nothing fails.
- **Basis:** Code. All completeness checking is regex over another tool's HTML.
- **Remedy:** Count expected attachments from the database snapshot (the query at `archive.py:93-98` already exists) and compare with files on disk, instead of trusting the HTML. Fail if a non-empty month yields no message GUIDs.
- **Validation:** Run against the synthetic fixture with the error class renamed in the output; the run must report the gap.

### F8. Permissions for the scheduled job are untested and tied to a moving binary — Medium

- **Where:** plist lines 10 and 15, `archive.py:1` (`#!/usr/bin/env python3` via mise shims), `archive.py:81`, `archive.py:134`, `archive.py:315`.
- **Needs:** Full Disk Access (reads `chat.db`, `Attachments`, the AddressBook database, `~/Documents`), Automation of Contacts (`osascript`), and for recovery Accessibility plus Automation of System Events.
- **Inference:** launchd attributes these to the program it starts, which resolves to mise's Python 3.14 install. Full Disk Access cannot be granted from a prompt and must be added by hand. A Python patch upgrade changes the binary path and may drop the grants; the job then fails at 4 AM with only a log line. Contacts.app is launched on every run to answer the query.
- **Remedy:** Prove it on the mini before relying on it: one `launchctl kickstart` of the agent with the screen locked, then read the log. Reduce the surface by dropping GUI recovery from the scheduled path (F3). Consider reading list membership from the AddressBook database the script already opens, which removes the Automation grant and the Contacts launch.
- **Validation:** `launchctl kickstart -p gui/$(id -u)/net.aaroncurry.motherbox.messages-archive`, then the log shows a published path; repeat after a `mise upgrade python`.

### F9. Applying chezmoi starts a full export immediately, and reloading kills one in flight — Low

- **Where:** plist lines 19-20 (`RunAtLoad`), `scripts/utils/launchagents.sh:44` (`bootout`).
- **Effect:** The first `chezmoi apply` on the mini runs the job at once, permission prompts included. Any later plist change boots out a running export; Python gets `SIGTERM` and skips cleanup, leaving a `tmp…` export in the archive folder and a full `chat.db` copy in the temp directory.
- **Basis:** Code.
- **Remedy:** Acceptable if expected; the docs already say to watch the first launch. Clean stale `tmp*` staging directories at the start of each run.

### F10. "Portable" HTML shows broken images in Chrome — Low

- **Where:** `archive.py:46` (`-c clone`), `docs/apps-notes.md:196-197` (recommends Chrome).
- **Evidence:** `clone` copies without converting (exporter help). The November archive holds 7 `.heic` files out of 42. **Inference:** Chrome does not display HEIC; Safari does.
- **Remedy:** Either keep originals and document Safari, or use `-c basic` (HEIC to JPEG) and accept losing the originals. Keeping originals suits an archive better.

### F11. Index and usability gaps — Low

- **Evidence:** The exporter always writes an `orphaned.html`, empty under a filter (8 KB, zero messages in the fixture). `archive.py:244` treats it as a transcript, so it is listed under "All transcripts" and present in the real November folder. The "12 transcripts" count includes it: 11 conversations plus one empty page.
- **Code:** There is no index above the month level; finding one person across time means opening each month. Docs tell the reader to drag a folder onto Chrome rather than open `index.html`.
- **Remedy:** Delete an empty `orphaned.html` before indexing. Write a root `index.html` linking the months.

### F12. Leftover pilot material — Low

- `backup-jim.sh`, `pilot-month.py`, `PILOT_NAMES`, `--compare-names`, and the `Pilot/` fallback at `archive.py:205-206` are superseded by the Contacts-list design. `PILOT_NAMES` (`archive.py:23`) and `backup-jim.sh:4` disagree on one surname.
- `backup-jim.sh` exports through today rather than yesterday and writes straight into the archive root. Four older export folders and a 48 MB `Pilot/2026-11` duplicate sit in the root now (**Evidence**, names not inspected).
- **Remedy:** Delete the scripts and pilot code paths. Removing the leftover folders is the owner's call.

## What is right

Verified in the synthetic tests unless marked otherwise:

- **Date range.** The exporter's `-e` bound includes a message at exactly midnight despite its help text, so the one-nanosecond nudge at `archive.py:91` is necessary and correct. `TZ` is honored: a message at 23:30 Chicago on Nov 30 is in November, one at 23:30 on Oct 31 is not.
- **One copy per group.** A group chat exports once, as its own file, and is linked from each listed member.
- **Atomic publish.** A failed run leaves the previous month untouched and no debris in the root (T1, T4).
- **Empty month.** A month with no messages yet publishes an empty index without error (T6).
- **Snapshot.** Exporting from a `sqlite3` backup rather than the live database is sound.
- **Cadence.** The two-day gate with daily launchd checks retries failures the next day and catches up after downtime (**Code**).

## Simplest credible architecture

Keep: Contacts list selection, database snapshot, `imessage-exporter` to HTML, monthly folders, stage then atomic rename, the every-other-day gate, the people index.

Change one rule: **publish what exists, record what is missing, never shrink.**

| Today | Simplest credible |
|---|---|
| Abort unless every attachment is present | Publish; write `MISSING.txt`; retry while the month is open |
| GUI scripting inside the 4 AM job | Manual tool only |
| Prior-copy recovery by local row ID | Recovery by `attachment.guid`, or dropped if the mini rarely lacks files |
| Replace the old month unconditionally | Replace only if the new export is a superset; otherwise keep both and report |
| Month frozen at first run after month end | Previous month rebuilt through the 7th |
| Abort on an unmatched person | Warn, continue |
| Completeness from HTML regex | Completeness from database counts against files |
| Failure visible only in a log | Staleness line in `motherbox-status` |
| Two Macs writing one iCloud folder | Mini is the only scheduled writer |
| Pilot scripts and flags | Removed |

This removes the second export pass, the second snapshot, the launchd-time Accessibility requirement, and roughly a third of `archive.py`. It leaves the Live Photo path fix (`archive.py:103-107`) as the only snapshot rewrite.

## Open questions to settle on the mini before approving deployment

1. Does the mini share the laptop's iCloud Documents? (`xattr -l ~/Documents`.) If yes, F5 applies as written.
2. How many attachments from the last 60 days are actually absent on the mini? A count of `attachment` rows whose file is missing answers whether recovery matters at all. No conversation content is needed for this.
3. Does a kickstarted run from launchd, with the screen locked, get through Contacts, `chat.db` and the Documents write? This is the one test that proves F8 either way.
4. Is "Keep Messages" set to Forever on every device? If not, F1 is certain rather than possible.
5. Is the archive folder covered by a backup that is not iCloud sync?

## Suggested order of work

1. F1 never-shrink check and F2 publish-with-gaps plus status alert. These make the job safe to leave alone.
2. F3: fix the recovery key, move GUI scripting out of the scheduled path.
3. F5: single writer, staging location.
4. Answer the open questions on the mini, then deploy.
5. F4, F6, F7, then the low items.
