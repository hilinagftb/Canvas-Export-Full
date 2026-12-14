// Run with: node tests/test_export_accounts.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('api/templates/index.html', 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
new vm.Script(script);
const extract = (start, end) => script.slice(script.indexOf(start), script.indexOf(end));
const elements = new Map();
function element(id) {
  if (!elements.has(id)) elements.set(id, {value: '', textContent: '', innerHTML: '', checked: false,
    indeterminate: false, classList: {add() {}, remove() {}, toggle() {}}, addEventListener() {}, querySelectorAll() { return []; }});
  return elements.get(id);
}
const calls = [];
let failPath = '';
const replies = {
  '/accounts/1/courses': [
    {id: 11, name: 'Parent course', account_id: 1},
    {id: 12, name: 'A long course title '.repeat(5), account_id: 2},
    {id: 13, name: 'Another course', account_id: 3}
  ],
  '/accounts/2/courses': [{id: 12, name: 'A long course title '.repeat(5), account_id: 2}],
  '/accounts/3/courses': [{id: 13, name: 'Another course', account_id: 3}]
};
const ctx = vm.createContext({
  $: element, console, esc: s => String(s), n: x => String(x), updatePlan() {}, render() {},
  paginate: async path => { calls.push(path); if (path === failPath) throw Error('Access denied'); return replies[path]; }
});
const code = `
let courses = [], selected = new Set(), onlySelected = false, accountId = '', courseLoadRequest = 0;
let exportAccounts = [], selectedAccounts = new Set(), accountExpanded = new Set();
${extract('const safe = ', 'const nowStr = ')}
${extract('function renderAccountTree()', 'function filtered()')}
${extract('const courseParts = ', 'function enqueue(')}
`;
vm.runInContext(code, ctx);
const evaluate = code => vm.runInContext(code, ctx);
evaluate(`exportAccounts = [
  {id:'1', label:'University', path:[{id:'1', name:'University'}]},
  {id:'2', label:'University / Science', path:[{id:'1', name:'University'}, {id:'2', name:'Science'}]},
  {id:'3', label:'University / Arts', path:[{id:'1', name:'University'}, {id:'3', name:'Arts'}]}
]; selectedAccounts = new Set(['1', '2', '3']);`);

(async () => {
  evaluate("accountExpanded = new Set(['1']); renderAccountTree()");
  assert.match(element('#accountList').innerHTML, /University/);
  assert.match(element('#accountList').innerHTML, /Included by parent/);
  element('#accountSearch').value = 'science';
  evaluate('renderAccountTree()');
  assert.match(element('#accountList').innerHTML, /Science/);
  assert.doesNotMatch(element('#accountList').innerHTML, /Arts/);
  element('#accountSearch').value = '';
  await evaluate('loadCourses()');
  assert.deepEqual(calls, ['/accounts/1/courses']);
  assert.equal(evaluate('selected.size'), 3);
  assert.deepEqual(JSON.parse(evaluate('JSON.stringify(courseParts(courses.find(c => c.id === 12)))')),
    ['1_University', '2_Science', 'no_term', '12_' + 'A long course title '.repeat(5).trimEnd()]);

  calls.length = 0;
  evaluate("selectedAccounts = new Set(['2', '3'])");
  await evaluate('loadCourses()');
  assert.deepEqual(calls, ['/accounts/2/courses', '/accounts/3/courses']);
  assert.equal(evaluate('selected.size'), 2);
  assert.deepEqual(JSON.parse(evaluate('JSON.stringify(courseParts(courses.find(c => c.id === 13)))')).slice(0, 2),
    ['1_University', '3_Arts']);
  evaluate(`exportAccounts.push({id:'1234567890123456', path:[{id:'1234567890123456', name:'界'.repeat(200)}]})`);
  const longParts = JSON.parse(evaluate(`JSON.stringify(courseParts({id:42, name:'界'.repeat(200), account_id:'1234567890123456', term:'界'.repeat(200)}))`));
  assert.ok(longParts.every(part => Buffer.byteLength(part, 'utf8') <= 240));
  assert.ok(longParts[0].startsWith('1234567890123456_'));
  assert.ok(longParts[2].startsWith('42_'));
  assert.equal(evaluate("fsName('CON.txt')"), '_CON.txt');

  failPath = '/accounts/3/courses';
  await evaluate('loadCourses()');
  assert.equal(evaluate('selected.size'), 0);
  assert.equal(evaluate('courses.length'), 0);
  assert.match(element('#tbody').innerHTML, /Access denied/);

  failPath = '';
  let releaseOldRequest;
  ctx.paginate = path => path === '/accounts/2/courses'
    ? new Promise(resolve => { releaseOldRequest = () => resolve(replies[path]); })
    : Promise.resolve(replies[path]);
  evaluate("selectedAccounts = new Set(['2'])");
  const oldRequest = evaluate('loadCourses()');
  evaluate("selectedAccounts = new Set(['3'])");
  await evaluate('loadCourses()');
  releaseOldRequest();
  await oldRequest;
  assert.equal(evaluate('courses.length'), 1);
  assert.equal(evaluate('courses[0].id'), 13);

  evaluate('selectedAccounts.clear()');
  await evaluate('loadCourses()');
  assert.equal(evaluate('selected.size'), 0);
  assert.match(element('#tbody').innerHTML, /Choose one or more accounts/);
  console.log('Account selection and export hierarchy checks passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
