import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, production } from './app-test-fixture.js';
import { conceptProject } from '../../schemka-model-core/fixtures/concept-project.js';
import { fixtureId as id } from '../../schemka-model-core/fixtures/relationship-project.js';
import { serializeProjectFile } from '../../schemka-model-io/src/index.js';

const mode = production ? 'production' : 'source';
const stateOf = h => ({ history: h.$('history-state').textContent, undo: h.$('undo').disabled, redo: h.$('redo').disabled, dirty: h.$('file-state').dataset.dirty });

function classificationProject() {
  const state = conceptProject();
  state.elements[0].type = 'Process';
  state.elements[1].type = 'Process';
  state.elements[1].name = state.elements[0].name = 'Synthetic same process';
  const product = { ...structuredClone(state.elements[0]), id: id('el', 20), type: 'Product', name: 'Synthetic product' };
  const workPackage = { ...structuredClone(state.elements[1]), id: id('el', 21), type: 'WorkPackage', name: 'Synthetic work package' };
  state.elements.push(product, workPackage);
  const forbidden = { ...structuredClone(state.relationships[0]), id: id('rel', 20), type: 'Assignment', label: 'Forbidden synthetic relationship',
    source: { kind: 'element', id: state.elements[0].id }, target: { kind: 'element', id: state.elements[1].id } };
  const unresolved = { ...structuredClone(state.relationships[0]), id: id('rel', 21), type: 'Composition', label: 'Unresolved synthetic relationship',
    source: { kind: 'element', id: product.id }, target: { kind: 'element', id: workPackage.id } };
  state.relationships.push(forbidden, unresolved);
  return state;
}

test(`${mode} quality results distinguish recommendations, integrity violations and unresolved notation without changing the model`, async t => {
  const h = await setup(t), state = classificationProject(), bytes = Buffer.from(serializeProjectFile(state));
  await h.load(bytes);
  const before = stateOf(h);
  for (const input of h.document.querySelectorAll('[data-analysis-rule]')) input.checked = ['duplicate-names', 'relationships'].includes(input.value);
  h.$('analysis-quality-run').click();

  const results = h.$('analysis-quality-results');
  const recommendation = results.querySelector('[data-analysis-rule="duplicate-names"]');
  assert.ok(recommendation);
  assert.match(recommendation.querySelector('strong').textContent, /^Рекомендация по качеству · Одинаковые имена внутри типа/);
  assert.match(recommendation.querySelector('p').textContent, /Совпадение имени не делает разные ID одним концептом/);
  assert.equal(recommendation.querySelectorAll('button').length, 2, 'the finding keeps both exact-ID navigation targets');

  const relationRows = [...results.querySelectorAll('[data-analysis-rule="relationships"]')];
  const forbidden = relationRows.find(row => row.textContent.includes(id('rel', 20)));
  const unresolved = relationRows.find(row => row.textContent.includes(id('rel', 21)));
  assert.ok(forbidden);
  assert.match(forbidden.querySelector('strong').textContent, /^Нарушение целостности · FORBIDDEN/);
  assert.match(forbidden.querySelector('p').textContent, /ограниченной проверки типов/);
  assert.ok(unresolved);
  assert.match(unresolved.querySelector('strong').textContent, /^Нотация не установлена · UNKNOWN/);
  assert.match(unresolved.querySelector('p').textContent, /UNKNOWN сохраняет неопределённость и не подтверждает допустимость/);
  assert.doesNotMatch(unresolved.textContent, /Нарушение целостности|FORBIDDEN|ALLOWED|недопустим/i);

  assert.deepEqual(stateOf(h), before);
  assert.deepEqual(await h.download(), bytes);
  assert.deepEqual(stateOf(h), before);

  for (const input of h.document.querySelectorAll('[data-analysis-rule]')) input.checked = input.value === 'duplicate-names';
  h.$('analysis-quality-run').click();
  assert.equal(results.querySelectorAll('[data-analysis-rule="relationships"]').length, 0, 'an unchecked rule produces no failure row');
  assert.equal([...results.querySelectorAll('[data-analysis-rule]')].some(row => /Нарушение целостности|Нотация не установлена/.test(row.textContent)), false);
  assert.deepEqual(stateOf(h), before);
  assert.deepEqual(await h.download(), bytes);
  assert.deepEqual(stateOf(h), before);
});
