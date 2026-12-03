# Exam B: instructions and self-check tests (copy into Moodle)

**Activity description (instructions):**
Add a heading `<h1>` that says "Hello CADT" and a button with id `greet`.
When the button is clicked, show "Welcome!" in the paragraph with id `out`.

**Time limit:** 30 minutes

**Test 1** name: `Heading says Hello CADT`
```js
const h = doc.querySelector('h1');
return !!h && h.textContent.trim() === 'Hello CADT';
```

**Test 2** name: `Button shows Welcome!`
```js
const b = doc.getElementById('greet');
if (!b) return false;
b.click();
return doc.getElementById('out').textContent.trim() === 'Welcome!';
```

**A correct answer** (to show 2 / 2 passing):
- index.html: add `<h1>Hello CADT</h1>` and `<button id="greet">Greet</button>` above `<p id="out">`
- script.js: `document.getElementById('greet').onclick = () => { document.getElementById('out').textContent = 'Welcome!'; };`
