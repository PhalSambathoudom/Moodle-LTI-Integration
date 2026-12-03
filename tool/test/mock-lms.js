// A fake LTI 1.3 platform (LMS) for tests: signs launches, serves its keys, the OAuth token
// endpoint, the AGS score endpoint, dynamic registration, and a fake ExamConnect adapter (Moodle web services).
const http = require('http');
const crypto = require('crypto');
const { SignJWT, generateKeyPair, exportJWK, createRemoteJWKSet, jwtVerify } = require('jose');

async function startMockLms(port) {
  const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true });
  const jwk = { ...(await exportJWK(publicKey)), kid: 'lms-key', alg: 'RS256', use: 'sig' };
  const other = await generateKeyPair('RS256'); // a key the tool does not know
  const base = `http://127.0.0.1:${port}`;
  const state = {
    issuer: base,
    clientId: 'client-123',
    deploymentId: 'dep-1',
    scores: [],          // AGS scores received
    adapterCalls: [],    // adapter web service calls received
    adapter: {           // what the fake adapter answers
      mode: 'ok',        // ok | invalidtoken | html | down
      exam: { configured: true, type: 'web', duration: 30, requireseb: false, allowresubmit: true,
        files: [{ name: 'index.html', content: '<h1>Start</h1>' }, { name: 'my styles.css', content: 'h1{}' }],
        tests: [{ name: 'has h1', code: 'return !!doc.querySelector("h1")' }], attempts: 0, lastsubmitted: 0,
        setupurl: `${base}/local/examconnect/exam.php?cmid=5` },
      submitResult: { id: 1, attempt: 1, timecreated: 0 },
    },
    scoreStatusQueue: [], // e.g. [409] to answer the next score POST with 409
    tokenRequests: 0,
    registrationBody: null,
    family: 'moodle',
  };

  async function launchToken(claims, opts = {}) {
    const now = Math.floor(Date.now() / 1000);
    const jwt = new SignJWT({
      nonce: opts.nonce,
      'https://purl.imsglobal.org/spec/lti/claim/message_type': 'LtiResourceLinkRequest',
      'https://purl.imsglobal.org/spec/lti/claim/version': '1.3.0',
      'https://purl.imsglobal.org/spec/lti/claim/deployment_id': opts.deploymentId || state.deploymentId,
      'https://purl.imsglobal.org/spec/lti/claim/target_link_uri': 'x',
      'https://purl.imsglobal.org/spec/lti/claim/roles': ['http://purl.imsglobal.org/vocab/lis/v2/membership#Learner'],
      'https://purl.imsglobal.org/spec/lti/claim/context': { id: '2', title: 'Web Programming' },
      'https://purl.imsglobal.org/spec/lti/claim/resource_link': { id: '5', title: 'Midterm', description: 'Build a page.' },
      sub: '4',
      name: 'Sok Dara',
      ...claims,
    })
      .setProtectedHeader({ alg: 'RS256', kid: opts.kid || 'lms-key' })
      .setIssuer(opts.iss || state.issuer)
      .setAudience(opts.aud || state.clientId)
      .setIssuedAt(opts.iat || now)
      .setExpirationTime(opts.exp || now + 300);
    return jwt.sign(opts.wrongKey ? other.privateKey : privateKey);
  }

  const read = (req) => new Promise((r) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => r(b)); });
  const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };

  const toolJwks = new Map();
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, base);
    const body = await read(req);
    if (url.pathname === '/certs') return json(res, 200, { keys: [jwk] });
    if (url.pathname === '/openid-configuration') {
      return json(res, 200, {
        issuer: base, authorization_endpoint: `${base}/auth`, token_endpoint: `${base}/token`, jwks_uri: `${base}/certs`,
        registration_endpoint: `${base}/register`,
        'https://purl.imsglobal.org/spec/lti-platform-configuration': { product_family_code: state.family },
      });
    }
    if (url.pathname === '/register') {
      state.registrationBody = JSON.parse(body);
      return json(res, 200, { client_id: state.clientId, scope: 'https://purl.imsglobal.org/spec/lti-ags/scope/score',
        'https://purl.imsglobal.org/spec/lti-tool-configuration': { deployment_id: state.deploymentId } });
    }
    if (url.pathname === '/token') {
      state.tokenRequests++;
      const p = new URLSearchParams(body);
      try {
        if (!toolJwks.has(state.toolUrl)) toolJwks.set(state.toolUrl, createRemoteJWKSet(new URL(`${state.toolUrl}/.well-known/jwks.json`)));
        await jwtVerify(p.get('client_assertion'), toolJwks.get(state.toolUrl), { issuer: state.clientId, audience: `${base}/token` });
      } catch (e) {
        return json(res, 401, { error: 'invalid_client', detail: e.message });
      }
      return json(res, 200, { access_token: 'ags-token', token_type: 'Bearer', expires_in: 3600 });
    }
    if (url.pathname.startsWith('/lineitems/') && url.pathname.endsWith('/scores')) {
      if (req.headers.authorization !== 'Bearer ags-token') return json(res, 401, { error: 'no token' });
      const code = state.scoreStatusQueue.shift() || 200;
      if (code === 200) state.scores.push({ path: url.pathname, type: req.headers['content-type'], body: JSON.parse(body) });
      res.writeHead(code); return res.end();
    }
    if (url.pathname === '/webservice/rest/server.php') {
      const p = Object.fromEntries(new URLSearchParams(body));
      state.adapterCalls.push(p);
      const a = state.adapter;
      if (a.mode === 'html') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<html>login</html>'); }
      if (a.mode === 'invalidtoken' || p.wstoken !== 'bot-token') return json(res, 200, { exception: 'moodle_exception', errorcode: 'invalidtoken', message: 'Invalid token' });
      if (p.wsfunction === 'local_examconnect_get_exam') return json(res, 200, a.exam);
      if (p.wsfunction === 'local_examconnect_submit') {
        if (a.mode === 'alreadysubmitted') return json(res, 200, { exception: 'moodle_exception', errorcode: 'err_alreadysubmitted', message: 'You already submitted this exam, and resubmitting is turned off.' });
        return json(res, 200, a.submitResult);
      }
      if (p.wsfunction === 'local_examconnect_ping') return json(res, 200, { ok: true, site: base, adapterversion: '1.4', username: 'examconnect_bot' });
      return json(res, 200, { exception: 'x', errorcode: 'unknownfunction', message: 'nope' });
    }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  return { state, base, launchToken, close: () => new Promise((r) => server.close(r)), crypto };
}

module.exports = { startMockLms };
