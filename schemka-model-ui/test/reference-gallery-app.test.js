import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {setup,production} from './app-test-fixture.js';
import {conceptProject} from '../../schemka-model-core/fixtures/concept-project.js';
import {serializeProjectFile} from '../../schemka-model-io/src/index.js';
const mode=production?'production':'source';

test(`${mode} gallery menu thumbnails and navigation close their own modal before global interaction guards, preserving exact saved bytes`,async t=>{
 const h=await setup(t),state=conceptProject(),bytes=Buffer.from(serializeProjectFile(state));const style=h.document.createElement('style');style.textContent=readFileSync(new URL('../style.css',import.meta.url),'utf8');h.document.head.append(style);await h.load(bytes);h.$('model-gallery-button').click();assert.equal(h.$('model-gallery-dialog').open,true);const button=[...h.$('model-gallery-list').querySelectorAll('button')].find(item=>item.dataset.viewId===state.views[1].view.id);assert.ok(button);for(let attempt=0;attempt<100&&!button.querySelector('img').getAttribute('src')&&!button.querySelector('img').alt.startsWith('Миниатюра недоступна');attempt++)await new Promise(resolve=>setTimeout(resolve,10));assert.ok(button.querySelector('img').src.startsWith('data:image/svg+xml'),button.querySelector('img').alt);
 button.click();assert.equal(h.$('model-gallery-dialog').open,false);assert.equal(h.$('view-tabs').querySelector('[aria-selected="true"]').dataset.viewId,state.views[1].view.id);assert.deepEqual(await h.download(),bytes);
});
test(`${mode} relationship reference keeps a dirty model unchanged across queries and close`,async t=>{
 const h=await setup(t),state=conceptProject(),bytes=Buffer.from(serializeProjectFile(state)),expected=structuredClone(state),editedName='Synthetic reference edit';expected.project.name=editedName;await h.load(bytes);
 h.$('project-name').click();const input=h.document.querySelector('.inline-editor input');assert.ok(input);input.value=editedName;input.dispatchEvent(new h.window.Event('input',{bubbles:true}));input.dispatchEvent(new h.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
 assert.equal(h.$('project-name').textContent,editedName);const snapshot=()=>({dirty:h.$('file-state').dataset.dirty,history:h.$('history-state').textContent,undoDisabled:h.$('undo').disabled,redoDisabled:h.$('redo').disabled}),before=snapshot();
 assert.equal(before.dirty,'true');assert.match(before.history,/1 действий/);assert.equal(before.undoDisabled,false);assert.equal(before.redoDisabled,true);
 const helpMenu=[...h.document.querySelectorAll('.app-menu')].find(item=>item.querySelector('summary')?.textContent.trim()==='Справка');assert.ok(helpMenu);helpMenu.querySelector('summary').click();assert.equal(helpMenu.open,true);
 h.$('relationship-reference-button').click();assert.equal(h.$('relationship-reference-dialog').open,true);assert.deepEqual(snapshot(),before);
 for(const [id,value] of [['relationship-reference-source','element:Product'],['relationship-reference-target','element:Deliverable'],['relationship-reference-type','Composition']]){h.change(id,value);assert.deepEqual(snapshot(),before,`Changing ${id} must not change the model session`);}
 assert.equal(h.$('relationship-reference-result').dataset.assessment,'UNKNOWN');assert.match(h.$('relationship-reference-version').textContent,/schemka-archimate4 · 2.*C260.*a29ef66a/);
 h.$('relationship-reference-dialog').querySelector('button').click();assert.equal(h.$('relationship-reference-dialog').open,false);assert.deepEqual(snapshot(),before);
 assert.deepEqual(await h.download(),Buffer.from(serializeProjectFile(expected)));assert.equal(h.$('file-state').dataset.dirty,'false');assert.equal(h.$('history-state').textContent,before.history);assert.equal(h.$('undo').disabled,before.undoDisabled);assert.equal(h.$('redo').disabled,before.redoDisabled);
});
