// Connectors: how a submitted answer gets back into each LMS.
// LTI has no standard for handing files to the LMS, so each LMS family gets a small connector.
//   moodle  -> our Moodle adapter plugin (local_examconnect) through Moodle web services
//   canvas  -> LTI grade service + Canvas submission extension (answer shows in SpeedGrader)
//   ags     -> plain LTI grade service, works on any LTI Advantage LMS
//              (marks the attempt as submitted, answer goes in the grade comment)
const { findPlatform } = require('./store');
const { serviceToken } = require('./lti');
const { callMoodle } = require('./moodle');

const SCORE_SCOPE = 'https://purl.imsglobal.org/spec/lti-ags/scope/score';

function filesAsText(files) {
  return files.map((f) => `===== ${f.name} =====\n${f.content}`).join('\n\n');
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function moodle(cfg, session, submission) {
  const data = await callMoodle(cfg, 'local_examconnect_submit', {
    userid: String(session.user.id),
    courseid: String(session.context.id),
    resourcelinkid: String(session.link.id),
    examtitle: submission.title.slice(0, 255),
    payload: JSON.stringify(submission.files),
  });
  return { lms: 'moodle', attempt: data.attempt, receipt: data.id };
}

async function postScore(session, score) {
  if (!session.ags || !session.ags.lineitem) {
    const e = new Error('This exam has no grade column in the LMS, so your answer cannot be sent back. Use "Download copy" and tell your teacher.');
    e.status = 409;
    throw e;
  }
  if (session.ags.scope.length && !session.ags.scope.includes(SCORE_SCOPE)) {
    const e = new Error('The LMS did not give this tool permission to send answers back. Use "Download copy" and tell your teacher.');
    e.status = 409;
    throw e;
  }
  const platform = findPlatform(session.iss_lms, session.cid);
  if (!platform) throw new Error('This LMS is no longer registered with the tool.');
  let token;
  try {
    token = await serviceToken(platform, [SCORE_SCOPE]);
  } catch (e) {
    throw new Error(`The LMS refused the grade service: ${e.message.slice(0, 200)}`);
  }
  const u = new URL(session.ags.lineitem);
  u.pathname = u.pathname.replace(/\/?$/, '/scores');
  const send = (s) => fetch(u.toString(), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/vnd.ims.lis.v1.score+json' },
    body: JSON.stringify(s),
    signal: AbortSignal.timeout(20000),
  }).catch((e) => { throw new Error(`Could not reach the LMS grade service (${(e.cause && e.cause.code) || e.message}).`); });
  let res = await send(score);
  // 409 = LMS already has a score with the same timestamp (two submits within one second). Retry once, later.
  if (res.status === 409) {
    await new Promise((r) => setTimeout(r, 1100));
    res = await send({ ...score, timestamp: new Date().toISOString() });
  }
  if (!res.ok) throw new Error(`LMS grade service returned ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

async function ags(cfg, session, submission) {
  const max = cfg.maxCommentChars || 60000;
  let text = filesAsText(submission.files);
  if (text.length > max) text = `${text.slice(0, max)}\n\n[truncated: answer too long for the LMS comment field]`;
  await postScore(session, {
    userId: session.user.id,
    activityProgress: 'Submitted',
    gradingProgress: 'PendingManual',
    timestamp: submission.submittedAt,
    comment: text,
  });
  return { lms: 'ags' };
}

async function canvas(cfg, session, submission) {
  const html = submission.files
    .map((f) => `<h4>${escapeHtml(f.name)}</h4><pre>${escapeHtml(f.content)}</pre>`)
    .join('');
  await postScore(session, {
    userId: session.user.id,
    activityProgress: 'Submitted',
    gradingProgress: 'PendingManual',
    timestamp: submission.submittedAt,
    'https://canvas.instructure.com/lti/submission': {
      new_submission: true,
      submission_type: 'online_text_entry',
      submission_data: html,
      submitted_at: submission.submittedAt,
    },
  });
  return { lms: 'canvas' };
}

const connectors = { moodle, ags, canvas };

async function deliver(cfg, session, submission) {
  const fn = connectors[cfg.type];
  if (!fn) throw new Error(`Unknown submit connector "${cfg.type}". Use moodle, canvas or ags.`);
  return fn(cfg, session, submission);
}

module.exports = { deliver, connectors };
