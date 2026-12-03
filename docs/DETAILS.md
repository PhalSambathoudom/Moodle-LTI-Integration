# ExamConnect v1.4 — web exam tool + LMS adapter

**The exam is created inside the LMS. Our website only hosts it.**

This replaces Adapter v0.2 and ExamConnect v1.0–v1.3. It has two parts:

| Folder | What it is | Runs where |
|---|---|---|
| `tool/` | The **Web Exam** website. It hosts the exam the teacher created in the LMS (editor, preview, Check, Submit). It's an LTI 1.3 tool, so **any LMS that supports LTI 1.3** can launch it (Moodle, Canvas, Open edX, Blackboard, Brightspace, Sakai). Teachers never create exams here. | Node.js on your laptop or a server |
| `moodle-adapter/examconnect/` | The **Moodle adapter** (`local_examconnect`). Adds an **"Exam files and tests"** page to the exam activity in Moodle (starter files, self-check tests, time limit, SEB), gives those to our website at launch, receives submitted code and stores it in Moodle, and gives teachers "Web exam submissions" with "Download all (zip)". | Inside Moodle (`local/examconnect`) |

## How it fits together

```
 TEACHER — inside the LMS                        STUDENT — inside the LMS
   Add activity → External tool → Web Exam          opens the exam activity
   • name           = exam title                              │
   • description    = instructions                            │ LTI 1.3 launch (signed:
   • custom params  = settings (any LMS)                      │ who the student is + the
   • Moodle: "Exam files and tests" page                      │ activity's name, description,
     = starter files, tests, time limit, SEB                  │ custom parameters)
                                                              ▼
                                    OUR WEBSITE — only hosts the exam
                                    • reads the exam from the launch
                                    • Moodle: loads files + tests from the adapter
                                    • editor, preview, Check (in the browser), Submit
                                                              │ Submit
                                                              ▼
        Route back picked AUTOMATICALLY from what the LMS says it supports
        ├─ moodle → Moodle adapter installed → "Web exam submissions" page + zip
        ├─ canvas → Canvas + grade service → real submission in SpeedGrader
        ├─ ags    → any LMS with the LTI grade service → marked Submitted,
        │           code in the grade comment
        └─ none   → LMS gave no grade service → teacher and students are warned
```

### Where each part of the exam comes from

| Exam part | Any LMS (standard LTI) | Moodle with the adapter |
|---|---|---|
| Title | Activity name | Activity name |
| Instructions | Activity description | Activity description |
| Time limit, SEB, exam type, resubmit | Custom parameters: `duration=60`, `require_seb=1`, `type=text`, `allow_resubmit=0` | **Exam files and tests** page (custom parameters also work) |
| Ignore the adapter for one activity | — | Custom parameter `adapter=off` (used in the demo to show plain LTI) |
| Starter files | Blank `index.html`, `style.css`, `script.js` | Uploaded on **Exam files and tests** |
| Self-check tests | None | Written on **Exam files and tests** |

The LMS must send the activity description in the launch (Moodle does; it's an optional LTI field, so check other LMSs).

**Works on any LMS, set up the same way everywhere:** the LMS admin registers one URL (`/register`). Nothing has to be installed in the LMS. LTI 1.3 has no standard for handing student *files* back, so the tool reads what each LMS supports and picks the best way back by itself:

| What the LMS tells us | Route | Answer arrives as | Zip for teacher | "Submitted" mark |
|---|---|---|---|---|
| Moodle, with our optional adapter | `moodle` | All files, stored in Moodle | ✅ | ❌ |
| Canvas, with the grade service | `canvas` | Real submission in SpeedGrader | ❌ | ✅ |
| Any LMS with the grade service (Moodle without the adapter, Open edX, Blackboard, Brightspace…) | `ags` | Code in the grade comment | ❌ | ✅ |
| No grade service | `none` | Nothing: teacher and students are warned | ❌ | ❌ |

The signals the tool reads: the LMS's product family (sent during registration), the grade-service permissions it granted, the grade column in each launch, and the content types it accepts back. When the teacher opens the exam activity, our website shows a **teacher preview**: exactly what students will see, where the exam was loaded from, and a **"What this LMS can receive"** panel. When a route needs a grade column, the teacher turns on grade sync in the LMS activity (Moodle: Privacy → Accept grades from the tool; Canvas: give the assignment points).

**The Moodle adapter is optional.** Without it, Moodle works like any other LMS (`ags`). With it, Moodle teachers get a proper submissions page and the zip download.

**Check vs Submit:** Check runs the teacher's self-check tests in the student's own browser, so it puts no load on the server. Only Submit contacts the server.

**No database:** The exam lives in the LMS. Answers live in the LMS. The tool keeps only its key and its LMS registrations in `tool/data/`.

## What's new in 1.4 (quality release)

Nothing changes in how you set it up. 1.4 fixes bugs found in a full test pass:

- **Autosave works across reopening.** A student who closes the exam and opens it again from Moodle gets their code back and the timer keeps running (before, both reset).
- **"Resubmitting off" is enforced by Moodle itself.** The exam page locks after the first submit, and the adapter refuses a second answer even if someone bypasses the page.
- **Duplicating or backing up an exam activity copies its files, tests and settings.** Deleting the activity or the course deletes its answers.
- **Attempt numbers can't collide** when a student double-clicks Submit (a database rule guarantees it).
- **Same file-name rules in the website and in Moodle** (Khmer and spaces allowed; `../`, `:` `*` `?` `<>` `|`, duplicates refused).
- **Clear error messages** instead of raw Moodle errors: wrong token, wrong Moodle address (`wwwroot`), adapter missing, answer too large, already submitted.
- The tool **checks the adapter when it starts** and prints `Adapter http://…: OK` (or what's wrong).
- `sessionSecret` is generated automatically, so logins survive restarting the tool.
- Works on Node 18.17, 20 and 22. `npm test` runs 23 automatic checks.

---

## Part 1 — Moodle adapter

1. **Remove the old v0.2 folder first.** Delete the old adapter folder from Moodle's `local/` folder (e.g. `local/examconnect`).
2. Copy `moodle-adapter/examconnect` to `<moodle>/local/examconnect`.
3. Moodle → **Site administration → Notifications → Upgrade Moodle database now**.
   - Already installed v1.0–v1.3? Replace the folder and run the upgrade the same way; saved answers are kept.
   - Moodle then shows one new setting, **Web exam tool URL** (optional). Put the tool address, e.g. `http://172.23.4.208:3000`, so "Exam files and tests" appears only on Web Exam activities. Leave it empty to show it on every External tool activity.

### Service account (the tool uses it to deliver answers)

The new adapter needs only **2 permissions**, not 6. (The same permission lets the tool read the exam from Moodle.)

1. **Site administration → General → Advanced features**: tick **Enable web services**, then save.
2. **Site administration → Server → Web services → Manage protocols**: enable **REST**.
3. **Site administration → Users → Add a new user**: username `examconnect_bot`, any strong password, any email.
4. **Site administration → Users → Permissions → Define roles → Add a new role**:
   - Short name `examconnectbot`, full name "ExamConnect bot", context types: **System** only.
   - Allow **`webservice/rest:use`** and **`local/examconnect:submit`**. Leave everything else unset.
5. **Site administration → Users → Permissions → Assign system roles → ExamConnect bot**: add `examconnect_bot`.
6. **Site administration → Server → Web services → External services → ExamConnect → Authorised users**: add `examconnect_bot`. (The adapter creates the "ExamConnect" service for you.)
7. **Site administration → Server → Web services → Manage tokens → Create token**: user `examconnect_bot`, service **ExamConnect**. Copy the token.

### Test the adapter (PowerShell)

Use the **same address as Moodle's `wwwroot`**. If you use `localhost` while Moodle is set to the IP, Moodle answers with a redirect page.

```powershell
curl.exe -s "http://172.23.4.208:8080/webservice/rest/server.php" -d "wstoken=YOUR_TOKEN&wsfunction=local_examconnect_ping&moodlewsrestformat=json"
```
You should get: `{"ok":true,"site":"http://172.23.4.208:8080","adapterversion":"1.4","username":"examconnect_bot"}`

### ⚠️ Let Moodle reach the tool (required)

By default, Moodle blocks its own server from calling private IPs and ports other than 80/443. Without this change, adding an exam fails with an error like `fix_jwks_alg(): Argument #1 ($jwks) must be of type array, null given`.

**Site administration → General → Security → HTTP security**:
- **cURL blocked hosts list**: remove the line that covers your tool's IP. For `172.23.4.208` that's `172.16.0.0/12`. If you use `192.168.x.x`, remove `192.168.0.0/16`.
- **cURL allowed ports list**: add `3000` (keep `443` and `80`).

---

## Part 2 — Web Exam tool

Needs Node.js 18.17 or newer (20 or 22 recommended). Run `npm test` once after `npm install`: it should end with `# pass 23` and `# fail 0`.

```powershell
cd tool
npm install
copy config.example.json config.json
```

Edit `config.json`:
- `toolUrl`: the address of **your laptop** plus port 3000, e.g. `http://172.23.4.208:3000`. Both students' browsers and Moodle must be able to reach it, so don't use `localhost`.
- `sessionSecret`: leave it as it is. The tool generates one and keeps it in `tool/data/session-secret.txt`.
- `adminKey`: any secret. Open `http://<tool>/admin?key=<adminKey>` to see every connected LMS and how its answers get back.
- `submit`: **only for the Moodle adapter.** The key is Moodle's address (its `wwwroot`, exactly); paste the bot token into `token`. Leave `submit` empty (`{}`) to use Moodle without the adapter. Every LMS not listed here is handled automatically. You can still force a route for an LMS with `{"type": "ags"}` or `{"type": "canvas"}`.

```powershell
npm start
```
The window shows the tool's URLs and one line per adapter, for example `Adapter http://172.23.4.208:8080: OK (adapter 1.4, bot "examconnect_bot")`. If that line shows an error, fix it before the demo (see Troubleshooting). You can also open `http://172.23.4.208:3000/health` in a browser.

### Register the tool in Moodle (dynamic registration, about 1 minute)

1. **Site administration → Plugins → Activity modules → External tool → Manage tools**.
2. In **Tool URL**, paste `http://172.23.4.208:3000/register`, then click **Add LTI Advantage**.
3. The tool registers itself, and the popup says "Web Exam is registered".
4. The tool card shows **Pending**. Click **Activate**.
5. Optional: open the tool's settings (gear icon) and set **Tool configuration usage** to "Show in activity chooser and as a preconfigured tool".

If an LMS has no dynamic registration, open `http://<tool>/lti/setup` to see the URLs to paste. Then add the LMS to `platforms` in `config.json` (copy the shape from `tool/data/registrations.json`).

---

## Demo script (PoC for the teacher): without and with the adapter

The point of the demo: **LTI alone can launch the exam website from any LMS, but it can't move files. The adapter adds the file paths.** You show the same exam twice in the same course.

### Before the demo (teacher account, in Moodle)
1. **Exam A: LTI only.** Add an activity → External tool → Web Exam.
   - Name `Exam A: LTI only`; description = the instructions.
   - **Show more… → Custom parameters:** `adapter=off` and `duration=45` (one per line). `adapter=off` makes this activity behave exactly like plain LTI on any LMS.
   - **Privacy → Accept grades from the tool: on.** Without the adapter, the grade service is the only way back.
2. **Exam B: LTI + adapter.** Add another External tool activity → Web Exam.
   - Name `Exam B: LTI + adapter`; the same description.
   - Open it → **More → Exam files and tests**: upload `index.html`, `style.css`, `script.js` from `demo-files/exam-b-starter/`, add the 2 self-check tests from `demo-files/exam-b-tests.md` (copy-paste), set a 30-minute limit.

Step-by-step setup for your own laptop (Windows + Moodle in Docker): **DEMO-SETUP.md**.

### During the demo
| Step | Exam A (LTI only) | Exam B (LTI + adapter) |
|---|---|---|
| Teacher opens the exam (teacher preview) | Red badge "LTI only" and the list of what's missing | Green badge "LTI + adapter", 3 files, 2 tests |
| Student opens the exam (second laptop) | Blank files; Check says there are no tests | Teacher's files; Check shows 2 / 2 passed |
| Student writes code, uses Run preview and the Console | Works | Works |
| Student submits | Answer goes through the LTI grade service | Answer goes through the adapter |
| Teacher looks for the answer | Gradebook → User report → code as "Feedback" text, no files, no zip | **More → Web exam submissions** → View, **Download all (zip)** |

Close with `/admin?key=…` (connected LMSs) to show that the website itself is LMS-independent: any LMS that speaks LTI 1.3 can launch it, and Moodle additionally gets the adapter.

The picture `why-adapter.png` shows these three steps side by side.

### SEB on/off (optional)
Tick "Require Safe Exam Browser" on Exam B's **Exam files and tests**. A normal browser is refused, and SEB opens it. (This is a light check; full lockdown also uses SEB's Config Key.)

## If the Wi-Fi/IP changes

Run `ipconfig`, then update:
1. Moodle's `config.php` (`wwwroot` / fallback IP), as before.
2. `tool/config.json`: `toolUrl`, and the Moodle address used as the key in `submit` and in `restUrl`.
3. Moodle → Manage tools → Web Exam settings: change every `http://OLD-IP:3000/...` URL. Re-registering also works, but delete the old tool first.
4. Delete `tool/data/registrations.json` if you re-register.
5. Check that the new IP is not in Moodle's cURL blocked hosts list.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `fix_jwks_alg() ... null given` when adding an exam | Moodle can't reach the tool. See "Let Moodle reach the tool" above. |
| "This LMS is not registered with the tool" | The issuer must match Moodle's `wwwroot` exactly (http vs https, IP vs name). Register again. |
| "This student is not enrolled in the course of this exam" | Enrol the student in the course that contains the exam activity. |
| Submit says `invalidtoken` | Wrong token in `config.json`, or the token wasn't created for the **ExamConnect** service. |
| Monaco editor doesn't appear | The page falls back to a plain text editor after 6 seconds, so the exam still works. Monaco is served by the tool itself (no internet needed); run `npm install` again. |
| Student sees "This exam has no grade column in the LMS" | Only when answers go back through the grade service. Teacher: in the activity settings turn on grade sync (Moodle: Privacy → Accept grades from the tool; Canvas: give the assignment points). |
| "Exam files and tests" is missing from the activity's More menu | Only editing teachers and managers see it. If the adapter setting **Web exam tool URL** is filled in, it must match the start of the tool's URL. |
| Students get blank files | No starter files were uploaded on **Exam files and tests**, or the tool has no adapter token for this Moodle (`submit` in `config.json`). |
| Setup panel says "No way back" | Ask the LMS admin to turn on the LTI grade service (AGS) for the tool, or (Moodle) install the adapter. |
| Session expired | Students reopen the exam from Moodle in the same browser. Their work and the timer are kept (autosave), and "Download copy" gives a backup file. Autosave is per browser: on another computer the student starts again. |
| Start-up or Submit says "Moodle redirected the request" | The Moodle address in `config.json` (`submit` key and `restUrl`) must be exactly Moodle's `wwwroot`, e.g. `http://172.23.4.208:8080`, not `localhost`. |
| Start-up says the adapter "is not installed" / "service not available" | Install the adapter and run the Moodle upgrade; check the ExamConnect service is enabled and the bot is an authorised user. |
| "You have already submitted this exam" | Resubmitting is off on **Exam files and tests**. Turn it on there to allow more attempts. |
| "The answer is too large" | Answers are limited to 2 MB, 50 files. Remove pasted images or big data. |
| Port 3000 is already in use | Another copy of the tool is running. Close it, or change `port` in `config.json` (and the port in `toolUrl`). |

## Security summary

- Launches are verified with the LMS's public keys (signature, issuer, audience, deployment, one-time nonce, signed state with 10-minute expiry).
- Only teachers (LTI Instructor or Admin roles) can create exams.
- Students get a 6-hour signed session that is tied to their LMS user, course and exam.
- File names are validated in the website and again in Moodle (no `../`, no duplicates). Answers are capped at 2 MB and 50 files.
- "Resubmitting off" is enforced in Moodle, not only on the page.
- The adapter checks the bot's permission, that the course and user exist, and that the user is enrolled.
- Teachers see answers only in courses where they have `local/examconnect:viewsubmissions`. The adapter has a Moodle privacy provider (export and delete).
- The tool has no database. Its private key is in `tool/data/tool-key.json`; keep it private.

## Tested

**v1.4 test pass (automatic, repeatable):**
- `tool/` — `npm test`: 23 checks (launch security, every route, file rules, errors, restart), passing on Node 18, 20 and 22, and from a clean install.
- `moodle-adapter/tests/cli_adapter_test.php`: 50 checks against a real Moodle 4.5 — permissions, tokens, enrolment, file rules, resubmit off, 6 parallel submits, duplicate activity, privacy export/delete, delete cleanup. Passing on **MariaDB (fresh install)** and **PostgreSQL (upgraded from v1.3)**. Run with `MOODLE_DIR=/path/to/moodle php cli_adapter_test.php` (test server only: it creates courses and users).
- Browser walkthrough in Chrome: 37 checks (teacher setup page, teacher preview badges, student web exam with Run/Console/Check/Submit, autosave and timer after reopening, time up, text exam locked after submitting, SEB refusal, LTI-only exam, permissions, submissions page, View and zip).

Earlier tests, on Moodle 4.5 (PHP 8.3, PostgreSQL), with Node 22 and Chrome:
- Dynamic registration
- Teacher creates the exam inside Moodle: activity name + description, then **Exam files and tests** (settings, 3 uploaded starter files, 2 tests). Tested in the browser, including reopening the saved page.
- Two activities side by side: `adapter=off` (LTI only: blank files, no tests, answer as gradebook feedback) and adapter (files, tests, submissions page + zip). Tested with student and teacher views in the browser.
- Console panel shows `console.log` output and errors from the student's page
- Student launch loads exactly that exam (title, instructions, files, tests, time limit). The tests pass in the browser on a correct answer, and Submit lands in Moodle.
- Teacher preview shows where the exam came from and what the LMS can receive; Submit is disabled for teachers
- Without the adapter: the exam comes from the name, description and custom parameters (`duration=45`), with blank starter files
- Upgrade from v1.0/v1.1 creates the new table; the database matches a fresh install
- Student launches and submits, with resubmits counted as attempts
- Teacher page, view page and zip download (students are blocked from these pages)
- Text-answer exams
- Generic AGS connector (answer stored as grade feedback, including a resubmit within one second)
- Automatic routes: Moodle with adapter → `moodle`; Moodle without adapter → `ags`, with the grade column created automatically; an exam without a grade column → warning, and Submit is refused cleanly; registration saves the LMS family and granted permissions
- Route choice for Canvas, Open edX and an LMS without the grade service, checked with simulated launches
- Replayed launches, fake tokens and path-traversal file names are all rejected

Canvas was **not** tested live. Its connector follows Canvas's documented LTI submission extension.
