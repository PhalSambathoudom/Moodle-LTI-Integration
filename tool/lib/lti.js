// LTI 1.3 core: OIDC login, launch validation, deep linking, service tokens.
// Written against the IMS LTI 1.3 / LTI Advantage specs, so it works with any
// compliant LMS (Moodle, Canvas, Open edX, Blackboard, Brightspace, Sakai...).
const crypto = require('crypto');
const { SignJWT, jwtVerify, createRemoteJWKSet, decodeJwt } = require('jose');
const { config, sessionKey, toolKey, findPlatform } = require('./store');

const C = {
  messageType: 'https://purl.imsglobal.org/spec/lti/claim/message_type',
  version: 'https://purl.imsglobal.org/spec/lti/claim/version',
  deploymentId: 'https://purl.imsglobal.org/spec/lti/claim/deployment_id',
  roles: 'https://purl.imsglobal.org/spec/lti/claim/roles',
  context: 'https://purl.imsglobal.org/spec/lti/claim/context',
  resourceLink: 'https://purl.imsglobal.org/spec/lti/claim/resource_link',
  custom: 'https://purl.imsglobal.org/spec/lti/claim/custom',
  launchPresentation: 'https://purl.imsglobal.org/spec/lti/claim/launch_presentation',
  ags: 'https://purl.imsglobal.org/spec/lti-ags/claim/endpoint',
  dlSettings: 'https://purl.imsglobal.org/spec/lti-dl/claim/deep_linking_settings',
  dlContentItems: 'https://purl.imsglobal.org/spec/lti-dl/claim/content_items',
  dlData: 'https://purl.imsglobal.org/spec/lti-dl/claim/data',
};

const jwksCache = new Map();
function platformJwks(url) {
  if (!jwksCache.has(url)) jwksCache.set(url, createRemoteJWKSet(new URL(url)));
  return jwksCache.get(url);
}

// One-time nonces (memory only; a restart simply forces a fresh launch).
const usedNonces = new Map();
function useNonce(nonce) {
  const now = Date.now();
  for (const [n, t] of usedNonces) if (now - t > 15 * 60 * 1000) usedNonces.delete(n);
  if (usedNonces.has(nonce)) return false;
  usedNonces.set(nonce, now);
  return true;
}

const rand = () => crypto.randomBytes(16).toString('hex');

// ---- Step 1: OIDC login initiation (LMS -> tool) ----
async function buildLoginRedirect(params) {
  const { iss, login_hint, target_link_uri, lti_message_hint, client_id, lti_deployment_id } = params;
  if (!iss || !login_hint) throw httpError(400, 'Missing iss or login_hint in login request.');
  const platform = findPlatform(iss, client_id);
  if (!platform) throw httpError(401, `This LMS is not registered with the tool (issuer ${iss}${client_id ? `, client ${client_id}` : ''}).`);

  const nonce = rand();
  const state = await new SignJWT({ nonce, iss, cid: platform.clientId, dep: lti_deployment_id || null })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(sessionKey);

  const url = new URL(platform.authLoginUrl);
  const q = {
    scope: 'openid',
    response_type: 'id_token',
    response_mode: 'form_post',
    prompt: 'none',
    client_id: platform.clientId,
    redirect_uri: `${config.toolUrl}/lti/launch`,
    login_hint,
    state,
    nonce,
  };
  if (lti_message_hint) q.lti_message_hint = lti_message_hint;
  for (const [k, v] of Object.entries(q)) url.searchParams.set(k, v);
  return { url: url.toString(), state, target_link_uri };
}

// ---- Step 2: launch (LMS posts id_token to the tool) ----
async function validateLaunch({ id_token, state }) {
  if (!id_token || !state) throw httpError(400, 'Missing id_token or state. Open the exam from your LMS.');
  let st;
  try {
    ({ payload: st } = await jwtVerify(state, sessionKey));
  } catch {
    throw httpError(401, 'Login state expired or invalid. Go back to the LMS and open the exam again.');
  }
  let unverified;
  try {
    unverified = decodeJwt(id_token);
  } catch {
    throw httpError(400, 'The launch from the LMS is not a valid LTI message. Open the exam again from the LMS.');
  }
  const aud = Array.isArray(unverified.aud) ? unverified.aud : [unverified.aud];
  const platform = findPlatform(unverified.iss, aud.includes(st.cid) ? st.cid : aud[0]);
  if (!platform) throw httpError(401, `This LMS (${unverified.iss}) is not registered with the tool, or was registered again. Ask the admin to check Manage tools.`);

  let payload;
  try {
    ({ payload } = await jwtVerify(id_token, platformJwks(platform.jwksUrl), {
      issuer: platform.issuer,
      audience: platform.clientId,
      algorithms: ['RS256', 'RS384', 'RS512', 'PS256', 'ES256'],
      clockTolerance: 60,
    }));
  } catch (e) {
    throw launchError(e, platform);
  }
  if (payload.nonce !== st.nonce || !useNonce(payload.nonce)) throw httpError(401, 'Invalid or reused nonce.');
  if (payload[C.version] !== '1.3.0') throw httpError(400, 'Only LTI 1.3 launches are supported.');
  const dep = payload[C.deploymentId];
  if (platform.deploymentIds && platform.deploymentIds.length && !platform.deploymentIds.includes(dep)) {
    throw httpError(401, `Deployment ${dep} is not allowed for this LMS.`);
  }
  return { platform, claims: payload };
}

const INSTRUCTOR_ROLES = [
  'http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor',
  'http://purl.imsglobal.org/vocab/lis/v2/membership#ContentDeveloper',
  'http://purl.imsglobal.org/vocab/lis/v2/institution/person#Administrator',
  'http://purl.imsglobal.org/vocab/lis/v2/system/person#Administrator',
  'http://purl.imsglobal.org/vocab/lis/v2/institution/person#Instructor',
];
function isInstructor(roles = []) {
  return roles.some((r) => INSTRUCTOR_ROLES.includes(r) || r === 'Instructor');
}

// Short-lived session handed to the browser page (no cookies needed, works in iframes and SEB).
async function makeSession(platform, claims, extra = {}) {
  const ctx = claims[C.context] || {};
  const rl = claims[C.resourceLink] || {};
  const ags = claims[C.ags] || null;
  return new SignJWT({
    iss_lms: platform.issuer,
    cid: platform.clientId,
    dep: claims[C.deploymentId],
    user: {
      id: claims.sub,
      name: claims.name || [claims.given_name, claims.family_name].filter(Boolean).join(' ') || 'Student',
      email: claims.email || null,
    },
    instructor: isInstructor(claims[C.roles]),
    context: { id: ctx.id || null, title: ctx.title || ctx.label || '' },
    link: { id: rl.id || null, title: rl.title || '' },
    ags: ags ? { lineitem: ags.lineitem || null, lineitems: ags.lineitems || null, scope: ags.scope || [] } : null,
    ...extra,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setJti(rand())
    .setExpirationTime('6h')
    .sign(sessionKey);
}

async function readSession(token) {
  const { payload } = await jwtVerify(token, sessionKey);
  return payload;
}

// ---- LTI Advantage service token (client credentials + signed assertion). ----
async function serviceToken(platform, scopes) {
  const key = await toolKey();
  const assertion = await new SignJWT({})
    .setProtectedHeader({ alg: 'RS256', kid: key.kid })
    .setIssuer(platform.clientId)
    .setSubject(platform.clientId)
    .setAudience(platform.authTokenAudience || platform.authTokenUrl)
    .setIssuedAt()
    .setExpirationTime('5m')
    .setJti(rand())
    .sign(key.privateKey);
  const res = await fetch(platform.authTokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
      client_assertion: assertion,
      scope: scopes.join(' '),
    }),
  });
  if (!res.ok) throw new Error(`LMS token endpoint returned ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (await res.json()).access_token;
}

// Turns signature/claim errors into messages a teacher or admin can act on.
function launchError(e, platform) {
  const code = e && e.code;
  if (code === 'ERR_JWT_EXPIRED') return httpError(401, 'The launch from the LMS expired. Go back to the LMS and open the exam again. (If this keeps happening, check that the clocks of this computer and the Moodle server are correct.)');
  if (code === 'ERR_JWT_CLAIM_VALIDATION_FAILED') return httpError(401, `The launch was not meant for this tool (${e.claim || 'claim'} check failed). Ask the admin to register the tool again.`);
  if (code === 'ERR_JWS_SIGNATURE_VERIFICATION_FAILED' || code === 'ERR_JWKS_NO_MATCHING_KEY') return httpError(401, 'The launch signature is not valid for this LMS. Ask the admin to register the tool again.');
  if (code === 'ERR_JWKS_TIMEOUT' || /fetch|ECONN|ENOTFOUND|EHOSTUNREACH/i.test(String(e && (e.message + (e.cause ? e.cause.code : ''))))) {
    return httpError(502, `The tool could not download the LMS public key from ${platform.jwksUrl}. Check that this computer can reach Moodle.`);
  }
  return httpError(401, `The launch could not be verified: ${e && e.message}`);
}

// Stable key for this student + exam, used by the page to keep autosave and the timer across relaunches.
function saveKey(platform, claims) {
  const rl = claims[C.resourceLink] || {};
  return crypto.createHash('sha256').update(`${platform.issuer}|${claims.sub}|${rl.id}`).digest('hex').slice(0, 24);
}

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

module.exports = {
  C, buildLoginRedirect, validateLaunch, makeSession, readSession, isInstructor,
  serviceToken, httpError, saveKey,
};
