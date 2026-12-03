// ExamConnect web exam tool — LTI 1.3 tool that any LMS can launch.
const fs = require('fs');
const path = require('path');
const express = require('express');
const { config, toolKey, saveRegistration, allPlatforms, VERSION } = require('./lib/store');
const lti = require('./lib/lti');
const { deliver } = require('./lib/connectors');
const { detect, connectorFor } = require('./lib/capabilities');
const { loadExam } = require('./lib/examsource');
const { cleanFiles, MAX_BYTES } = require('./lib/files');
const { callMoodle } = require('./lib/moodle');

const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');
// Basic hardening. Framing stays allowed: Moodle may show the exam inside an iframe.
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'no-referrer');
  if (req.path.startsWith('/api/') || req.path.startsWith('/lti/')) res.set('Cache-Control', 'no-store');
  next();
});
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(express.json({ limit: '3mb' }));
app.use('/static', express.static(path.join(__dirname, 'public', 'static')));
// Monaco editor served locally, so exams work without internet access or CDN allow-listing in SEB.
app.use('/monaco', express.static(path.join(__dirname, 'node_modules', 'monaco-editor', 'min'), { maxAge: '7d' }));

const pages = {
  exam: fs.readFileSync(path.join(__dirname, 'public', 'exam.html'), 'utf8'),
};
function render(page, boot) {
  const json = JSON.stringify(boot).replace(/</g, '\\u003c');
  return pages[page].replace('__BOOT__', json);
}
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function htmlMessage(title, message) {
  return `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title>
<style>body{font-family:system-ui,sans-serif;max-width:640px;margin:60px auto;padding:0 20px;color:#1f2937}h1{font-size:20px}</style>
<h1>${esc(title)}</h1><p>${esc(message)}</p>`;
}

// Browsers inside SEB send these headers. This is a light check, not a replacement for SEB's Config Key.
function looksLikeSEB(req) {
  return Boolean(
    req.get('x-safeexambrowser-requesthash') ||
    req.get('x-safeexambrowser-configkeyhash') ||
    /SEB\//i.test(req.get('user-agent') || ''),
  );
}

// ---------- Public endpoints ----------
app.get('/health', (req, res) => res.json({ ok: true, version: VERSION, toolUrl: config.toolUrl, platforms: allPlatforms().map((p) => p.issuer), adapters: Object.keys(config.submit).filter((k) => config.submit[k].type === 'moodle') }));

app.get(['/.well-known/jwks.json', '/lti/jwks'], async (req, res) => {
  const key = await toolKey();
  res.json({ keys: [key.publicJwk] });
});

// Values to paste when registering the tool by hand in an LMS.
app.get('/lti/setup', async (req, res) => {
  const key = await toolKey();
  res.json({
    toolUrl: `${config.toolUrl}/lti/launch`,
    initiateLoginUrl: `${config.toolUrl}/lti/login`,
    redirectUris: [`${config.toolUrl}/lti/launch`],
    publicKeysetUrl: `${config.toolUrl}/.well-known/jwks.json`,
    dynamicRegistrationUrl: `${config.toolUrl}/register`,
    publicKeyPem: 'use publicKeysetUrl',
    kid: key.kid,
  });
});

// ---------- LTI 1.3 flow ----------
app.all('/lti/login', async (req, res, next) => {
  try {
    const params = { ...req.query, ...req.body };
    const { url } = await lti.buildLoginRedirect(params);
    res.redirect(302, url);
  } catch (e) { next(e); }
});

app.post('/lti/launch', async (req, res, next) => {
  try {
    const { platform, claims } = await lti.validateLaunch(req.body);
    const type = claims[lti.C.messageType];

    if (type === 'LtiDeepLinkingRequest') {
      // Exams are created inside the LMS, not on this website.
      return res.send(htmlMessage('Create the exam in your LMS',
        'Exams are created inside the LMS: the activity name is the title and the description is the instructions. In Moodle, add starter files and tests on the activity page under More → Exam files and tests. Close this window and save the activity.'));
    }

    if (type === 'LtiResourceLinkRequest') {
      const instructor = lti.isInstructor(claims[lti.C.roles]);
      const exam = await loadExam(platform, claims);
      const caps = detect(platform, claims);
      const ags = claims[lti.C.ags] || {};
      if (caps.needsGradeColumn && !ags.lineitem) {
        caps.problem = 'This exam has no grade column in the LMS, so answers cannot be sent back. Teacher: in the activity settings, turn on grade sync (Moodle: Privacy → Accept grades from the tool; Canvas: give the assignment points).';
      }
      if (caps.route === 'none') caps.problem = 'This LMS gave the tool no way to send answers back. Ask the admin to enable the LTI grade service (AGS) for this tool.';
      const session = await lti.makeSession(platform, claims, { examTitle: exam.title, route: caps.route });
      if (exam.requireSEB && !instructor && !looksLikeSEB(req)) {
        return res.status(403).send(htmlMessage('Safe Exam Browser required', 'This exam must be opened in Safe Exam Browser. Close this window and start the exam from Safe Exam Browser.'));
      }
      const locked = !instructor && !exam.allowResubmit && exam.attempts > 0;
      return res.send(render('exam', {
        session, exam, instructor, user: claims.name || '', caps, saveKey: lti.saveKey(platform, claims), locked,
      }));
    }

    throw lti.httpError(400, `Unsupported LTI message type: ${type}`);
  } catch (e) { next(e); }
});

// ---------- Browser API (Bearer = session from the launch) ----------
async function auth(req, res, next) {
  try {
    const token = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
    req.session = await lti.readSession(token);
    next();
  } catch {
    res.status(401).json({ error: 'Your exam session expired. Go back to the LMS and open the exam again. Your work is saved in this browser.' });
  }
}

app.post('/api/submit', auth, async (req, res, next) => {
  try {
    const s = req.session;
    if (s.instructor) throw lti.httpError(403, 'Teacher preview: submitting is only for students.');
    const answer = req.body || {};
    let files;
    if (typeof answer.text === 'string') {
      if (Buffer.byteLength(answer.text, 'utf8') > MAX_BYTES) throw lti.httpError(413, 'The answer is larger than 2 MB.');
      files = [{ name: 'answer.txt', content: answer.text }];
    } else {
      files = cleanFiles(answer.files);
    }

    const submission = { title: s.examTitle || s.link.title || 'Web exam', files, submittedAt: new Date().toISOString() };
    if (!s.route || s.route === 'none') throw lti.httpError(409, 'This LMS cannot receive answers from the tool. Use "Download copy" and give the file to your teacher.');
    const result = await deliver(connectorFor(s.iss_lms, s.route), s, submission);
    console.log(`[submit] ${s.iss_lms} user=${s.user.id} course=${s.context.id} link=${s.link.id} files=${files.length} via=${result.lms}`);
    res.json({ ok: true, submittedAt: submission.submittedAt, ...result });
  } catch (err) { next(err); }
});

// ---------- LTI Dynamic Registration ----------
app.get('/register', async (req, res, next) => {
  try {
    const { openid_configuration: ocUrl, registration_token: regToken } = req.query;
    if (!ocUrl) throw lti.httpError(400, 'Open this URL from your LMS "Add tool / dynamic registration" screen.');
    const headers = regToken ? { Authorization: `Bearer ${regToken}` } : {};
    const ocRes = await fetch(ocUrl, { headers });
    if (!ocRes.ok) throw new Error(`Could not read LMS configuration (${ocRes.status}).`);
    const oc = await ocRes.json();
    if (!new URL(ocUrl).href.startsWith(oc.issuer)) throw new Error('LMS configuration issuer does not match its URL.');

    const toolHost = new URL(config.toolUrl).host;
    const body = {
      application_type: 'web',
      response_types: ['id_token'],
      grant_types: ['implicit', 'client_credentials'],
      initiate_login_uri: `${config.toolUrl}/lti/login`,
      redirect_uris: [`${config.toolUrl}/lti/launch`],
      client_name: config.toolName || 'Web Exam',
      jwks_uri: `${config.toolUrl}/.well-known/jwks.json`,
      token_endpoint_auth_method: 'private_key_jwt',
      scope: 'https://purl.imsglobal.org/spec/lti-ags/scope/score https://purl.imsglobal.org/spec/lti-ags/scope/lineitem',
      'https://purl.imsglobal.org/spec/lti-tool-configuration': {
        domain: toolHost,
        target_link_uri: `${config.toolUrl}/lti/launch`,
        description: 'Hosts exams created in the LMS: code editor, live preview and self-check tests.',
        claims: ['iss', 'sub', 'name', 'given_name', 'family_name', 'email'],
      },
    };
    const regRes = await fetch(oc.registration_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    const reg = await regRes.json().catch(() => ({}));
    if (!regRes.ok) throw new Error(`LMS refused registration (${regRes.status}): ${JSON.stringify(reg).slice(0, 300)}`);

    const toolCfg = reg['https://purl.imsglobal.org/spec/lti-tool-configuration'] || {};
    const pc = oc['https://purl.imsglobal.org/spec/lti-platform-configuration'] || {};
    const platform = {
      name: pc.product_family_code || oc.issuer,
      family: pc.product_family_code || '',
      scopes: reg.scope || '',
      issuer: oc.issuer,
      clientId: reg.client_id,
      deploymentIds: toolCfg.deployment_id ? [String(toolCfg.deployment_id)] : [],
      authLoginUrl: oc.authorization_endpoint,
      authTokenUrl: oc.token_endpoint,
      jwksUrl: oc.jwks_uri,
      registeredAt: new Date().toISOString(),
    };
    saveRegistration(platform);
    console.log(`[register] ${platform.name} ${platform.issuer} client=${platform.clientId}`);
    res.send(`<!doctype html><meta charset="utf-8"><title>Registered</title>
<body style="font-family:system-ui;padding:40px"><h2>Web Exam is registered with ${esc(platform.issuer)}</h2><p>Now click <b>Activate</b> on the new tool in Moodle. You can close this window.</p>
<script>(window.opener || window.parent).postMessage({subject:'org.imsglobal.lti.close'}, '*');</script></body>`);
  } catch (e) { next(e); }
});

// ---------- Admin: which LMSs are connected and how answers get back ----------
app.get('/admin', (req, res) => {
  if (!config.adminKey || req.query.key !== config.adminKey) {
    return res.status(404).send(htmlMessage('Not found', 'Set adminKey in config.json and open /admin?key=YOUR_KEY.'));
  }
  const rows = allPlatforms().map((p) => {
    const explicit = config.submit[p.issuer];
    const scopes = String(p.scopes || '');
    const grade = scopes ? (scopes.includes('lti-ags/scope/score') ? 'yes' : 'no') : 'checked at launch';
    let route = explicit && explicit.type && explicit.type !== 'auto' ? explicit.type : 'auto';
    if (route === 'auto') route += ` → ${String(p.family).toLowerCase() === 'canvas' ? 'canvas' : 'ags'} (if grade service on)`;
    return `<tr><td>${esc(p.family || p.name || '?')}</td><td>${esc(p.issuer)}</td><td>${esc(p.clientId)}</td><td>${esc((p.deploymentIds || []).join(', '))}</td><td>${grade}</td><td>${esc(route)}</td><td>${esc(p.registeredAt || 'config.json')}</td></tr>`;
  }).join('');
  res.send(`<!doctype html><meta charset="utf-8"><title>Connected LMSs</title><link rel="stylesheet" href="/static/style.css">
<header><h1>Connected LMSs</h1><span class="who">${esc(config.toolUrl)}</span></header>
<div class="author"><table class="admin"><tr><th>LMS</th><th>Address</th><th>Client ID</th><th>Deployment</th><th>Grade service</th><th>Answers go back via</th><th>Registered</th></tr>${rows || '<tr><td colspan="7">No LMS registered yet.</td></tr>'}</table>
<p class="hint">Register another LMS: give its admin ${esc(config.toolUrl)}/register (dynamic registration) or the values at ${esc(config.toolUrl)}/lti/setup.</p></div>`);
});

// ---------- Errors ----------
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (err.type === 'entity.too.large') { err.status = 413; err.message = 'The answer is too large to send.'; }
  if (err.type === 'entity.parse.failed') { err.status = 400; err.message = 'The request was not valid JSON.'; }
  const status = err.status || (err.code && String(err.code).startsWith('ERR_JW') ? 401 : 500);
  console.error(`[error] ${req.method} ${req.path}: ${err.message}`);
  if (req.path.startsWith('/api/')) return res.status(status).json({ error: err.message });
  res.status(status).send(htmlMessage('Something went wrong', err.message));
});

// Checks each configured Moodle adapter once at startup, so setup problems show up here, not during an exam.
async function checkAdapters() {
  for (const [issuer, cfg] of Object.entries(config.submit)) {
    if (cfg.type !== 'moodle') continue;
    try {
      const r = await callMoodle(cfg, 'local_examconnect_ping', {});
      const sameSite = r.site === issuer;
      console.log(`  Adapter ${issuer}: OK (adapter ${r.adapterversion}, bot "${r.username}")${sameSite ? '' : `\n    [warn] Moodle says its address is ${r.site}: the key in "submit" must be exactly that.`}`);
    } catch (e) {
      console.log(`  Adapter ${issuer}: NOT WORKING — ${e.message}`);
    }
  }
}

const server = app.listen(config.port, '0.0.0.0', async () => {
  await toolKey();
  console.log(`ExamConnect tool ${VERSION} running on port ${config.port}`);
  console.log(`  Tool URL:              ${config.toolUrl}`);
  console.log(`  Dynamic registration:  ${config.toolUrl}/register`);
  console.log(`  Manual setup values:   ${config.toolUrl}/lti/setup`);
  console.log(`  Known LMSs:            ${allPlatforms().map((p) => p.issuer).join(', ') || '(none yet)'}`);
  await checkAdapters();
});
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`\n[error] Port ${config.port} is already in use. Close the other program (or another copy of this tool) or change "port" in config.json.\n`);
  else console.error(`\n[error] ${e.message}\n`);
  process.exit(1);
});
