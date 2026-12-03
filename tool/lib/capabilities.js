// Works out what an LMS can receive back from the tool, from what the LMS itself says:
//  - its product family (sent during registration, or set in config.json)
//  - the LTI grade service claim in the launch (column address + score permission)
//  - the deep linking accept_types (which kinds of content it takes back)
// and picks the best route for answers. No guessing per LMS name in the code paths.
const { C } = require('./lti');
const { config } = require('./store');

const SCORE = 'https://purl.imsglobal.org/spec/lti-ags/scope/score';

const ROUTES = {
  moodle: {
    label: 'ExamConnect adapter (Moodle plugin)',
    answerArrives: 'All files, stored in Moodle',
    teacherView: 'Web exam submissions page in the course',
    teacherZip: true,
    submittedMark: false,
    needsGradeColumn: false,
  },
  canvas: {
    label: 'Canvas submission (grade service + Canvas extension)',
    answerArrives: 'Code as a real Canvas submission',
    teacherView: 'SpeedGrader',
    teacherZip: false,
    submittedMark: true,
    needsGradeColumn: true,
  },
  ags: {
    label: 'LTI grade service (standard, any LTI Advantage LMS)',
    answerArrives: 'Code as text in the grade comment (very long answers may be cut)',
    teacherView: 'Gradebook',
    teacherZip: false,
    submittedMark: true,
    needsGradeColumn: true,
  },
  none: {
    label: 'No way back',
    answerArrives: 'Nothing: this LMS gave the tool no grade service',
    teacherView: '-',
    teacherZip: false,
    submittedMark: false,
    needsGradeColumn: false,
  },
};

function familyOf(platform) {
  return String(platform.family || '').toLowerCase();
}

// What the LMS says it supports, from one launch (deep linking or resource link).
function detect(platform, claims) {
  const ags = claims[C.ags] || null;
  const agsScopes = (ags && ags.scope) || [];
  const regScopes = String(platform.scopes || '').split(/\s+/).filter(Boolean);
  const gradeService = Boolean(ags && (agsScopes.length === 0 || agsScopes.includes(SCORE)))
    || regScopes.includes(SCORE);
  const dl = claims[C.dlSettings] || null;
  const acceptTypes = (dl && dl.accept_types) || [];
  const custom = claims[C.custom] || {};
  const adapterOff = /^(0|false|no|off)$/i.test(String(custom.adapter == null ? '' : custom.adapter).trim());
  let explicit = config.submit[platform.issuer];
  if (adapterOff && explicit && explicit.type === 'moodle') explicit = null;
  const adapter = Boolean(explicit && explicit.type === 'moodle' && explicit.restUrl && explicit.token);
  const family = familyOf(platform);

  let route;
  if (explicit && explicit.type && explicit.type !== 'auto') route = explicit.type;
  else if (gradeService && family === 'canvas') route = 'canvas';
  else if (gradeService) route = 'ags';
  else route = 'none';

  return {
    family: family || 'unknown',
    gradeService,
    acceptsFiles: acceptTypes.includes('file'),
    adapter,
    route,
    ...ROUTES[route] || ROUTES.none,
  };
}

// Connector settings for a route (the adapter needs its URL and token from config.json).
function connectorFor(issuer, route) {
  const explicit = config.submit[issuer];
  if (explicit && explicit.type === route) return explicit;
  return { ...(config.defaultSubmit || {}), type: route };
}

module.exports = { detect, connectorFor, ROUTES };
