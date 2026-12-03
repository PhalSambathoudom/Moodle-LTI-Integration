// Configuration, tool keys and platform registrations.
// No database: everything lives in config.json and the data/ folder.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { generateKeyPair, exportJWK, importJWK } = require('jose');

const ROOT = path.join(__dirname, '..');
const DATA = process.env.EXAMCONNECT_DATA || path.join(ROOT, 'data');
const CONFIG_FILE = process.env.EXAMCONNECT_CONFIG || path.join(ROOT, 'config.json');
const KEY_FILE = path.join(DATA, 'tool-key.json');
const REG_FILE = path.join(DATA, 'registrations.json');
const SECRET_FILE = path.join(DATA, 'session-secret.txt');
const VERSION = require('../package.json').version;

fs.mkdirSync(DATA, { recursive: true });

function fail(message) {
  console.error(`\n[config] ${message}\n`);
  process.exit(1);
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

let config;
if (!fs.existsSync(CONFIG_FILE)) fail(`${CONFIG_FILE} not found. Copy config.example.json to config.json and edit it.`);
try {
  config = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
} catch (e) {
  fail(`config.json is not valid JSON: ${e.message}`);
}

// ---- toolUrl: the address students' browsers AND the LMS server use to reach this tool ----
config.toolUrl = String(config.toolUrl || '').trim().replace(/\/+$/, '');
let toolUrl;
try { toolUrl = new URL(config.toolUrl); } catch { fail('toolUrl in config.json must be a full address, for example http://172.23.4.208:3000'); }
if (!/^https?:$/.test(toolUrl.protocol)) fail('toolUrl must start with http:// or https://');
if (['localhost', '127.0.0.1', '::1'].includes(toolUrl.hostname)) {
  console.warn('[config] toolUrl uses localhost: only this computer can open exams. Use the Wi-Fi IP (run ipconfig) for other laptops and for Moodle in Docker.');
}
config.port = Number(config.port) || Number(toolUrl.port) || 3000;
config.platforms = Array.isArray(config.platforms) ? config.platforms : [];
config.submit = config.submit && typeof config.submit === 'object' ? config.submit : {};
config.defaultSubmit = config.defaultSubmit || {};

// The adapter is configured per LMS address. An incomplete entry is ignored (with a warning) instead of half-working.
for (const [issuer, s] of Object.entries(config.submit)) {
  if (s && s.type === 'moodle' && (!s.restUrl || !s.token || /PASTE_/.test(String(s.token)))) {
    console.warn(`[config] submit["${issuer}"] has no restUrl or token yet: the adapter is OFF for this Moodle (LTI only).`);
    delete config.submit[issuer];
  }
}

// ---- Session secret: from config.json, else created once and kept in data/ so sessions survive restarts ----
if (!config.sessionSecret || String(config.sessionSecret).startsWith('change-me')) {
  let secret = '';
  try { secret = fs.readFileSync(SECRET_FILE, 'utf8').trim(); } catch { /* first run */ }
  if (secret.length < 32) {
    secret = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SECRET_FILE, secret, { mode: 0o600 });
  }
  config.sessionSecret = secret;
}
const sessionKey = new TextEncoder().encode(String(config.sessionSecret));

// ---- Tool RSA key (created once, kept in data/tool-key.json) ----
let keyCache;
async function toolKey() {
  if (keyCache) return keyCache;
  let stored = readJson(KEY_FILE, null);
  if (!stored) {
    const { privateKey } = await generateKeyPair('RS256', { extractable: true, modulusLength: 2048 });
    const jwk = await exportJWK(privateKey);
    jwk.kid = crypto.randomBytes(8).toString('hex');
    jwk.alg = 'RS256';
    jwk.use = 'sig';
    fs.writeFileSync(KEY_FILE, JSON.stringify(jwk, null, 2), { mode: 0o600 });
    stored = jwk;
  }
  const { d, p, q, dp, dq, qi, ...publicJwk } = stored; // eslint-disable-line no-unused-vars
  keyCache = {
    kid: stored.kid,
    privateKey: await importJWK(stored, 'RS256'),
    publicJwk,
  };
  return keyCache;
}

// ---- Platforms (LMSs): manual ones from config.json + dynamically registered ones ----
function registrations() {
  const list = readJson(REG_FILE, []);
  return Array.isArray(list) ? list : [];
}

function allPlatforms() {
  return [...config.platforms, ...registrations()];
}

// The newest registration wins when an LMS was registered more than once.
function findPlatform(issuer, clientId) {
  const list = allPlatforms().filter((p) => p.issuer === issuer);
  if (!clientId) return list[list.length - 1];
  return list.find((p) => p.clientId === clientId);
}

function saveRegistration(platform) {
  const list = registrations().filter(
    (p) => !(p.issuer === platform.issuer && p.clientId === platform.clientId),
  );
  list.push(platform);
  const tmp = `${REG_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2));
  fs.renameSync(tmp, REG_FILE);
}

module.exports = {
  config, sessionKey, toolKey, allPlatforms, findPlatform, saveRegistration, VERSION,
};
