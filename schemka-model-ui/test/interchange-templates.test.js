import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { validateExchangeXml } from '../../electron/xml-validator.mjs';
import { createProject, createStore, exportFiles } from '../../schemka-model-core/src/index.js';
import { newId } from '../../schemka-model-core/src/format.js';
import { createController } from '../src/controller.js';
import { createProjectSession } from '../src/project-session.js';
import { installInterchangeUI } from '../src/interchange-ui.js';
import { installTemplatesUI } from '../src/templates-ui.js';
import { deserializeProjectFile, serializeProjectFile } from '../../schemka-model-io/src/project-file.js';
import { exportCSV } from '../../schemka-model-io/src/csv.js';
import { createTemplate, serializeTemplate, createTemplateLibrary, readTemplate } from '../../schemka-model-io/src/templates.js';
import { createBoardPlan, sketchConversionPlan } from '../../schemka-model-io/src/board-plans.js';
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
function setup(t,kind='interchange',overrides={},extra={}) {
 const dom=new JSDOM('<!doctype html><body><details class="app-menu"><summary>Файл</summary><div class="menu-items"></div></details></body>',{url:'https://arkita.invalid',pretendToBeVisual:true});t.after(()=>dom.window.close());
 const {document}=dom.window,$=id=>document.getElementById(id);const initial=createProject('Current'),store=createStore(initial),model=createController(store),session=createProjectSession(store),calls=[],messages=[];
 dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new dom.window.Event('close'));};
 dom.window.schemkaDesktop={readExternalFiles:async()=>({status:'cancelled'}),saveExternalFiles:async(...args)=>{calls.push(['save',...args]);return{status:'saved',name:'Export'};},...overrides};
 const options={document,window:dom.window,model,session,files:{proposeExternal:request=>{calls.push(['propose',request]);return true;}},openDialog:id=>$(id).setAttribute('open',''),render(){},status:text=>messages.push(text),activateView:id=>{model.switchView(id);calls.push(['view',id]);}};
 Object.assign(options,extra);
 const ui=kind==='interchange'?installInterchangeUI(options):installTemplatesUI(options);ui.open();
 const change=(id,value,checked=false)=>{const input=$(id);checked?input.checked=value:input.value=value;input.dispatchEvent(new dom.window.Event('change',{bubbles:true}));};
 return{dom,document,$,store,model,session,ui,calls,messages,change,initial,capture:()=>({files:store.exportFiles(),history:store.history,revision:store.revision,dirty:session.dirty})};
}

test('CSV UI preview/cancel preserves document; explicit apply is one Undo and leaves local file dirty',async t=>{
 const incoming=createStore(createProject('CSV'));incoming.execute({type:'createElementInModel',elementType:'Service',name:'Imported'},0);const exported=exportCSV(incoming.snapshot);
 const h=setup(t,'interchange',{readExternalFiles:async()=>({status:'opened',files:exported.files})});h.change('interchange-action','csv');const before=h.capture();h.$('interchange-prepare').click();await tick();assert.match(h.$('interchange-report').textContent,/Imported/);assert.deepEqual(h.capture(),before);h.$('interchange-close').click();assert.deepEqual(h.capture(),before);
 h.ui.open();h.$('interchange-prepare').click();await tick();h.$('interchange-apply').click();await tick();assert.equal(h.store.snapshot.elements[0].name,'Imported');assert.equal(h.store.history.undo,1);assert.equal(h.session.dirty,true);h.model.undo();assert.deepEqual(h.store.exportFiles(),before.files);
});

test('csv-new generates an ID for a blank-ID row and rejects an invalid package before proposal', async t => {
 const csv = rows => new TextEncoder().encode('\"arkita-csv\",\"1\",\"elements\",\"canonical\"\r\n\"id\",\"type\",\"name\"\r\n' + rows), invalid = [
  { name: 'arkita-elements.csv', bytes: csv('\"\",\"Service\",\"Would be partial\"\r\n\"\",\"NoSuchType\",\"Invalid\"\r\n') },
 ];
 let files = invalid;
 const h = setup(t, 'interchange', { readExternalFiles: async () => ({ status: 'opened', files }) });
 h.change('interchange-action', 'csv-new'); const before = h.capture();
 h.$('interchange-prepare').click(); await tick();
 assert.match(h.$('interchange-error').textContent, /каталоге/); assert.equal(h.$('interchange-apply').disabled, true);
 assert.equal(h.calls.some(call => call[0] === 'propose'), false); assert.deepEqual(h.capture(), before);
 files = [{ name: 'arkita-elements.csv', bytes: csv('\"\",\"Service\",\"Generated\"\r\n') }];
 h.$('interchange-prepare').click(); await tick(); assert.equal(h.$('interchange-apply').disabled, false); assert.deepEqual(h.capture(), before);
 h.$('interchange-apply').click(); await tick();
 const proposal = h.calls.find(call => call[0] === 'propose')?.[1], imported = deserializeProjectFile(proposal.bytes);
 assert.equal(proposal.name, 'Модель из CSV'); assert.equal(proposal.source, 'import'); assert.equal(proposal.unsaved, true);
 assert.equal(imported.elements.length, 1); assert.match(imported.elements[0].id, /^el-/); assert.equal(imported.elements[0].type, 'Service'); assert.equal(imported.elements[0].name, 'Generated');
 assert.deepEqual(h.capture(), before);
});

test('csv-new resolves forward references across files before proposing the new model', async t => {
 const sourceId = newId('el'), targetId = newId('el'), baseId = newId('rel'), dependentId = newId('rel');
 const csv = (table, header, ...rows) => ({
  name: 'arkita-' + table + '.csv',
  bytes: new TextEncoder().encode(['arkita-csv,1,' + table + ',canonical', header, ...rows, ''].join('\r\n')),
 });
 const elements = csv('elements', 'id,type,name', sourceId + ',Service,Source', targetId + ',Service,Target', ',Service,Generated');
 const relationships = referencedId => csv('relationships', 'id,type,label,sourceKind,sourceId,targetKind,targetId',
  [dependentId, 'Association', 'Dependent', 'relationship', referencedId, 'element', targetId].join(','),
  [baseId, 'Association', 'Base', 'element', sourceId, 'element', targetId].join(','));
 let files = [relationships(newId('rel')), elements];
 const h = setup(t, 'interchange', { readExternalFiles: async () => ({ status: 'opened', files }) });
 h.model.execute({ type: 'createElementInModel', elementType: 'Service', name: 'Local only' });
 h.change('interchange-action', 'csv-new');
 const before = h.capture();

 h.$('interchange-prepare').click(); await tick();
 assert.match(h.$('interchange-error').textContent, /arkita-relationships\.csv:3 · source: Не разрешается конец отношения/);
 assert.equal(h.$('interchange-apply').disabled, true);
 assert.deepEqual(h.calls, []);
 assert.deepEqual(h.capture(), before);

 files = [relationships(baseId), elements];
 h.$('interchange-prepare').click(); await tick();
 assert.equal(h.$('interchange-error').textContent, '');
 assert.equal(h.$('interchange-apply').disabled, false);
 assert.deepEqual(h.calls, []);
 assert.deepEqual(h.capture(), before);

 h.$('interchange-apply').click(); await tick();
 assert.deepEqual(h.calls.map(([kind]) => kind), ['propose']);
 const proposal = h.calls[0][1], imported = deserializeProjectFile(proposal.bytes);
 assert.equal(proposal.unsaved, true);
 assert.equal(proposal.source, 'import');
 assert.deepEqual(imported.elements.map(({name}) => name).sort(), ['Generated', 'Source', 'Target']);
 assert.match(imported.elements.find(({name}) => name === 'Generated').id, /^el-/);
 assert.equal(imported.elements.find(({name}) => name === 'Source').id, sourceId);
 assert.equal(imported.elements.find(({name}) => name === 'Target').id, targetId);
 const refs = entry => [entry.type, entry.source.kind, entry.source.id, entry.target.kind, entry.target.id];
 assert.equal(imported.relationships.length, 2);
 assert.deepEqual(refs(imported.relationships.find(({id}) => id === baseId)), ['Association', 'element', sourceId, 'element', targetId]);
 assert.deepEqual(refs(imported.relationships.find(({id}) => id === dependentId)), ['Association', 'relationship', baseId, 'element', targetId]);
 assert.deepEqual(h.capture(), before);
});

test('native import previews both property policies and preserves duplicate rows through Apply and Undo', async t => {
 const kept = { key: 'owner', value: 'local only' };
 const localRows = [{ key: 'tag', value: 'old A' }, kept, { key: 'tag', value: 'old B' }];
 const incomingRows = [{ key: 'tag', value: 'new A' }, { key: 'tag', value: 'new B' }];

 for (const [policy, expected] of [['replace', incomingRows], ['merge', [kept, ...incomingRows]]]) {
  await t.test(policy, async t => {
   const h = setup(t);
   const { elementId } = h.model.execute({
    type: 'createElementInModel', elementType: 'Service', name: 'Shared', properties: localRows,
   }).created;
   const incoming = structuredClone(h.store.snapshot);
   incoming.elements[0].properties = incomingRows;
   h.dom.window.schemkaDesktop.readExternalFiles = async () => ({
    status: 'opened', files: [{ name: 'Incoming.arkita', bytes: serializeProjectFile(incoming) }],
   });
   h.change('interchange-action', 'native');
   h.change('interchange-properties', policy);
   const before = h.capture(), bytes = serializeProjectFile(h.store.snapshot);

   h.$('interchange-prepare').click(); await tick();
   assert.equal(h.$('interchange-error').textContent, '');
   assert.equal(h.$('interchange-apply').disabled, false);
   const summary = [...h.$('interchange-report').querySelectorAll('summary')]
    .find(item => item.textContent.includes(elementId));
   assert.ok(summary);
   summary.click();
   await tick();
   const detail = summary.parentElement;
   assert.equal(detail.open, true);
   const preview = JSON.parse(detail.querySelector('pre').textContent);
   assert.equal(preview.before.id, elementId);
   assert.equal(preview.after.id, elementId);
   assert.deepEqual(preview.before.properties, localRows);
   assert.deepEqual(preview.after.properties, expected);
   assert.deepEqual(h.capture(), before);

   h.$('interchange-apply').click(); await tick();
   const applied = h.store.snapshot.elements.find(item => item.id === elementId);
   assert.deepEqual(applied.properties.map(({ key, value }) => ({ key, value })), expected);
   assert.equal(h.store.history.undo, before.history.undo + 1);

   h.model.undo();
   assert.equal(h.store.history.undo, before.history.undo);
   assert.deepEqual(serializeProjectFile(h.store.snapshot), bytes);
  });
 }
});

test('native scope report names retained targets and skipped incoming records truthfully',async t=>{
 const h=setup(t),targetFolderId=h.model.execute({type:'createFolder',name:'Local folder'}).created.folderId,elementId=h.model.execute({type:'createElementInModel',elementType:'Role',name:'Local element'}).created.elementId;
 const before=h.capture(),sourceStore=createStore(h.store.snapshot);sourceStore.execute({type:'createFolder',name:'Incoming-only folder'},sourceStore.revision);const source=structuredClone(sourceStore.snapshot);source.project.name='Incoming model';source.elements.find(item=>item.id===elementId).name='Incoming element';source.folders.find(item=>item.id===targetFolderId).name='Incoming folder';
 h.dom.window.schemkaDesktop.readExternalFiles=async()=>({status:'opened',files:[{name:'incoming.arkita',bytes:serializeProjectFile(source)}]});h.change('interchange-action','native');h.change('interchange-update',false,true);h.change('interchange-folders',false,true);h.$('interchange-prepare').click();await tick();
 const text=h.$('interchange-report').textContent;assert.match(text,/Сохранённые записи целевой модели/);assert.match(text,/Пропущенные входящие записи/);
 for(const id of [h.initial.project.id,targetFolderId,elementId,source.folders[1].id,source.project.id])assert.ok(text.includes(id),`scope report includes ${id}`);
 assert.match(text,/Local folder/);assert.match(text,/Incoming folder/);assert.match(text,/Incoming-only folder/);assert.equal(h.$('interchange-report').querySelectorAll('details').length,1);assert.deepEqual(h.capture(),before);
 h.change('interchange-ids','remap');h.$('interchange-prepare').click();await tick();const folderRow=[...h.$('interchange-report').querySelectorAll('p')].find(item=>item.textContent.includes('Incoming-only folder'))?.textContent;
 assert.ok(folderRow);assert.match(folderRow,new RegExp(`исходный ID: ${source.folders[1].id}`));assert.match(folderRow,/целевой записи нет/);assert.doesNotMatch(folderRow,/целевой ID:/);
 const remappedId=folderRow.match(/новый ID по переназначению, не импортирован: (fld-[0-9a-f-]+)/)?.[1];assert.ok(remappedId);assert.notEqual(remappedId,source.folders[1].id);assert.match(h.$('interchange-report').textContent,/Local folder/);assert.deepEqual(h.capture(),before);
});

test('native scope report classifies nested records and uses their display labels',async t=>{
 const h=setup(t),viewId=h.model.execute({type:'createView',name:'Local view'}).created.viewId;
 const source=h.model.execute({type:'createElementAndOccurrence',viewId,elementType:'Service',name:'Source',bounds:{x:0,y:0,width:100,height:80}}).created.occurrenceId;
 const target=h.model.execute({type:'createElementAndOccurrence',viewId,elementType:'Process',name:'Target',bounds:{x:300,y:0,width:100,height:80}}).created.occurrenceId;
 h.model.execute({type:'createRelationshipAndConnection',viewId,relationshipType:'Flow',label:'Local relation label',source:{kind:'occurrence',id:source},target:{kind:'occurrence',id:target}});
 h.model.execute({type:'createVisualNode',viewId,kind:'note',text:'Local drawing text',bounds:{x:100,y:180,width:180,height:80}});
 h.model.execute({type:'createViewpoint',definition:{name:'Local viewpoint',documentation:'',stakeholders:['Architect'],concerns:['Overview'],purpose:['informing'],content:['overview'],selection:{elementTypes:[],junctionTypes:[],relationshipTypes:[]},representation:{kind:'diagram',notation:'archimate',labels:'name-and-type'}}});
 h.model.execute({type:'createAsset',name:'Local asset',mediaType:'image/svg+xml',data:Buffer.from('<svg width="10" height="10"/>').toString('base64')});
 const before=h.capture(),incoming=structuredClone(h.store.snapshot);
 incoming.project.name='Incoming model';incoming.views[0].view.name='Incoming view';incoming.views[0].visualNodes[0].text='Incoming drawing text';incoming.viewpoints[0].name='Incoming viewpoint';incoming.assets[0].name='Incoming asset';incoming.relationships[0].label='Incoming relation label';
 h.dom.window.schemkaDesktop.readExternalFiles=async()=>({status:'opened',files:[{name:'incoming.arkita',bytes:serializeProjectFile(incoming)}]});h.change('interchange-action','native');h.change('interchange-update',false,true);h.$('interchange-prepare').click();await tick();
 const report=h.$('interchange-report').textContent;
 for(const text of ['Представление «Local view»','Представление «Incoming view»','Рисунок «Local drawing text»','Рисунок «Incoming drawing text»','Точка зрения «Local viewpoint»','Точка зрения «Incoming viewpoint»','Ресурс «Local asset»','Ресурс «Incoming asset»','Отношение «Local relation label»','Отношение «Incoming relation label»'])assert.ok(report.includes(text),`scope report includes ${text}`);
 assert.deepEqual(h.capture(),before);
});

test('late and stale CSV replies cannot replace model or show a stale proposal',async t=>{
 let resolve;const h=setup(t,'interchange',{readExternalFiles:()=>new Promise(done=>{resolve=done;})});h.change('interchange-action','csv');h.$('interchange-prepare').click();h.$('interchange-close').click();resolve({status:'opened',files:exportCSV(createProject('Incoming')).files});await tick();assert.equal(h.$('interchange-apply').disabled,true);assert.equal(h.store.revision,0);
 h.dom.window.schemkaDesktop.readExternalFiles=async()=>({status:'opened',files:exportCSV(createProject('Incoming')).files});h.ui.open();h.$('interchange-prepare').click();await tick();h.model.execute({type:'renameProject',name:'Later'});h.ui.refresh();assert.equal(h.$('interchange-apply').disabled,true);assert.equal(h.store.snapshot.project.name,'Later');
});

test('CSV relationship endpoint rebind previews exact drawings across views and applies atomically',async t=>{
 const h=setup(t),run=command=>h.model.execute(command).created,viewId=run({type:'createView',name:'Main view'}).viewId;
 const oldSource=run({type:'createElementAndOccurrence',viewId,elementType:'Service',name:'Old source',bounds:{x:0,y:0,width:120,height:60}}),replacement=run({type:'createElementInModel',elementType:'Service',name:'Replacement'}),target=run({type:'createElementAndOccurrence',viewId,elementType:'Process',name:'Target',bounds:{x:300,y:0,width:120,height:60}});
 const firstReplacement=run({type:'addOccurrence',viewId,concept:{kind:'element',id:replacement.elementId},bounds:{x:0,y:220,width:120,height:60}}).occurrenceId;
 const ambiguousReplacement=run({type:'addOccurrence',viewId,concept:{kind:'element',id:replacement.elementId},bounds:{x:160,y:220,width:120,height:60}}).occurrenceId;
 const relation=run({type:'createRelationshipAndConnection',viewId,relationshipType:'Serving',source:{kind:'occurrence',id:oldSource.occurrenceId},target:{kind:'occurrence',id:target.occurrenceId},label:'Shared'});
 const secondView=run({type:'createView',name:'Second view'}).viewId,secondOldSource=run({type:'addOccurrence',viewId:secondView,concept:{kind:'element',id:oldSource.elementId},bounds:{x:0,y:0,width:120,height:60}}).occurrenceId,secondSource=run({type:'addOccurrence',viewId:secondView,concept:{kind:'element',id:replacement.elementId},bounds:{x:0,y:120,width:120,height:60}}).occurrenceId,secondTarget=run({type:'addOccurrence',viewId:secondView,concept:{kind:'element',id:target.elementId},bounds:{x:240,y:0,width:120,height:60}}).occurrenceId;
 const secondConnection=run({type:'addConnection',viewId:secondView,relationshipId:relation.relationshipId,source:{kind:'occurrence',id:secondOldSource},target:{kind:'occurrence',id:secondTarget}}).connectionId;
 const csv=new TextEncoder().encode(`"arkita-csv","1","relationships","canonical"\r\n"id","sourceKind","sourceId"\r\n"${relation.relationshipId}","element","${replacement.elementId}"\r\n`),files=[{name:'relationships.csv',bytes:csv}];
 h.dom.window.schemkaDesktop.readExternalFiles=async()=>({status:'opened',files});h.change('interchange-action','csv');const original=h.capture(),oldLines=structuredClone(h.store.snapshot.views.flatMap(view=>view.connections));
 const prepare=async()=>{h.$('interchange-prepare').click();await tick();},chooseBindings=()=>{
  const bindings=h.$('interchange-csv-rebindings'),selectors=[...bindings.querySelectorAll('select[data-csv-connection-id]')];
  assert.equal(selectors.length,2,`${h.$('interchange-error').textContent} ${h.$('interchange-report').textContent}`);assert.ok(selectors.every(item=>item.value===''));
  const primary=selectors.find(item=>item.dataset.csvConnectionId===relation.connectionId),secondary=selectors.find(item=>item.dataset.csvConnectionId===secondConnection);
  assert.ok([...primary.options].some(item=>item.value===firstReplacement));assert.ok([...primary.options].some(item=>item.value===ambiguousReplacement));
  primary.value=firstReplacement;primary.dispatchEvent(new h.dom.window.Event('change',{bubbles:true}));secondary.value=secondSource;secondary.dispatchEvent(new h.dom.window.Event('change',{bubbles:true}));
 };
 await prepare();assert.ok(h.$('interchange-csv-rebindings'));assert.equal(h.$('interchange-csv-rebind-preview').disabled,true);assert.equal(h.document.activeElement.dataset.csvConnectionId,relation.connectionId,h.document.activeElement.outerHTML);assert.deepEqual(h.capture(),original);
 chooseBindings();assert.equal(h.$('interchange-csv-rebind-preview').disabled,false);h.$('interchange-csv-rebind-preview').click();await tick();
 assert.match(h.$('interchange-report').textContent,/Main view/);assert.match(h.$('interchange-report').textContent,/Second view/);assert.ok([...h.$('interchange-report').querySelectorAll('details')].some(section=>section.open&&section.textContent.includes('Main view')&&section.textContent.includes('Second view')));assert.ok(h.$('interchange-report').textContent.includes(firstReplacement.slice(-8)));assert.ok(h.$('interchange-report').textContent.includes(secondSource.slice(-8)));assert.equal(h.document.activeElement.id,'interchange-apply');assert.deepEqual(h.capture(),original);
 h.$('interchange-close').click();assert.deepEqual(h.capture(),original);
 h.ui.open();await prepare();chooseBindings();h.$('interchange-csv-rebind-preview').click();await tick();h.$('interchange-apply').click();await tick();
 assert.equal(h.store.snapshot.relationships.find(item=>item.id===relation.relationshipId).source.id,replacement.elementId);
 const lines=h.store.snapshot.views.flatMap(view=>view.connections.filter(item=>item.relationshipId===relation.relationshipId));assert.equal(lines.length,2);
 assert.deepEqual(lines.find(item=>item.id===relation.connectionId).source,{kind:'occurrence',id:firstReplacement});assert.deepEqual(lines.find(item=>item.id===secondConnection).source,{kind:'occurrence',id:secondSource});
 for(const line of lines){const before=oldLines.find(item=>item.id===line.id);assert.deepEqual(line.routePoints,before.routePoints);assert.deepEqual(line.labelPosition,before.labelPosition);}
 assert.equal(h.store.history.undo,original.history.undo+1);h.model.undo();assert.deepEqual(h.store.exportFiles(),original.files);
});

test('CSV UI binds both changed ends of one relationship as distinct exact choices',async t=>{
 const h=setup(t),run=command=>h.model.execute(command).created,viewId=run({type:'createView',name:'Main view'}).viewId,concepts={};
 for(const [key,type,x]of [['process','Process',0],['service','Service',220],['data','DataObject',440],['business','BusinessObject',660]])concepts[key]=run({type:'createElementAndOccurrence',viewId,elementType:type,name:type,bounds:{x,y:0,width:120,height:60}});
 const relation=run({type:'createRelationshipAndConnection',viewId,relationshipType:'Realization',source:{kind:'occurrence',id:concepts.process.occurrenceId},target:{kind:'occurrence',id:concepts.service.occurrenceId},label:'Realizes'});
 const csv=new TextEncoder().encode('"arkita-csv","1","relationships","canonical"\r\n'+'"id","type","sourceKind","sourceId","targetKind","targetId"\r\n'+'"'+relation.relationshipId+'","Realization","element","'+concepts.data.elementId+'","element","'+concepts.business.elementId+'"\r\n'),files=[{name:'relationships.csv',bytes:csv}];
 h.dom.window.schemkaDesktop.readExternalFiles=async()=>({status:'opened',files});h.change('interchange-action','csv');const original=h.capture();h.$('interchange-prepare').click();await tick();
 const selectors=[...h.$('interchange-csv-rebindings').querySelectorAll('select[data-csv-connection-id]')],source=selectors.find(item=>item.dataset.csvEnd==='source'),target=selectors.find(item=>item.dataset.csvEnd==='target');
 assert.equal(selectors.length,2);assert.equal(new Set(selectors.map(item=>item.id)).size,2);assert.ok(selectors.every(item=>item.value===''));assert.ok(selectors.every(item=>item.closest('label').textContent.includes(relation.connectionId.slice(-8))&&!item.closest('label').textContent.includes(relation.connectionId)));assert.equal(h.$('interchange-csv-rebind-preview').disabled,true);
 assert.ok([...source.options].some(item=>item.value===concepts.data.occurrenceId));assert.ok([...target.options].some(item=>item.value===concepts.business.occurrenceId));
 source.value=concepts.data.occurrenceId;source.dispatchEvent(new h.dom.window.Event('change',{bubbles:true}));assert.equal(h.$('interchange-csv-rebind-preview').disabled,true);
 target.value=concepts.business.occurrenceId;target.dispatchEvent(new h.dom.window.Event('change',{bubbles:true}));assert.equal(h.$('interchange-csv-rebind-preview').disabled,false);h.$('interchange-csv-rebind-preview').click();await tick();
 assert.match(h.$('interchange-report').textContent,/Источник/);assert.match(h.$('interchange-report').textContent,/Приёмник/);assert.deepEqual(h.capture(),original);
 h.$('interchange-apply').click();await tick();const imported=h.store.snapshot,record=imported.relationships.find(item=>item.id===relation.relationshipId),line=imported.views[0].connections.find(item=>item.relationshipId===relation.relationshipId);
 assert.deepEqual(record.source,{kind:'element',id:concepts.data.elementId});assert.deepEqual(record.target,{kind:'element',id:concepts.business.elementId});
 assert.deepEqual(line.source,{kind:'occurrence',id:concepts.data.occurrenceId});assert.deepEqual(line.target,{kind:'occurrence',id:concepts.business.occurrenceId});assert.equal(h.store.history.undo,original.history.undo+1);
 h.model.undo();assert.deepEqual(h.store.exportFiles(),original.files);
});

test('XLSX export requires declared loss consent and native success never marks model saved',async t=>{
 const h=setup(t);h.model.execute({type:'renameProject',name:'Unsaved'});h.change('interchange-action','xlsx');h.$('interchange-prepare').click();await tick();assert.equal(h.$('interchange-apply').disabled,true);const before=h.capture();h.change('interchange-loss-consent',true,true);h.$('interchange-apply').click();await tick();assert.equal(h.calls[0][0],'save');assert.equal(h.calls[0][1],'xlsx');assert.deepEqual(h.capture(),before);
});

test('template gallery preview and cancel are readonly; local collection persists and new model is an unsaved proposal',async t=>{
 const h=setup(t,'templates'),before=h.capture();assert.ok(h.$('template-choice').options.length>=2);h.change('template-choice','builtin:tpl-00000000-0000-4000-8000-000000000002');assert.match(h.$('template-preview').src,/data:image\/svg/);assert.deepEqual(h.capture(),before);
 h.change('template-name','Reusable');h.$('template-save-current').click();assert.match(h.$('template-choice').textContent,/Reusable/);assert.ok(h.dom.window.localStorage.getItem('arkita.templates.v1'));h.$('template-new').click();const proposed=h.calls.find(call=>call[0]==='propose')[1];assert.equal(proposed.source,'template');assert.equal(proposed.unsaved,true);assert.deepEqual(h.capture(),before);
});

test('template gallery saves a custom profile and storage failure preserves source and library',async t=>{
 const h=setup(t,'templates');
 const profileId=h.model.execute({type:'createCustomizationProfile',definition:{name:'Reusable profile',purpose:'attributes',targets:[{kind:'element',type:'ApplicationComponent'}],attributes:{enabled:{type:'Boolean',default:true}}}}).created.profileId;
 const elementId=h.model.execute({type:'createElementInModel',elementType:'ApplicationComponent',name:'Profiled element'}).created.elementId;
 h.model.execute({type:'setProfileApplication',concept:{kind:'element',id:elementId},profileId,values:{enabled:false}});
 const before=h.capture();assert.ok(h.$('template-choice').options.length>=2);h.change('template-choice','builtin:tpl-00000000-0000-4000-8000-000000000002');assert.match(h.$('template-preview').src,/data:image\/svg/);assert.deepEqual(h.capture(),before);
 h.$('template-name').closest('details').open=true;h.change('template-name','Reusable');h.$('template-save-current').click();assert.match(h.$('template-choice').textContent,/Reusable/);
 const saved=createTemplateLibrary(h.dom.window.localStorage).list().templates.find(item=>item.metadata.name==='Reusable');assert.ok(saved);
 assert.deepEqual(saved.snapshot.customizationProfiles,h.store.snapshot.customizationProfiles);
 assert.deepEqual(saved.snapshot.elements.find(item=>item.id===elementId).profileApplications,[{profileId,values:{enabled:false}}]);
 const storage=h.dom.window.localStorage,previous=storage.getItem('arkita.templates.v1'),prototype=h.dom.window.Storage.prototype,descriptor=Object.getOwnPropertyDescriptor(prototype,'setItem');
 assert.ok(previous);
 Object.defineProperty(prototype,'setItem',{...descriptor,value:function(key,value){if(this===storage&&key==='arkita.templates.v1')throw new Error('Synthetic template save failure');return descriptor.value.call(this,key,value);}});
 try{h.change('template-name','Rejected');h.$('template-save-current').click();}
 finally{Object.defineProperty(prototype,'setItem',descriptor);}
 assert.equal(storage.getItem('arkita.templates.v1'),previous);assert.equal(h.$('templates-feedback').textContent,'Synthetic template save failure');
 assert.equal(createTemplateLibrary(storage).list().templates.some(item=>item.metadata.name==='Rejected'),false);assert.deepEqual(h.capture(),before);
 h.$('template-new').click();const proposed=h.calls.find(call=>call[0]==='propose')[1];assert.equal(proposed.source,'template');assert.equal(proposed.unsaved,true);
 const proposedModel=deserializeProjectFile(proposed.bytes),proposedProfile=proposedModel.customizationProfiles.find(item=>item.name==='Reusable profile');assert.ok(proposedProfile);assert.notEqual(proposedProfile.id,profileId);
 assert.deepEqual(proposedModel.elements.find(item=>item.name==='Profiled element').profileApplications,[{profileId:proposedProfile.id,values:{enabled:false}}]);assert.deepEqual(h.capture(),before);
});

test('template category rename and delete preserve template content; failed storage write preserves the prior library',t=>{
 const h=setup(t,'templates'),before=h.capture(),storage=h.dom.window.localStorage,library=()=>createTemplateLibrary(storage).list();
 h.$('template-name').closest('details').open=true;
 h.$('template-name').value='Primary';h.$('template-categories').value='Alpha, Beta';h.$('template-save-current').click();
 h.$('template-name').value='Control';h.$('template-categories').value='Stable';h.$('template-save-current').click();
 assert.deepEqual(h.capture(),before);
 const initial=library(),original=new Map(initial.templates.map(item=>{const metadata={...item.metadata};delete metadata.categories;return[item.metadata.name,{metadata,bytes:Buffer.from(serializeProjectFile(item.snapshot))}];}));
 assert.deepEqual([...initial.categories].sort(),['Alpha','Beta','Stable']);
 assert.deepEqual(initial.templates.find(item=>item.metadata.name==='Primary').metadata.categories,['Alpha','Beta']);
 assert.deepEqual(initial.templates.find(item=>item.metadata.name==='Control').metadata.categories,['Stable']);
 const assertContentsUnchanged=templates=>{assert.equal(templates.length,original.size);for(const item of templates){const saved=original.get(item.metadata.name),metadata={...item.metadata};delete metadata.categories;assert.ok(saved);assert.deepEqual(metadata,saved.metadata);assert.deepEqual(Buffer.from(serializeProjectFile(item.snapshot)),saved.bytes);}};
 h.$('template-category-name').closest('details').open=true;
 h.$('template-category-name').value='Alpha';h.$('template-category-next').value='Renamed';h.$('template-category-rename').click();
 h.$('templates-close').click();h.ui.open();
 let after=library();assert.deepEqual([...after.categories].sort(),['Beta','Renamed','Stable']);
 assert.deepEqual(after.templates.find(item=>item.metadata.name==='Primary').metadata.categories,['Renamed','Beta']);
 assert.deepEqual(after.templates.find(item=>item.metadata.name==='Control').metadata.categories,['Stable']);assertContentsUnchanged(after.templates);
 h.change('template-category-filter','Renamed');
 const filtered=[...h.$('template-choice').options].map(item=>item.textContent);assert.ok(filtered.some(text=>text.includes('Primary')));assert.equal(filtered.some(text=>text.includes('Control')),false);
 h.change('template-category-filter','');h.$('template-category-name').value='Beta';h.$('template-category-delete').click();
 h.$('templates-close').click();h.ui.open();
 after=library();assert.deepEqual([...after.categories].sort(),['Renamed','Stable']);
 assert.deepEqual(after.templates.find(item=>item.metadata.name==='Primary').metadata.categories,['Renamed']);
 assert.deepEqual(after.templates.find(item=>item.metadata.name==='Control').metadata.categories,['Stable']);assertContentsUnchanged(after.templates);
 assert.equal([...h.$('template-category-filter').options].some(item=>item.value==='Beta'),false);
 const previous=storage.getItem('arkita.templates.v1'),prototype=h.dom.window.Storage.prototype,descriptor=Object.getOwnPropertyDescriptor(prototype,'setItem');
 Object.defineProperty(prototype,'setItem',{...descriptor,value:function(key,value){if(this===storage&&key==='arkita.templates.v1')throw new Error('Synthetic storage write failure');return descriptor.value.call(this,key,value);}});
 try{h.$('template-category-name').value='Renamed';h.$('template-category-next').value='Failed';h.$('template-category-rename').click();}
 finally{Object.defineProperty(prototype,'setItem',descriptor);}
 assert.equal(storage.getItem('arkita.templates.v1'),previous);assert.equal(h.$('templates-feedback').textContent,'Synthetic storage write failure');
 after=library();assert.deepEqual([...after.categories].sort(),['Renamed','Stable']);
 assert.deepEqual(after.templates.find(item=>item.metadata.name==='Primary').metadata.categories,['Renamed']);
 assert.deepEqual(after.templates.find(item=>item.metadata.name==='Control').metadata.categories,['Stable']);assertContentsUnchanged(after.templates);
 assert.deepEqual(h.capture(),before);
});

test('board insertion is explicitly previewed, independent, one Undo; disabling tools preserves existing boards',async t=>{
 const h=setup(t,'templates');h.change('template-choice','builtin:tpl-00000000-0000-4000-8000-000000000002');h.$('template-insert').click();assert.equal(h.store.snapshot.views.length,0);assert.equal(h.$('template-plan-apply').disabled,true);h.change('template-plan-consent',true,true);h.$('template-plan-apply').click();assert.equal(h.store.snapshot.views.length,1);assert.equal(h.store.snapshot.elements.length,0);assert.equal(h.store.history.undo,1);assert.equal(h.session.dirty,true);h.ui.open();h.change('board-tools-enabled',false,true);assert.equal(h.$('board-create').hidden,true);assert.equal(h.store.snapshot.views.length,1);h.model.undo();assert.deepEqual(h.store.exportFiles(),exportFiles(h.initial));
});

test('new canvas and sketch plans inherit the application theme unless a color is explicit', () => {
 const source = createProject('Boards'), before = exportFiles(source);
 for (const kind of ['canvas', 'sketch']) {
  const themed = createBoardPlan(source, { name: kind, kind });
  assert.equal(Object.hasOwn(themed.snapshot.views[0].view, 'background'), false);
  for (const background of ['#ffffff', '#123456']) {
   const explicit = createBoardPlan(source, { name: kind, kind, background });
   assert.equal(deserializeProjectFile(serializeProjectFile(explicit.snapshot)).views[0].view.background, background);
  }
 }
 assert.deepEqual(exportFiles(source), before);
});

test('new boards and the built-in board template use the theme without changing the model during preview', t => {
 const h = setup(t, 'templates'), before = h.capture(); h.document.documentElement.dataset.theme = 'dark';
 assert.equal(h.$('board-background-mode').value, 'theme'); assert.equal(h.$('board-background').disabled, true);
 h.$('board-create').click(); assert.deepEqual(h.capture(), before); assert.equal(h.$('template-plan-apply').disabled, true);
 h.change('template-plan-consent', true, true); h.$('template-plan-apply').click();
 assert.equal(Object.hasOwn(h.model.view.view, 'background'), false); assert.equal(h.store.history.undo, 1);
 h.ui.open(); h.change('template-choice', 'builtin:tpl-00000000-0000-4000-8000-000000000002'); h.$('template-insert').click();
 h.change('template-plan-consent', true, true); h.$('template-plan-apply').click();
 assert.equal(h.store.snapshot.views.length, 2); assert.ok(h.store.snapshot.views.every(entry => !Object.hasOwn(entry.view, 'background')));
});

test('saved custom board colors including white remain explicit; the theme default persists without rewriting existing boards', t => {
 for (const background of ['#ffffff', '#123456']) {
  const h = setup(t, 'templates'); h.dom.window.localStorage.setItem('arkita.boardBackground', background); h.ui.open();
  assert.equal(h.$('board-background-mode').value, 'custom'); assert.equal(h.$('board-background').value, background); assert.equal(h.$('board-background').disabled, false);
  h.$('board-create').click(); h.change('template-plan-consent', true, true); h.$('template-plan-apply').click();
  assert.equal(h.model.view.view.background, background); const viewId = h.model.viewId, before = h.capture();
  h.ui.open(); h.change('board-background', '#abcdef'); h.$('board-default').click(); h.ui.cancel(); h.ui.open();
  assert.equal(h.$('board-background').value, '#abcdef'); assert.equal(h.$('board-background-mode').value, 'custom');
  h.change('board-background-mode', 'theme'); assert.equal(h.$('board-background').disabled, true); h.$('board-default').click();
  assert.equal(h.dom.window.localStorage.getItem('arkita.boardBackground'), null); assert.deepEqual(h.capture(), before);
  h.ui.cancel(); h.ui.open(); assert.equal(h.$('board-background-mode').value, 'theme'); assert.equal(h.$('board-background').disabled, true);
  h.$('board-create').click(); h.change('template-plan-consent', true, true); h.$('template-plan-apply').click();
  assert.equal(Object.hasOwn(h.model.view.view, 'background'), false); assert.equal(h.store.snapshot.views.find(entry => entry.view.id === viewId).view.background, background);
 }
});

test('resetting a view background is previewed, cancellable, durable and one Undo/Redo', t => {
 const h = setup(t, 'templates'), viewId = h.model.execute({ type: 'createView', name: 'Existing view' }).created.viewId;
 h.model.switchView(viewId); h.model.execute({ type: 'setViewPresentation', viewId, background: '#ffffff' }); const before = h.capture();
 h.$('board-current-background').click(); assert.deepEqual(h.capture(), before); assert.equal(h.$('template-plan-apply').disabled, true);
 h.$('templates-close').click(); assert.deepEqual(h.capture(), before);
 h.ui.open(); h.$('board-current-background').click(); h.change('template-plan-consent', true, true); h.$('template-plan-apply').click();
 assert.equal(Object.hasOwn(h.model.view.view, 'background'), false); assert.equal(h.store.history.undo, before.history.undo + 1);
 assert.equal(Object.hasOwn(deserializeProjectFile(serializeProjectFile(h.store.snapshot)).views[0].view, 'background'), false);
 h.model.undo(); assert.deepEqual(h.store.exportFiles(), before.files); h.model.redo(); assert.equal(Object.hasOwn(h.model.view.view, 'background'), false);
});

test('changing the board background choice invalidates its preview and busy import keeps both background controls disabled', async t => {
 let finish;
 const h = setup(t, 'templates', { readExternalFiles: () => new Promise(resolve => { finish = resolve; }) });
 h.$('board-create').click(); h.change('template-plan-consent', true, true); h.change('board-background-mode', 'custom');
 assert.equal(h.$('template-plan-apply').disabled, true); assert.equal(h.$('template-plan').hidden, true); assert.equal(h.$('board-background').disabled, false);
 h.$('template-import').click(); assert.equal(h.$('board-background-mode').disabled, true); assert.equal(h.$('board-background').disabled, true);
 finish({ status: 'cancelled' }); await tick(); assert.equal(h.$('board-background-mode').disabled, false); assert.equal(h.$('board-background').disabled, false);
 assert.equal(h.store.revision, 0);
});

test('template file validation happens before registration and late read cannot create a library entry',async t=>{
 let resolve;const h=setup(t,'templates',{readExternalFiles:()=>new Promise(done=>{resolve=done;})});h.$('template-import').click();h.$('templates-close').click();resolve({status:'opened',files:[{name:'template.arkita-template.json',bytes:serializeTemplate(createTemplate(createProject('Private')))}]});await tick();assert.equal(h.dom.window.localStorage.getItem('arkita.templates.v1'),null);assert.equal(h.store.revision,0);
});

test('template import reports incompatible versions and read failures without mutation, then recovers', async t => {
  const template = createTemplate(createProject('Valid external template'), { name: 'Valid external template' });
  const envelope = JSON.parse(Buffer.from(serializeTemplate(template)).toString('utf8'));
  envelope.version = 2;
  const incompatible = Buffer.from(JSON.stringify(envelope) + '\n');
  const results = [
    { status: 'opened', files: [{ name: 'future.arkita-template.json', bytes: incompatible }] },
    new Error('Synthetic file read failure'),
    { status: 'opened', files: [{ name: 'valid.arkita-template.json', bytes: serializeTemplate(template) }] },
  ];
  const readCalls = [];
  const h = setup(t, 'templates', {
    readExternalFiles: async (kind, token) => {
      readCalls.push([kind, token]);
      const result = results.shift();
      if (result instanceof Error) throw result;
      return result;
    },
  });
  h.model.execute({ type: 'renameProject', name: 'Unsaved current model' });
  const storage = h.dom.window.localStorage;
  const library = createTemplateLibrary(storage);
  const existing = createTemplate(createProject('Existing local template'), { name: 'Existing local template' });
  library.put(existing);
  h.ui.open();
  const libraryBefore = storage.getItem('arkita.templates.v1');
  const before = h.capture();
  assert.equal(before.dirty, true);
  assert.ok(before.history.undo > 0);

  const assertRefusalIsAtomic = message => {
    assert.equal(h.$('templates-dialog').open, true);
    assert.equal(h.$('templates-feedback').getAttribute('role'), 'status');
    assert.equal(h.$('templates-feedback').textContent, message);
    assert.equal(storage.getItem('arkita.templates.v1'), libraryBefore);
    assert.deepEqual(h.capture(), before);
    assert.deepEqual(h.calls, []);
  };

  h.$('template-import').click();
  await tick();
  assertRefusalIsAtomic('Эта версия шаблона не поддерживается.');

  h.$('template-import').click();
  await tick();
  assertRefusalIsAtomic('Synthetic file read failure');

  h.$('template-import').click();
  await tick();
  assert.equal(h.$('templates-feedback').textContent, 'Пакет проверен. Выберите создание модели или явно добавьте его в библиотеку.');
  assert.equal(h.$('template-choice').value, `external:${template.metadata.id}`);
  assert.match(h.$('template-description').textContent, /Файл — ещё не в библиотеке/);
  assert.equal(storage.getItem('arkita.templates.v1'), libraryBefore);
  assert.deepEqual(h.capture(), before);

  h.$('template-register').click();
  const registered = library.list().templates;
  assert.ok(registered.some(item => item.metadata.name === existing.metadata.name));
  assert.ok(registered.some(item => item.metadata.id === template.metadata.id));
  assert.deepEqual(h.capture(), before);
  assert.deepEqual(readCalls.map(([kind]) => kind), ['template', 'template', 'template']);
});


test('sketch conversion requires total explicit map, keeps source and rejects invalid relation without mutation',()=>{
 const initial=createBoardPlan(createProject('Sketch'),{name:'Ideas',kind:'sketch'}),store=createStore(initial.snapshot),viewId=initial.viewId;const a=store.execute({type:'createVisualNode',viewId,kind:'note',name:'A',text:'A',bounds:{x:0,y:0,width:100,height:60}},store.revision).created.visualNodeId,b=store.execute({type:'createVisualNode',viewId,kind:'note',name:'B',text:'B',bounds:{x:200,y:0,width:100,height:60}},store.revision).created.visualNodeId;
 const before=exportFiles(store.snapshot);assert.throws(()=>sketchConversionPlan(store.snapshot,viewId,{name:'Typed',nodes:{[a]:{type:'Service'}},connectors:{}}),/Выберите тип/);assert.deepEqual(exportFiles(store.snapshot),before);
 const plan=sketchConversionPlan(store.snapshot,viewId,{name:'Typed',nodes:{[a]:{type:'Service'},[b]:{type:'Process'}},connectors:{}});assert.equal(plan.snapshot.views.length,2);assert.deepEqual(plan.snapshot.views.find(entry=>entry.view.id===viewId),store.snapshot.views[0]);assert.equal(plan.snapshot.elements.length,2);
});


test('XML validation gates preview/new unsaved document; cancelled and late validation cannot apply',async t=>{
 const {exportExchangeXml}=await import('../../schemka-model-io/src/exchange-xml.js');const incoming=createProject('From XML'),xml=exportExchangeXml(incoming).bytes;let finish;const h=setup(t,'interchange',{readExternalFiles:async()=>({status:'opened',files:[{name:'model.xml',bytes:xml}]}),validateExchangeXml:()=>new Promise(resolve=>{finish=resolve;})});h.change('interchange-action','xml');const before=h.capture();h.$('interchange-prepare').click();await tick();assert.equal(h.$('interchange-apply').disabled,true);h.$('interchange-close').click();finish({status:'ok'});await tick();assert.deepEqual(h.capture(),before);assert.equal(h.calls.length,0);
 h.dom.window.schemkaDesktop.validateExchangeXml=async bytes=>{assert.deepEqual(bytes,xml);return{status:'ok'};};h.ui.open();h.$('interchange-prepare').click();await tick();assert.equal(h.$('interchange-apply').disabled,true);const generation=h.ui.generation;h.change('interchange-loss-consent',true,true);assert.ok(h.ui.generation>generation);h.$('interchange-apply').click();await tick();assert.equal(h.calls[0][0],'propose');assert.equal(h.calls[0][1].source,'import');assert.equal(h.calls[0][1].unsaved,true);assert.deepEqual(h.capture(),before);
});
test('Exchange import reports losses and proposed linked model survives a .arkita session save/reopen roundtrip', async t => {
  const projectId = newId('prj'), sourceId = newId('el'), targetId = newId('el');
  const viewId = newId('view'), relationId = newId('rel'), lineId = newId('conn');
  const sourceDrawingId = newId('occ'), targetDrawingId = newId('occ');
  const xml = `<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="${projectId}">
    <name>Импорт Exchange</name>
    <elements>
      <element identifier="${sourceId}" xsi:type="ApplicationComponent">
        <name xml:lang="en">Source translation</name><name xml:lang="ru">Источник</name>
        <properties>
          <property propertyDefinitionRef="definition-tag"><value>first value</value></property>
          <property propertyDefinitionRef="definition-tag"><value>second value</value></property>
        </properties>
      </element>
      <element identifier="${targetId}" xsi:type="ApplicationComponent"><name>Endpoint</name></element>
    </elements>
    <relationships>
      <relationship identifier="${relationId}" xsi:type="Association" source="${sourceId}" target="${targetId}"><name>Linked</name></relationship>
    </relationships>
    <propertyDefinitions><propertyDefinition identifier="definition-tag" type="string"><name xml:lang="ru">tag</name></propertyDefinition></propertyDefinitions>
    <views><diagrams><view identifier="${viewId}" xsi:type="Diagram"><name>Linked view</name>
      <node identifier="${sourceDrawingId}" xsi:type="Element" elementRef="${sourceId}" x="0" y="10" w="120" h="60"/>
      <node identifier="${targetDrawingId}" xsi:type="Element" elementRef="${targetId}" x="240" y="40" w="90" h="50"/>
      <connection identifier="${lineId}" xsi:type="Relationship" relationshipRef="${relationId}" source="${sourceDrawingId}" target="${targetDrawingId}">
        <bendpoint x="180" y="30"/>
      </connection>
    </view></diagrams></views>
  </model>`;
  const encode = text => new TextEncoder().encode(text);
  const invalidXml = xml.replace('w="120"', 'w="0"');
  const invalid = encode(invalidXml), valid = encode(xml);
  let input = invalid, validation;
  const h = setup(t, 'interchange', {
    readExternalFiles: async () => ({ status: 'opened', files: [{ name: 'model.xml', bytes: input }] }),
    validateExchangeXml: bytes => {
      assert.deepEqual(bytes, input);
      validation = validateExchangeXml(bytes);
      return validation;
    },
  });
  h.model.execute({ type: 'createElementInModel', elementType: 'Service', name: 'Current only' });
  const before = h.capture();
  const apply = h.$('interchange-apply'), error = h.$('interchange-error');
  const prepare = () => {
    validation = undefined;
    h.$('interchange-prepare').click();
  };
  h.change('interchange-action', 'xml');
  h.change('interchange-language', 'ru');

  prepare();
  await tick();
  await assert.rejects(validation, failure => {
    assert.equal(failure.code, 'XML_XSD');
    assert.ok(failure.diagnostics.length);
    assert.equal(error.textContent, failure.message);
    return true;
  });
  assert.equal(apply.disabled, true);
  assert.equal(h.$('interchange-report').textContent, '');
  apply.click();
  assert.deepEqual(h.calls, []);
  assert.deepEqual(h.capture(), before);
  assert.deepEqual(invalid, encode(invalidXml));

  input = valid;
  prepare();
  assert.equal(apply.disabled, true);
  await tick();
  const checked = await validation;
  assert.equal(checked.status, 'ok');
  assert.equal(checked.schema.version, '3.1');
  assert.equal(error.textContent, '');
  const report = h.$('interchange-report');
  const languageFallback = id => `${id}/name: запрошенный язык ru отсутствует; выбран (без языка).`;
  assert.match(report.firstElementChild.textContent, /^Добавить:/);
  assert.deepEqual([...report.querySelectorAll(':scope > p:not(:first-child)')].map(row => row.textContent), [
    'Exchange XSD 3.1 (Preliminary): проверка схемы не подтверждает семантическую эквивалентность ArchiMate 3.1/3.2 и 4. UNKNOWN отношения не объявляются допустимыми.',
    languageFallback(projectId),
    'Метки xml:lang не хранятся в native модели; текст выбранного языка сохранён.',
    `${sourceId}/name: дополнительный язык en не перенесён: Source translation.`,
    languageFallback(targetId),
    languageFallback(relationId),
    languageFallback(viewId),
  ]);
  assert.ok(!report.textContent.includes(`${sourceId}: properties не переносится`));
  assert.equal(apply.disabled, true);
  assert.deepEqual(h.calls, []);
  assert.deepEqual(h.capture(), before);
  h.change('interchange-loss-consent', true, true);
  assert.equal(apply.disabled, false);
  apply.click();
  assert.equal(h.calls.length, 1);
  const [kind, proposal] = h.calls[0];
  assert.equal(kind, 'propose');
  assert.equal(proposal.source, 'import');
  assert.equal(proposal.unsaved, true);
  const proposed = deserializeProjectFile(proposal.bytes);
  assert.equal(proposed.project.id, projectId);
  assert.notEqual(proposed.project.id, h.store.snapshot.project.id);
  assert.deepEqual(proposed.elements.map(({ id, name }) => [id, name]).sort(),
    [[sourceId, 'Источник'], [targetId, 'Endpoint']].sort());
  assert.deepEqual(proposed.elements.find(({ id }) => id === sourceId).properties, [
    { key: 'tag', value: 'first value' }, { key: 'tag', value: 'second value' },
  ]);
  assert.deepEqual(proposed.relationships.map(({ id, type, label, source, target }) => ({ id, type, label, source, target })), [{
    id: relationId, type: 'Association', label: 'Linked', source: { kind: 'element', id: sourceId }, target: { kind: 'element', id: targetId },
  }]);
  assert.equal(proposed.views.length, 1);
  const [entry] = proposed.views;
  assert.equal(entry.view.id, viewId);
  assert.deepEqual(entry.occurrences.map(({ id, concept, bounds }) => ({ id, concept, bounds })).sort((a, b) => a.id.localeCompare(b.id)), [
    { id: sourceDrawingId, concept: { kind: 'element', id: sourceId }, bounds: { x: 0, y: 10, width: 120, height: 60 } },
    { id: targetDrawingId, concept: { kind: 'element', id: targetId }, bounds: { x: 240, y: 40, width: 90, height: 50 } },
  ].sort((a, b) => a.id.localeCompare(b.id)));
  assert.deepEqual(entry.connections.map(({ id, relationshipId, source, target, routePoints }) => ({ id, relationshipId, source, target, routePoints })), [{
    id: lineId, relationshipId: relationId, source: { kind: 'occurrence', id: sourceDrawingId },
    target: { kind: 'occurrence', id: targetDrawingId }, routePoints: [{ kind: 'bend', point: { x: 180, y: 30 } }],
  }]);

  const importedStore = createStore(createProject('New document'));
  const importedSession = createProjectSession(importedStore);
  const importedTicket = importedSession.beginLoad();
  const proposalFile = { name: 'exchange.arkita', size: proposal.bytes.byteLength, arrayBuffer: async () => proposal.bytes.slice().buffer };
  await importedSession.loadFile(importedTicket, proposalFile);
  importedSession.clearSavedBaseline();
  assert.equal(importedSession.dirty, true);
  const saveTicket = importedSession.prepareSave();
  const savedBytes = saveTicket.bytes.slice();
  assert.deepEqual(savedBytes, proposal.bytes);
  importedSession.completeSave(saveTicket);
  assert.equal(importedSession.dirty, false);

  const reopenedStore = createStore(createProject('Reopen'));
  const reopenedSession = createProjectSession(reopenedStore);
  const reopenedTicket = reopenedSession.beginLoad();
  await reopenedSession.loadFile(reopenedTicket, {
    name: 'saved.arkita', size: savedBytes.byteLength, arrayBuffer: async () => savedBytes.slice().buffer,
  });
  assert.deepEqual(reopenedStore.exportFiles(), importedStore.exportFiles());
  assert.deepEqual(reopenedStore.exportFiles(), exportFiles(proposed));
  assert.deepEqual(reopenedStore.snapshot.elements.find(({ id }) => id === sourceId).properties, [
    { key: 'tag', value: 'first value' }, { key: 'tag', value: 'second value' },
  ]);
  assert.equal(reopenedSession.dirty, false);

  assert.deepEqual(valid, encode(xml));
  assert.deepEqual(h.capture(), before);
});

test('XML export validates exact generated bytes, ships optional schemas and leaves local dirty baseline untouched',async t=>{
 let validated;const h=setup(t,'interchange',{validateExchangeXml:async bytes=>{validated=bytes;return{status:'ok',schemas:[{name:'arkita-exchange.xsd',bytes:new TextEncoder().encode('<schema/>')}]};}});h.model.execute({type:'renameProject',name:'Unsaved XML'});h.change('interchange-action','xml-export');h.change('interchange-schemas',true,true);h.$('interchange-prepare').click();await tick();const before=h.capture();assert.ok(validated);h.change('interchange-loss-consent',true,true);h.$('interchange-apply').click();await tick();assert.equal(h.calls[0][1],'xml');assert.deepEqual(h.calls[0][2][0].bytes,validated);assert.equal(h.calls[0][2].length,2);assert.deepEqual(h.capture(),before);
});


test('template source collisions select exact external package and require explicit local overwrite; team is readonly',async t=>{
 const local=createTemplate(createProject('Local')),external=structuredClone(local),team=structuredClone(local);external.snapshot.project.name='External';external.metadata.name='External';team.snapshot.project.name='Team';team.metadata.name='Team';
 const h=setup(t,'templates',{readExternalFiles:async()=>({status:'opened',files:[{name:'package.arkita-template.json',bytes:serializeTemplate(external)}]})},{teamTemplates:[team]});
 const library=createTemplateLibrary(h.dom.window.localStorage);library.put(local);h.ui.open();h.$('template-import').click();await tick();assert.equal(h.$('template-choice').value,`external:${local.metadata.id}`);
 h.$('template-export').click();await tick();assert.equal(readTemplate(h.calls.at(-1)[2][0].bytes).snapshot.project.name,'External');h.$('template-register').click();assert.equal(library.list().templates[0].snapshot.project.name,'Local');assert.match(h.$('templates-feedback').textContent,/Подтвердите замену/);
 h.change('template-replace-confirm',true,true);h.$('template-register').click();assert.equal(library.list().templates[0].snapshot.project.name,'External');assert.equal(h.$('template-choice').value,`local:${local.metadata.id}`);
 h.change('template-choice',`team:${local.metadata.id}`);assert.equal(h.$('template-delete').disabled,true);h.$('template-new').click();assert.equal(h.calls.at(-1)[0],'propose');assert.equal(deserializeProjectFile(h.calls.at(-1)[1].bytes).project.name,'Team');assert.equal(team.snapshot.project.name,'Team');assert.equal(library.list().templates[0].snapshot.project.name,'External');
});


test('native remap report traces source to target IDs after one apply; CSV shows submitted unchanged records',async t=>{
 const h=setup(t),a=h.model.execute({type:'createElementInModel',elementType:'Service',name:'Same'}).created.elementId,b=h.model.execute({type:'createElementInModel',elementType:'Process',name:'Before'}).created.elementId,incoming=structuredClone(h.model.store.snapshot);incoming.elements.find(item=>item.id===b).name='After';
 h.dom.window.schemkaDesktop.readExternalFiles=async()=>({status:'opened',files:exportCSV(incoming).files});h.change('interchange-action','csv');h.$('interchange-prepare').click();await tick();assert.match(h.$('interchange-report').textContent,/без изменений в выбранной области: 1/);assert.match(h.$('interchange-report').textContent,new RegExp(a));assert.match(h.$('interchange-report').textContent,new RegExp(`Исходный ID: ${b} → целевой ID: ${b}`));
 h.$('interchange-apply').click();await tick();assert.match(h.$('interchange-report').textContent,/без изменений в выбранной области: 1/);assert.equal(h.model.store.snapshot.elements.find(item=>item.id===b).name,'After');
 h.change('interchange-action','native');h.change('interchange-ids','remap');h.dom.window.schemkaDesktop.readExternalFiles=async()=>({status:'opened',files:[{name:'Incoming.arkita',bytes:serializeProjectFile(incoming)}]});const before=h.model.store.exportFiles(),history=h.model.store.history.undo;h.$('interchange-prepare').click();await tick();const line=[...h.$('interchange-report').querySelectorAll('p')].find(item=>item.textContent.startsWith(`Исходный ID: ${a} →`));assert.ok(line);const target=line.textContent.split('целевой ID: ')[1];assert.notEqual(target,a);h.$('interchange-apply').click();await tick();assert.ok(h.model.store.snapshot.elements.some(item=>item.id===target));assert.ok(h.$('interchange-report').textContent.includes(line.textContent));assert.equal(h.model.store.history.undo,history+1);h.model.undo();assert.deepEqual(h.model.store.exportFiles(),before);
});

test('native merge report identifies all drawings in same-named views before and after Apply', async t => {
 const h = setup(t);
 const run = command => h.model.execute(command).created;
 const viewName = 'Same name';
 const first = run({ type: 'createView', name: viewName }).viewId;
 const second = run({ type: 'createView', name: viewName }).viewId;
 const bounds = x => ({ x, y: 0, width: 120, height: 60 });
 const source = run({ type: 'createElementAndOccurrence', viewId: first, elementType: 'Service', name: 'Source', bounds: bounds(0) });
 const target = run({ type: 'createElementAndOccurrence', viewId: first, elementType: 'Process', name: 'Target', bounds: bounds(240) });
 const occurrence = id => ({ kind: 'occurrence', id });
 const endpoints = { source: occurrence(source.occurrenceId), target: occurrence(target.occurrenceId) };
 const relation = run({ type: 'createRelationshipAndConnection', viewId: first, relationshipType: 'Serving', label: 'Before', ...endpoints });
 const extra = run({ type: 'addConnection', viewId: first, relationshipId: relation.relationshipId, ...endpoints }).connectionId;
 const unrelated = run({ type: 'createRelationshipAndConnection', viewId: first, relationshipType: 'Association', label: 'Unrelated', ...endpoints }).connectionId;
 const secondSource = run({ type: 'addOccurrence', viewId: second, concept: { kind: 'element', id: source.elementId }, bounds: bounds(0) }).occurrenceId;
 const secondTarget = run({ type: 'addOccurrence', viewId: second, concept: { kind: 'element', id: target.elementId }, bounds: bounds(240) }).occurrenceId;
 const last = run({ type: 'addConnection', viewId: second, relationshipId: relation.relationshipId, source: occurrence(secondSource), target: occurrence(secondTarget) }).connectionId;
 const original = h.capture();
 const incoming = structuredClone(h.store.snapshot);
 incoming.relationships.find(item => item.id === relation.relationshipId).label = 'After';
 const expected = [[first, relation.connectionId], [first, extra], [second, last]]
   .map(([viewId, connectionId]) => `Вид «${viewName}» (${viewId}) · рисунок связи ${connectionId}`);
 const report = h.$('interchange-report');
 const prepare = async snapshot => {
   h.dom.window.schemkaDesktop.readExternalFiles = async () => ({
     status: 'opened', files: [{ name: 'Incoming.arkita', bytes: serializeProjectFile(snapshot) }],
   });
   h.$('interchange-prepare').click();
   await tick();
 };
 const rows = () => [...report.querySelectorAll('p')].map(item => item.textContent).filter(text => text.includes(' · рисунок связи '));
 const inspect = async () => {
   const summary = [...report.querySelectorAll('summary')].find(item => item.textContent.includes(relation.relationshipId));
   assert.ok(summary, h.$('interchange-error').textContent);
   assert.ok(summary.parentElement.textContent.includes(`Исходный ID: ${relation.relationshipId} → целевой ID: ${relation.relationshipId}`));
   summary.click();
   await tick();
   assert.deepEqual(rows().sort(), expected.toSorted());
   assert.ok(!summary.parentElement.textContent.includes(unrelated));
   const unchanged = [...report.querySelectorAll('summary')].find(item => item.textContent === 'Неизменённые записи');
   assert.ok(unchanged?.parentElement.querySelector('pre').textContent.split('\n').includes(unrelated));
 };
 await prepare(incoming);
 await inspect();
 assert.deepEqual(h.capture(), original);
 h.$('interchange-close').click();
 assert.deepEqual(h.capture(), original);

 h.ui.open();
 const conflicting = structuredClone(incoming);
 conflicting.views.find(entry => entry.view.id === first).view.id = newId('view');
 await prepare(conflicting);
 assert.match(h.$('interchange-error').textContent, /принадлежит другой записи или представлению/);
 assert.equal(h.$('interchange-apply').disabled, true);
 assert.deepEqual(h.capture(), original);

 await prepare(incoming);
 await inspect();
 h.$('interchange-apply').click();
 await tick();
 assert.equal(h.store.snapshot.relationships.find(item => item.id === relation.relationshipId).label, 'After');
 assert.deepEqual(h.store.exportFiles(), exportFiles(incoming));
 assert.deepEqual(rows().sort(), expected.toSorted());
 assert.equal(h.store.history.undo, original.history.undo + 1);
 h.model.undo();
 assert.deepEqual(h.store.exportFiles(), original.files);
});

const archiBytes = body => new TextEncoder().encode(`<archimate:model xmlns:archimate="http://www.archimatetool.com/archimate" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" version="5.0.0" id="source-model" name="Migration"><folder id="elements" name="Elements">${body}</folder></archimate:model>`);

test('Archi full diagnostics remain exportable while blocked; analysis, report and cancellation preserve history', async t => {
 const input = archiBytes('<element xsi:type="archimate:UnknownOne" id="bad-one" name="First"/><element xsi:type="archimate:UnknownTwo" id="bad-two" name="Second"/><element xsi:type="archimate:Gap" id="gap-one" name="Gap"/>');
 const h = setup(t, 'interchange', { readExternalFiles: async () => ({ status: 'opened', files: [{ name: 'model.archimate', bytes: input }] }) });
 h.model.execute({ type: 'renameProject', name: 'Earlier' }); h.model.execute({ type: 'renameProject', name: 'Later' }); h.model.undo();
 h.change('interchange-action', 'archi'); const before = h.capture(); h.$('interchange-prepare').click(); await tick();
 assert.match(h.$('interchange-report').textContent, /bad-one/); assert.match(h.$('interchange-report').textContent, /bad-two/); assert.match(h.$('interchange-report').textContent, /gap-one/);
 assert.equal(h.$('interchange-apply').disabled, true); assert.equal(h.$('interchange-save-report').disabled, false); assert.deepEqual(h.capture(), before);
 h.$('interchange-save-report').click(); await tick(); const saved = h.calls.find(call => call[0] === 'save'); assert.equal(saved[1], 'csv'); assert.equal(saved[2].length, 2);
 assert.match(new TextDecoder().decode(saved[2][0].bytes), /bad-one/); assert.match(new TextDecoder().decode(saved[2][0].bytes), /bad-two/);
 assert.deepEqual(h.capture(), before); h.$('interchange-close').click(); assert.deepEqual(h.capture(), before); assert.equal(h.calls.some(call => call[0] === 'propose'), false);
});

test('Archi Gap choices are per object, keep target IDs stable and require fresh consent before atomic new model', async t => {
 const input = archiBytes('<element xsi:type="archimate:Gap" id="gap-one" name="First gap"/><element xsi:type="archimate:Gap" id="gap-two" name="Second gap"/><element xsi:type="archimate:ApplicationService" id="service" name="Service"/>');
 const h = setup(t, 'interchange', { readExternalFiles: async () => ({ status: 'opened', files: [{ name: 'model.archimate', bytes: input }] }) });
 h.change('interchange-action', 'archi'); const before = h.capture(); h.$('interchange-prepare').click(); await tick();
 h.$('interchange-save-report').click(); await tick(); const firstReport = new TextDecoder().decode(h.calls[0][2][1].bytes), firstService = firstReport.split('\r\n').find(line => line.includes('ApplicationService'));
 const select = id => h.$('interchange-report').querySelector(`select[data-source-id="${id}"]`);
 assert.equal(select('gap-one').disabled, false); select('gap-one').value = 'Assessment'; select('gap-one').dispatchEvent(new h.dom.window.Event('change'));
 assert.equal(h.$('interchange-apply').disabled, true); select('gap-two').value = 'Assessment'; select('gap-two').dispatchEvent(new h.dom.window.Event('change'));
 assert.equal(h.$('interchange-apply').disabled, true); h.change('interchange-loss-consent', true, true); assert.equal(h.$('interchange-apply').disabled, false);
 h.$('interchange-save-report').click(); await tick(); const secondReport = new TextDecoder().decode(h.calls.at(-1)[2][1].bytes); assert.equal(secondReport.split('\r\n').find(line => line.includes('ApplicationService')), firstService);
 h.$('interchange-apply').click(); await tick(); const proposal = h.calls.find(call => call[0] === 'propose')[1], migrated = deserializeProjectFile(proposal.bytes);
 assert.equal(proposal.unsaved, true); assert.equal(migrated.elements.filter(item => item.type === 'Assessment').length, 2); assert.equal(migrated.elements.find(item => item.type === 'Service').archiSource.domain, 'Application'); assert.deepEqual(h.capture(), before);
 h.store.load(exportFiles(migrated), h.store.revision); const importedBefore = h.capture(); h.$('archi-mappings-button').click();
 assert.equal(h.$('interchange-action').value, 'archi-trace'); assert.match(h.$('interchange-report').textContent, /Соответствия исходных и новых ID: 5/);
 h.$('interchange-save-report').click(); await tick(); const durableReport = new TextDecoder().decode(h.calls.at(-1)[2][1].bytes); assert.match(durableReport, /source-model/); assert.match(durableReport, /gap-one/); assert.match(durableReport, /ApplicationService/); assert.deepEqual(h.capture(), importedBefore);
});

test('Archi changed selection resets consent; stale report and apply cannot operate on a changed document', async t => {
 const h = setup(t, 'interchange', { readExternalFiles: async () => ({ status: 'opened', files: [{ name: 'model.archimate', bytes: archiBytes('<element xsi:type="archimate:Gap" id="gap" name="Decision"/>') }] }) });
 h.change('interchange-action', 'archi'); h.$('interchange-prepare').click(); await tick(); const decide = value => { const choice = h.$('interchange-report').querySelector('select[data-source-id]'); choice.value = value; choice.dispatchEvent(new h.dom.window.Event('change')); };
 decide('Assessment'); h.change('interchange-loss-consent', true, true); decide(''); assert.equal(h.$('interchange-loss-consent').checked, false); assert.equal(h.$('interchange-apply').disabled, true);
 decide('Assessment'); h.change('interchange-loss-consent', true, true); h.model.execute({ type: 'renameProject', name: 'Changed during preview' }); h.ui.refresh();
 assert.equal(h.$('interchange-apply').disabled, true); assert.equal(h.$('interchange-save-report').disabled, true); assert.equal(h.$('interchange-report').querySelector('select').disabled, true); h.$('interchange-close').click(); assert.equal(h.calls.length, 0); assert.equal(h.store.snapshot.project.name, 'Changed during preview');
});

test('5016-record Archi preview keeps rendered report bounded and exports the complete correspondence table', {
  skip: process.env.ARKITA_TEST_PROFILE === 'pr' ? 'capacity test runs in Extended CI' : false,
}, async t => {
 const { largeArchiXML } = await import('../../schemka-model-core/fixtures/large-native-model.js');
 const { parseCSV } = await import('../../schemka-model-io/src/csv.js');
 const h = setup(t, 'interchange', { readExternalFiles: async () => ({ status: 'opened', files: [{ name: 'large.archimate', bytes: new TextEncoder().encode(largeArchiXML()) }] }) });
 h.change('interchange-action', 'archi'); const before = h.capture(); h.$('interchange-prepare').click(); await tick();
 assert.match(h.$('interchange-report').textContent, /Соответствия исходных и новых ID: 5016/);
 assert.ok(h.$('interchange-report').querySelectorAll('p').length < 310);
 assert.ok(h.$('interchange-report').textContent.includes('Показать ещё'));
 h.$('interchange-save-report').click(); await tick();
 assert.equal(parseCSV(h.calls[0][2][1].bytes).length, 5017); assert.deepEqual(h.capture(), before);
});

test('5000 individual Gap decisions are paged and choosing a later row retains loaded rows and keyboard focus', async t => {
 const body = Array.from({ length: 5000 }, (_, index) => `<element xsi:type="archimate:Gap" id="gap-${index}" name="Gap ${index}"/>`).join('');
 const h = setup(t, 'interchange', { readExternalFiles: async () => ({ status: 'opened', files: [{ name: 'gaps.archimate', bytes: archiBytes(body) }] }) });
 h.change('interchange-action', 'archi'); const before = h.capture(); h.$('interchange-prepare').click(); await tick();
 const report = h.$('interchange-report'), selects = () => report.querySelectorAll('select[data-source-id]');
 assert.equal(selects().length, 100); assert.ok(report.querySelectorAll('*').length < 1500); assert.equal(h.$('interchange-apply').disabled, true);
 const more = [...report.querySelectorAll('button')].at(-1); more.click(); assert.equal(selects().length, 200);
 const row = report.querySelector('select[data-source-id="gap-120"]'); row.focus(); row.value = 'Assessment'; row.dispatchEvent(new h.dom.window.Event('change'));
 assert.equal(selects().length, 200); assert.equal(h.document.activeElement.dataset.sourceId, 'gap-120'); assert.equal(h.document.activeElement.value, 'Assessment'); assert.deepEqual(h.capture(), before);
});

test('source identifiers with JavaScript property names remain ordinary per-object Gap choices', async t => {
 const names = ['__proto__', 'constructor', 'prototype'], bytes = archiBytes(names.map(id => `<element xsi:type="archimate:Gap" id="${id}" name="${id}"/>`).join(''));
 const h = setup(t, 'interchange', { readExternalFiles: async () => ({ status: 'opened', files: [{ name: 'ids.archimate', bytes }] }) });
 h.change('interchange-action', 'archi'); const before = h.capture(); h.$('interchange-prepare').click(); await tick();
 for (const id of names) { const choice = [...h.$('interchange-report').querySelectorAll('select[data-source-id]')].find(item => item.dataset.sourceId === id); choice.value = 'Assessment'; choice.dispatchEvent(new h.dom.window.Event('change')); }
 h.change('interchange-loss-consent', true, true); assert.equal(h.$('interchange-apply').disabled, false); h.$('interchange-apply').click(); await tick();
 const imported = deserializeProjectFile(h.calls.find(call => call[0] === 'propose')[1].bytes); assert.deepEqual(imported.elements.map(item => item.archiSource.id).sort(), [...names].sort()); assert.deepEqual(h.capture(), before);
});

test('sketch conversion UI rejects a stale map, previews and cancels without mutation, then applies exact IDs in one Undo', t => {
  const h = setup(t, 'templates');
  const sketchId = h.model.execute({ type: 'createView', name: 'Source sketch' }).created.viewId;
  h.model.execute({ type: 'setViewPresentation', viewId: sketchId, kind: 'sketch' });
  const existingElementId = h.model.execute({ type: 'createElementInModel', elementType: 'Service', name: 'Reusable concept' }).created.elementId;
  const sourceNodeId = h.model.execute({ type: 'createVisualNode', viewId: sketchId, kind: 'note', name: 'Source card', text: 'Source card', bounds: { x: 20, y: 20, width: 120, height: 70 } }).created.visualNodeId;
  const targetNodeId = h.model.execute({ type: 'createVisualNode', viewId: sketchId, kind: 'note', name: 'Process source', text: 'Process source', bounds: { x: 220, y: 20, width: 140, height: 70 } }).created.visualNodeId;
  const groupId = h.model.execute({ type: 'createVisualNode', viewId: sketchId, kind: 'group', name: 'Non-semantic group', bounds: { x: 20, y: 140, width: 360, height: 100 } }).created.visualNodeId;
  const relationLineId = h.model.execute({ type: 'createVisualConnector', viewId: sketchId, source: { kind: 'visualNode', id: sourceNodeId }, target: { kind: 'visualNode', id: targetNodeId }, name: 'Mapped relation' }).created.visualConnectorId;
  const skippedLineId = h.model.execute({ type: 'createVisualConnector', viewId: sketchId, source: { kind: 'visualNode', id: sourceNodeId }, target: { kind: 'visualNode', id: groupId }, name: 'To group' }).created.visualConnectorId;
  h.model.switchView(sketchId);
  const sourceSketch = structuredClone(deserializeProjectFile(serializeProjectFile(h.store.snapshot)).views.find(item => item.view.id === sketchId));
  const beforeStale = h.capture(), sourceViewCount = h.store.snapshot.views.length, sourceRelationshipCount = h.store.snapshot.relationships.length;
  const conversionSection = [...h.$('templates-dialog').querySelectorAll('details')]
    .find(item => item.querySelector('summary')?.textContent === 'Преобразовать эскиз в архитектуру');
  assert.ok(conversionSection);
  conversionSection.open = true;

  h.$('sketch-prepare').click();
  const values = id => [...h.$('map-' + id).options].map(option => option.value);
  assert.ok(values(sourceNodeId).includes('type:Service'));
  assert.ok(values(sourceNodeId).includes('reuse:' + existingElementId));
  assert.ok(values(sourceNodeId).includes('skip'));
  assert.ok(values(relationLineId).includes('Association'));
  assert.ok(values(relationLineId).includes('skip'));
  assert.ok(values(skippedLineId).includes('skip'));

  h.model.execute({ type: 'renameProject', name: 'Changed while mapping' });
  const staleState = h.capture();
  h.$('sketch-preview').click();
  assert.match(h.$('templates-feedback').textContent, /Карта устарела/);
  assert.equal(h.$('template-plan').hidden, true);
  assert.deepEqual(h.capture(), staleState);
  h.model.undo();
  assert.deepEqual(h.store.exportFiles(), beforeStale.files);
  const beforeConversion = h.capture();

  const chooseMap = () => {
    h.change('map-' + sourceNodeId, 'reuse:' + existingElementId);
    h.change('map-' + targetNodeId, 'type:Process');
    h.change('map-' + relationLineId, 'Association');
    h.change('map-' + skippedLineId, 'skip');
  };
  h.$('sketch-prepare').click();
  chooseMap();
  h.$('sketch-preview').click();
  assert.equal(h.$('template-plan').hidden, false);
  assert.match(h.$('template-plan-text').textContent, /Линия To group остаётся только на исходной доске/);
  assert.match(h.$('template-plan-text').textContent, /Группы, ссылки, легенды и изображения остаются в исходном эскизе/);
  assert.equal(h.$('template-plan-apply').disabled, true);
  assert.deepEqual(h.capture(), beforeConversion);
  h.$('templates-close').click();
  assert.equal(h.$('template-plan').hidden, true);
  assert.deepEqual(h.capture(), beforeConversion);

  h.ui.open();
  conversionSection.open = true;
  h.$('sketch-prepare').click();
  chooseMap();
  h.$('sketch-preview').click();
  assert.deepEqual(h.capture(), beforeConversion);
  h.change('template-plan-consent', true, true);
  assert.equal(h.$('template-plan-apply').disabled, false);
  h.$('template-plan-apply').click();

  const applied = h.store.snapshot;
  assert.equal(applied.views.length, sourceViewCount + 1);
  assert.equal(applied.relationships.length, sourceRelationshipCount + 1);
  assert.deepEqual(applied.views.find(item => item.view.id === sketchId), sourceSketch);
  const generatedElements = applied.elements.filter(item => item.id !== existingElementId);
  assert.equal(generatedElements.length, 1);
  const generatedElement = generatedElements[0];
  assert.equal(generatedElement.type, 'Process');
  assert.equal(generatedElement.name, 'Process source');
  const relationship = applied.relationships.find(item => item.type === 'Association');
  assert.deepEqual(relationship.source, { kind: 'element', id: existingElementId });
  assert.deepEqual(relationship.target, { kind: 'element', id: generatedElement.id });
  const architecture = applied.views.find(item => item.view.id !== sketchId && item.view.name === 'Source sketch — архитектура');
  assert.ok(architecture);
  const reusedOccurrence = architecture.occurrences.find(item => item.concept.kind === 'element' && item.concept.id === existingElementId);
  const generatedOccurrence = architecture.occurrences.find(item => item.concept.kind === 'element' && item.concept.id === generatedElement.id);
  assert.ok(reusedOccurrence); assert.ok(generatedOccurrence);
  const connection = architecture.connections.find(item => item.relationshipId === relationship.id);
  assert.deepEqual(connection.source, { kind: 'occurrence', id: reusedOccurrence.id });
  assert.deepEqual(connection.target, { kind: 'occurrence', id: generatedOccurrence.id });
  assert.equal(h.store.history.undo, beforeConversion.history.undo + 1);

  h.model.undo();
  assert.deepEqual(h.store.exportFiles(), beforeConversion.files);
  assert.equal(h.store.history.undo, beforeConversion.history.undo);
});

