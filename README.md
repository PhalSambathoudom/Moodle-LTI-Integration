# ExamConnect

Web exams (HTML + CSS + JS) launched from Moodle, or any LTI 1.3 LMS.
**The exam is created in the LMS. The website only hosts it.**

## What's inside

| Folder | Purpose |
|---|---|
| `docker/` | Moodle 4.5 + CodeRunner, MySQL, Jobe (Docker Compose) |
| `moodle-adapter/` | Moodle plugin `local_examconnect`: exam files, tests, submissions as zip |
| `tool/` | The exam website (Node, LTI 1.3, no database) |
| `demo-files/` | Sample starter files and tests |
| `docs/` | Diagrams and full demo notes |
| `start-demo.bat` | Starts everything and fixes the IP |

## Requirements

Docker Desktop, Node.js 18+

## Setup

**1. Start Moodle** (CodeRunner is already included)
```bash
cd docker
copy .env.example .env      # set your passwords
docker compose up -d --build
```
Open http://localhost:8080 and finish the install.
In CodeRunner settings, set the Jobe server to `jobe` (see `docker/README_CONFIGURATION_JOBE.md`).

**2. Let Moodle call the website**: add to `/var/www/html/config.php` in `moodle_app`:
```php
$CFG->curlsecurityblockedhosts = '';
$CFG->curlsecurityallowedport = '';
```

**3. Install the Adapter**
```bash
docker cp moodle-adapter/examconnect moodle_app:/var/www/html/local/examconnect
docker exec moodle_app chown -R www-data:www-data /var/www/html/local/examconnect
```
Then open **Site administration → Notifications**.

**4. Create the bot for the Adapter**
- Enable **Web services** and the **REST** protocol
- Create user `examconnect_bot` with a system role that has `webservice/rest:use` and `local/examconnect:submit`
- Authorise it on the **ExamConnect** service and create a token

**5. Start the website**
```bash
cd tool
npm install
copy config.example.json config.json   # set toolUrl (http://<IP>:3000) and the bot token
npm start
```
Check that it shows `Adapter ...: OK`. Keep this window open.

**6. Connect the website to Moodle**
- **Site administration → Plugins → External tool → Manage tools**: paste `http://<IP>:3000/register`, then activate **Web Exam**
- Adapter setting **Web exam tool URL**: `http://<IP>:3000`

## Create an exam

Add a **Web Exam** activity as usual (Launch container: **Existing window**). The Adapter adds two pages under **More**:
- **Exam files and tests**: starter files, self-check tests and time limit (examples in `demo-files/`)
- **Web exam submissions**: view students' code or **Download all** as a zip

## Run it again (e.g. after the Wi-Fi changes)

Double-click `start-demo.bat`.

## Tests

```bash
cd tool && npm test
```

## Credits

Built on [Moodle](https://moodle.org), [CodeRunner](https://github.com/trampgeek/moodle-qtype_coderunner) and [Jobe](https://github.com/trampgeek/jobe) (GPL).