import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createProject, createStore } from '../../schemka-model-core/src/index.js';
import { generateHtmlReport, prepareReportProject, readReportTemplate, DEFAULT_REPORT_TEMPLATE, resolveReportWord } from '../src/report.js';
import { reportMarkdown } from '../src/report-markdown.js';
const fixture = () => { const store = createStore(createProject('Отчёт <script>bad()</script>')), run = command => store.execute(command, store.revision).created, { viewId } = run({ type: 'createView', name: 'Диаграмма' }), folder = run({ type: 'createFolder', name: 'Private folder' }), a = run({ type: 'createElementInModel', elementType: 'Role', name: 'PrivateSecretEntity', folderId: folder.folderId }), b = run({ type: 'createElementAndOccurrence', viewId, elementType: 'Role', name: 'Public', bounds: { x: 1, y: 2, width: 100, height: 80 }, documentation: 'Retain\r\n日本語', properties: [{ key: 'secret', value: 'PrivateSecretValue' }, { key: 'owner', value: 'Team' }, { key: 'owner', value: 'Other' }] }), c = run({ type: 'addOccurrence', viewId, concept: { kind: 'element', id: a.elementId }, bounds: { x: 200, y: 2, width: 100, height: 80 } }), r = run({ type: 'createRelationshipAndConnection', viewId, relationshipType: 'Association', source: { kind: 'occurrence', id: b.occurrenceId }, target: { kind: 'occurrence', id: c.occurrenceId }, label: 'PrivateSecretRelation' }); return { store, run, viewId, a, b, r, folder }; };

test('real report exclusion precedes all data, follows folder/relationship/drawing closure and leaves source exact', () => {
  const f = fixture(), before = f.store.exportFiles(), out = prepareReportProject(f.store.snapshot, { excludeIds: [f.folder.folderId], excludeProperties: ['secret'], documentation: false });
  assert.equal(out.snapshot.elements.length, 1); assert.equal(out.snapshot.relationships.length, 0); assert.equal(out.snapshot.views[0].occurrences.length, 1); assert.equal(out.snapshot.elements[0].documentation, ''); assert.deepEqual(out.snapshot.elements[0].properties, [{ key: 'owner', value: 'Team' }, { key: 'owner', value: 'Other' }]);
  const html = generateHtmlReport(out.snapshot, { revision: f.store.revision, generatedAt: '2026-01-01T00:00:00Z' }), compact = generateHtmlReport(out.snapshot, { revision: f.store.revision, template: { ...DEFAULT_REPORT_TEMPLATE, style: 'compact' }, generatedAt: '2026-01-01T00:00:00Z' }); for (const privateText of ['PrivateSecretEntity', 'PrivateSecretValue', 'PrivateSecretRelation', f.a.elementId, f.folder.folderId]) { assert.ok(!html.includes(privateText)); assert.ok(!compact.includes(privateText)); } assert.deepEqual(f.store.exportFiles(), before);
  assert.throws(() => prepareReportProject(f.store.snapshot, { excludeIds: [f.store.snapshot.project.id] }));
});

test('report revision uses locale number formatting without changing model data', () => {
  const f = fixture(), before = f.store.exportFiles(), revision = 1234, generatedAt = '2026-01-01T00:00:00Z';
  for (const [locale, revisionLabel] of [['ru-RU', 'Ревизия'], ['en-US', 'Revision']]) {
    const dom = new JSDOM(generateHtmlReport(f.store.snapshot, { revision, generatedAt, template: { ...DEFAULT_REPORT_TEMPLATE, locale } }));
    const expectedDate = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(generatedAt));
    assert.equal(dom.window.document.querySelector('header > p').textContent, `${revisionLabel} ${new Intl.NumberFormat(locale).format(revision)} · ${expectedDate} UTC`);
    dom.window.close();
  }
  assert.deepEqual(f.store.exportFiles(), before);
  assert.throws(() => readReportTemplate(JSON.stringify({ ...DEFAULT_REPORT_TEMPLATE, locale: 'fr-FR' })));
});

test('missing report translations fall back to the other supported locale or the key', () => {
  assert.equal(resolveReportWord('ru-RU', 'views', { 'ru-RU': { summary: 'Модель' }, 'en-US': { summary: 'Model', views: 'Views' } }), 'Views');
  assert.equal(resolveReportWord('en-US', 'views', { 'ru-RU': { views: 'Представления' }, 'en-US': {} }), 'Представления');
  assert.equal(resolveReportWord('ru-RU', 'missingSection', { 'ru-RU': {}, 'en-US': {} }), 'missingSection');
});

test('offline report print stylesheet numbers pages within safe margins without mutating model data', () => {
  const f = fixture(), before = f.store.exportFiles(), html = generateHtmlReport(f.store.snapshot, { revision: f.store.revision, generatedAt: '2026-01-01T00:00:00Z' });
  assert.ok(html.includes('@page{margin:12mm;@bottom-center{content:counter(page)'), 'print CSS should keep safe paper margins and reserve the bottom margin for page numbers');
  assert.deepEqual(f.store.exportFiles(), before);
});

test('offline report scripts use only fixed code; model HTML is inert, search and query resolve exact IDs', async t => {
  const f = fixture(), html = generateHtmlReport(f.store.snapshot, { revision: 1 });
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'file:///report.html' }); t.after(() => dom.window.close()); const { document, Event } = dom.window;
  assert.equal(document.querySelectorAll('script').length, 2); assert.equal(dom.window.bad, undefined); assert.match(document.querySelector('h1').textContent, /<script>/);
  const search = document.getElementById('report-search'); search.value = 'privatesecretentity'; search.dispatchEvent(new Event('input')); assert.equal(document.getElementById(f.a.elementId).hidden, false); assert.equal(document.getElementById(f.b.elementId).hidden, true); document.getElementById('report-reset').click(); assert.equal(document.getElementById(f.b.elementId).hidden, false);
  const filter = document.querySelector(`[data-filter="${f.folder.folderId}"]`); filter.checked = false; filter.dispatchEvent(new Event('change')); assert.equal(document.getElementById(f.a.elementId).hidden, true); assert.equal(document.getElementById(f.folder.folderId).hidden, false); assert.ok(html.includes('PrivateSecretEntity'));
  document.getElementById('query-table').value = 'element'; document.getElementById('query-field').value = 'name'; document.getElementById('query-value').value = 'public'; document.getElementById('query-form').dispatchEvent(new Event('submit', { cancelable: true })); assert.equal(document.querySelector('#query-result a').getAttribute('href'), `#${f.b.elementId}`);

  filter.checked = true; filter.dispatchEvent(new Event('change')); search.value = 'privatesecretentity'; search.dispatchEvent(new Event('input')); assert.equal(document.getElementById(f.a.elementId).hidden, false);
  filter.checked = false; filter.dispatchEvent(new Event('change')); assert.equal(document.getElementById(f.a.elementId).hidden, true); assert.equal(document.getElementById(f.b.elementId).hidden, true);
  const reportData = document.getElementById('report-data').textContent, original = f.store.exportFiles();
  document.getElementById('query-value').value = 'PrivateSecretEntity'; document.getElementById('query-form').dispatchEvent(new Event('submit', { cancelable: true }));
  const result = document.querySelector('#query-result a'); assert.equal(result?.getAttribute('href'), `#${f.a.elementId}`); result.click();
  assert.equal(document.getElementById(f.a.elementId).hidden, false); assert.equal(document.getElementById(f.b.elementId).hidden, true);
  assert.equal(search.value, 'privatesecretentity'); assert.equal(filter.checked, false); assert.equal(document.getElementById('report-data').textContent, reportData); assert.deepEqual(f.store.exportFiles(), original);
});

test('actually excluded report data is absent from the offline query as well as the saved page', () => {
  const f = fixture(), excluded = prepareReportProject(f.store.snapshot, { excludeIds: [f.folder.folderId] }), html = generateHtmlReport(excluded.snapshot, { revision: f.store.revision });
  assert.ok(!html.includes('PrivateSecretEntity')); assert.ok(!html.includes(f.a.elementId));
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'file:///excluded-report.html' });
  try {
    const { document, Event } = dom.window, rows = JSON.parse(document.getElementById('report-data').textContent);
    assert.equal(rows.some(row => row.id === f.a.elementId), false);
    document.getElementById('query-table').value = 'element'; document.getElementById('query-field').value = 'name'; document.getElementById('query-value').value = 'PrivateSecretEntity';
    document.getElementById('query-form').dispatchEvent(new Event('submit', { cancelable: true }));
    assert.equal(document.querySelectorAll('#query-result a').length, 0); assert.match(document.getElementById('query-status').textContent, /^0 \/ /);
  } finally { dom.window.close(); }
});

test('legacy and built-in report styles share content and print behavior', () => {
  const f = fixture(), before = f.store.exportFiles(), generatedAt = '2026-01-01T00:00:00Z';
  const legacy = structuredClone(DEFAULT_REPORT_TEMPLATE), explicitStandard = { ...legacy, style: 'standard' }, compactTemplate = { ...legacy, style: 'compact' };
  assert.deepEqual(readReportTemplate(JSON.stringify(legacy)), legacy);
  assert.deepEqual(readReportTemplate(JSON.stringify(compactTemplate)), compactTemplate);
  const standard = generateHtmlReport(f.store.snapshot, { revision: f.store.revision, generatedAt, template: legacy });
  const standardExplicit = generateHtmlReport(f.store.snapshot, { revision: f.store.revision, generatedAt, template: explicitStandard });
  const compact = generateHtmlReport(f.store.snapshot, { revision: f.store.revision, generatedAt, template: compactTemplate });
  assert.equal(standard, standardExplicit);
  const pageRule = '@page{margin:12mm;@bottom-center{content:counter(page)';
  for (const html of [standard, compact]) assert.ok(html.includes(pageRule));
  assert.ok(standard.includes('data-report-style="standard"'));
  assert.ok(compact.includes('data-report-style="compact"'));
  assert.ok(compact.includes('@media screen{body[data-report-style="compact"] header,body[data-report-style="compact"] main,body[data-report-style="compact"] footer{padding:18px}}'));
  assert.ok(compact.includes('@media print{body[data-report-style="compact"] header,body[data-report-style="compact"] main,body[data-report-style="compact"] footer{padding:0}}'));
  assert.ok(!compact.includes('}body[data-report-style="compact"] header,body[data-report-style="compact"] main,body[data-report-style="compact"] footer{padding:0}'));
  assert.ok(compact.includes('body[data-report-style="compact"] section{margin:20px 0}'));
  assert.ok(!standard.includes('body[data-report-style="compact"]'));
  for (const style of ['unsupported', '', null, {}]) assert.throws(() => readReportTemplate(JSON.stringify({ ...legacy, style })));
  assert.throws(() => readReportTemplate(JSON.stringify({ ...legacy, css: 'body{display:none}' })));
  const standardDom = new JSDOM(standard), compactDom = new JSDOM(compact);
  try {
    const a = standardDom.window.document, b = compactDom.window.document;
    assert.equal(a.body.dataset.reportStyle, 'standard');
    assert.equal(b.body.dataset.reportStyle, 'compact');
    assert.equal(a.querySelector('title').textContent, b.querySelector('title').textContent);
    assert.equal(a.querySelector('header').innerHTML, b.querySelector('header').innerHTML);
    assert.equal(a.querySelector('main').innerHTML, b.querySelector('main').innerHTML);
    assert.equal(a.querySelector('footer').innerHTML, b.querySelector('footer').innerHTML);
    assert.deepEqual([...a.querySelectorAll('main > section')].map(item => item.id), [...b.querySelectorAll('main > section')].map(item => item.id));
    assert.equal(a.getElementById('report-data').textContent, b.getElementById('report-data').textContent);
  } finally {
    standardDom.window.close();
    compactDom.window.close();
  }
  assert.deepEqual(f.store.exportFiles(), before);
});

test('report templates are closed data with sections and locale; malformed/active templates fail before export', () => {
  const f = fixture(), custom = { ...DEFAULT_REPORT_TEMPLATE, title: 'Architecture ${model.name}', locale: 'en-US', sections: ['views', 'summary'] }, html = generateHtmlReport(f.store.snapshot, { revision: 1, template: custom }); assert.ok(html.indexOf('section-views') < html.indexOf('section-summary')); assert.match(html, /Revision 1/); assert.ok(!html.includes(f.a.elementId));
  assert.throws(() => readReportTemplate(JSON.stringify({ ...custom, script: 'run()' }))); assert.throws(() => readReportTemplate(JSON.stringify({ ...custom, sections: ['views', 'views'] }))); assert.throws(() => generateHtmlReport(f.store.snapshot, { revision: 1, diagrams: { [f.viewId]: '<svg onload="bad()"/>' } }));
});

test('closed Markdown preserves tables/code/Unicode while escaping HTML and disabling external resources', () => {
  const source = '# Кириллица\n\n| Key | Value |\n| --- | --- |\n| Русский | 日本語 |\n\n```js\n<script>bad()</script>\n```\n\n[Сайт](https://example.test/path?q=1&b=2)\n<img src=x onerror=bad()>', markup = reportMarkdown(source); const dom = new JSDOM(markup);
  assert.equal(dom.window.document.querySelectorAll('table td').length, 2); assert.equal(dom.window.document.querySelector('script,img,a'), null); assert.match(dom.window.document.querySelector('code').textContent, /<script>/); dom.window.close();
  assert.match(reportMarkdown('[Link](https://example.test)', { externalLinks: true }), /rel="noopener noreferrer"/); assert.ok(!reportMarkdown('[X](javascript:bad)', { externalLinks: true }).includes('href='));
});


test('optional report logo uses only an existing validated asset and is embedded offline without model changes', t => {
  const f = fixture(), data = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="100"><rect width="400" height="100" fill="#123456"/></svg>').toString('base64');
  const { assetId } = f.run({ type: 'createAsset', name: 'Logo <script>bad()</script>', mediaType: 'image/svg+xml', data }), before = f.store.exportFiles();
  const template = { ...DEFAULT_REPORT_TEMPLATE, logoAssetId: assetId };
  assert.deepEqual(readReportTemplate(JSON.stringify(template)), template);
  assert.equal(Object.hasOwn(readReportTemplate(JSON.stringify(DEFAULT_REPORT_TEMPLATE)), 'logoAssetId'), false);
  const dom = new JSDOM(generateHtmlReport(f.store.snapshot, { revision: f.store.revision, template })); t.after(() => dom.window.close());
  const logo = dom.window.document.querySelector('header img.report-logo');
  assert.equal(logo.getAttribute('src'), `data:image/svg+xml;base64,${data}`);
  assert.equal(logo.getAttribute('alt'), 'Logo <script>bad()</script>');
  assert.ok(Number(logo.getAttribute('width')) <= 160); assert.ok(Number(logo.getAttribute('height')) <= 64);
  assert.equal(dom.window.document.querySelectorAll('script').length, 2);
  assert.match(dom.window.document.querySelector('meta[http-equiv="Content-Security-Policy"]').content, /img-src data:/);
  assert.deepEqual(f.store.exportFiles(), before);
  const png = f.run({ type: 'createAsset', name: 'Small logo', mediaType: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7L8AAAAASUVORK5CYII=' });
  const small = new JSDOM(generateHtmlReport(f.store.snapshot, { revision: f.store.revision, template: { ...template, logoAssetId: png.assetId } })); t.after(() => small.window.close());
  assert.equal(small.window.document.querySelector('.report-logo').getAttribute('width'), '1'); assert.equal(small.window.document.querySelector('.report-logo').getAttribute('height'), '1');
});

test('report logo rejects malformed IDs, missing resources and active image payloads before output', () => {
  const f = fixture(), missing = 'ast-00000000-0000-4000-8000-000000000000';
  for (const logoAssetId of [null, '', 'https://example.test/logo.png', missing.toUpperCase(), missing.replace('ast-', 'el-'), {}]) assert.throws(() => readReportTemplate(JSON.stringify({ ...DEFAULT_REPORT_TEMPLATE, logoAssetId })));
  assert.throws(() => generateHtmlReport(f.store.snapshot, { revision: 0, template: { ...DEFAULT_REPORT_TEMPLATE, logoAssetId: missing } }), /логотип.*отсутствует/i);
  const state = f.store.snapshot; state.assets.push({ id: missing, name: 'Active', mediaType: 'image/svg+xml', encoding: 'base64', data: Buffer.from('<svg width="10" height="10" onload="bad()"/>').toString('base64') });
  assert.throws(() => generateHtmlReport(state, { revision: 0, template: { ...DEFAULT_REPORT_TEMPLATE, logoAssetId: missing } }));
});
