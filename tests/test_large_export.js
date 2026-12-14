// Run with: node tests/test_large_export.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {webcrypto} = require('node:crypto');
const {TextEncoder} = require('node:util');
const html = fs.readFileSync('api/templates/index.html', 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const extract = (start, end) => script.slice(script.indexOf(start), script.indexOf(end));

let chunks, writes, closed, aborted, cancelled;
const writable = {
  async write(value) { writes.push([...value]); },
  async close() { closed = true; },
  async abort() { aborted = true; }
};
const rootDir = {
  async getDirectoryHandle() { return this; },
  async getFileHandle() { return {async createWritable() { return writable; }}; }
};
const ctx = vm.createContext({rootDir, console, crypto: webcrypto, TextEncoder, Uint8Array});
vm.runInContext(extract('const utf8Len = ', 'const fsName = ') + extract('async function writeFile(', 'function downloadBlob('), ctx);
const reset = values => { chunks = values.map(v => Uint8Array.from(v)); writes = []; closed = aborted = cancelled = false; };
const response = () => ({body: {getReader() { return {
  async read() { return chunks.length ? {done: false, value: chunks.shift()} : {done: true}; },
  async cancel() { cancelled = true; }
}; }}});

(async () => {
  reset([[0x50], [0x4b, 3, 4], [5, 6]]);
  const normal = await ctx.streamExport(response(), ['account', 'course'], 'course.imscc', 6);
  assert.equal(normal.size, 6);
  assert.equal(normal.shortened, false);
  assert.equal(writes.length, 3);
  assert.equal(closed, true);
  assert.equal(aborted, false);

  reset([[0x50], [0x4b, 3]]);
  await assert.rejects(ctx.streamExport(response(), [], 'course.imscc', 100), /incomplete/);
  assert.equal(aborted, true);
  assert.equal(closed, false);
  assert.equal(cancelled, true);

  reset([[0x3c, 0x68]]);
  await assert.rejects(ctx.streamExport(response(), [], 'course.imscc', 0), /not a valid zip/);
  assert.equal(aborted, true);

  let attempts = 0;
  const longName = '123456789_' + '界'.repeat(60);
  const directory = prefix => ({
    async getDirectoryHandle(part) {
      attempts++;
      const path = prefix + '/' + part;
      if (Buffer.byteLength(path) > 100) throw new Error('File name too long');
      return directory(path);
    },
    async getFileHandle() { return {async createWritable() { return writable; }}; }
  });
  ctx.rootDir = directory('');
  reset([[0x50, 0x4b, 3, 4]]);
  const shortened = await ctx.streamExport(response(), [longName, 'Term', longName], 'course.imscc', 4);
  assert.equal(shortened.shortened, true);
  assert.ok(shortened.parts.every(part => Buffer.byteLength(part) <= 28));
  assert.equal(shortened.parts[0], shortened.parts[2]);
  assert.equal(shortened.parts[1], 'Term');
  assert.equal(shortened.size, 4);
  assert.ok(attempts > 1);
  assert.equal(closed, true);
  const saved = await ctx.writeFile([longName], 'people.csv', 'data');
  assert.equal(saved.shortened, true);
  assert.equal(saved.parts[0], shortened.parts[0]);
  const other = await ctx.writeFile([longName + 'different'], 'people.csv', 'data');
  assert.notEqual(other.parts[0], saved.parts[0]);

  attempts = 0;
  ctx.rootDir = {async getDirectoryHandle() { attempts++; const e = new Error('Permission denied'); e.name = 'NotAllowedError'; throw e; }};
  await assert.rejects(ctx.writeFile([longName], 'people.csv', 'data'), /Permission denied/);
  assert.equal(attempts, 1);

  const state = {streamed: false, fallback: false};
  const runCtx = vm.createContext({
    CONTENT: {common_cartridge: 'course.imscc'}, setJob: (j, fields) => Object.assign(j, fields),
    cv: async () => ({data: {id: 8, workflow_state: 'exported', attachment: {url: 'https://files.example/large', size: 5_000_000_000}}}),
    fetch: async () => ({ok: true, headers: {get: () => 'application/zip'}, body: {getReader() {}}}),
    streamExport: async (_response, parts, name, expected) => { state.streamed = true; assert.equal(expected, 5_000_000_000); return {size: expected, parts, shortened: false}; },
    courseParts: () => ['account', 'course'], browserDownload: () => { state.fallback = true; },
    Date, Uint8Array
  });
  vm.runInContext(extract('async function runContent(', 'async function runRecords('), runCtx);
  const job = {course: {id: 42}, type: 'common_cartridge', saveMode: 'folder'};
  await runCtx.runContent(job);
  assert.equal(state.streamed, true);
  assert.equal(state.fallback, false);
  assert.equal(job.size, 5_000_000_000);
  assert.equal(job.path, 'account/course/course.imscc');
  runCtx.fetch = async () => ({ok: true, headers: {get: () => 'application/zip'}, body: {async cancel() {}}});
  const downloadJob = {course: {id: 43}, type: 'common_cartridge', saveMode: 'download'};
  await runCtx.runContent(downloadJob);
  assert.equal(state.fallback, true);
  assert.match(downloadJob.warning, /check Downloads/);

  runCtx.cv = async request => request.url
    ? {data: {message: 'The course export could not access a file.'}}
    : {data: {id: 99, workflow_state: 'failed', progress_url: 'https://canvas.example/api/v1/progress/5'}};
  const failedJob = {course: {id: 44}, type: 'common_cartridge', saveMode: 'folder'};
  await assert.rejects(runCtx.runContent(failedJob), /export ID 99.*could not access a file/);
  assert.equal(failedJob.exportId, null);
  assert.equal(failedJob.lastFailedExportId, 99);

  runCtx.cv = async request => request.url ? {data: {}} : {data: {id: 100, workflow_state: 'failed', progress_url: 'https://canvas.example/api/v1/progress/6'}};
  await assert.rejects(runCtx.runContent({course: {id: 45}, type: 'common_cartridge'}), /Canvas did not provide a reason/);

  const queueCtx = vm.createContext({
    saveMode: 'folder', rootDir: {name: 'Archive'}, CONTENT: {common_cartridge: 'course.imscc'},
    setJob: (j, fields) => Object.assign(j, fields),
    runContent: async () => { const e = new Error('Not connected to Canvas'); e.status = 401; throw e; },
    addManifest: () => { throw Error('Paused jobs must not be added to the manifest'); },
    markExported() {}, updatePlan() {}, Date
  });
  vm.runInContext(`let queuePaused = false; ${extract('async function runJob(', 'async function sha256(')}`, queueCtx);
  const paused = {course: {id: 42}, type: 'common_cartridge'};
  await queueCtx.runJob(paused);
  assert.equal(paused.status, 'paused');
  assert.match(paused.error, /Reconnect/);
  assert.equal(vm.runInContext('queuePaused', queueCtx), true);
  console.log('Large package streaming and expired connection checks passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
