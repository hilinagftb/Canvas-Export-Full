// Run with: node tests/test_resume.js
// Simulates a page reload: progress saved by one page load is restored by the next.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('api/templates/index.html', 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

// Tiny in-memory stand-in for IndexedDB, shared between "page loads".
const data = new Map();
const fakeDB = {createObjectStore() {}, transaction() {
  const t = {}, s = {
    get: k => ({result: structuredClone(data.get(k))}),
    put: (v, k) => { data.set(k, structuredClone(v)); return {result: k}; },
    delete: k => { data.delete(k); return {}; }};
  t.objectStore = () => s; setTimeout(() => t.oncomplete()); return t;
}};
const indexedDB = {open() { const r = {}; setTimeout(() => { r.result = fakeDB; r.onupgradeneeded?.(); r.onsuccess(); }); return r; }};

function page() {
  const elements = new Map();
  const el = selector => {
    if (!elements.has(selector)) elements.set(selector, {
      value: '', textContent: '', innerHTML: '', disabled: false, checked: false, style: {}, dataset: {}, listeners: {},
      classList: {add() {}, remove() {}, toggle() {}, contains() { return false; }},
      addEventListener(type, fn) { this.listeners[type] = fn; },
      querySelector() { return el(selector + ' child'); }, querySelectorAll() { return []; }, setAttribute() {}, focus() {}});
    return elements.get(selector);
  };
  const checks = ['common_cartridge', 'zip', 'qti', 'people', 'grades', 'discussions', 'quiz_results'].map(value => ({value, checked: value === 'common_cartridge'}));
  const layouts = ['hierarchy', 'term', 'flat'].map(value => ({value}));
  const doc = {activeElement: null, querySelector: el, getElementById: id => el('#' + id), addEventListener() {}, querySelectorAll(selector) {
    if (selector === 'aside .opt input[type=checkbox]') return checks;
    if (selector === 'aside .opt input[type=checkbox]:checked') return checks.filter(x => x.checked);
    if (selector === 'input[name=layout]') return layouts;
    return [];
  }};
  const ctx = vm.createContext({document: doc, window: {addEventListener() {}}, localStorage: {getItem() { return ''; }}, indexedDB, structuredClone,
    console, setTimeout, clearTimeout, Blob, TextEncoder, Uint8Array, DataView, URL, Date, Math});
  vm.runInContext(script, ctx);
  vm.runInContext(`paginate = async path => {
    if (path === '/accounts') return [{id:1,name:'University'}];
    if (path === '/accounts/1/sub_accounts') return [{id:2,name:'Science',parent_account_id:1,course_count:2}];
    if (path === '/accounts/2/courses') return [{id:42,name:'Biology',account_id:2,term:{name:'Fall'}},{id:43,name:'Chemistry',account_id:2,term:{name:'Fall'}}];
    throw new Error('Unexpected request: ' + path);
  };`, ctx);
  return {ctx, el, checks, layouts, run: code => vm.runInContext(code, ctx)};
}
const tick = (ms = 900) => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  // First visit: choose an account, a layout, and record some progress.
  const a = page();
  await a.run("enterApp('Admin', 'https://canvas.example', [])");
  a.el('#accountList').listeners.change({target: {type: 'checkbox', checked: true, value: '2'}});
  await tick(10);
  assert.equal(a.run('selected.size'), 2);
  a.layouts[1].onchange();  // "Without subaccounts"
  assert.deepEqual(JSON.parse(a.run('JSON.stringify(courseParts(courses[0]))')), ['Fall', '42_Biology']);
  a.run(`const c = courses.find(c => c.id === 42), d = courses.find(c => c.id === 43);
    jobs.push({id:'j1', course:c, type:'common_cartridge', status:'done', files:[{name:'course.imscc', path:'Fall/42_Biology/course.imscc'}]});
    jobs.push({id:'j2', course:d, type:'common_cartridge', status:'exporting', exportId: 777, files:[]});
    selected.delete(43); render();`);
  await tick();
  assert.ok(data.has('progress:https://canvas.example'));

  // Reload: everything comes back; the interrupted export waits for Resume.
  const b = page();
  await b.run("enterApp('Admin', 'https://canvas.example', [])");
  await tick(10);
  assert.equal(b.run('jobs.length'), 2);
  assert.equal(b.run("jobs.find(j => j.id === 'j1').status"), 'done');
  assert.equal(b.run("jobs.find(j => j.id === 'j2').status"), 'paused');
  assert.equal(b.run("jobs.find(j => j.id === 'j2').exportId"), 777);
  assert.equal(b.run('folderLayout'), 'term');
  assert.deepEqual(JSON.parse(b.run('JSON.stringify([...selectedAccounts])')), ['2']);
  assert.deepEqual(JSON.parse(b.run('JSON.stringify([...selected])')), [42]);
  assert.match(b.el('#resumeBar').innerHTML, /1<\/b> export is paused/);
  assert.match(b.el('#dashboard').innerHTML, /Exports paused/);
  assert.match(b.el('#tbody').innerHTML, /Exported: Course package/);
  assert.match(b.el('#plan').innerHTML, /1 already exported and will be skipped/);
  // Exporting again requeues the paused job instead of adding a duplicate, and skips the finished one.
  assert.equal(b.run("enqueue(courses.find(c => c.id === 42), 'common_cartridge')"), false);
  b.run('queuePaused = true');  // keep the runner from calling Canvas in this test
  assert.equal(b.run("enqueue(courses.find(c => c.id === 43), 'common_cartridge')"), true);
  assert.equal(b.run('jobs.length'), 2);
  assert.equal(b.run("jobs.find(j => j.id === 'j2').status"), 'queued');
  console.log('Saved progress and resume checks passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
