import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject, createStore } from '../../schemka-model-core/src/index.js';
import { profileId } from '../../schemka-model-core/fixtures/customization-project.js';
import { fixtureId } from '../../schemka-model-core/fixtures/relationship-project.js';
import { serializeProjectFile, deserializeProjectFile } from '../../schemka-model-io/src/index.js';
import { setup } from './app-test-fixture.js';

test('tree and palette refresh the same specialization ID after rename and removal', async t => {
  const seed = createStore(createProject('Synthetic specialization menus'));
  seed.execute({ type: 'createView', name: 'Synthetic view' }, seed.revision);
  const state = structuredClone(seed.snapshot);
  const definition = {
    id: profileId, name: 'Старый профиль', purpose: 'specialization',
    targets: [{ kind: 'element', type: 'ApplicationComponent' }], attributes: {}
  };
  state.customizationProfiles = [definition];

  const h = await setup(t);
  await h.load(serializeProjectFile(state));
  const original = await h.download();
  const palette = () => h.$('specialization-tools').querySelector(
    `button[data-create-specialization="${profileId}"][data-kind="element"][data-type="ApplicationComponent"]`
  );
  const tree = () => {
    const section = h.$('tree-application');
    section.open = true;
    section.querySelector(':scope > summary').dispatchEvent(new h.window.MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, button: 2, clientX: 90, clientY: 220
    }));
    h.$('context-menu').querySelector('[data-context-action="new-element"]').click();
    h.$('catalog-create-element-type').value = 'ApplicationComponent';
    h.$('catalog-create-element-type').dispatchEvent(new h.window.Event('change', { bubbles: true }));
    return h.$('catalog-create-element-specialization');
  };
  const option = select => [...select.options].find(item => item.value === profileId);
  const submit = id => h.$(id).dispatchEvent(new h.window.Event('submit', { bubbles: true, cancelable: true }));
  const assertCreated = async name => {
    const saved = deserializeProjectFile(await h.download());
    const created = saved.elements.find(item => item.name === name);
    assert.ok(created);
    assert.equal(created.type, 'ApplicationComponent');
    assert.deepEqual(created.profileApplications, [{ profileId, values: {} }]);
    h.$('undo').click();
    assert.deepEqual(await h.download(), original);
  };

  const select = tree();
  assert.equal(option(select)?.textContent, 'Старый профиль · ApplicationComponent');
  select.value = profileId;
  h.$('catalog-create-element-name').value = 'Из дерева';
  h.$('catalog-folder-dialog').querySelector('form').dispatchEvent(new h.window.Event('submit', { bubbles: true, cancelable: true }));
  await assertCreated('Из дерева');

  const firstPalette = palette();
  assert.ok(firstPalette);
  assert.match(firstPalette.textContent, /Старый профиль · ApplicationComponent/);
  firstPalette.click();
  assert.equal(h.$('edit-dialog').open, true);
  h.$('element-name').value = 'Из палитры';
  submit('edit-form');
  await assertCreated('Из палитры');

  const manage = () => h.document.querySelector('[data-command="customization-button"]').click();
  const action = label => [...h.$('customization-list').querySelectorAll('button')].find(button => button.textContent === label);
  manage();
  action('Изменить').click();
  h.$('customization-name').value = 'Новое имя';
  h.$('customization-name').dispatchEvent(new h.window.Event('input', { bubbles: true }));
  submit('customization-form');
  assert.equal(h.$('customization-dialog').open, false);
  assert.match(palette().textContent, /Новое имя · ApplicationComponent/);
  assert.doesNotMatch(palette().textContent, /Старый профиль/);
  const renamed = tree();
  assert.equal(option(renamed)?.textContent, 'Новое имя · ApplicationComponent');
  h.$('catalog-folder-dialog').querySelector('button[type="button"]').click();

  const isolated = createStore(deserializeProjectFile(await h.download()));
  const unchanged = isolated.exportFiles(), history = isolated.history;
  for (const [id, type] of [[profileId, 'Role'], [fixtureId('prf', 93), 'ApplicationComponent']]) {
    assert.throws(() => isolated.execute({
      type: 'createElementInModel', elementType: type, name: 'Rejected', profileId: id
    }, isolated.revision));
    assert.deepEqual(isolated.exportFiles(), unchanged);
    assert.deepEqual(isolated.history, history);
  }

  manage();
  action('Удалить…').click();
  submit('customization-form');
  assert.equal(h.$('customization-dialog').open, false);
  assert.equal(palette(), null);
  const removed = tree();
  assert.equal(option(removed), undefined);
  h.$('catalog-folder-dialog').querySelector('button[type="button"]').click();

  const afterDelete = await h.download(), historyAfterDelete = h.$('history-state').textContent;
  firstPalette.click(); // A previously rendered, now detached button must not apply a deleted profile.
  assert.equal(h.$('edit-dialog').open, false);
  assert.equal(h.$('history-state').textContent, historyAfterDelete);
  assert.deepEqual(await h.download(), afterDelete);
});
