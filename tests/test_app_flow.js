// Run with: node tests/test_app_flow.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('api/templates/index.html', 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const elements = new Map();
function el(selector) {
  if (!elements.has(selector)) elements.set(selector, {
    value: '', textContent: '', innerHTML: '', disabled: false, checked: false, style: {}, dataset: {}, listeners: {},
    classList: {add() {}, remove() {}, toggle() {}, contains() { return false; }},
    addEventListener(type, fn) { this.listeners[type] = fn; },
    querySelector() { return el(selector + ' child'); }, querySelectorAll() { return []; },
    setAttribute() {}, focus() {}
  });
  return elements.get(selector);
}
const checks = ['common_cartridge', 'zip', 'qti', 'people', 'grades', 'discussions', 'quiz_results'].map(value => ({value, checked: value === 'common_cartridge'}));
const radios = [{value: 'folder'}, {value: 'download'}];
const doc = {activeElement: null, querySelector: el, addEventListener() {}, querySelectorAll(selector) {
  if (selector === 'aside .opt input[type=checkbox]') return checks;
  if (selector === 'aside .opt input[type=checkbox]:checked') return checks.filter(x => x.checked);
  if (selector === 'input[name=savemode]') return radios;
  return [];
}};
const ctx = vm.createContext({document: doc, window: {addEventListener() {}}, localStorage: {getItem() { return ''; }},
  console, setTimeout, clearTimeout, Blob, TextEncoder, Uint8Array, DataView, URL, Date, Math});
vm.runInContext(script, ctx);
vm.runInContext(`paginate = async path => {
  if (path === '/accounts') return [{id:1,name:'University'}];
  if (path === '/accounts/1/sub_accounts') return [{id:2,name:'Science',parent_account_id:1,course_count:1}];
  if (path === '/accounts/2/courses') return [{id:42,name:'Long science course',account_id:2,term:{name:'Fall'}}];
  throw new Error('Unexpected request: ' + path);
};`, ctx);
(async () => {
  await vm.runInContext("enterApp('Admin', 'https://canvas.example', [])", ctx);
  assert.match(el('#accountList').innerHTML, /Science/);
  el('#accountList').listeners.change({target: {type:'checkbox', checked:true, value:'2'}});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(vm.runInContext('selected.size', ctx), 1);
  assert.match(el('#exportSummary').innerHTML, /1 course</);
  assert.match(el('#exportSummary').innerHTML, /Course package/);
  assert.equal(el('#btnExport').disabled, false);
  assert.match(el('#dashboard').innerHTML, /Ready when you are/);
  console.log('App initialization and selection flow checks passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
