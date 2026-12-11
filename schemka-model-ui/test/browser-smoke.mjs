import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { createProject, createStore } from '../../schemka-model-core/src/index.js';
import { deserializeProjectFile, serializeProjectFile } from '../../schemka-model-io/src/index.js';
import { openFileDialog } from './browser-files.mjs';

class BlockedError extends Error {}

async function run() {
  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch {
    throw new BlockedError('Playwright is not installed. Run npm ci --ignore-scripts, then npm exec playwright install chromium.');
  }

  const server = spawn(process.execPath, [fileURLToPath(new URL('../serve.mjs', import.meta.url))], {
    env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit']
  });
  let browser;
  try {
    const url = await new Promise((resolve, reject) => {
      let output = '';
      const timer = setTimeout(() => reject(new Error('Renderer server did not become ready within 10 seconds.')), 10_000);
      server.stdout.setEncoding('utf8');
      server.stdout.on('data', chunk => {
        output += chunk;
        const match = output.match(/http:\/\/127\.0\.0\.1:\d+\/schemka-model-ui\/index\.html/);
        if (match) { clearTimeout(timer); resolve(match[0]); }
      });
      server.once('error', error => { clearTimeout(timer); reject(error); });
      server.once('exit', code => { clearTimeout(timer); reject(new Error(`Renderer server exited before ready (${code}).`)); });
    });

    try {
      browser = await chromium.launch({ headless: true });
    } catch (error) {
      throw new BlockedError(`Chromium runtime is unavailable: ${error.message}. Run npm exec playwright install chromium and install the documented Linux system dependencies.`);
    }
    const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(10_000);
    const pageErrors = [], failedRequests = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') pageErrors.push(message.text()); });
    page.on('requestfailed', request => failedRequests.push(request.url()));
    page.on('response', response => { if (response.status() >= 400) failedRequests.push(`${response.status()} ${response.url()}`); });

    const saveThroughBrowser = async () => {
      await openFileDialog(page);
      const pending = page.waitForEvent('download');
      await page.locator('#save-project').click();
      const download = await pending;
      const bytes = await readFile(await download.path());
      await page.locator('#file-dialog [data-close]').click();
      return bytes;
    };

    await page.goto(url);
    await page.locator('#canvas .node').first().waitFor();
    await page.waitForFunction(() => document.querySelector('#file-state')?.dataset.dirty === 'false');
    assert.equal(await page.locator('#file-state').textContent(), 'Учебный пример · файл не скачан');

    const initialBytes = await saveThroughBrowser();
    const initial = deserializeProjectFile(initialBytes);
    assert.equal(initial.views.length, 2, 'synthetic demo starts with two views');
    assert.ok(initial.relationships.length > 0, 'synthetic demo contains relationships');
    const firstConcepts = new Set(initial.views[0].occurrences.map(item => item.concept.id));
    assert.ok(initial.views[1].occurrences.some(item => firstConcepts.has(item.concept.id)), 'both views share a concept');
    const initialViewIds = initial.views.map(item => item.view.id);
    const initialHistory = await page.locator('#history-state').textContent();

    await page.locator('#new-view').click();
    await page.locator('#new-view-name').fill('Cancelled view');
    await page.keyboard.press('Escape');
    await page.locator('#view-dialog').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.id === 'new-view');
    assert.equal(await page.locator('.view-tab').count(), 1);
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'false');
    assert.equal(await page.locator('#history-state').textContent(), initialHistory);

    await page.locator('#new-view').click();
    await page.locator('#new-view-name').fill('Browser smoke view');
    await page.locator('#view-submit').click();
    const addExisting = page.locator('.tree-add-element').first();
    await addExisting.waitFor({ state: 'visible' });
    await addExisting.click();
    assert.equal(await page.locator('.view-tab').count(), 2);

    const savedBytes = await saveThroughBrowser();
    const saved = deserializeProjectFile(savedBytes);
    assert.equal(saved.views.length, 3);
    assert.deepEqual(saved.views.filter(item => initialViewIds.includes(item.view.id)), initial.views);
    assert.deepEqual(saved.elements, initial.elements, 'adding a shared occurrence does not duplicate concepts');
    assert.deepEqual(saved.relationships, initial.relationships, 'existing relationships retain their IDs and data');
    const newView = saved.views.find(item => !initialViewIds.includes(item.view.id));
    assert.ok(newView, 'new view has a stable ID');
    assert.equal(newView.occurrences.length, 1);
    assert.ok(initial.elements.some(item => item.id === newView.occurrences[0].concept.id), 'new view reuses an existing concept ID');

    await openFileDialog(page);
    await page.locator('#project-file').setInputFiles({ name: 'browser-smoke.arkita', mimeType: 'application/json', buffer: savedBytes });
    await page.locator('#load-project').waitFor({ state: 'visible' });
    await page.locator('#load-project').click();
    await page.locator('#file-dialog').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.view-tab').count(), 1);
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'false');

    const reopenedBytes = await saveThroughBrowser();
    assert.deepEqual(reopenedBytes, savedBytes, 'browser save → open → save preserves exact model bytes');

    const ellipseStore = createStore(createProject('Synthetic ellipse appearance'));
    const addShape = command => ellipseStore.execute(command, ellipseStore.revision).created;
    const { viewId: ellipseView } = addShape({ type: 'createView', name: 'Ellipse appearance' });
    const shapeIds = ['Ellipse', 'Rounded', 'Custom'].map((name, index) => addShape({
      type: 'createElementAndOccurrence', viewId: ellipseView, elementType: 'Role', name,
      bounds: { x: 40 + index * 150, y: 40, width: 120, height: 80 }
    }).occurrenceId);
    const ellipseProject = structuredClone(ellipseStore.snapshot);
    const shapes = ellipseProject.views.find(entry => entry.view.id === ellipseView).occurrences;
    const paints = [{ shape: 'ellipse' }, { shape: 'rounded' }, { shape: 'ellipse', fill: '#aabbcc', stroke: '#223344' }];
    shapeIds.forEach((id, index) => { shapes.find(item => item.id === id).style = paints[index]; });
    const ellipseBytes = Buffer.from(serializeProjectFile(ellipseProject));
    await openFileDialog(page);
    await page.locator('#project-file').setInputFiles({ name: 'ellipse.arkita', mimeType: 'application/json', buffer: ellipseBytes });
    await page.locator('#load-project').click();
    await page.locator('#file-dialog').waitFor({ state: 'hidden' });

    const [ellipse, rounded, custom] = shapeIds.map(id => page.locator(`#canvas [data-kind="occurrence"][data-id="${id}"]`));
    const outline = group => group.locator('.custom-drawing-shape');
    const appearance = group => outline(group).evaluate(shape => {
      const style = getComputedStyle(shape);
      return { fill: style.fill, stroke: style.stroke, width: style.strokeWidth, dash: style.strokeDasharray };
    });
    const luminance = paint => {
      const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(paint);
      assert.ok(rgb, `expected opaque RGB, got ${paint}`);
      return [0.2126, 0.7152, 0.0722].reduce((value, weight, index) => {
        const channel = Number(rgb[index + 1]) / 255;
        return value + weight * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
      }, 0);
    };
    for (const theme of ['dark', 'light']) {
      const themeControl = page.locator('#theme-mode');
      await themeControl.selectOption(theme);
      await themeControl.focus();
      assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
      for (const group of [ellipse, rounded, custom]) {
        assert.equal(await group.evaluate(item => item.matches(':focus, :focus-visible, .selected, [aria-pressed="true"]')),
          false, `${theme}: baseline shapes have neither focus nor selection`);
      }
      const normal = await appearance(rounded);
      assert.notEqual(normal.stroke, 'none', `${theme}: reference Role has a visible border`);
      assert.deepEqual(await appearance(ellipse), normal, `${theme}: unstyled ellipse matches the Role notation paint`);
      const explicit = await appearance(custom);
      assert.deepEqual([explicit.fill, explicit.stroke], ['rgb(170, 187, 204)', 'rgb(34, 51, 68)']);

      await openFileDialog(page);
      const svgDetails = page.locator('#svg-export');
      if (!await svgDetails.evaluate(details => details.open)) await svgDetails.locator('summary').click();
      const pendingSvg = page.waitForEvent('download');
      await page.locator('#download-svg').click();
      const svgBytes = await readFile(await (await pendingSvg).path(), 'utf8');
      await page.locator('#file-dialog [data-close]').click();
      const exported = new JSDOM(svgBytes, { contentType: 'image/svg+xml' });
      const exportedGroup = name => [...exported.window.document.querySelectorAll('g > title')]
        .find(title => title.textContent === name).parentElement;
      const exportedEllipse = exportedGroup('Ellipse').querySelector(':scope > ellipse');
      assert.deepEqual(['rx', 'ry', 'fill', 'stroke'].map(key => exportedEllipse.getAttribute(key)), ['60', '40', normal.fill, normal.stroke]);
      const exportedCustom = exportedGroup('Custom').querySelector(':scope > ellipse');
      assert.deepEqual(['fill', 'stroke'].map(key => exportedCustom.getAttribute(key)), [explicit.fill, explicit.stroke]);
      const caption = [...exportedGroup('Ellipse').querySelectorAll('text')].find(item => item.textContent === 'Ellipse');
      const lights = [luminance(caption.getAttribute('fill')), luminance(exportedEllipse.getAttribute('fill'))];
      assert.ok((Math.max(...lights) + 0.05) / (Math.min(...lights) + 0.05) >= 4.5, `${theme}: exported ellipse caption is readable`);
      exported.window.close();

      await page.keyboard.press('Tab');
      await ellipse.focus();
      assert.equal(await ellipse.evaluate(item => item.matches(':focus-visible')), true, `${theme}: ellipse has keyboard focus`);
      const focused = await appearance(ellipse);
      assert.notEqual(focused.stroke, normal.stroke, `${theme}: focus changes the ellipse border`);
      assert.notEqual(focused.dash, 'none', `${theme}: focus has a dashed outline`);
      await page.keyboard.press('Enter');
      assert.equal(await ellipse.getAttribute('aria-pressed'), 'true');
      await page.locator('#theme-mode').focus();
      const selected = await appearance(ellipse);
      assert.equal(selected.stroke, focused.stroke, `${theme}: selection retains the notation highlight`);
      assert.notEqual(selected.width, normal.width, `${theme}: selected border is thicker`);
      await ellipse.focus();
      await page.keyboard.press('Escape');
      assert.equal(await ellipse.getAttribute('aria-pressed'), 'false');
    }
    assert.equal(await page.locator('#undo').isDisabled(), true, 'theme, focus and SVG export leave history empty');
    assert.deepEqual(await saveThroughBrowser(), ellipseBytes, 'ellipse appearance checks preserve model bytes');

    assert.deepEqual(pageErrors, [], 'renderer reports no uncaught errors');
    assert.deepEqual(failedRequests, [], 'renderer reports no failed or HTTP error requests');
    console.log(`PASS: browser renderer smoke · Chromium ${browser.version()} · 2-view shared model, Cancel/focus, create, browser save/reopen, ellipse notation paint/focus/SVG in both themes`);
  } finally {
    await browser?.close();
    if (server.exitCode === null) {
      server.kill('SIGTERM');
      await new Promise(resolve => server.once('exit', resolve));
    }
  }
}

try {
  await run();
} catch (error) {
  const blocked = error instanceof BlockedError;
  console.error(`${blocked ? 'BLOCKED' : 'FAIL'}: ${error.message}`);
  if (!blocked && error.stack) console.error(error.stack);
  process.exitCode = blocked ? 2 : 1;
}
