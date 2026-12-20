import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, production } from './app-test-fixture.js';
import { conceptProject } from '../../schemka-model-core/fixtures/concept-project.js';
import { serializeProjectFile, deserializeProjectFile } from '../../schemka-model-io/src/project-file.js';
import { reportMarkdown } from '../../schemka-model-io/src/report-markdown.js';
import { generateHtmlReport } from '../../schemka-model-io/src/report.js';
test(`${production ? 'production' : 'source'} app documentation Markdown preview stays inert and preserves raw/no-op and exact Undo`, async t => {
 const h=await setup(t),state=conceptProject(); state.elements[0].documentation='# Заголовок\r\n\r\n- Первый\r\n- Второй\r\n\r\n[Сайт](https://example.test)\r\n<img onerror=bad()>\r\n'; const before=Buffer.from(serializeProjectFile(state)); await h.load(before);
 const open=()=>{h.document.querySelector(`[data-element-id="${state.elements[0].id}"]`).click();h.document.querySelector('[data-inspector-action="documentation"]').click();assert.equal(h.$('documentation-dialog').open,true);};
 const submit=()=>h.$('documentation-form').dispatchEvent(new h.window.Event('submit',{bubbles:true,cancelable:true}));
 open();h.$('documentation-view').click();assert.equal(h.$('documentation-preview').querySelectorAll('ul li').length,2);assert.equal(h.$('documentation-preview').querySelector('img,script'),null);h.$('documentation-edit').click();submit();assert.deepEqual(await h.download(),before);assert.equal(h.$('undo').disabled,true);
 open();h.change('documentation-value','## Новое\n1. Один\n2. Два');h.$('documentation-view').click();assert.equal(h.$('documentation-preview').querySelectorAll('ol li').length,2);submit();assert.equal(deserializeProjectFile(await h.download()).elements[0].documentation,'## Новое\n1. Один\n2. Два');assert.match(h.$('history-state').textContent,/1 действий/);h.$('undo').click();assert.deepEqual(await h.download(),before);
});

test('app: a file URL in the Markdown preview is explained without host calls or model changes', async t => {
  const h = await setup(t), state = conceptProject();
  state.elements[0].documentation = 'See [Local file](file:///example.txt)';
  const before = Buffer.from(serializeProjectFile(state)), calls = [];
  await h.load(before);
  h.window.schemkaDesktop = { openExternalLink: async (...args) => { calls.push(args); return { status: 'opened' }; } };
  h.document.querySelector('[data-element-id="' + state.elements[0].id + '"]').click();
  h.document.querySelector('[data-inspector-action="documentation"]').click();
  h.$('documentation-view').click();
  const dialog = h.$('documentation-dialog'), preview = h.$('documentation-preview');
  assert.equal(dialog.open, true);
  assert.equal(preview.hidden, false);
  assert.match(preview.textContent, /Local file \(file:\/\/\/example\.txt\)/);
  assert.equal(preview.querySelector('a[href]'), null, 'file links stay inert and their address remains selectable text');
  preview.dispatchEvent(new h.window.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(calls.length, 0, 'Viewing or clicking the rendered file-link text never crosses the host boundary');
  const feedback = preview.querySelector('[role="alert"]');
  assert.ok(feedback, 'The active Markdown preview explains why the file link cannot open');
  assert.equal(feedback.hidden, false);
  assert.equal(feedback.getAttribute('role'), 'alert');
  assert.match(feedback.textContent, /HTTP\/HTTPS|Файловые/i);
  assert.equal(h.document.activeElement, preview);
  const history = h.$('history-state').textContent, dirty = h.$('file-state').dataset.dirty;
  const viewId = h.document.querySelector('#view-tabs [aria-selected="true"]').dataset.viewId;
  dialog.dispatchEvent(new h.window.Event('cancel', { cancelable: true }));
  assert.equal(dialog.open, false);
  assert.equal(h.$('history-state').textContent, history);
  assert.equal(h.$('file-state').dataset.dirty, dirty);
  assert.equal(h.document.querySelector('#view-tabs [aria-selected="true"]').dataset.viewId, viewId);
  assert.equal(calls.length, 0);
  assert.deepEqual(await h.download(), before);
});


test('app: preview refusal follows parsed Markdown link targets, not file-like text', async t => {
  const h = await setup(t), state = conceptProject(), before = Buffer.from(serializeProjectFile(state)), calls = [];
  await h.load(before);
  h.window.schemkaDesktop = { openExternalLink: async (...args) => { calls.push(args); return { status: 'opened' }; } };
  const occurrenceId = state.views[0].occurrences[0].id;
  const drawing = h.$('canvas').querySelector('[data-id="' + occurrenceId + '"]');
  drawing.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  assert.equal(drawing.getAttribute('aria-pressed'), 'true');
  h.document.querySelector('[data-inspector-action="documentation"]').click();
  const dialog = h.$('documentation-dialog'), preview = h.$('documentation-preview'), value = h.$('documentation-value');
  const cases = [
    ['file target', 'See [Local file](file:///example.txt)', true],
    ['profile target', 'See [Profile](profile://example.test)', false],
    ['inline code', 'See `[Not a link](file:///inline.txt)`', false],
    ['fenced code', '```md\n[Not a link](file:///fenced.txt)\n```', false],
    ['HTTPS query', 'See [Remote](https://example.test/?next=file://example.txt)', false],
  ];
  const shown = [];
  let baseline;
  const selection = () => [...h.$('canvas').querySelectorAll('[aria-pressed="true"][data-id]')].map(item => item.getAttribute('data-id')).sort();
  for (let index = 0; index < cases.length; index++) {
    if (index) h.$('documentation-edit').click();
    value.value = cases[index][1];
    value.dispatchEvent(new h.window.Event('input', { bubbles: true }));
    if (!index) baseline = {
      selection: selection(),
      history: h.$('history-state').textContent,
      dirty: h.$('file-state').dataset.dirty,
      viewId: h.document.querySelector('#view-tabs [aria-selected="true"]').dataset.viewId,
    };
    h.$('documentation-view').click();
    shown.push({ case: cases[index][0], visible: Boolean(preview.querySelector('[role="alert"]')) });
  }
  dialog.dispatchEvent(new h.window.Event('cancel', { cancelable: true }));
  assert.equal(dialog.open, false);
  assert.deepEqual(selection(), baseline.selection);
  assert.equal(h.$('history-state').textContent, baseline.history);
  assert.equal(h.$('file-state').dataset.dirty, baseline.dirty);
  assert.equal(h.document.querySelector('#view-tabs [aria-selected="true"]').dataset.viewId, baseline.viewId);
  assert.equal(calls.length, 0);
  assert.deepEqual(await h.download(), before);
  assert.deepEqual(shown, cases.map(([name, _markdown, visible]) => ({ case: name, visible })),
    'Only a parsed file:// Markdown target produces preview refusal feedback');
});


test('report Markdown opt-in marks only parsed file URL targets', () => {
  const cases = [
    'See [Local file](file:///example.txt)',
    'See [Profile](profile://example.test)',
    'See `[Not a link](file:///inline.txt)`',
    '```md\n[Not a link](file:///fenced.txt)\n```',
    'See [Remote](https://example.test/?next=file://example.txt)',
  ];
  const marked = cases.map(markdown => reportMarkdown(markdown, {
    externalLinks: true, markFileLinks: true,
  }).includes('class="file-link-refused"'));
  assert.deepEqual(marked, [true, false, false, false, false]);
  assert.match(reportMarkdown(cases[4], { externalLinks: true, markFileLinks: true }), /<a href="https:\/\//);
});


test('empty Markdown preview is accessible, transient, and stays out of saved data and reports', async t => {
  const h = await setup(t), state = conceptProject(), original = '\r\n  \t\r\n';
  state.elements[0].documentation = original;
  const labels = [...state.elements.map(item => item.name), ...state.relationships.map(item => item.label)];
  const before = Buffer.from(serializeProjectFile(state));
  await h.load(before);
  const history = [h.$('history-state').textContent, h.$('undo').disabled, h.$('redo').disabled, h.$('file-state').dataset.dirty];
  h.document.querySelector(`[data-element-id="${state.elements[0].id}"]`).click();
  h.document.querySelector('[data-inspector-action="documentation"]').click();

  const dialog = h.$('documentation-dialog'), preview = h.$('documentation-preview'), value = h.$('documentation-value');
  h.$('documentation-view').click();
  const emptyText = preview.querySelector('[role="status"]'), note = preview.querySelector('[role="note"]');
  assert.equal(preview.getAttribute('role'), 'region');
  assert.equal(h.document.activeElement, preview);
  assert.ok(emptyText);
  assert.match(emptyText.textContent, /пуст.*Редактировать/);
  assert.equal(note.textContent, 'Markdown форматируется в предпросмотре и HTML-отчёте; имена и подписи диаграмм остаются обычным текстом. Экспорт SVG/PNG/PDF и печать диаграммы не включают документацию. HTML-отчёт может её включать; его можно распечатать или сохранить в PDF. Внешние ссылки в HTML-отчёте кликабельны только при включённой настройке.');

  h.$('documentation-edit').click();
  h.change('documentation-value', '# Черновик\n\n**Markdown**');
  h.$('documentation-view').click();
  assert.equal(preview.querySelector('h3')?.textContent, 'Черновик');
  assert.equal(preview.querySelector('strong')?.textContent, 'Markdown');
  assert.equal(preview.querySelector('[role="status"]'), null);
  h.$('documentation-edit').click();
  h.change('documentation-value', '');
  h.$('documentation-view').click();
  assert.equal(preview.querySelector('[role="status"]')?.textContent, emptyText.textContent);
  assert.equal(value.value, '');

  dialog.dispatchEvent(new h.window.Event('cancel', { cancelable: true }));
  assert.equal(dialog.open, false);
  assert.deepEqual([h.$('history-state').textContent, h.$('undo').disabled, h.$('redo').disabled, h.$('file-state').dataset.dirty], history);
  const after = await h.download();
  assert.deepEqual(after, before);
  const saved = deserializeProjectFile(after);
  assert.equal(saved.elements.find(item => item.id === state.elements[0].id).documentation, original);
  assert.deepEqual([...saved.elements.map(item => item.name), ...saved.relationships.map(item => item.label)], labels);
  const reportOptions = { revision: 1, generatedAt: '2026-01-01T00:00:00.000Z' };
  const report = generateHtmlReport(saved, reportOptions);
  assert.ok(!report.includes(emptyText.textContent), 'The preview-only empty state never enters the HTML report');
  assert.ok(!report.includes(note.textContent), 'Preview guidance never enters the HTML report');
  const reportWithDocs = {
    ...saved,
    elements: saved.elements.map(item => item.id === state.elements[0].id
      ? { ...item, documentation: '**HTML report documentation**' }
      : item),
  };
  const printableReport = generateHtmlReport(reportWithDocs, reportOptions);
  assert.match(printableReport, /<strong>HTML report documentation<\/strong>/);
  assert.match(printableReport, /@media print/, 'The report containing documentation is available to the browser print path');
});
