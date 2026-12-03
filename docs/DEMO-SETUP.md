# Demo day checklist (Windows laptop, Moodle in Docker)

Do this **the evening before** if you can, then only steps 1 and 7 on the day.
Replace `172.23.4.208` with your laptop's Wi-Fi IP (run `ipconfig`) everywhere.

## 1. Check the IP
- `ipconfig` → "Wireless LAN adapter Wi-Fi" → IPv4 Address.
- If it changed since Moodle was installed, follow "If the Wi-Fi/IP changes" in README.md first.

## 2. Put the adapter into Moodle (Docker)
```powershell
docker ps                                   # find the Moodle container name, e.g. moodle-web
docker exec moodle-web rm -rf /var/www/html/local/examconnect
docker cp moodle-adapter\examconnect moodle-web:/var/www/html/local/examconnect
```
(The path inside the container may be `/var/www/html` or `/bitnami/moodle`. Look for the folder that has `config.php`.)

Open Moodle → **Site administration → Notifications → Upgrade Moodle database now**.
Then follow README Part 1: bot user, role (2 permissions), ExamConnect service, token, and the **HTTP security** change (remove `172.16.0.0/12`, add port `3000`).

## 3. Start the tool
```powershell
cd tool
npm install
npm test            # must end with: # pass 23 / # fail 0
copy config.example.json config.json
notepad config.json # toolUrl = http://172.23.4.208:3000 ; Moodle address + token under "submit"
npm start
```
The window must show `Adapter http://172.23.4.208:8080: OK`. If not, read the message: it says what to fix.

## 4. Windows Firewall
The first time `npm start` runs, Windows asks about Node.js: tick **Private networks** and allow.
If you missed it: Windows Security → Firewall → Allow an app → Node.js → Private ✔.
(Without this, the second laptop and Moodle in Docker can't open the exam.)

## 5. Register the tool (once)
Moodle → Site administration → Plugins → External tool → Manage tools → Tool URL `http://172.23.4.208:3000/register` → **Add LTI Advantage** → **Activate**.

## 6. Create the two demo exams (teacher account)
Follow "Demo script → Before the demo" in README.md:
- **Exam A: LTI only**: custom parameters `adapter=off` and `duration=45`, Accept grades on.
- **Exam B: LTI + adapter**: More → **Exam files and tests**: upload the 3 files, add 2 tests, 30 minutes.

## 7. Dry run (10 minutes, on the day)
- [ ] Teacher opens Exam A → red badge. Exam B → green badge, 3 files, 2 tests.
- [ ] Student (second laptop or private window) opens Exam B → Run preview → Check 2/2 → Submit.
- [ ] Teacher: More → Web exam submissions → View, Download all (zip).
- [ ] Student opens Exam A → Submit → teacher sees the code in Gradebook → User report → Feedback.
- [ ] Use a **different student** for the live demo than for the dry run, or delete the dry-run answers, so the counters start at attempt 1.

## If something breaks during the demo
| You see | Do |
|---|---|
| Exam page doesn't open on the second laptop | Firewall (step 4), or both laptops aren't on the same Wi-Fi. |
| `Adapter …: ERROR` in the tool window | Read the message; most often the token or the Moodle address in `config.json`. |
| Student sees blank files on Exam B | The files weren't saved on Exam files and tests, or the adapter line isn't OK. |
| Anything else | The tool's `/admin?key=…` page and README Troubleshooting. |
