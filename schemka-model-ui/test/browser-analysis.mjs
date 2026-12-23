import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { conceptProject } from '../../schemka-model-core/fixtures/concept-project.js';
import { fixtureId as id } from '../../schemka-model-core/fixtures/relationship-project.js';
import { serializeProjectFile, deserializeProjectFile } from '../../schemka-model-io/src/index.js';
import { assertSvgExport } from '../src/svg-export.js';
import { CSP } from '../../electron/boundary.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = fileURLToPath(new URL('../../', import.meta.url));
for (const file of ['index.html', 'style.css', 'src/app.js', 'src/model-analysis-ui.js', 'src/model-analysis-graph.js', 'src/model-analysis-worker.js', 'src/context-hints-ui.js']) assert.deepEqual(await readFile(path.join(root, 'dist/model', file)), await readFile(path.join(root, 'schemka-model-ui', file)));
const temporaryOutput = !process.env.ARKITA_ANALYSIS_OUTPUT;
const output = process.env.ARKITA_ANALYSIS_OUTPUT || await mkdtemp(path.join(os.tmpdir(), 'arkita-analysis-results-'));
await mkdir(output, { recursive: true });
const profile = await mkdtemp(path.join(os.tmpdir(), 'arkita-analysis-chrome-'));
const server = spawn(process.execPath, [path.join(root, 'scripts/serve.mjs')], { env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'] });
let context, downloads = 0; const report = { checks: [], errors: [], consoleErrors: [], requests: [] };
try {
  const origin = await new Promise((resolve, reject) => {
    let output = '';
    server.stdout.on('data', data => { output += data; const url = output.match(/http:\/\/127\.0\.0\.1:\d+/); if (url) resolve(url[0]); });
    server.on('error', reject); server.on('exit', code => reject(Error(`Server exited: ${code}`)));
  });
  context = await chromium.launchPersistentContext(profile, { executablePath: process.env.CHROMIUM_PATH || undefined, headless: true,
    ...(process.env.ARKITA_CHROMIUM_SANDBOX === undefined && process.env.GITHUB_ACTIONS === 'true' && process.platform === 'linux' ? {} : { chromiumSandbox: process.env.ARKITA_CHROMIUM_SANDBOX !== '0' }), viewport: { width: 1440, height: 960 }, acceptDownloads: true,
    args: ['--disable-background-networking', '--disable-component-update', '--disable-sync'] });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  // Enforce the Desktop asset policy in Chrome, remapping only its local protocol/path.
  // The actual schemka: custom protocol still belongs to native-platform acceptance.
  const policy = CSP.replaceAll('schemka://app/', `${origin}/`).replaceAll('/schemka-model-ui/src/', '/model/src/');
  await context.route(`${origin}/**`, async route => {
    const response = await route.fetch(); await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': policy } });
  });
  const page = context.pages()[0] || await context.newPage(); page.setDefaultTimeout(10000);
  page.on('download', () => { downloads++; });
  const graphReady = async () => {
    await page.waitForFunction(() => document.getElementById('model-analysis-panel').dataset.analysisBuilding === 'false');
    assert.doesNotMatch(await page.locator('#analysis-feedback').textContent(), /Построение не завершено|Не удалось запустить/, JSON.stringify(report.consoleErrors));
  };
  page.on('pageerror', error => report.errors.push(error.message)); page.on('request', request => { if (!request.url().startsWith(origin) && !/^(blob:|data:)/.test(request.url())) report.requests.push(request.url()); });
  page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push(message.text()); });
  page.on('requestfailed', request => report.consoleErrors.push(`${request.url()}: ${request.failure()?.errorText}`));
  await page.goto(origin + '/model/'); await page.locator('#canvas .node').first().waitFor();
  const menu = async (label, command) => { await page.locator('.app-menu > summary').filter({ hasText: new RegExp(`^${label}$`) }).click(); await page.locator(`[data-command="${command}"]`).click(); };
  const modelState = () => page.evaluate(() => ({ history: document.getElementById('history-state').textContent,
    undo: document.getElementById('undo').disabled, redo: document.getElementById('redo').disabled,
    dirty: document.getElementById('file-state').dataset.dirty }));
  const openViewIds = () => page.locator('#view-tabs > button').evaluateAll(items => items.map(item => item.dataset.viewId).sort());
  const saveProjectBytes = async () => {
    const pending = page.waitForEvent('download'); await menu('Файл', 'file-button'); await page.locator('#save-project').click();
    const download = await pending;
    try { const stream = await download.createReadStream(), chunks = []; for await (const chunk of stream) chunks.push(chunk); return Buffer.concat(chunks); }
    finally { await download.delete(); if (await page.locator('#file-dialog').isVisible()) await page.locator('#file-dialog [data-close]').click(); }
  };
  const state = conceptProject(); state.elements[0].name = 'Связи модели <script> 🙂 日本語'; state.relationships[9].label = 'Связь-петля №10';
  await menu('Файл', 'file-button'); await page.locator('#project-file').setInputFiles({ name: 'analysis.arkita', mimeType: 'application/json', buffer: Buffer.from(serializeProjectFile(state)) });
  await page.locator('#load-project').click(); await page.locator('#file-dialog').waitFor({ state: 'hidden' });
  const baseline = await page.locator('#history-state').textContent();
  const select = (kind, value) => page.locator(`[data-${kind}-id="${id(kind === 'element' ? 'el' : kind === 'junction' ? 'jct' : 'rel', value)}"]`).click();
  await select('element', 1); await menu('Справка', 'context-hints-toggle');
  assert.match(await page.locator('#context-hints-title').textContent(), /Связи модели <script> 🙂 日本語/);
  assert.equal(await page.locator('#context-hints-title').evaluate(node => node === document.activeElement), true);
  await page.locator('#context-hints-pin').click(); const hint = await page.locator('#context-hints-title').textContent();
  await select('element', 2); assert.equal(await page.locator('#context-hints-title').textContent(), hint);
  await page.locator('#context-hints-pin').click(); assert.match(await page.locator('#context-hints-identity').textContent(), new RegExp(id('el', 2)));
  await page.locator('#create-role').focus(); assert.equal(await page.locator('#context-hints-identity').textContent(), 'Элемент · Role');
  await select('element', 2); assert.match(await page.locator('#context-hints-identity').textContent(), new RegExp(id('el', 2)));
  await page.locator('#context-hints-pin').click(); await page.locator('#create-collaboration').focus(); await select('element', 2);
  await page.locator('#context-hints-pin').click(); assert.match(await page.locator('#context-hints-identity').textContent(), new RegExp(id('el', 2)));
  await page.locator('#project-name').click(); await page.locator('.inline-editor input').fill('Черновик подсказок');
  await page.locator('#context-hints-pin').click(); assert.equal(await page.locator('.inline-editor input').inputValue(), 'Черновик подсказок');
  assert.equal(await page.locator('.inline-editor input').evaluate(node => node === document.activeElement), true);
  await page.locator('.inline-editor input').press('Escape'); await page.locator('#context-hints-close').click();
  assert.equal(await page.locator('#history-state').textContent(), baseline); assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'false');
  report.checks.push('real-selection-hints-pin-unpin-literal-content-keyboard-focus-same-id-reselect-and-draft-protection');
  await select('element', 1); await page.locator('#model-analysis-button').click(); await graphReady();
  assert.equal(await page.locator('#model-analysis-panel').isVisible(), true);
  await page.locator('#analysis-pin').click(); await select('element', 2); await graphReady(); assert.match(await page.locator('#analysis-root').textContent(), /Связи модели/);
  await page.locator(`[data-analysis-result-id="${id('rel', 1)}"]`).click(); await graphReady(); assert.match(await page.locator('#analysis-root').textContent(), /Link 1/);
  await page.locator('#analysis-back').click(); await graphReady(); assert.match(await page.locator('#analysis-root').textContent(), /Связи модели/);
  report.checks.push('nonmodal-selection-pin-neighbor-back');
  const cancelModelState = await modelState(), cancelModelBytes = await saveProjectBytes();
  const cancellation = await page.evaluate(() => {
    const canvas = document.getElementById('analysis-graph'), depth = document.getElementById('analysis-depth'), scroll = document.getElementById('analysis-graph-scroll');
    const prior = { graph: canvas.outerHTML, complete: canvas.querySelectorAll('g[data-analysis-id]').length > 0 && canvas.querySelectorAll('path[data-analysis-edge]').length > 0,
      depth: depth.value, layout: document.getElementById('analysis-layout-direction').value, orthogonal: document.getElementById('analysis-orthogonal').checked,
      zoom: document.getElementById('analysis-zoom-value').textContent, scroll: [scroll.scrollTop, scroll.scrollLeft] };
    depth.value = '8'; depth.dispatchEvent(new Event('change', { bubbles: true }));
    const started = document.getElementById('model-analysis-panel').dataset.analysisBuilding === 'true';
    const cancelVisible = !document.getElementById('analysis-cancel-build').hidden;
    document.getElementById('analysis-cancel-build').click();
    return { started, cancelVisible, complete: prior.complete, depthRestored: depth.value === prior.depth,
      layoutRestored: document.getElementById('analysis-layout-direction').value === prior.layout,
      orthogonalRestored: document.getElementById('analysis-orthogonal').checked === prior.orthogonal,
      zoomRestored: document.getElementById('analysis-zoom-value').textContent === prior.zoom,
      scrollRestored: scroll.scrollTop === prior.scroll[0] && scroll.scrollLeft === prior.scroll[1],
      graphRestored: canvas.outerHTML === prior.graph, stopped: document.getElementById('model-analysis-panel').dataset.analysisBuilding === 'false',
      feedback: document.getElementById('analysis-feedback').textContent };
  });
  assert.equal(cancellation.started, true); assert.equal(cancellation.cancelVisible, true); assert.equal(cancellation.complete, true); assert.equal(cancellation.stopped, true);
  assert.equal(cancellation.depthRestored, true); assert.equal(cancellation.layoutRestored, true); assert.equal(cancellation.orthogonalRestored, true);
  assert.equal(cancellation.zoomRestored, true); assert.equal(cancellation.scrollRestored, true); assert.equal(cancellation.graphRestored, true);
  assert.match(cancellation.feedback, /Построение отменено/);
  assert.deepEqual(await modelState(), cancelModelState); assert.deepEqual(await saveProjectBytes(), cancelModelBytes); assert.deepEqual(await modelState(), cancelModelState);
  report.cancellation = cancellation; report.workerPolicy = policy.split(';').find(rule => rule.trim().startsWith('worker-src')).trim();
  report.checks.push('actual-module-worker-cancel-preserves-complete-graph-layout-zoom-scroll-bytes-and-history-under-desktop-policy');
  await page.locator('#analysis-depth').selectOption('8'); await page.locator('#analysis-orthogonal').check(); await page.locator('#analysis-layout-direction').selectOption('rows'); await graphReady();
  const inspectGraph = orthogonal => page.evaluate(({ relationships, loopId, loopLabelText, orthogonal }) => {
    const canvas = document.getElementById('analysis-graph'), scroll = document.getElementById('analysis-graph-scroll');
    const key = (kind, value) => kind + ':' + value, nodeElements = [...canvas.querySelectorAll('g[data-analysis-id]')];
    const nodeByKey = new Map(nodeElements.map(node => [key(node.dataset.analysisKind, node.dataset.analysisId), node]));
    const relationshipsById = new Map(relationships.map(item => [item.id, item]));
    const box = element => {
      const matrix = canvas.getCTM().inverse().multiply(element.getCTM()), bounds = element.getBBox();
      const points = [[bounds.x, bounds.y], [bounds.x + bounds.width, bounds.y], [bounds.x, bounds.y + bounds.height], [bounds.x + bounds.width, bounds.y + bounds.height]]
        .map(([x, y]) => new DOMPoint(x, y).matrixTransform(matrix));
      return { left: Math.min(...points.map(point => point.x)), right: Math.max(...points.map(point => point.x)),
        top: Math.min(...points.map(point => point.y)), bottom: Math.max(...points.map(point => point.y)) };
    };
    const onBorder = (point, bounds) => ((Math.abs(point.x - bounds.left) < 1 || Math.abs(point.x - bounds.right) < 1) &&
      point.y >= bounds.top - 1 && point.y <= bounds.bottom + 1) || ((Math.abs(point.y - bounds.top) < 1 || Math.abs(point.y - bounds.bottom) < 1) &&
      point.x >= bounds.left - 1 && point.x <= bounds.right + 1);
    const paths = [...canvas.querySelectorAll('path[data-analysis-edge]')], routes = paths.map(path => ({
      id: path.dataset.analysisEdge, side: path.dataset.analysisSide, d: path.getAttribute('d') }));
    const routeKeys = routes.map(route => route.id + ':' + route.side).sort();
    const labelErrors = nodeElements.flatMap(node => { const bounds = node.querySelector('rect').getBoundingClientRect();
      return [...node.querySelectorAll('text')].filter(text => { const item = text.getBoundingClientRect(); return item.left < bounds.left || item.top < bounds.top || item.right > bounds.right || item.bottom > bounds.bottom; })
        .map(() => key(node.dataset.analysisKind, node.dataset.analysisId)); });
    const expectedRouteKeys = relationships.flatMap(item => {
      const edge = key('relationship', item.id), source = key(item.source.kind, item.source.id), target = key(item.target.kind, item.target.id);
      return nodeByKey.has(edge) && nodeByKey.has(source) && nodeByKey.has(target) ? [item.id + ':source', item.id + ':target'] : [];
    }).sort();
    const endpointErrors = [], shapeErrors = [];
    for (const path of paths) {
      const routeKey = path.dataset.analysisEdge + ':' + path.dataset.analysisSide, relationship = relationshipsById.get(path.dataset.analysisEdge);
      const d = path.getAttribute('d');
      if (!relationship) { endpointErrors.push({ routeKey, d, reason: 'relationship-missing' }); continue; }
      const from = path.dataset.analysisSide === 'source' ? relationship.source : { kind: 'relationship', id: relationship.id };
      const to = path.dataset.analysisSide === 'source' ? { kind: 'relationship', id: relationship.id } : relationship.target;
      const fromRect = nodeByKey.get(key(from.kind, from.id))?.querySelector('rect');
      const toRect = nodeByKey.get(key(to.kind, to.id))?.querySelector('rect');
      const canvasPath = canvas.getCTM().inverse().multiply(path.getCTM());
      const start = new DOMPoint(path.getPointAtLength(0).x, path.getPointAtLength(0).y).matrixTransform(canvasPath);
      const end = new DOMPoint(path.getPointAtLength(path.getTotalLength()).x, path.getPointAtLength(path.getTotalLength()).y).matrixTransform(canvasPath);
      const fromBounds = fromRect && box(fromRect), toBounds = toRect && box(toRect);
      if (!fromBounds || !toBounds || !onBorder(start, fromBounds) || !onBorder(end, toBounds)) {
        endpointErrors.push({ routeKey, d, start: { x: start.x, y: start.y, bounds: fromBounds }, end: { x: end.x, y: end.y, bounds: toBounds } });
      }
      const selfLoop = key(from.kind, from.id) === key(to.kind, to.id);
      if (selfLoop ? !d.includes('C') : orthogonal ? !/[HV]/.test(d) || d.includes('L') : !d.includes('L') || /[HV]/.test(d)) shapeErrors.push(routeKey);
    }
    const accessErrors = nodeElements.filter(node => node.getAttribute('role') !== 'button' || node.getAttribute('tabindex') !== '0' ||
      !node.getAttribute('aria-label')?.includes(node.dataset.analysisId)).map(node => key(node.dataset.analysisKind, node.dataset.analysisId));
    const loopPath = paths.find(path => path.dataset.analysisEdge === loopId && path.dataset.analysisSide === 'source');
    const loopNode = nodeByKey.get(key('relationship', loopId));
    const loopLabel = loopNode && [...loopNode.querySelectorAll('text')].find(text => text.textContent === loopLabelText);
    const loop = loopPath && loopLabel ? { d: loopPath.getAttribute('d'), label: loopLabel.textContent,
      overlaps: (() => { const a = loopPath.getBoundingClientRect(), b = loopLabel.getBoundingClientRect(); return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top; })() } : null;
    const view = canvas.viewBox.baseVal, rendered = canvas.getBoundingClientRect();
    return { viewBox: [view.x, view.y, view.width, view.height], viewport: [scroll.clientWidth, scroll.clientHeight],
      rendered: [rendered.width, rendered.height],
      nodes: nodeElements.map(node => ({ id: key(node.dataset.analysisKind, node.dataset.analysisId), title: node.querySelector('title').textContent })),
      routes, labels: [...canvas.querySelectorAll('text')].map(node => node.textContent),
      routeKeys, expectedRouteKeys, endpointErrors, shapeErrors, accessErrors, labelErrors, loop };
  }, { relationships: state.relationships.map(({ id: relationshipId, source, target }) => ({ id: relationshipId, source, target })),
    loopId: id('rel', 10), loopLabelText: 'Связь-петля №10', orthogonal });
  const assertScaleGeometry = (graph, scale) => {
    assert.equal(Math.round(graph.rendered[0]), Math.ceil(graph.viewBox[2] * scale), JSON.stringify(graph));
    assert.equal(Math.round(graph.rendered[1]), Math.ceil(graph.viewBox[3] * scale), JSON.stringify(graph));
    assert.deepEqual(graph.routeKeys, graph.expectedRouteKeys); assert.deepEqual(graph.endpointErrors, []);
    assert.deepEqual(graph.shapeErrors, []); assert.deepEqual(graph.accessErrors, []);
    assert.ok(graph.labels.length > 0);
  };
  const assertReadableGeometry = graph => {
    assert.deepEqual(graph.labelErrors, []); assert.equal(graph.loop?.overlaps, false);
  };
  const geometrySignature = graph => ({ viewBox: graph.viewBox, nodes: graph.nodes.map(({ id: nodeId }) => nodeId).sort(),
    routes: graph.routes.map(({ id: relationshipId, side, d }) => [relationshipId, side, d]), labels: graph.labels });
  const rebuildBefore = await page.locator('#analysis-graph').evaluate(canvas => canvas.outerHTML);
  assert.equal(await page.locator('#analysis-layout').isVisible(), true); assert.equal(await page.locator('#analysis-layout').isEnabled(), true);
  await page.locator('#analysis-layout').click(); await graphReady();
  assert.equal(await page.locator('#analysis-graph').evaluate(canvas => canvas.outerHTML), rebuildBefore);
  const orthogonalGraph = await inspectGraph(true);
  assert.deepEqual(orthogonalGraph.routeKeys, orthogonalGraph.expectedRouteKeys);
  assert.equal(orthogonalGraph.expectedRouteKeys.length, state.relationships.length * 2);
  assert.deepEqual(orthogonalGraph.endpointErrors, []); assert.deepEqual(orthogonalGraph.shapeErrors, []); assert.deepEqual(orthogonalGraph.accessErrors, []);
  assert.equal(orthogonalGraph.loop?.label, 'Связь-петля №10'); assert.equal(orthogonalGraph.loop?.overlaps, false);
  await page.locator('#analysis-orthogonal').uncheck(); await graphReady();
  const directGraph = await inspectGraph(false);
  assert.deepEqual(directGraph.routeKeys, orthogonalGraph.routeKeys); assert.deepEqual(directGraph.nodes, orthogonalGraph.nodes);
  assert.deepEqual(directGraph.endpointErrors, []); assert.deepEqual(directGraph.shapeErrors, []); assert.deepEqual(directGraph.accessErrors, []);
  assert.deepEqual(directGraph.loop, orthogonalGraph.loop);
  assert.notEqual(directGraph.routes.find(route => route.id !== id('rel', 10) || route.side !== 'source')?.d,
    orthogonalGraph.routes.find(route => route.id !== id('rel', 10) || route.side !== 'source')?.d);
  await page.locator('#analysis-orthogonal').check(); await graphReady();
  report.checks.push('visible-rebuild-routing-toggle-exact-directed-endpoints-accessible-nodes-and-readable-self-loop');
  const measure = await page.locator('#analysis-graph text').evaluateAll(nodes => nodes.map(node => { const box = node.getBBox(); return { text: node.textContent, x: box.x, width: box.width, right: box.x + box.width }; }));
  assert.ok(measure.length); assert.ok(measure.every(box => box.x >= 9.9 && box.right <= 210.1), JSON.stringify(measure));
  for (const theme of ['light', 'dark']) {
    await page.locator('#theme-mode').selectOption(theme);
    await page.waitForFunction(() => document.querySelector('#analysis-graph text').getAttribute('fill') === getComputedStyle(document.documentElement).getPropertyValue('--ink').trim());
    await page.screenshot({ path: path.join(output, `analysis-${theme}.png`) });
  }
  report.checks.push('depth-cycles-orthogonal-rows-real-text-metrics-theme-refresh');
  await page.locator('#analysis-fit').click();
  const zoomMetrics = async () => page.evaluate(() => {
    const canvas = document.getElementById('analysis-graph'), scroll = document.getElementById('analysis-graph-scroll'), view = canvas.viewBox.baseVal;
    return { percent: Number(document.getElementById('analysis-zoom-value').textContent.replace('%', '')), width: Number(canvas.getAttribute('width')),
      height: Number(canvas.getAttribute('height')), viewWidth: view.width, viewHeight: view.height,
      viewportWidth: scroll.clientWidth };
  });
  const assertZoom = async scale => {
    const actual = await zoomMetrics();
    assert.equal(actual.percent, Math.round(scale * 100), JSON.stringify(actual));
    assert.equal(actual.width, Math.ceil(actual.viewWidth * scale), JSON.stringify(actual));
    assert.equal(actual.height, Math.ceil(actual.viewHeight * scale), JSON.stringify(actual));
    return actual;
  };
  let expectedScale, metrics = await zoomMetrics();
  expectedScale = Math.min(1, ((metrics.viewportWidth || 600) - 20) / metrics.viewWidth, 240 / metrics.viewHeight);
  const fitScale = expectedScale;
  metrics = await assertZoom(expectedScale);
  const fitGraph = await inspectGraph(true); assertScaleGeometry(fitGraph, fitScale); assertReadableGeometry(fitGraph);
  const zoomIn = page.locator('#analysis-zoom-in'), zoomOut = page.locator('#analysis-zoom-out'), fittedWidth = metrics.width;
  const stepsToBound = (scale, bound, advance) => {
    let steps = 0;
    while (scale !== bound && steps < 32) { scale = advance(scale); steps++; }
    assert.equal(scale, bound);
    return steps;
  };
  const expectedZoomInSteps = stepsToBound(expectedScale, 4, scale => Math.min(4, scale * 1.25));
  const zoomFocusChecks = [], zoomFocusFailures = [];
  await page.evaluate(() => {
    const trace = window.__analysisZoomFocusTrace = [];
    const captures = window.__analysisZoomFocusCaptures = [];
    const control = target => target?.closest?.('#analysis-zoom-in,#analysis-zoom-out') || null;
    const read = () => ({ scale: document.getElementById('analysis-zoom-value').textContent,
      active: document.activeElement?.id || document.activeElement?.tagName,
      zoomInDisabled: document.getElementById('analysis-zoom-in').disabled,
      zoomOutDisabled: document.getElementById('analysis-zoom-out').disabled });
    const record = (type, target, event) => {
      const button = control(target) || target;
      const entry = { sequence: trace.length, type, target: button?.id || button?.tagName || null, key: event?.key || null,
        shiftKey: Boolean(event?.shiftKey), relatedTarget: control(event?.relatedTarget)?.id || event?.relatedTarget?.id || null,
        ...read() };
      trace.push(entry);
      return entry;
    };
    for (const type of ['keydown', 'keyup', 'click', 'focusin', 'focusout']) document.addEventListener(type, event => {
      if (control(event.target) || control(event.relatedTarget)) record(type, event.target, event);
    }, true);
    document.addEventListener('click', event => {
      const button = control(event.target);
      if (!button) return;
      const capture = { sequence: trace.length, target: button.id, actionEnd: read() };
      trace.push({ sequence: capture.sequence, type: 'activation-end', target: button.id, ...capture.actionEnd });
      capture.done = new Promise(resolve => requestAnimationFrame(() => {
        capture.afterFrame = read();
        trace.push({ sequence: trace.length, type: 'after-frame', target: button.id, ...capture.afterFrame });
        requestAnimationFrame(() => {
          capture.afterSecondRaf = read();
          trace.push({ sequence: trace.length, type: 'after-second-raf', target: button.id, ...capture.afterSecondRaf });
          resolve();
        });
      }));
      captures.push(capture);
    });
    for (const id of ['analysis-zoom-in', 'analysis-zoom-out']) {
      const button = document.getElementById(id);
      new MutationObserver(() => record('disabled-change', button)).observe(button, { attributes: true, attributeFilter: ['disabled', 'aria-disabled'] });
    }
  });
  const traceIndex = () => page.evaluate(() => window.__analysisZoomFocusTrace.length);
  const captureZoomFocus = async (action, expectedId, start) => {
    const observed = await page.evaluate(async traceStart => {
      const trace = window.__analysisZoomFocusTrace;
      const read = () => ({ scale: document.getElementById('analysis-zoom-value').textContent,
        active: document.activeElement?.id || document.activeElement?.tagName,
        zoomInDisabled: document.getElementById('analysis-zoom-in').disabled,
        zoomOutDisabled: document.getElementById('analysis-zoom-out').disabled,
        zoomInAriaDisabled: document.getElementById('analysis-zoom-in').getAttribute('aria-disabled'),
        zoomOutAriaDisabled: document.getElementById('analysis-zoom-out').getAttribute('aria-disabled') });
      const capture = window.__analysisZoomFocusCaptures.find(item => item.sequence >= traceStart);
      if (capture) {
        await capture.done;
        return { source: 'renderer-click-bubble', actionEnd: capture.actionEnd, afterFrame: capture.afterFrame,
          afterSecondRaf: capture.afterSecondRaf, events: trace.slice(traceStart) };
      }
      const immediate = read();
      await new Promise(resolve => requestAnimationFrame(() => resolve()));
      const afterFrame = read();
      await new Promise(resolve => requestAnimationFrame(() => resolve()));
      return { source: 'post-action-read-no-click', immediate, afterFrame, afterSecondRaf: read(), events: trace.slice(traceStart) };
    }, start);
    zoomFocusChecks.push({ action, expectedId, ...observed });
    const expectsClick = !/^(?:Shift\+)?Tab\b/.test(action);
    if (expectsClick && observed.source !== 'renderer-click-bubble') {
      zoomFocusFailures.push({ action, phase: 'activation', expectedId, missingClick: true, events: observed.events });
    }
    const phases = observed.actionEnd
      ? ['actionEnd', 'afterFrame', 'afterSecondRaf']
      : ['immediate', 'afterFrame', 'afterSecondRaf'];
    for (const phase of phases) if (observed[phase]?.active !== expectedId) {
      zoomFocusFailures.push({ action, phase, expectedId, ...observed[phase] });
    }
    return observed;
  };
  const assertZoomAfterFocus = async (scale, action, expectedId, start) => {
    const observed = await captureZoomFocus(action, expectedId, start);
    try {
      return await assertZoom(scale);
    } catch (error) {
      throw new Error(String(error) + "\nZoom focus evidence: " + JSON.stringify({ action, expectedId, observed }));
    }
  };
  let zoomInSteps = 0;
  for (; zoomInSteps < 32 && (await zoomIn.getAttribute('aria-disabled')) !== 'true'; zoomInSteps++) {
    const start = await traceIndex();
    expectedScale = Math.min(4, expectedScale * 1.25);
    await zoomIn.click();
    metrics = await assertZoomAfterFocus(expectedScale, 'pointer click zoom-in ' + (zoomInSteps + 1) + '/' + expectedZoomInSteps, 'analysis-zoom-in', start);
  }
  assert.equal(expectedScale, 4); assert.equal(await zoomIn.evaluate(button => button.disabled), false); assert.equal(await zoomIn.isDisabled(), true);
  assert.equal(await zoomIn.getAttribute('aria-disabled'), 'true');
  assert.deepEqual(await zoomIn.evaluate(button => ({ opacity: getComputedStyle(button).opacity, cursor: getComputedStyle(button).cursor })), { opacity: '0.43', cursor: 'default' });
  assert.equal(zoomInSteps, expectedZoomInSteps);
  const maximumWidth = metrics.width, maximumGraph = await inspectGraph(true);
  assertScaleGeometry(maximumGraph, 4); assertReadableGeometry(maximumGraph);
  assert.deepEqual(geometrySignature(maximumGraph), geometrySignature(fitGraph));
  expectedScale = 4; const expectedZoomOutSteps = stepsToBound(expectedScale, .02, scale => Math.max(.02, scale / 1.25));
  let zoomOutSteps = 0;
  for (; zoomOutSteps < 32 && (await zoomOut.getAttribute('aria-disabled')) !== 'true'; zoomOutSteps++) {
    const start = await traceIndex();
    expectedScale = Math.max(.02, expectedScale / 1.25);
    await zoomOut.click();
    metrics = await assertZoomAfterFocus(expectedScale, 'pointer click zoom-out ' + (zoomOutSteps + 1) + '/' + expectedZoomOutSteps, 'analysis-zoom-out', start);
  }
  assert.equal(expectedScale, .02); assert.equal(await zoomOut.evaluate(button => button.disabled), false); assert.equal(await zoomOut.isDisabled(), true);
  assert.equal(await zoomOut.getAttribute('aria-disabled'), 'true');
  assert.deepEqual(await zoomOut.evaluate(button => ({ opacity: getComputedStyle(button).opacity, cursor: getComputedStyle(button).cursor })), { opacity: '0.43', cursor: 'default' });
  assert.equal(zoomOutSteps, expectedZoomOutSteps);
  const minimumGraph = await inspectGraph(true); assertScaleGeometry(minimumGraph, .02);
  assert.deepEqual(geometrySignature(minimumGraph), geometrySignature(fitGraph));
  assert.ok(maximumWidth > fittedWidth && metrics.width < maximumWidth, JSON.stringify({ fittedWidth, maximumWidth, minimumWidth: metrics.width }));
  report.zoom = { fitScale, min: expectedScale, max: 4, zoomInSteps, expectedZoomInSteps, zoomOutSteps, expectedZoomOutSteps, fittedWidth, maximumWidth, minimumWidth: metrics.width };
  report.zoom.geometry = { fit: fitGraph.rendered, maximum: maximumGraph.rendered, minimum: minimumGraph.rendered, labelCount: fitGraph.labels.length };

  await page.locator('#analysis-fit').click();
  expectedScale = fitScale; metrics = await assertZoom(expectedScale);
  let keyboardTrace = await traceIndex();
  await page.keyboard.press('Shift+Tab');
  await captureZoomFocus('Shift+Tab to zoom-in', 'analysis-zoom-in', keyboardTrace);
  const keyboardZoomInSteps = stepsToBound(expectedScale, 4, scale => Math.min(4, scale * 1.25));
  for (let step = 1; step <= keyboardZoomInSteps; step++) {
    keyboardTrace = await traceIndex();
    expectedScale = Math.min(4, expectedScale * 1.25);
    await page.keyboard.press('Enter');
    metrics = await assertZoomAfterFocus(expectedScale, 'Enter zoom-in ' + step + '/' + keyboardZoomInSteps, 'analysis-zoom-in', keyboardTrace);
  }
  assert.equal(expectedScale, 4); assert.equal(await zoomIn.evaluate(button => button.disabled), false); assert.equal(await zoomIn.isDisabled(), true);
  assert.equal(await zoomIn.getAttribute('aria-disabled'), 'true');
  keyboardTrace = await traceIndex();
  await page.keyboard.press('Enter');
  metrics = await assertZoomAfterFocus(4, 'Enter again at maximum', 'analysis-zoom-in', keyboardTrace);
  assert.equal(await zoomIn.evaluate(button => button.disabled), false); assert.equal(await zoomIn.isDisabled(), true); assert.equal(await zoomIn.getAttribute('aria-disabled'), 'true');

  await page.locator('#analysis-fit').click();
  expectedScale = fitScale; metrics = await assertZoom(expectedScale);
  keyboardTrace = await traceIndex();
  await page.keyboard.press('Shift+Tab');
  await captureZoomFocus('Shift+Tab from fit to zoom-in', 'analysis-zoom-in', keyboardTrace);
  keyboardTrace = await traceIndex();
  await page.keyboard.press('Shift+Tab');
  await captureZoomFocus('Shift+Tab from zoom-in to zoom-out', 'analysis-zoom-out', keyboardTrace);
  keyboardTrace = await traceIndex();
  await page.keyboard.press('Tab');
  await captureZoomFocus('Tab from zoom-out to zoom-in', 'analysis-zoom-in', keyboardTrace);
  keyboardTrace = await traceIndex();
  await page.keyboard.press('Shift+Tab');
  await captureZoomFocus('Shift+Tab from zoom-in to zoom-out', 'analysis-zoom-out', keyboardTrace);
  const keyboardZoomOutSteps = stepsToBound(expectedScale, .02, scale => Math.max(.02, scale / 1.25));
  for (let step = 1; step <= keyboardZoomOutSteps; step++) {
    keyboardTrace = await traceIndex();
    expectedScale = Math.max(.02, expectedScale / 1.25);
    await page.keyboard.press('Enter');
    metrics = await assertZoomAfterFocus(expectedScale, 'Enter zoom-out ' + step + '/' + keyboardZoomOutSteps, 'analysis-zoom-out', keyboardTrace);
  }
  assert.equal(expectedScale, .02); assert.equal(await zoomOut.evaluate(button => button.disabled), false); assert.equal(await zoomOut.isDisabled(), true);
  assert.equal(await zoomOut.getAttribute('aria-disabled'), 'true');
  keyboardTrace = await traceIndex();
  await page.keyboard.press('Enter');
  metrics = await assertZoomAfterFocus(.02, 'Enter again at minimum', 'analysis-zoom-out', keyboardTrace);
  assert.equal(await zoomOut.evaluate(button => button.disabled), false); assert.equal(await zoomOut.isDisabled(), true); assert.equal(await zoomOut.getAttribute('aria-disabled'), 'true');
  const failedTransitions = zoomFocusFailures.map(failure => ({
    failure, transition: zoomFocusChecks.find(check => check.action === failure.action),
  }));
  assert.equal(zoomFocusFailures.length, 0, JSON.stringify(failedTransitions, null, 2));
  report.zoom.keyboard = { zoomInSteps: keyboardZoomInSteps, zoomOutSteps: keyboardZoomOutSteps };
  report.checks.push('zoom-preserves-same-control-focus-after-pointer-and-keyboard-steps-at-both-bounds-and-preserves-route-label-geometry');
  await page.locator('#analysis-fit').click();
  for (let i = 0; i < 8; i++) {
    const overflow = await page.evaluate(() => { const canvas = document.getElementById('analysis-graph'), scroll = document.getElementById('analysis-graph-scroll');
      return canvas.getBoundingClientRect().width > scroll.clientWidth || canvas.getBoundingClientRect().height > scroll.clientHeight; });
    if (overflow) break;
    await page.locator('#analysis-zoom-in').click();
  }
  const graph = await inspectGraph(true);
  assert.ok(graph.nodes.length > 1 && graph.routes.length > 0 && graph.labels.length > 0, JSON.stringify(graph));
  assert.ok(graph.rendered[0] > graph.viewport[0] || graph.rendered[1] > graph.viewport[1], JSON.stringify(graph));
  const loop = graph.routes.find(item => item.id === id('rel', 10) && item.side === 'source');
  assert.ok(loop?.d.includes('C'), JSON.stringify(loop)); assert.ok(graph.labels.includes('Связь-петля №10'), JSON.stringify(graph.labels));
  assert.deepEqual((await page.locator('#analysis-results [data-analysis-result-id]').evaluateAll(items => items.map(item => `${item.dataset.analysisResultKind}:${item.dataset.analysisResultId}`))).sort(), graph.nodes.map(item => item.id).sort());
  report.analysisSvg = { viewBox: graph.viewBox, viewport: graph.viewport, rendered: graph.rendered,
    nodeIds: graph.nodes.map(item => item.id).sort(), routeIds: graph.routes.map(item => `${item.id}:${item.side}`).sort(), labels: graph.labels };
  const downloadPromise = page.waitForEvent('download'); await page.locator('#analysis-export').click(); const download = await downloadPromise;
  await download.saveAs(path.join(output, 'analysis.svg')); const svg = await readFile(path.join(output, 'analysis.svg'), 'utf8'); assert.equal(assertSvgExport(svg), svg);
  assert.match(svg, /Связи модели &lt;script&gt; 🙂 日本語/); report.svgBytes = Buffer.byteLength(svg);
  const exportedGraph = await page.evaluate(svgText => {
    const parsed = new DOMParser().parseFromString(svgText, 'image/svg+xml');
    if (parsed.querySelector('parsererror')) throw Error('Exported SVG is not parseable.');
    const svg = document.importNode(parsed.documentElement, true); svg.setAttribute('visibility', 'hidden'); document.body.append(svg);
    try {
      const contentBox = svg.getBBox(), view = svg.viewBox.baseVal, inverse = svg.getCTM().inverse(), outside = [];
      const measure = (element, type, label) => {
        const box = element.getBBox(), matrix = inverse.multiply(element.getCTM());
        const points = [[box.x, box.y], [box.x + box.width, box.y], [box.x, box.y + box.height], [box.x + box.width, box.y + box.height]];
        const x = points.map(([px, py]) => matrix.a * px + matrix.c * py + matrix.e), y = points.map(([px, py]) => matrix.b * px + matrix.d * py + matrix.f);
        const result = { x: Math.min(...x), y: Math.min(...y), right: Math.max(...x), bottom: Math.max(...y) };
        if (result.x < view.x - 0.5 || result.y < view.y - 0.5 || result.right > view.x + view.width + 0.5 || result.bottom > view.y + view.height + 0.5) outside.push({ type, label, ...result });
      };
      const nodes = [...svg.querySelectorAll('g')].filter(item => item.querySelector(':scope > title'));
      const routes = [...svg.querySelectorAll('path[marker-end]')], labels = [...svg.querySelectorAll('text')];
      nodes.forEach(item => measure(item, 'node', item.querySelector('title').textContent));
      routes.forEach(item => measure(item, 'route', item.getAttribute('d')));
      labels.forEach(item => measure(item, 'label', item.textContent));
      return { viewBox: [view.x, view.y, view.width, view.height], contentBox: [contentBox.x, contentBox.y, contentBox.width, contentBox.height], nodeTitles: nodes.map(item => item.querySelector('title').textContent),
        routes: routes.map(item => item.getAttribute('d')), labels: labels.map(item => item.textContent), outside };
    } finally { svg.remove(); }
  }, svg);
  assert.deepEqual(exportedGraph.viewBox, graph.viewBox);
  assert.ok(exportedGraph.contentBox[2] > 0 && exportedGraph.contentBox[3] > 0, JSON.stringify(exportedGraph.contentBox));
  assert.deepEqual(exportedGraph.nodeTitles.sort(), graph.nodes.map(item => item.title).sort());
  assert.deepEqual(exportedGraph.routes.sort(), graph.routes.map(item => item.d).sort());
  assert.deepEqual(exportedGraph.labels.sort(), graph.labels.sort());
  assert.deepEqual(exportedGraph.outside, [], JSON.stringify(exportedGraph.outside));
  report.checks.push('oversized-visible-graph-export-preserves-all-node-route-label-geometry-within-viewBox');
  await page.locator('#analysis-copy').click(); await page.waitForFunction(() => document.getElementById('analysis-feedback').textContent.startsWith('Изображение'));
  report.clipboardFeedback = await page.locator('#analysis-feedback').textContent(); assert.match(report.clipboardFeedback, /скопировано/);
  const clipboard = await page.evaluate(async () => { const items = await navigator.clipboard.read(); const png = await items[0].getType('image/png'); return { types: items[0].types, bytes: png.size }; });
  assert.ok(clipboard.bytes > 0); assert.ok(clipboard.types.includes('image/png')); report.clipboard = clipboard;
  assert.equal(await page.locator('#history-state').textContent(), baseline); assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'false');
  report.checks.push('actual-svg-download-and-browser-image-clipboard-readback-no-mutation');
  const modelBaseline = await modelState(), modelBytes = await saveProjectBytes();
  assert.deepEqual(modelBytes, Buffer.from(serializeProjectFile(state))); assert.deepEqual(await modelState(), modelBaseline);
  const assertSvgFailure = async (result, feedback) => {
    const downloadsBefore = downloads;
    await page.evaluate(value => { window.__analysisSvgSaveCalls = []; window.schemkaDesktop = { saveSvg: async (text, name) => { window.__analysisSvgSaveCalls.push({ text, name }); return value; } }; }, result);
    try {
      await page.locator('#analysis-export').click(); await page.waitForFunction(value => document.getElementById('analysis-feedback').textContent.includes(value), feedback);
      await page.waitForFunction(() => !document.getElementById('analysis-export').disabled);
      const calls = await page.evaluate(() => window.__analysisSvgSaveCalls);
      assert.equal(calls.length, 1); assert.equal(calls[0].text, svg); assert.equal(assertSvgExport(calls[0].text), calls[0].text);
      assert.match(calls[0].name, /Связи модели/); assert.equal(downloads, downloadsBefore);
      assert.deepEqual(await modelState(), modelBaseline); assert.deepEqual(await saveProjectBytes(), modelBytes); assert.deepEqual(await modelState(), modelBaseline);
    } finally { await page.evaluate(() => { delete window.schemkaDesktop; delete window.__analysisSvgSaveCalls; }); }
  };
  await assertSvgFailure({ status: 'cancelled' }, 'Сохранение изображения отменено.');
  await assertSvgFailure({ status: 'error', message: 'Synthetic write failure' }, 'Изображение не передано: Synthetic write failure');
  assert.doesNotMatch(await page.locator('#analysis-feedback').textContent(), /записано на диск/);
  report.checks.push('app-svg-save-bridge-cancel-and-write-error-preserve-exact-model-bytes-dirty-history-and-download-path');
  await page.setViewportSize({ width: 1000, height: 700 }); const box = await page.locator('#model-analysis-panel').boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= 1001, JSON.stringify(box));
  await page.screenshot({ path: path.join(output, 'analysis-1000x700.png') }); report.checks.push('narrow-dock-without-fourth-grid-column');
  await menu('Справка', 'context-hints-toggle'); const hintsBox = await page.locator('#context-hints-panel').boundingBox();
  assert.ok(hintsBox.x >= 0 && hintsBox.y >= 0 && hintsBox.x + hintsBox.width <= 1000 && hintsBox.y + hintsBox.height <= 700, JSON.stringify(hintsBox));
  await page.screenshot({ path: path.join(output, 'context-hints-1000x700.png') }); await page.locator('#context-hints-close').click();
  report.checks.push('context-hints-fit-narrow-workspace-without-panel-layout-change');
  await page.setViewportSize({ width: 1440, height: 960 });
  const originalOpenViewIds = await openViewIds(), originalModelViewIds = state.views.map(entry => entry.view.id).sort();
  assert.equal(originalModelViewIds.length, 2); assert.equal(originalOpenViewIds.length, 1);
  await select('relationship', 11); await page.locator('#analysis-pin').click(); await page.locator('#analysis-depth').selectOption('0'); await graphReady();
  await page.locator('#analysis-generate').click(); await page.locator('#analysis-generation-relationships').selectOption('selected'); assert.equal(await page.locator('#analysis-generation-details li').count(), 3);
  await page.locator('#analysis-generation-name').fill('Generated cyclic relation view'); await page.locator('#analysis-generation-submit').click(); await page.locator('#analysis-generation-dialog').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('#view-tabs > button').count(), originalOpenViewIds.length + 1); assert.equal(await page.locator('#canvas g.connection').count(), 2);
  await menu('Файл', 'file-button'); const modelDownloadPromise = page.waitForEvent('download'); await page.locator('#save-project').click(); const modelDownload = await modelDownloadPromise;
  await modelDownload.saveAs(path.join(output, 'generated.arkita')); const saved = deserializeProjectFile(await readFile(path.join(output, 'generated.arkita'), 'utf8'));
  const generated = saved.views.find(entry => entry.view.name === 'Generated cyclic relation view'); assert.ok(generated);
  const expectedModelViewIds = [...originalModelViewIds, generated.view.id].sort(), expectedOpenViewIds = [...originalOpenViewIds, generated.view.id].sort();
  assert.equal(saved.views.length, 3); assert.deepEqual(saved.views.map(entry => entry.view.id).sort(), expectedModelViewIds);
  assert.deepEqual(await openViewIds(), expectedOpenViewIds);
  assert.equal(generated.connections.length, 2); assert.equal(generated.occurrences.length, 2); assert.equal(saved.relationships.length, state.relationships.length);
  await page.locator('#file-dialog [data-close]').click(); await page.locator('#undo').click();
  assert.deepEqual(await openViewIds(), originalOpenViewIds);
  const afterUndo = deserializeProjectFile((await saveProjectBytes()).toString('utf8'));
  assert.equal(afterUndo.views.length, 2); assert.deepEqual(afterUndo.views.map(entry => entry.view.id).sort(), originalModelViewIds);
  await page.locator('#redo').click();
  assert.deepEqual(await openViewIds(), originalOpenViewIds);
  const afterRedo = deserializeProjectFile((await saveProjectBytes()).toString('utf8'));
  assert.equal(afterRedo.views.length, 3); assert.deepEqual(afterRedo.views.map(entry => entry.view.id).sort(), expectedModelViewIds);
  report.checks.push('real-generation-preview-native-roundtrip-one-undo-redo');
  const historyBeforePreferences = await page.locator('#history-state').textContent();
  await page.locator('#analysis-quality > summary').click(); await page.locator('input[data-analysis-rule][value="relationships"]').uncheck();
  const fresh = await context.newPage(); fresh.on('pageerror', error => report.errors.push(error.message));
  await fresh.goto(origin + '/model/'); await fresh.locator('#canvas .node').first().waitFor();
  assert.equal(await fresh.locator('input[data-analysis-rule][value="relationships"]').isChecked(), false);
  await fresh.locator('#model-analysis-button').click(); await fresh.locator('#analysis-quality > summary').click(); await fresh.locator('#analysis-quality-reset').click();
  await fresh.reload(); await fresh.locator('#canvas .node').first().waitFor();
  assert.deepEqual(await fresh.locator('input[data-analysis-rule]:checked').evaluateAll(items => items.map(item => item.value).sort()),
    ['duplicate-names', 'empty-views', 'nesting-review', 'relationships', 'unused-concepts', 'viewpoint-hidden']);
  assert.equal(await page.locator('#history-state').textContent(), historyBeforePreferences);
  await fresh.close(); report.checks.push('real-fresh-session-rule-preferences-and-default-reset');
  assert.deepEqual(report.errors, []); assert.deepEqual(report.consoleErrors, []); assert.deepEqual(report.requests, []); report.browser = context.browser().version(); report.ok = true;
} finally {
  await context?.close();
  if (server.pid && server.exitCode === null) { const stopped = new Promise(resolve => server.once('exit', resolve)); server.kill('SIGTERM'); await stopped; }
  await rm(profile, { recursive: true, force: true });
  try { await writeFile(path.join(output, 'receipt.json'), JSON.stringify(report, null, 2) + '\n'); console.log(JSON.stringify({ ...(temporaryOutput ? {} : { output }), ...report })); }
  finally { if (temporaryOutput) await rm(output, { recursive: true, force: true }); }
}
