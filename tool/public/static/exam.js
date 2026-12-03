/* Student exam page: editor, live preview, local Check, Submit to the LMS. */
(function () {
  const boot = JSON.parse(document.getElementById('boot').textContent);
  const { session, exam } = boot;
  const isText = exam.type === 'text';
  // Stable per student + exam (from the server), so autosave and the timer survive closing and reopening the exam.
  const storeKey = `examconnect:${boot.saveKey || session.slice(-24)}`;
  const locked = Boolean(boot.locked);
  let submitted = false;

  const $ = (id) => document.getElementById(id);
  $('title').textContent = exam.title;
  document.title = exam.title;
  $('who').textContent = boot.user || '';
  $('instructions').textContent = exam.instructions || '';
  if (boot.instructor) {
    const caps = boot.caps || {};
    const yes = (v) => (v ? '✅' : '❌');
    const esc = (t) => String(t == null ? '' : t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const edit = exam.setupUrl
      ? `Edit instructions in the activity settings, and starter files, tests and settings on <a href="${esc(exam.setupUrl)}" target="_top">Exam files and tests</a>.`
      : 'Edit the exam in your LMS: activity name = title, description = instructions, custom parameters = settings.';
    const modeLine = exam.mode === 'adapter'
      ? '<span class="mode ad">Mode: LTI + ExamConnect adapter</span>'
      : '<span class="mode lti">Mode: LTI only (no adapter)</span>';
    const lost = exam.mode === 'adapter' ? '' : `<div class="lost"><b>Without the adapter this exam has:</b>
      <ul><li>No starter files: students start from blank files</li><li>No self-check tests: the Check button has nothing to run</li>
      <li>Answer returns only as text in the gradebook comment (needs grade sync on), no files, no zip for the AI grader</li></ul></div>`;
    $('teacherBar').innerHTML = `
      <div class="tb-main">${modeLine}<br><b>Teacher preview.</b> This is what students see. The exam is created in your LMS; this website only hosts it.<br>
        Loaded from: ${esc(exam.source)}. ${exam.files.length} file(s), ${exam.tests.length} self-check test(s)${exam.durationMinutes ? `, ${exam.durationMinutes} min` : ''}${exam.requireSEB ? ', SEB required' : ''}.<br>${edit}${lost}</div>
      <div class="caps"><h3>What this LMS can receive</h3><div class="caps-grid">
        <span>Answers go back via</span><b>${esc(caps.label)}</b>
        <span>Answer arrives as</span><b>${esc(caps.answerArrives)}</b>
        <span>Teacher reads it in</span><b>${esc(caps.teacherView)}</b>
        <span>Download all as zip</span><b>${yes(caps.teacherZip)}</b>
        <span>Marked "Submitted"</span><b>${yes(caps.submittedMark)}</b></div></div>`;
    $('teacherBar').hidden = false;
    $('submitBtn').disabled = true;
    $('submitBtn').title = 'Submitting is only for students';
  }
  if (locked) {
    showInfo(`You already submitted this exam${exam.lastSubmitted ? ` on ${new Date(exam.lastSubmitted).toLocaleString()}` : ''}. Resubmitting is turned off, so your answer can't be changed.`);
  } else if (!boot.instructor && exam.attempts > 0) {
    showInfo(`You have submitted ${exam.attempts} time(s)${exam.lastSubmitted ? `, last on ${new Date(exam.lastSubmitted).toLocaleString()}` : ''}. Submitting again replaces it; the latest one counts.`);
  }
  function showInfo(text) {
    $('infoBar').textContent = text;
    $('infoBar').hidden = false;
  }
  if (boot.caps && boot.caps.problem) {
    $('capsWarn').textContent = `${boot.caps.problem} You can still work; use "Download copy" to keep your answer.`;
    $('capsWarn').hidden = false;
  }

  // ---------- saved work (survives a refresh or a crash) ----------
  function loadSaved() {
    try { return JSON.parse(localStorage.getItem(storeKey) || 'null'); } catch { return null; }
  }
  function save() {
    if (locked) return;
    try { localStorage.setItem(storeKey, JSON.stringify(currentAnswer())); } catch { /* storage unavailable */ }
  }
  const saved = loadSaved();

  // ---------- status toast ----------
  let toastTimer;
  function status(msg, kind = 'info', ms = 4000) {
    const el = $('status');
    el.textContent = msg;
    el.className = `status ${kind}`;
    el.hidden = false;
    clearTimeout(toastTimer);
    if (ms) toastTimer = setTimeout(() => { el.hidden = true; }, ms);
  }

  // ---------- timer (shows time left; the LMS/SEB still controls access) ----------
  if (exam.durationMinutes) {
    const startKey = `${storeKey}:start`;
    let start = Date.now();
    try { start = Number(localStorage.getItem(startKey)) || start; localStorage.setItem(startKey, String(start)); } catch { /* ignore */ }
    const end = start + exam.durationMinutes * 60000;
    let warned = false;
    const tick = () => {
      const left = Math.max(0, end - Date.now());
      const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000);
      $('timer').textContent = left > 0 ? `⏱ ${m}:${String(s).padStart(2, '0')}` : '⏱ Time is up';
      $('timer').classList.toggle('low', left < 5 * 60000);
      if (left === 0 && !warned && !boot.instructor && !locked && !submitted) {
        warned = true;
        status('Time is up. Submit your answer now.', 'err', 0);
      }
    };
    tick(); setInterval(tick, 1000);
  }

  // ---------- text-answer exam ----------
  let textArea;
  if (isText) {
    $('main').classList.add('text');
    $('previewCol').remove();
    $('tabs').remove();
    $('runBtn').remove();
    $('checkBtn').remove();
    textArea = document.createElement('textarea');
    textArea.className = 'answer';
    textArea.placeholder = 'Type your answer here…';
    textArea.value = (saved && saved.text) || '';
    textArea.addEventListener('input', save);
    $('editor').appendChild(textArea);
  }

  // ---------- multi-file code exam ----------
  const files = isText ? [] : exam.files.map((f) => ({ name: f.name, content: f.content }));
  if (!isText && saved && Array.isArray(saved.files)) {
    for (const f of files) {
      const s = saved.files.find((x) => x.name === f.name);
      if (s) f.content = s.content;
    }
  }
  let active = 0;
  let monacoEditor = null;
  let models = [];
  let fallback = null;

  function langFor(name) {
    const ext = name.split('.').pop().toLowerCase();
    return { html: 'html', htm: 'html', css: 'css', js: 'javascript', json: 'json', dart: 'dart', ts: 'typescript', py: 'python', md: 'markdown' }[ext] || 'plaintext';
  }
  function syncFromEditor() {
    if (monacoEditor) files.forEach((f, i) => { f.content = models[i].getValue(); });
    else if (fallback) files[active].content = fallback.value;
  }
  function renderTabs() {
    const tabs = $('tabs');
    tabs.innerHTML = '';
    files.forEach((f, i) => {
      const b = document.createElement('button');
      b.textContent = f.name;
      b.className = i === active ? 'active' : '';
      b.onclick = () => openFile(i);
      tabs.appendChild(b);
    });
  }
  function openFile(i) {
    syncFromEditor();
    active = i;
    if (monacoEditor) monacoEditor.setModel(models[i]);
    else if (fallback) fallback.value = files[i].content;
    renderTabs();
  }
  function useFallback() {
    if (monacoEditor || fallback) return;
    fallback = document.createElement('textarea');
    fallback.spellcheck = false;
    fallback.value = files[active] ? files[active].content : '';
    fallback.addEventListener('input', () => { files[active].content = fallback.value; save(); });
    fallback.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const { selectionStart: a, selectionEnd: b } = fallback;
        fallback.setRangeText('  ', a, b, 'end');
        files[active].content = fallback.value;
      }
    });
    $('editor').appendChild(fallback);
  }
  function loadMonaco() {
    const base = `${location.origin}/monaco`;
    const giveUp = setTimeout(useFallback, 6000);
    const s = document.createElement('script');
    s.src = `${base}/vs/loader.js`;
    s.onerror = () => { clearTimeout(giveUp); useFallback(); };
    s.onload = () => {
      window.require.config({ paths: { vs: `${base}/vs` } });
      window.require(['vs/editor/editor.main'], () => {
        clearTimeout(giveUp);
        if (fallback) { syncFromEditor(); fallback.remove(); fallback = null; }
        models = files.map((f) => window.monaco.editor.createModel(f.content, langFor(f.name)));
        models.forEach((m) => m.onDidChangeContent(() => { syncFromEditor(); save(); }));
        monacoEditor = window.monaco.editor.create($('editor'), {
          model: models[active], theme: 'vs-dark', automaticLayout: true, minimap: { enabled: false }, fontSize: 13, tabSize: 2, readOnly: locked,
        });
      });
    };
    document.head.appendChild(s);
  }
  if (!isText) { renderTabs(); loadMonaco(); }

  // ---------- console: messages from the preview page ----------
  const CAPTURE = '<script>(function(){function s(k,a){try{parent.postMessage({ecx:"console",k:k,m:Array.prototype.map.call(a,function(x){try{return typeof x==="object"?JSON.stringify(x):String(x)}catch(e){return String(x)}}).join(" ")},"*")}catch(e){}}' +
    '["log","info","warn","error"].forEach(function(k){var o=console[k];console[k]=function(){s(k,arguments);o.apply(console,arguments)}});' +
    'window.addEventListener("error",function(e){s("error",[e.message+(e.lineno?" (line "+e.lineno+")":"")])});' +
    'window.addEventListener("unhandledrejection",function(e){s("error",["Unhandled promise: "+((e.reason&&e.reason.message)||e.reason)])});})();<\/script>';
  let consoleCount = 0;
  function clearConsole() {
    consoleCount = 0;
    if ($('consoleOut')) $('consoleOut').innerHTML = '';
  }
  window.addEventListener('message', (e) => {
    const frame = $('preview');
    if (!frame || e.source !== frame.contentWindow || !e.data || e.data.ecx !== 'console') return;
    const out = $('consoleOut');
    if (consoleCount === 0) out.innerHTML = '';
    if (++consoleCount > 500) return;
    const line = document.createElement('div');
    line.className = e.data.k === 'error' ? 'error' : e.data.k === 'warn' ? 'warn' : '';
    line.textContent = `${e.data.k === 'error' ? '✘ ' : e.data.k === 'warn' ? '⚠ ' : '› '}${e.data.m}`;
    out.appendChild(line);
    out.scrollTop = out.scrollHeight;
  });

  // ---------- preview: index.html with linked local files inlined ----------
  function buildPage() {
    syncFromEditor();
    const byName = Object.fromEntries(files.map((f) => [f.name, f.content]));
    const norm = (ref) => ref.replace(/^\.\//, '');
    const entry = files.find((f) => /(^|\/)index\.html?$/i.test(f.name)) || files.find((f) => /\.html?$/i.test(f.name));
    if (!entry) return '<p>No HTML file in this exam.</p>';
    let html = entry.content;
    html = html.replace(/<link\b[^>]*href=["']([^"']+\.css)["'][^>]*>/gi, (m, href) =>
      norm(href) in byName ? `<style data-file="${norm(href)}">\n${byName[norm(href)]}\n</style>` : m);
    html = html.replace(/<script\b([^>]*)src=["']([^"']+\.js)["']([^>]*)>\s*<\/script>/gi, (m, a, src, b) =>
      norm(src) in byName ? `<script${a}${b} data-file="${norm(src)}">\n${byName[norm(src)].replace(/<\/script/gi, '<\\/script')}\n</script>` : m);
    // Console capture goes first so it sees everything the page logs.
    html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (h) => h + CAPTURE) : CAPTURE + html;
    return html;
  }
  function runPreview() {
    return new Promise((resolve) => {
      const frame = $('preview');
      frame.onload = () => setTimeout(resolve, 150);
      clearConsole();
      frame.srcdoc = buildPage();
    });
  }

  // ---------- Check: run the teacher's self-check tests in this browser ----------
  async function check() {
    const box = $('results');
    if (!exam.tests || !exam.tests.length) {
      box.hidden = false;
      box.innerHTML = '<div class="status info">This exam has no self-check tests. Use Run preview.</div>';
      return;
    }
    await runPreview();
    const frame = $('preview');
    const doc = frame.contentDocument, win = frame.contentWindow;
    const rows = [];
    let passed = 0;
    for (const t of exam.tests) {
      let ok = false, note = '';
      try {
        const fn = new Function('doc', 'win', `return (async () => { ${t.code}\n })();`);
        ok = Boolean(await Promise.race([fn(doc, win), new Promise((_, rej) => setTimeout(() => rej(new Error('timed out')), 3000))]));
      } catch (e) { note = e.message; }
      if (ok) passed++;
      rows.push(`<li class="${ok ? 'pass' : 'fail'}">${ok ? '✔' : '✘'} ${escapeHtml(t.name)}${note ? ` <span class="hint">(${escapeHtml(note)})</span>` : ''}</li>`);
    }
    box.hidden = false;
    box.innerHTML = `<div class="status ${passed === exam.tests.length ? 'ok' : 'err'}">${passed} / ${exam.tests.length} checks passed</div><ul>${rows.join('')}</ul>`;
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // ---------- Submit ----------
  function currentAnswer() {
    if (isText) return { text: textArea ? textArea.value : '' };
    syncFromEditor();
    return { files: files.map((f) => ({ name: f.name, content: f.content })) };
  }
  function confirmBox(text) {
    return new Promise((resolve) => {
      const m = document.createElement('div');
      m.className = 'modal';
      m.innerHTML = `<div><h3>Submit your answer?</h3><p>${escapeHtml(text)}</p><div class="row"><button data-v="0">Cancel</button><button class="primary" data-v="1">Submit</button></div></div>`;
      m.addEventListener('click', (e) => { const v = e.target.dataset.v; if (v) { m.remove(); resolve(v === '1'); } });
      document.body.appendChild(m);
    });
  }
  async function submit() {
    const msg = exam.allowResubmit
      ? 'Your answer goes to your teacher in the LMS. You can submit again later; the latest one counts.'
      : 'Your answer goes to your teacher in the LMS. You cannot change it after this.';
    if (!(await confirmBox(msg))) return;
    const btn = $('submitBtn');
    btn.disabled = true;
    status('Submitting…', 'info', 0);
    try {
      const res = await fetch('/api/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session}` },
        body: JSON.stringify(currentAnswer()),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Server error ${res.status}`);
      submitted = true;
      const when = new Date(data.submittedAt).toLocaleTimeString();
      status(`Submitted at ${when}${data.attempt ? ` (attempt ${data.attempt})` : ''}. Your teacher can see it in the LMS.`, 'ok', 0);
      if (!exam.allowResubmit) {
        lockEditing();
        return;
      }
    } catch (e) {
      status(`Not submitted: ${e.message} Your work is still saved here — try again, or use "Download copy".`, 'err', 0);
    }
    btn.disabled = false;
  }

  function lockEditing() {
    if (monacoEditor) monacoEditor.updateOptions({ readOnly: true });
    if (fallback) fallback.readOnly = true;
    if (textArea) textArea.readOnly = true;
    $('submitBtn').disabled = true;
    $('submitBtn').textContent = 'Submitted';
  }

  function downloadCopy() {
    const a = currentAnswer();
    const text = isText ? a.text : a.files.map((f) => `===== ${f.name} =====\n${f.content}`).join('\n\n');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${exam.title.replace(/[^\w-]+/g, '_')}_answer.txt`;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (!isText) {
    $('runBtn').onclick = runPreview;
    $('clearConsole').onclick = clearConsole;
    $('checkBtn').onclick = check;
    runPreview();
  }
  $('submitBtn').onclick = submit;
  $('backupBtn').onclick = downloadCopy;
  if (locked) {
    submitted = true;
    lockEditing();
    const whenReady = setInterval(() => { if (monacoEditor || fallback || textArea) { lockEditing(); clearInterval(whenReady); } }, 200);
  }
  window.addEventListener('beforeunload', (e) => {
    if (!locked) save();
    if (!submitted && !boot.instructor) { e.preventDefault(); e.returnValue = ''; }
  });
  document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); status('Saved in this browser.', 'ok', 1500); } });
})();
