// Builds the exam from what the teacher created INSIDE the LMS. Our website only hosts it.
//   Any LMS (standard LTI):  activity name -> title, activity description -> instructions,
//                            custom parameters -> settings (type, duration, require_seb, allow_resubmit)
//   Moodle + adapter:        starter files, self-check tests and settings from the activity's
//                            "Exam files and tests" page (web service local_examconnect_get_exam)
const { C } = require('./lti');
const { config } = require('./store');
const { callMoodle } = require('./moodle');

const BLANK_FILES = [
  { name: 'index.html', content: '<!doctype html>\n<html>\n<head>\n  <meta charset="utf-8">\n  <link rel="stylesheet" href="style.css">\n</head>\n<body>\n\n  <script src="script.js"></script>\n</body>\n</html>\n' },
  { name: 'style.css', content: '' },
  { name: 'script.js', content: '' },
];

const truthy = (v) => /^(1|true|yes|on)$/i.test(String(v == null ? '' : v).trim());
const falsy = (v) => /^(0|false|no|off)$/i.test(String(v == null ? '' : v).trim());

// Custom parameter adapter=off makes one activity behave like plain LTI on any LMS
// (no adapter for loading the exam or returning answers). Used to show why the adapter exists.
function adapterAllowed(claims) {
  const custom = claims[C.custom] || {};
  return !falsy(custom.adapter);
}

function fromCustom(custom) {
  const out = {};
  if (custom.type) out.type = String(custom.type).toLowerCase() === 'text' ? 'text' : 'web';
  if (custom.duration && Number(custom.duration) > 0) out.durationMinutes = Number(custom.duration);
  if (custom.require_seb != null) out.requireSEB = truthy(custom.require_seb);
  if (custom.allow_resubmit != null) out.allowResubmit = truthy(custom.allow_resubmit);
  return out;
}

async function fromMoodleAdapter(cfg, claims) {
  const ctx = claims[C.context] || {};
  const rl = claims[C.resourceLink] || {};
  try {
    return await callMoodle(cfg, 'local_examconnect_get_exam', {
      courseid: String(ctx.id),
      resourcelinkid: String(rl.id),
      userid: String(claims.sub),
    });
  } catch (e) {
    e.message = `The exam files could not be loaded from Moodle. ${e.message}`;
    throw e;
  }
}

async function loadExam(platform, claims) {
  const rl = claims[C.resourceLink] || {};
  const custom = claims[C.custom] || {};

  const exam = {
    title: rl.title || 'Exam',
    instructions: String(rl.description || '').replace(/\r\n/g, '\n').trim(),
    type: 'web',
    durationMinutes: null,
    requireSEB: false,
    allowResubmit: true,
    files: BLANK_FILES,
    tests: [],
    source: 'LTI launch only (activity name, description, custom parameters)',
    mode: 'lti',
    setupUrl: null,
    configured: false,
    attempts: 0,
    lastSubmitted: null,
    ...fromCustom(custom),
  };

  const adapter = config.submit[platform.issuer];
  if (adapter && adapter.type === 'moodle' && adapter.restUrl && adapter.token && adapterAllowed(claims)) {
    const m = await fromMoodleAdapter(adapter, claims);
    exam.source = 'LTI launch + ExamConnect adapter ("Exam files and tests" page)';
    exam.mode = 'adapter';
    exam.setupUrl = m.setupurl || null;
    exam.configured = Boolean(m.configured);
    if (m.configured) {
      exam.type = m.type === 'text' ? 'text' : 'web';
      exam.durationMinutes = m.duration > 0 ? m.duration : null;
      exam.requireSEB = Boolean(m.requireseb);
      exam.allowResubmit = Boolean(m.allowresubmit);
    }
    if (Array.isArray(m.files) && m.files.length) exam.files = m.files;
    if (Array.isArray(m.tests)) exam.tests = m.tests;
    exam.attempts = Number(m.attempts) || 0;
    exam.lastSubmitted = m.lastsubmitted ? new Date(m.lastsubmitted * 1000).toISOString() : null;
  }
  if (exam.type === 'text') exam.files = [];
  return exam;
}

module.exports = { loadExam, adapterAllowed, BLANK_FILES };
