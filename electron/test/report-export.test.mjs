import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fixture, unchanged } from './helpers/native-export-fixture.mjs';

test('report export selects all destinations first and writes identical offline HTML and direct PDF without touching model history', async t => {
  const rendered = [], pdf = Buffer.from('%PDF-1.7\nreport pages\n'), f = await fixture(t, { printDocument: { reportPdf: async (_owner, html, current) => { current(); rendered.push(html); return { status: 'prepared', bytes: pdf }; } } });
  const before = f.opened.snapshot.files, htmlTarget = path.join(f.parent, 'architecture.html'), pdfTarget = path.join(f.parent, 'architecture.pdf');
  f.model.execute({ type: 'renameProject', name: 'Unsaved report one' }); f.model.execute({ type: 'renameProject', name: 'Unsaved report two' }); f.model.undo();
  const state = f.model.store.snapshot, history = f.model.store.history, revision = f.model.store.revision, token = f.session.documentToken;
  const picks = [htmlTarget, pdfTarget]; let picked = 0;
  f.picker(async (_window, options) => { assert.equal(options.properties.includes('showOverwriteConfirmation'), false); assert.deepEqual(options.filters[0].extensions, [picked === 0 ? 'html' : 'pdf']); return { canceled: false, filePath: picks[picked++] }; });
  const prepared = await f.service.prepareReportExport(f.event, ['html', 'pdf'], { html: 'architecture.html', pdf: 'architecture.pdf' }, token);
  assert.equal(prepared.status, 'ready'); assert.equal(picked, 2); assert.equal(rendered.length, 0);
  assert.deepEqual(prepared.targets, [{ format: 'html', name: 'architecture.html' }, { format: 'pdf', name: 'architecture.pdf' }]);
  assert.equal(JSON.stringify(prepared).includes(f.parent), false);
  const report = '<!doctype html><html><body><section>Included summary</section><section>Included view 1</section><section>Included view 2</section><section>Included notes: Кириллица</section></body></html>';
  const completed = await f.service.completeReportExport(f.event, prepared.planId, report, token);
  assert.deepEqual(completed, { status: 'complete', results: [{ format: 'html', status: 'saved', name: 'architecture.html' }, { format: 'pdf', status: 'saved', name: 'architecture.pdf' }] });
  assert.deepEqual(rendered, [report]); assert.deepEqual(await fs.readFile(htmlTarget), Buffer.from(report)); assert.deepEqual(await fs.readFile(pdfTarget), pdf);
  assert.equal(f.session.dirty, true); assert.deepEqual(f.model.store.snapshot, state); assert.deepEqual(f.model.store.history, history); assert.equal(f.model.store.revision, revision);
  await unchanged(f, before);
});

test('existing report destinations are rejected before generation and let the user choose another name or cancel', async t => {
  const rendered = [], f = await fixture(t, { printDocument: { reportPdf: async (_owner, html) => { rendered.push(html); return { status: 'prepared', bytes: Buffer.from('%PDF-1.7\n') }; } } });
  const existing = path.join(f.parent, 'existing.html'), replacement = path.join(f.parent, 'replacement.html'); await fs.writeFile(existing, 'keep this file');
  let picks = [existing, replacement]; f.picker(async () => ({ canceled: false, filePath: picks.shift() }));
  const prepared = await f.service.prepareReportExport(f.event, ['html'], { html: 'report.html' }, f.session.documentToken);
  assert.equal(prepared.status, 'ready'); assert.equal(prepared.targets[0].name, 'replacement.html'); assert.equal(f.messages.length, 1);
  assert.match(f.messages[0][1].message, /уже существует/); assert.equal(rendered.length, 0); assert.equal(await fs.readFile(existing, 'utf8'), 'keep this file');
  assert.equal((await f.service.cancelReportExport(f.event, prepared.planId, f.session.documentToken)).status, 'cancelled');
  assert.equal(await fs.readFile(replacement).then(() => true, () => false), false); assert.equal(rendered.length, 0);
});

test('a destination that appears after selection is never overwritten and the other report target reports success independently', async t => {
  const f = await fixture(t, { printDocument: { reportPdf: async (_owner, _html, current) => { current(); return { status: 'prepared', bytes: Buffer.from('%PDF-1.7\npdf\n') }; } } });
  const htmlTarget = path.join(f.parent, 'race.html'), pdfTarget = path.join(f.parent, 'race.pdf'); let index = 0;
  f.picker(async () => ({ canceled: false, filePath: [htmlTarget, pdfTarget][index++] }));
  const prepared = await f.service.prepareReportExport(f.event, ['html', 'pdf'], { html: 'race.html', pdf: 'race.pdf' }, f.session.documentToken);
  await fs.writeFile(htmlTarget, 'external writer');
  const result = await f.service.completeReportExport(f.event, prepared.planId, '<!doctype html><html><body><section>Report</section></body></html>', f.session.documentToken);
  assert.deepEqual(result.results.map(item => [item.format, item.status]), [['html', 'failed'], ['pdf', 'saved']]);
  assert.equal(result.results[0].code, 'EXTERNAL_EXISTS'); assert.equal(JSON.stringify(result.results).includes(f.parent), false);
  assert.equal(await fs.readFile(htmlTarget, 'utf8'), 'external writer'); assert.match(await fs.readFile(pdfTarget, 'utf8'), /^%PDF-1.7/);
});

test('cancelled or replaced report preparation leaves no usable plan; generation failure still reports each target', async t => {
  const f = await fixture(t, { printDocument: { reportPdf: async () => { throw Object.assign(Error('render failed'), { code: 'PRINT_FAILED' }); } } });
  const first = path.join(f.parent, 'first.html'); let index = 0;
  f.picker(async () => index++ === 0 ? { canceled: false, filePath: first } : { canceled: true });
  const cancelled = await f.service.prepareReportExport(f.event, ['html', 'pdf'], { html: 'first.html', pdf: 'cancelled.pdf' }, f.session.documentToken);
  assert.deepEqual(cancelled, { status: 'cancelled', format: 'pdf' }); assert.equal(await fs.readFile(first).then(() => true, () => false), false);
  assert.equal((await f.service.cancelReportExport(f.event, randomUUID(), f.session.documentToken)).status, 'stale');
  let pick = path.join(f.parent, 'report.html'); f.picker(async () => ({ canceled: false, filePath: pick }));
  const htmlPlan = await f.service.prepareReportExport(f.event, ['html'], { html: 'report.html' }, f.session.documentToken);
  pick = path.join(f.parent, 'superseded.pdf');
  const pdfPlan = await f.service.prepareReportExport(f.event, ['pdf'], { pdf: 'report.pdf' }, f.session.documentToken);
  assert.notEqual(pdfPlan.planId, htmlPlan.planId);
  assert.equal((await f.service.completeReportExport(f.event, htmlPlan.planId, '<html></html>', f.session.documentToken)).code, 'REPORT_PLAN');
  const completed = await f.service.completeReportExport(f.event, pdfPlan.planId, '<html><body><section>All sections</section></body></html>', f.session.documentToken);
  assert.equal(completed.results[0].status, 'failed'); assert.equal(completed.results[0].code, 'PRINT_FAILED');
  assert.equal(await fs.readFile(first).then(() => true, () => false), false); assert.equal(await fs.readFile(path.join(f.parent, 'report.html'), 'utf8').then(value => value === '<html></html>', () => false), false);
  pick = path.join(f.parent, 'closing.html');
  f.messageResponse(1); // Any unexpected retry cancels and makes the assertions below fail instead of looping.
  const closing = await f.service.prepareReportExport(f.event, ['html'], { html: 'closing.html' }, f.session.documentToken);
  assert.equal(closing.status, 'ready'); assert.equal(f.messages.length, 0, 'valid HTML destination should not prompt for a retry');
  f.service.closed(); assert.equal((await f.service.completeReportExport(f.event, closing.planId, '<html></html>', f.session.documentToken)).code, 'REPORT_PLAN');
});

test('a document change while a report destination chooser is open invalidates preparation before any write', async t => {
  const f = await fixture(t); let choose;
  f.picker(() => new Promise(resolve => { choose = resolve; }));
  const token = f.session.documentToken, target = path.join(f.parent, 'stale.html');
  const preparing = f.service.prepareReportExport(f.event, ['html'], { html: 'stale.html' }, token);
  assert.equal(typeof choose, 'function'); assert.equal(f.service.busy, true);
  assert.equal(f.service.documentChanged(f.event, token, randomUUID()).status, 'detached');
  choose({ canceled: false, filePath: target });
  const result = await preparing;
  assert.equal(result.status, 'error'); assert.equal(await fs.readFile(target).then(() => true, () => false), false);
  assert.equal(f.service.busy, false);
});

test('report export enforces the UTF-8 byte limit before creating an encoded buffer', async t => {
  const f = await fixture(t), target = path.join(f.parent, 'oversized.html'); let picked = false;
  f.picker(async () => { picked = true; return { canceled: false, filePath: target }; });
  const prepared = await f.service.prepareReportExport(f.event, ['html'], { html: 'oversized.html' }, f.session.documentToken);
  assert.equal(prepared.status, 'ready'); assert.equal(picked, true);
  const html = 'я'.repeat(32 * 1024 * 1024 + 1);
  const originalTextEncoder = globalThis.TextEncoder, originalBufferFrom = Buffer.from;
  let encodedInput = false;
  globalThis.TextEncoder = class { constructor() { throw Error('HTML was encoded before the byte cap'); } };
  Buffer.from = function (value, ...args) {
    if (value === html) { encodedInput = true; throw Error('HTML was encoded before the byte cap'); }
    return originalBufferFrom.call(Buffer, value, ...args);
  };
  let result;
  try { result = await f.service.completeReportExport(f.event, prepared.planId, html, f.session.documentToken); }
  finally { globalThis.TextEncoder = originalTextEncoder; Buffer.from = originalBufferFrom; }
  assert.equal(result.status, 'error'); assert.equal(result.code, 'EXTERNAL_SIZE'); assert.equal(encodedInput, false);
  assert.equal(await fs.readFile(target).then(() => true, () => false), false);
});
