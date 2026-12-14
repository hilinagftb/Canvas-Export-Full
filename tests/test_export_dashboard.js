// Run with: node tests/test_export_dashboard.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('api/templates/index.html', 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const section = script.slice(script.indexOf('const RUNNING = '), script.indexOf('function filesHTML('));
const elements = new Map();
function $(id) {
  if (!elements.has(id)) elements.set(id, {innerHTML: '', textContent: '', disabled: false, querySelectorAll: () => [], classList: {toggle() {}}});
  return elements.get(id);
}
const radios = [{value: 'folder'}, {value: 'download'}];
const ctx = vm.createContext({$, $$: () => radios, window: {showDirectoryPicker() {}}, document: {activeElement: null}, n: String, esc: x => String(x).replace(/</g, '&lt;'),
  fmtBytes: x => x ? `${x} B` : '', filesHTML: () => 'files',
  TYPE_LABEL: {people: 'People', common_cartridge: 'Course package'},
  JOB_LABEL: {exporting: 'Canvas is packaging', done: 'Done', failed: 'Failed'}});
vm.runInContext(`let jobs = [], qStatus = 'all', qType = '', openJobs = new Set();\n${section}`, ctx);
const run = code => vm.runInContext(code, ctx);
run('renderJobs()');
assert.match($('#dashboard').innerHTML, /Ready when you are/);
assert.equal($('#btnRetry').disabled, true);
run(`jobs = [
  {id:'a', type:'people', course:{id:1, name:'Course <One>'}, status:'done', files:[{body:'csv'}], saveMode:'download', destination:'Downloads / records ZIP'},
  {id:'b', type:'common_cartridge', course:{id:2, name:'Course Two'}, status:'exporting', files:[], destination:'Folder: Archive'},
  {id:'c', type:'people', course:{id:3, name:'Course Three'}, status:'failed', error:'Denied', files:[]}
]; renderJobs();`);
assert.match($('#dashboard').innerHTML, /Export in progress/);
assert.match($('#dashboard').innerHTML, /67%/);
assert.match($('#dashboard').innerHTML, /Canvas is packaging: Course Two/);
assert.match($('#dashboard').innerHTML, /Recent failures/);
assert.match($('#dashboard').innerHTML, /Course Three<\/b>: Denied/);
assert.equal($('#btnRetry').disabled, false);
assert.ok(radios.every(r => r.disabled));
assert.equal($('#btnFolder').disabled, true);
assert.match($('#jobBody').innerHTML, /Course &lt;One>/);
assert.match($('#jobBody').innerHTML, /aria-expanded="false"/);
run("jobs[1].status = 'done'; jobs[1].warning = 'Saved elsewhere'; renderJobs()");
assert.match($('#dashboard').innerHTML, /Export finished with items to review/);
assert.match($('#dashboard').innerHTML, /1 course completed without issues · 2 need review/);
assert.match($('#dashboard').innerHTML, /Download records/);
run("jobs[1].warning = ''; jobs[2].status = 'done'; jobs[2].error = ''; renderJobs()");
assert.match($('#dashboard').innerHTML, /Export complete/);
assert.match($('#dashboard').innerHTML, /3 courses completed without issues/);
assert.equal($('#btnRetry').disabled, true);
assert.ok(radios.every(r => !r.disabled));
run("jobs[1].status = 'queued'; queuePaused = true; renderJobs()");
assert.ok(radios.every(r => !r.disabled));
assert.equal($('#btnFolder').disabled, false);
assert.match($('#dashboard').innerHTML, /Exports paused/);
console.log('Export dashboard checks passed');
