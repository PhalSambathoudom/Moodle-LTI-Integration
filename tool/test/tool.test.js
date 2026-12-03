// End-to-end tests of the web exam tool against a fake LMS. Run: npm test
// Uses only Node's built-in test runner. Set NODE_BIN to run the tool on another Node version.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { startMockLms } = require('./mock-lms');

const ROOT = path.join(__dirname, '..');
const NODE = process.env.NODE_BIN || process.execPath;
const LMS_PORT = 39101;
const AGS = 'https://purl.imsglobal.org/spec/lti-ags/claim/endpoint';
const CUSTOM = 'https://purl.imsglobal.org/spec/lti/claim/custom';
const ROLES = 'https://purl.imsglobal.org/spec/lti/claim/roles';
const INSTRUCTOR = ['http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor'];
const SCORE = 'https://purl.imsglobal.org/spec/lti-ags/scope/score';

let lms;
const tools = {};

function startTool(name, port, configExtra = {}, { dataDir, expectFail } = {}) {
  const dir = dataDir || fs.mkdtempSync(path.join(os.tmpdir(), `ecx-${name}-`));
  const cfgFile = path.join(dir, 'config.json');
  const config = {
    toolUrl: `http://127.0.0.1:${port}`, port, adminKey: 'admin-key',
    platforms: [{ issuer: lms.base, clientId: lms.state.clientId, deploymentIds: [lms.state.deploymentId],
      authLoginUrl: `${lms.base}/auth`, authTokenUrl: `${lms.base}/token`, jwksUrl: `${lms.base}/certs`, family: 'moodle' }],
    submit: {},
    ...configExtra,
  };
  fs.writeFileSync(cfgFile, typeof configExtra === 'string' ? configExtra : JSON.stringify(config));
  return new Promise((resolve) => {
    const child = spawn(NODE, ['server.js'], { cwd: ROOT, env: { ...process.env, EXAMCONNECT_CONFIG: cfgFile, EXAMCONNECT_DATA: dir } });
    let out = '';
    const done = (ok) => resolve({ child, out: () => out, url: `http://127.0.0.1:${port}`, dir, cfgFile, ok });
    child.stdout.on('data', (d) => { out += d; if (/running on port/.test(out) && !expectFail) setTimeout(() => done(true), 300); });
    child.stderr.on('data', (d) => { out += d; });
    child.on('exit', () => done(false));
  });
}

async function stop(t) {
  if (t && t.child.exitCode === null) { t.child.kill(); await new Promise((r) => t.child.on('exit', r)); }
}

// Plays the browser between the LMS and the tool: login initiation -> LMS auth -> launch.
async function launch(tool, { claims = {}, opts = {}, headers = {}, mutate } = {}) {
  const login = await fetch(`${tool.url}/lti/login?${new URLSearchParams({ iss: lms.base, login_hint: '4', client_id: lms.state.clientId, lti_message_hint: 'x' })}`, { redirect: 'manual' });
  assert.equal(login.status, 302, 'login initiation redirects to the LMS');
  const loc = new URL(login.headers.get('location'));
  const p = Object.fromEntries(loc.searchParams);
  let idToken = await lms.launchToken(claims, { nonce: p.nonce, ...opts });
  let st = p.state;
  if (mutate) ({ idToken, st } = mutate({ idToken, st }));
  const res = await fetch(`${tool.url}/lti/launch`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams({ id_token: idToken, state: st }),
  });
  const html = await res.text();
  const m = html.match(/<script id="boot" type="application\/json">([\s\S]*?)<\/script>/);
  return { status: res.status, html, boot: m ? JSON.parse(m[1]) : null, idToken, state: st, params: p };
}

async function submit(tool, session, body) {
  const res = await fetch(`${tool.url}/api/submit`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session}` }, body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

const agsClaim = (id = 'li1') => ({ [AGS]: { lineitem: `${lms.base}/lineitems/${id}`, scope: [SCORE] } });

test.before(async () => {
  lms = await startMockLms(LMS_PORT);
  tools.plain = await startTool('plain', 39102);
  tools.adapter = await startTool('adapter', 39103, {
    submit: { [`http://127.0.0.1:${LMS_PORT}`]: { type: 'moodle', restUrl: `http://127.0.0.1:${LMS_PORT}/webservice/rest/server.php`, token: 'bot-token' } },
  });
  assert.ok(tools.plain.ok, tools.plain.out());
  assert.ok(tools.adapter.ok, tools.adapter.out());
});
test.after(async () => { await stop(tools.plain); await stop(tools.adapter); await lms.close(); });

test('startup: health, version and adapter check', async () => {
  const h = await (await fetch(`${tools.adapter.url}/health`)).json();
  assert.equal(h.ok, true);
  assert.match(h.version, /^\d+\.\d+\.\d+$/);
  assert.match(tools.adapter.out(), /Adapter http:\/\/127\.0\.0\.1:39101: OK/);
  const jwks = await (await fetch(`${tools.plain.url}/.well-known/jwks.json`)).json();
  assert.equal(jwks.keys.length, 1);
  assert.equal(jwks.keys[0].d, undefined, 'private key never published');
  const res = await fetch(`${tools.plain.url}/health`);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
});

test('login: rejects unknown LMS and missing parameters', async () => {
  let r = await fetch(`${tools.plain.url}/lti/login?iss=http://evil.example&login_hint=1`, { redirect: 'manual' });
  assert.equal(r.status, 401);
  assert.match(await r.text(), /not registered/);
  r = await fetch(`${tools.plain.url}/lti/login`, { redirect: 'manual' });
  assert.equal(r.status, 400);
});

test('login: redirect carries the OIDC parameters', async () => {
  const r = await fetch(`${tools.plain.url}/lti/login?${new URLSearchParams({ iss: lms.base, login_hint: '4', client_id: lms.state.clientId, lti_message_hint: 'hint' })}`, { redirect: 'manual' });
  const u = new URL(r.headers.get('location'));
  assert.equal(u.origin + u.pathname, `${lms.base}/auth`);
  for (const k of ['state', 'nonce']) assert.ok(u.searchParams.get(k));
  assert.equal(u.searchParams.get('client_id'), lms.state.clientId);
  assert.equal(u.searchParams.get('redirect_uri'), `${tools.plain.url}/lti/launch`);
  assert.equal(u.searchParams.get('response_mode'), 'form_post');
  assert.equal(u.searchParams.get('lti_message_hint'), 'hint');
});

test('launch (LTI only): exam comes from the launch; blank starter files', async () => {
  const r = await launch(tools.plain, { claims: { ...agsClaim(), [CUSTOM]: { duration: '45', require_seb: '0' } } });
  assert.equal(r.status, 200, r.html);
  const { exam, caps } = r.boot;
  assert.equal(exam.title, 'Midterm');
  assert.equal(exam.instructions, 'Build a page.');
  assert.equal(exam.durationMinutes, 45);
  assert.deepEqual(exam.files.map((f) => f.name), ['index.html', 'style.css', 'script.js']);
  assert.equal(exam.tests.length, 0);
  assert.equal(exam.mode, 'lti');
  assert.equal(caps.route, 'ags');
  assert.ok(!caps.problem);
});

test('launch: the save key is stable across relaunches, the session is not', async () => {
  const a = await launch(tools.plain, { claims: agsClaim() });
  const b = await launch(tools.plain, { claims: agsClaim() });
  assert.equal(a.boot.saveKey, b.boot.saveKey);
  assert.notEqual(a.boot.session, b.boot.session);
  const other = await launch(tools.plain, { claims: { ...agsClaim(), sub: '9' } });
  assert.notEqual(other.boot.saveKey, a.boot.saveKey, 'different student, different save key');
});

test('launch security: wrong audience, expired, wrong key, wrong deployment, garbage, tampered state', async () => {
  const now = Math.floor(Date.now() / 1000);
  let r = await launch(tools.plain, { opts: { aud: 'someone-else' } });
  assert.equal(r.status, 401);
  r = await launch(tools.plain, { opts: { iat: now - 1000, exp: now - 600 } });
  assert.equal(r.status, 401);
  assert.match(r.html, /expired/);
  r = await launch(tools.plain, { opts: { wrongKey: true } });
  assert.equal(r.status, 401);
  assert.match(r.html, /signature/);
  r = await launch(tools.plain, { opts: { deploymentId: 'dep-unknown' } });
  assert.equal(r.status, 401);
  assert.match(r.html, /Deployment/);
  r = await launch(tools.plain, { mutate: ({ st }) => ({ idToken: 'not.a.jwt', st }) });
  assert.equal(r.status, 400);
  r = await launch(tools.plain, { mutate: ({ idToken, st }) => ({ idToken, st: `${st.slice(0, -4)}AAAA` }) });
  assert.equal(r.status, 401);
  assert.match(r.html, /state/i);
});

test('launch security: a launch cannot be replayed', async () => {
  const r = await launch(tools.plain, { claims: agsClaim() });
  assert.equal(r.status, 200);
  const replay = await fetch(`${tools.plain.url}/lti/launch`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ id_token: r.idToken, state: r.state }),
  });
  assert.equal(replay.status, 401);
});

test('launch: LTI 1.1 messages and deep linking are refused politely', async () => {
  let r = await launch(tools.plain, { claims: { 'https://purl.imsglobal.org/spec/lti/claim/version': '1.1' } });
  assert.equal(r.status, 400);
  r = await launch(tools.plain, { claims: { 'https://purl.imsglobal.org/spec/lti/claim/message_type': 'LtiDeepLinkingRequest' } });
  assert.equal(r.status, 200);
  assert.match(r.html, /Create the exam in your LMS/);
});

test('launch (adapter): files, tests and settings come from Moodle', async () => {
  const before = lms.state.adapterCalls.length;
  const r = await launch(tools.adapter);
  assert.equal(r.status, 200, r.html);
  const { exam, caps } = r.boot;
  assert.equal(exam.mode, 'adapter');
  assert.deepEqual(exam.files.map((f) => f.name), ['index.html', 'my styles.css']);
  assert.equal(exam.tests.length, 1);
  assert.equal(exam.durationMinutes, 30);
  assert.equal(caps.route, 'moodle');
  const call = lms.state.adapterCalls.slice(before).find((c) => c.wsfunction === 'local_examconnect_get_exam');
  assert.deepEqual([call.courseid, call.resourcelinkid, call.userid], ['2', '5', '4']);
});

test('launch (adapter): adapter=off behaves like plain LTI', async () => {
  const r = await launch(tools.adapter, { claims: { ...agsClaim(), [CUSTOM]: { adapter: 'off' } } });
  assert.equal(r.boot.exam.mode, 'lti');
  assert.equal(r.boot.caps.route, 'ags');
  assert.equal(r.boot.exam.files[0].name, 'index.html');
});

test('launch (adapter): resubmit off + already submitted = locked page', async () => {
  const ex = lms.state.adapter.exam;
  Object.assign(ex, { allowresubmit: false, attempts: 1, lastsubmitted: 1764000000 });
  try {
    const r = await launch(tools.adapter);
    assert.equal(r.boot.locked, true);
    const teacher = await launch(tools.adapter, { claims: { [ROLES]: INSTRUCTOR } });
    assert.equal(teacher.boot.locked, false, 'teachers are never locked');
  } finally {
    Object.assign(ex, { allowresubmit: true, attempts: 0, lastsubmitted: 0 });
  }
});

test('launch (adapter): clear errors when Moodle is misconfigured', async () => {
  lms.state.adapter.mode = 'invalidtoken';
  let r = await launch(tools.adapter);
  assert.equal(r.status, 502);
  assert.match(r.html, /token/);
  lms.state.adapter.mode = 'html';
  r = await launch(tools.adapter);
  assert.match(r.html, /did not answer with JSON/);
  lms.state.adapter.mode = 'ok';
});

test('submit via adapter: files arrive; names with spaces are fine', async () => {
  const r = await launch(tools.adapter);
  const before = lms.state.adapterCalls.length;
  const s = await submit(tools.adapter, r.boot.session, { files: [{ name: 'index.html', content: '<h1>Hi</h1>' }, { name: 'my styles.css', content: 'h1{color:red}' }, { name: 'js/app.js', content: '' }] });
  assert.equal(s.status, 200, JSON.stringify(s.data));
  assert.equal(s.data.lms, 'moodle');
  const call = lms.state.adapterCalls.slice(before).find((c) => c.wsfunction === 'local_examconnect_submit');
  assert.equal(call.userid, '4');
  assert.deepEqual(JSON.parse(call.payload).map((f) => f.name), ['index.html', 'my styles.css', 'js/app.js']);
});

test('submit: bad file names, duplicates, too large, too many files', async () => {
  const r = await launch(tools.adapter);
  const bad = ['../x.html', '/etc/passwd', 'a\\b.js', 'c:x.js', 'a/../b', 'trail. ', '', 'x?.js'];
  for (const name of bad) {
    const s = await submit(tools.adapter, r.boot.session, { files: [{ name, content: 'x' }] });
    assert.equal(s.status, 400, `"${name}" must be refused`);
  }
  let s = await submit(tools.adapter, r.boot.session, { files: [{ name: 'a.js', content: '1' }, { name: 'a.js', content: '2' }] });
  assert.equal(s.status, 400);
  assert.match(s.data.error, /twice/);
  s = await submit(tools.adapter, r.boot.session, { files: [{ name: 'big.txt', content: 'é'.repeat(1100000) }] });
  assert.equal(s.status, 413, 'counted in bytes, not characters');
  s = await submit(tools.adapter, r.boot.session, { files: Array.from({ length: 51 }, (_, i) => ({ name: `f${i}.js`, content: '' })) });
  assert.equal(s.status, 400);
  s = await submit(tools.adapter, r.boot.session, { files: [{ name: 'ក្រុម.html', content: 'Khmer name' }] });
  assert.equal(s.status, 200, 'non-Latin names are allowed');
});

test('submit: sessions are required and teachers cannot submit', async () => {
  let s = await submit(tools.adapter, 'forged.token.value', { text: 'x' });
  assert.equal(s.status, 401);
  const t = await launch(tools.adapter, { claims: { [ROLES]: INSTRUCTOR } });
  s = await submit(tools.adapter, t.boot.session, { text: 'x' });
  assert.equal(s.status, 403);
  const bad = await fetch(`${tools.adapter.url}/api/submit`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t.boot.session}` }, body: '{bad json' });
  assert.equal(bad.status, 400);
});

test('submit via adapter: "already submitted" comes back as a clear 409', async () => {
  const r = await launch(tools.adapter);
  lms.state.adapter.mode = 'alreadysubmitted';
  try {
    const s = await submit(tools.adapter, r.boot.session, { text: 'again' });
    assert.equal(s.status, 409);
    assert.match(s.data.error, /already submitted/);
  } finally { lms.state.adapter.mode = 'ok'; }
});

test('submit via AGS: signed token request, score with the code as comment, 409 retry', async () => {
  lms.state.toolUrl = tools.plain.url;
  const r = await launch(tools.plain, { claims: agsClaim('li7') });
  lms.state.scoreStatusQueue.push(409);
  const s = await submit(tools.plain, r.boot.session, { files: [{ name: 'index.html', content: '<p>answer</p>' }] });
  assert.equal(s.status, 200, JSON.stringify(s.data));
  const score = lms.state.scores.at(-1);
  assert.equal(score.path, '/lineitems/li7/scores');
  assert.equal(score.type, 'application/vnd.ims.lis.v1.score+json');
  assert.equal(score.body.userId, '4');
  assert.equal(score.body.activityProgress, 'Submitted');
  assert.equal(score.body.gradingProgress, 'PendingManual');
  assert.match(score.body.comment, /===== index\.html =====\n<p>answer<\/p>/);
});

test('route none: no grade service = warning at launch, clean refusal on submit', async () => {
  const r = await launch(tools.plain);
  assert.equal(r.boot.caps.route, 'none');
  assert.ok(r.boot.caps.problem);
  const s = await submit(tools.plain, r.boot.session, { text: 'x' });
  assert.equal(s.status, 409);
});

test('requireSEB: refused in a normal browser, allowed in SEB and for teachers', async () => {
  const claims = { ...agsClaim(), [CUSTOM]: { require_seb: '1' } };
  let r = await launch(tools.plain, { claims });
  assert.equal(r.status, 403);
  r = await launch(tools.plain, { claims, headers: { 'User-Agent': 'Mozilla/5.0 SEB/3.7.1' } });
  assert.equal(r.status, 200);
  r = await launch(tools.plain, { claims: { ...claims, [ROLES]: INSTRUCTOR } });
  assert.equal(r.status, 200);
});

test('XSS: titles and descriptions cannot break out of the page', async () => {
  const evil = '</script><script>alert(1)</script>';
  const r = await launch(tools.plain, { claims: { 'https://purl.imsglobal.org/spec/lti/claim/resource_link': { id: '5', title: evil, description: evil } } });
  assert.equal(r.status, 200);
  assert.equal(r.boot.exam.title, evil, 'kept as data');
  assert.equal((r.html.match(/<script/g) || []).length, 2, 'no extra script tags in the page');
});

test('dynamic registration saves the LMS with its family and permissions', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecx-reg-'));
  const t = await startTool('reg', 39104, { platforms: [] }, { dataDir: dir });
  try {
    lms.state.family = 'canvas';
    const r = await fetch(`${t.url}/register?${new URLSearchParams({ openid_configuration: `${lms.base}/openid-configuration`, registration_token: 'tok' })}`);
    const html = await r.text();
    assert.equal(r.status, 200, html);
    assert.match(html, /org\.imsglobal\.lti\.close/);
    const reg = JSON.parse(fs.readFileSync(path.join(dir, 'registrations.json'), 'utf8'));
    assert.equal(reg[0].family, 'canvas');
    assert.deepEqual(reg[0].deploymentIds, ['dep-1']);
    assert.equal(lms.state.registrationBody.initiate_login_uri, `${t.url}/lti/login`);
    // Canvas + grade service → canvas route with the submission extension.
    lms.state.toolUrl = t.url;
    const l = await launch(t, { claims: agsClaim('c1') });
    assert.equal(l.boot.caps.route, 'canvas');
    const s = await submit(t, l.boot.session, { files: [{ name: 'index.html', content: '<b>x</b>' }] });
    assert.equal(s.status, 200, JSON.stringify(s.data));
    const ext = lms.state.scores.at(-1).body['https://canvas.instructure.com/lti/submission'];
    assert.equal(ext.submission_type, 'online_text_entry');
    assert.match(ext.submission_data, /&lt;b&gt;x&lt;\/b&gt;/, 'code is escaped as HTML');
    const admin = await fetch(`${t.url}/admin?key=admin-key`);
    assert.match(await admin.text(), /canvas/);
    assert.equal((await fetch(`${t.url}/admin?key=wrong`)).status, 404);
  } finally { lms.state.family = 'moodle'; await stop(t); }
});

test('sessions survive a restart (persistent secret)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecx-restart-'));
  let t = await startTool('restart', 39105, {}, { dataDir: dir });
  const r = await launch(t, { claims: agsClaim() });
  await stop(t);
  t = await startTool('restart', 39105, {}, { dataDir: dir });
  try {
    lms.state.toolUrl = t.url;
    const s = await submit(t, r.boot.session, { text: 'after restart' });
    assert.equal(s.status, 200, JSON.stringify(s.data));
  } finally { await stop(t); }
});

test('config problems give clear messages', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecx-bad-'));
  let t = await startTool('bad', 39106, { toolUrl: 'not a url' }, { dataDir: dir, expectFail: true });
  assert.equal(t.ok, false);
  assert.match(t.out(), /toolUrl in config\.json must be a full address/);
  t = await startTool('bad2', 39107, '{ this is not json', { expectFail: true });
  assert.match(t.out(), /not valid JSON/);
  t = await startTool('dup', 39102, {}, { expectFail: true });
  assert.match(t.out(), /already in use/);
  t = await startTool('half', 39108, { submit: { [lms.base]: { type: 'moodle', restUrl: 'x', token: 'PASTE_THE_examconnect_bot_TOKEN_HERE' } } });
  try {
    assert.match(t.out(), /adapter is OFF/);
  } finally { await stop(t); }
});
