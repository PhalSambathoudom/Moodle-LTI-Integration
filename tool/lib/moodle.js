// Calls the ExamConnect adapter's web services in Moodle, with errors an admin can act on.
async function callMoodle(cfg, wsfunction, params) {
  const body = new URLSearchParams({ wstoken: cfg.token, wsfunction, moodlewsrestformat: 'json', ...params }).toString();
  // PHP drops requests above post_max_size (8 MB by default) without telling Moodle why. Stop earlier, with a clear message.
  if (Buffer.byteLength(body) > 7.5 * 1024 * 1024) {
    throw moodleError(413, 'The answer is too large to send to Moodle (over Moodle\'s 8 MB upload limit once encoded). Remove large pasted content and try again.');
  }
  let res;
  try {
    res = await fetch(cfg.restUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) {
    const why = (e && e.cause && e.cause.code) || (e && e.name === 'TimeoutError' ? 'timeout' : e && e.message);
    throw moodleError(502, `Could not reach Moodle at ${cfg.restUrl} (${why}).`);
  }
  if (res.status >= 300 && res.status < 400) {
    throw moodleError(502, `Moodle redirected the web service call. restUrl must use exactly Moodle's address (its wwwroot), e.g. http://172.23.4.208:8080/webservice/rest/server.php`);
  }
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch {
    throw moodleError(502, `Moodle did not answer with JSON (HTTP ${res.status}). Check restUrl and that web services and REST are enabled.`);
  }
  if (data && data.exception) {
    const known = {
      invalidtoken: 'Moodle rejected the adapter token. Check "token" in config.json.',
      accessexception: 'The adapter token is not allowed to use this function. Check the bot role (webservice/rest:use, local/examconnect:submit) and that the token is for the ExamConnect service.',
      servicenotavailable: 'The ExamConnect web service is disabled in Moodle.',
      webservicesnotenabled: 'Web services are disabled in Moodle (Site administration → Advanced features).',
      invalidrecord: 'Moodle could not find this exam activity.',
    };
    const msg = known[data.errorcode] || data.message || data.errorcode;
    throw moodleError(data.errorcode === 'err_alreadysubmitted' ? 409 : 502, `Moodle: ${msg}`, data.errorcode);
  }
  return data;
}

function moodleError(status, message, code) {
  const e = new Error(message);
  e.status = status;
  if (code) e.code = code;
  return e;
}

module.exports = { callMoodle };
