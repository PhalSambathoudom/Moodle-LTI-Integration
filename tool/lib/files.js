// One rule for file names, used for starter files and answers (the Moodle adapter applies the same rule).
// Allowed: letters in any language, digits, spaces, - _ . ( ) and folders with "/".
// Refused: empty names, "..", leading "/", backslashes and characters Windows can't store (: * ? " < > |).
const MAX_FILES = 50;
const MAX_BYTES = 2 * 1024 * 1024;

function validName(name) {
  if (typeof name !== 'string' || name.length < 1 || name.length > 200) return false;
  if (/[\u0000-\u001f\u007f\\:*?"<>|]/.test(name)) return false;
  if (name.startsWith('/')) return false;
  return name.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..' && !/[ .]$/.test(seg) && !/^ /.test(seg));
}

class FileError extends Error {
  constructor(message) { super(message); this.status = 400; }
}

// Validates a list of {name, content}. Returns a clean copy or throws FileError with a student-friendly message.
function cleanFiles(files) {
  if (!Array.isArray(files) || files.length === 0) throw new FileError('The answer has no files.');
  if (files.length > MAX_FILES) throw new FileError(`The answer has more than ${MAX_FILES} files.`);
  const seen = new Set();
  let bytes = 0;
  const out = files.map((f) => {
    if (!f || typeof f !== 'object') throw new FileError('The answer contains an invalid file.');
    if (!validName(f.name)) throw new FileError(`"${String(f && f.name).slice(0, 80)}" is not an allowed file name.`);
    if (typeof f.content !== 'string') throw new FileError(`"${f.name}" has no text content.`);
    if (seen.has(f.name)) throw new FileError(`"${f.name}" appears twice.`);
    seen.add(f.name);
    bytes += Buffer.byteLength(f.content, 'utf8');
    return { name: f.name, content: f.content };
  });
  if (bytes > MAX_BYTES) {
    const e = new FileError('The answer is larger than 2 MB.');
    e.status = 413;
    throw e;
  }
  return out;
}

module.exports = { validName, cleanFiles, MAX_FILES, MAX_BYTES };
