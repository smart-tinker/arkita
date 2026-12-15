import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createProject,createStore,validateProject,exportFiles} from '../../schemka-model-core/src/index.js';
import {newId} from '../../schemka-model-core/src/format.js';
import {assessProject,createRegistry,CURRENT_PROFILE} from '../../schemka-model-profiles/src/index.js';
import {EXCHANGE_NAMESPACE,exportExchangeXml,importExchangeXml} from '../src/exchange-xml.js';
import {validateExchangeXml} from '../../electron/xml-validator.mjs';
const DOMParser=new JSDOM('').window.DOMParser;
function model(){const s=createProject('Кириллица & <xml>');s.project.documentation='A\r\nB';s.project.properties=[{key:'dup',value:'1'},{key:'dup',value:'2'}];s.elements=[{id:newId('el'),type:'ApplicationComponent',name:'Приложение',documentation:'',properties:[{key:'__proto__',value:'safe'}]}];const id=newId('view'),occ=newId('occ'),group=newId('vnd');s.views=[{view:{id,name:'Diagram',documentation:'',properties:[{key:'view',value:'x'}]},occurrences:[{id:occ,concept:{kind:'element',id:s.elements[0].id},bounds:{x:20,y:30,width:100,height:50},zIndex:0,parent:{kind:'visualNode',id:group},style:{fill:'#abcdef',stroke:'#123456',strokeWidth:2,fontFamily:'Arial',fontSize:12,fontWeight:'normal',textColor:'#010203'}}],connections:[],visualNodes:[{id:group,kind:'group',name:'Container',documentation:'Doc',properties:[],bounds:{x:0,y:0,width:200,height:200},zIndex:0,parent:null,style:{}}],visualConnectors:[]}];s.folders=[{id:newId('fld'),name:'Same',documentation:'',properties:[],parentFolderId:null,members:[{kind:'element',id:s.elements[0].id}]},{id:newId('fld'),name:'Same',documentation:'',properties:[],parentFolderId:null,members:[{kind:'view',id}]}];return validateProject(s);}
test('Exchange standard subset passes real XSD and roundtrips metadata, duplicates, folders, nested geometry and supported styles',async()=>{const s=model(),before=exportFiles(s),out=exportExchangeXml(s,{language:'ru'});try{await validateExchangeXml(out.bytes);}catch(e){console.error(e.diagnostics);throw e;}const result=importExchangeXml(out.bytes,{DOMParser,language:'ru'});assert.deepEqual(result.snapshot,s);assert.deepEqual(exportFiles(s),before);assert.match(result.losses[0],/UNKNOWN/);});
test('XML export requires explicit layer mapping and reports every unsupported drawing/profile field',async()=>{const s=model();s.elements[0].type='Service';assert.throws(()=>exportExchangeXml(s),/явно выберите/);const out=exportExchangeXml(s,{typeMap:{Service:'ApplicationService'},folders:false,metadata:{creator:'Автор & Co',rights:'<all>'}});await validateExchangeXml(out.bytes);const result=importExchangeXml(out.bytes,{DOMParser});assert.equal(result.snapshot.elements[0].type,'Service');assert.ok(result.losses.some(s=>s.includes('ApplicationService → Service')));assert.ok(result.snapshot.project.properties.some(p=>p.key==='dc:creator'&&p.value==='Автор & Co'));assert.match(out.losses.join('\n'),/Организация папок выключена/);assert.throws(()=>exportExchangeXml(s,{typeMap:{Service:'BusinessService'},language:'ru_XX'}),/Язык/);});
test('unsupported types, unresolved references, unknown fields and alternate languages never silently disappear',async()=>{const out=exportExchangeXml(model()),xml=new TextDecoder().decode(out.bytes);assert.throws(()=>importExchangeXml(xml.replace('ApplicationComponent','Constraint'),{DOMParser}),/утверждённого преобразования/);assert.throws(()=>importExchangeXml(xml.replace(/elementRef="[^"]+"/,'elementRef="missing"'),{DOMParser}),/неизвестный элемент/);const result=importExchangeXml(xml.replace('<name>Приложение</name>','<name xml:lang="en">App</name><name xml:lang="ru">Приложение</name>').replace('xsi:type="ApplicationComponent"','xsi:type="ApplicationComponent" foreign="value"'),{DOMParser,language:'ru'});assert.equal(result.snapshot.elements[0].name,'Приложение');assert.match(result.losses.join('\n'),/дополнительный язык en/);assert.match(result.losses.join('\n'),/@foreign/);});


test('Exchange reports explicit language fallback for tagged, untagged and empty fields without changing input', () => {
 for(const lang of ['en','']) {
  const source=createProject('Кириллица'),before=exportFiles(source),{bytes}=exportExchangeXml(source,{language:lang}),original=bytes.slice();
  const result=importExchangeXml(bytes,{DOMParser,language:'ru'});
  for(const field of ['name','documentation']) assert.ok(result.losses.includes(`${source.project.id}/${field}: запрошенный язык ru отсутствует; выбран ${lang||'(без языка)'}.`));
  assert.deepEqual(result.snapshot,source);assert.deepEqual(bytes,original);assert.deepEqual(exportFiles(source),before);
 }
});

test('Exchange preserves exact-match and unspecified language selection without fallback diagnostics', () => {
 const source=createProject('Кириллица'),{bytes}=exportExchangeXml(source,{language:'en'});
 for(const preferred of ['en',undefined,'']) {
  const result=importExchangeXml(bytes,{DOMParser,language:preferred});
  assert.deepEqual(result.snapshot,source);assert.ok(!result.losses.some(message=>message.includes('запрошенный язык')));
 }
});

test('Exchange does not report a language fallback for an absent field', () => {
 const source=createProject('Кириллица'),{bytes}=exportExchangeXml(source,{language:'en'}),original=new TextDecoder().decode(bytes);
 const xml=original.replace('<documentation xml:lang="en"></documentation>','');assert.notEqual(xml,original);
 const result=importExchangeXml(xml,{DOMParser,language:'ru'});
 assert.deepEqual(result.snapshot,source);
 assert.deepEqual(result.losses.filter(message=>message.includes('запрошенный язык')),[`${source.project.id}/name: запрошенный язык ru отсутствует; выбран en.`]);
});


test('Archi native v5 uses its own namespace/Ecore map, relative child geometry, ordered properties and explicit losses',async()=>{
 const {readFile}=await import('node:fs/promises'),{importArchiXml}=await import('../src/archi-native.js');const bytes=await readFile(new URL('./fixtures/archi-v5-synthetic.archimate',import.meta.url));const before=Buffer.from(bytes),r=importArchiXml(bytes,{DOMParser});validateProject(r.snapshot);assert.equal(r.snapshot.elements.length,2);assert.equal(r.snapshot.views.length,2);assert.equal(r.snapshot.elements[1].type,'Role');assert.deepEqual(r.snapshot.elements[0].properties,[{key:'dup',value:'1'},{key:'dup',value:'2'}]);assert.deepEqual(r.snapshot.views[0].occurrences[0].bounds,{x:120,y:130,width:100,height:50});assert.equal(r.snapshot.views[1].visualNodes[0].style.shape,'actor');assert.match(r.losses.join('\n'),/bendpoints/);assert.deepEqual(bytes,before);assert.equal(r.snapshot.folders.filter(f=>f.name==='Equal').length,2);
 assert.throws(()=>importArchiXml(bytes.toString().replace('version="5.0.0"','version="99.0"'),{DOMParser}),/Версия/);assert.throws(()=>importArchiXml(bytes.toString().replace('source="actor"','source="missing"'),{DOMParser}),/неизвестный концепт/);assert.throws(()=>importArchiXml(bytes.toString().replace('archimate:SketchModelActor','archimate:DiagramModelImage'),{DOMParser}),/drawing/);assert.throws(()=>importArchiXml(new Uint8Array([80,75,3,4]),{DOMParser}),/ZIP/);assert.throws(()=>importExchangeXml(bytes,{DOMParser}),/не .archimate/);
});


const XSI = 'http://www.w3.org/2001/XMLSchema-instance';
const DC = 'http://purl.org/dc/elements/1.1/';
const XML = 'http://www.w3.org/XML/1998/namespace';
const exchangeNodes = (node, name) => [...node.getElementsByTagNameNS(EXCHANGE_NAMESPACE, name)];
const exchangeRecord = (node, name, id) => exchangeNodes(node, name).find(item => item.getAttribute('identifier') === id);
const attributes = (node, ...keys) => keys.map(key => node.getAttribute(key));
const concept = (type, kind = 'element') => ({ id: newId(kind === 'junction' ? 'jct' : 'el'), type, name: type, documentation: 'Описание', properties: [] });
const ref = (item, kind = 'element') => ({ kind, id: item.id });
const relationship = (type, source, target) => ({ id: newId('rel'), type, source, target, label: 'Связь & связь', documentation: 'Notes', properties: [{ key: 'tag', value: 'точно' }] });
const parseExchange = bytes => new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'application/xml');

test('Exchange 3.1 maps every supported type and keeps an unresolved relationship UNKNOWN', async () => {
 const source = createProject('Typed Exchange model');
 const directTypes = [
  'Node', 'Device', 'SystemSoftware', 'CommunicationNetwork', 'Path', 'ApplicationComponent', 'ApplicationInterface',
  'DataObject', 'BusinessActor', 'BusinessInterface', 'BusinessObject', 'Product', 'TechnologyInterface',
  'Equipment', 'Facility', 'DistributionNetwork', 'Artifact', 'Material', 'Grouping', 'Location', 'Stakeholder',
  'Driver', 'Assessment', 'Goal', 'Outcome', 'Principle', 'Requirement', 'Meaning', 'Value', 'Resource',
  'Capability', 'ValueStream', 'CourseOfAction', 'WorkPackage', 'Deliverable', 'Plateau'
 ];
 const layerChoices = {
  Service: ['BusinessService', 'ApplicationService', 'TechnologyService'],
  Process: ['BusinessProcess', 'ApplicationProcess', 'TechnologyProcess'],
  Function: ['BusinessFunction', 'ApplicationFunction', 'TechnologyFunction'],
  Event: ['BusinessEvent', 'ApplicationEvent', 'TechnologyEvent'],
  Collaboration: ['BusinessCollaboration', 'ApplicationCollaboration', 'TechnologyCollaboration'],
  Role: ['BusinessRole']
 };
 source.elements = [...directTypes, ...Object.keys(layerChoices), 'Grouping'].map(type => concept(type));
 source.junctions = ['AndJunction', 'OrJunction'].map(type => concept(type, 'junction'));

 const [group, otherGroup] = source.elements.filter(item => item.type === 'Grouping');
 const variants = [
  ['Realization'], ['Association'], ['Flow'], ['Composition'], ['Aggregation'], ['Assignment'], ['Serving'],
  ['Access'], ['Influence'], ['Triggering'], ['Specialization'],
  ['ReadAccess', 'Access', 'Read'], ['WriteAccess', 'Access', 'Write'], ['ReadWriteAccess', 'Access', 'ReadWrite'],
  ['DirectedAssociation', 'Association', null, 'true']
 ];
 const typed = variants.map(([type]) => relationship(type, ref(group), ref(otherGroup)));
 const toJunction = relationship('Association', ref(group), ref(source.junctions[0], 'junction'));
 const unknown = relationship('Aggregation', ref(source.elements.find(item => item.type === 'Product')),
  ref(source.elements.find(item => item.type === 'Deliverable')));
 source.relationships = [...typed, toJunction, unknown];
 const before = exportFiles(source);
 const registry = createRegistry([CURRENT_PROFILE]);
 const permission = snapshot => assessProject(snapshot, registry).relationships.find(item => item.relationshipId === unknown.id).status;
 assert.equal(permission(source), 'UNKNOWN');

 for (const layer of [0, 1, 2]) {
  const selected = Object.fromEntries(Object.entries(layerChoices).map(([type, choices]) => [type, choices[layer] ?? choices[0]]));
  const out = exportExchangeXml(source, { typeMap: selected });
  assert.equal(out.version, '3.1');
  const validated = await validateExchangeXml(out.bytes);
  assert.equal(validated.schema.version, '3.1');
  assert.match(validated.schema.status, /Preliminary/);
  const doc = parseExchange(out.bytes);
  assert.equal(doc.documentElement.namespaceURI, EXCHANGE_NAMESPACE);
  const elements = [...source.elements, ...source.junctions];
  assert.equal(exchangeNodes(doc, 'element').length, elements.length);
  for (const item of elements) {
   const expected = selected[item.type] ?? item.type;
   const node = exchangeRecord(doc, 'element', item.id);
   assert.equal(node.getAttributeNS(XSI, 'type'), expected, item.id);
   if (selected[item.type]) assert.ok(out.losses.some(message => message.startsWith(item.id + ': ' + item.type + ' → ' + expected)));
  }
  assert.equal(exchangeNodes(doc, 'relationship').length, source.relationships.length);
  for (const [index, item] of source.relationships.entries()) {
   const [, xmlType = item.type, access = null, directed = null] = variants[index] ?? [];
   const node = exchangeRecord(doc, 'relationship', item.id);
   assert.equal(node.getAttributeNS(XSI, 'type'), xmlType, item.id);
   assert.deepEqual(attributes(node, 'source', 'target', 'accessType', 'isDirected'), [item.source.id, item.target.id, access, directed]);
  }
  const imported = importExchangeXml(out.bytes, { DOMParser });
  assert.deepEqual(imported.snapshot, source);
  for (const item of source.elements.filter(item => selected[item.type])) {
   assert.ok(imported.losses.some(message => message.startsWith(item.id + ': ' + selected[item.type] + ' → ' + item.type)));
  }
  assert.equal(permission(imported.snapshot), 'UNKNOWN');
  assert.match(out.losses[0], /UNKNOWN отношения не объявляются допустимыми/);
  assert.match(imported.losses[0], /UNKNOWN отношения не объявляются допустимыми/);

  if (layer === 0) {
   const influence = exchangeRecord(doc, 'relationship', typed.find(item => item.type === 'Influence').id);
   influence.setAttribute('modifier', '+');
   const bytesWithModifier = new TextEncoder().encode(doc.documentElement.outerHTML);
   await validateExchangeXml(bytesWithModifier);
   assert.throws(() => importExchangeXml(bytesWithModifier, { DOMParser }), error =>
    error.code === 'XML_CONVERSION' && error.message.includes('Influence modifier +'));
  }
 }
 assert.deepEqual(exportFiles(source), before);
});

test('Exchange escapes and round-trips all 15 Simple Dublin Core fields and omits empty metadata', async () => {
 const source = createProject('Metadata');
 const before = exportFiles(source);
 const names = ['title', 'creator', 'subject', 'description', 'publisher', 'contributor', 'date', 'type',
  'format', 'identifier', 'source', 'language', 'relation', 'coverage', 'rights'];
 const metadata = Object.fromEntries(names.map(name => [name, name + ' & <текст> "кавычки" 😀\r\nстрока']));
 const out = exportExchangeXml(source, { language: 'ru', metadata });
 await validateExchangeXml(out.bytes);
 const doc = parseExchange(out.bytes);
 const fields = [...doc.getElementsByTagNameNS(DC, '*')];
 assert.deepEqual(fields.map(node => [node.localName, node.textContent, node.getAttributeNS(XML, 'lang')]),
  names.map(name => [name, metadata[name], 'ru']));
 const imported = importExchangeXml(out.bytes, { DOMParser, language: 'ru' }).snapshot;
 assert.deepEqual(imported.project.properties, names.map(name => ({ key: 'dc:' + name, value: metadata[name] })));

 const partial = exportExchangeXml(source, { metadata: { description: '', rights: metadata.rights } });
 await validateExchangeXml(partial.bytes);
 assert.deepEqual([...parseExchange(partial.bytes).getElementsByTagNameNS(DC, '*')].map(node => node.localName), ['rights']);
 const empty = exportExchangeXml(source, { metadata: { description: '', rights: '' } });
 assert.equal(exchangeNodes(parseExchange(empty.bytes), 'metadata').length, 0);
 assert.throws(() => exportExchangeXml(source, { metadata: { invented: 'Unsupported' } }), error =>
  error.code === 'XML_CONVERSION' && error.message.includes('invented'));
 assert.deepEqual(exportFiles(source), before);
});

test('Exchange retains actual relationship drawings and reports unsupported drawing and resource fields', async () => {
 const source = model(), view = source.views[0];
 const first = view.occurrences[0], group = view.visualNodes[0];
 const other = concept('ApplicationComponent');
 source.elements.push(other);
 const second = {
  id: newId('occ'), concept: ref(other), bounds: { x: -1.2, y: 22.6, width: 70, height: 40 },
  zIndex: 1, parent: null, style: { fill: '#abc', stroke: '#123456', strokeWidth: 1.5,
   fontFamily: 'Arial', fontSize: 12.5, fontWeight: 'bold', textColor: '#010203', textAlign: 'right' }
 };
 view.occurrences.push(second);
 const relation = { ...relationship('Association', first.concept, second.concept), sourceMultiplicity: '0..1', targetMultiplicity: '1..*' };
 const attached = relationship('Association', ref(relation, 'relationship'), second.concept);
 source.relationships = [relation, attached];
 const anchor = { kind: 'anchor', id: newId('anc'), point: { x: 35, y: 55 } };
 const connection = {
  id: newId('conn'), relationshipId: relation.id,
  source: ref(first, 'occurrence'), target: ref(second, 'occurrence'), labelPosition: null, style: { stroke: '#234567', strokeWidth: 3 },
  routePoints: [{ kind: 'bend', point: { x: 25, y: 40 } }, anchor, { kind: 'bend', point: { x: 65, y: 55 } }]
 };
 const attachedDrawing = {
  id: newId('conn'), relationshipId: attached.id, source: { ...ref(connection, 'connection'), anchorId: anchor.id },
  target: ref(second, 'occurrence'), labelPosition: null, style: {}, routePoints: []
 };
 view.connections.push(connection, attachedDrawing);
 const note = {
  ...group, id: newId('vnd'), kind: 'note', name: 'Note label', text: 'Note label', zIndex: 1, parent: ref(group, 'visualNode')
 };
 const resource = { id: newId('ast'), name: 'Synthetic resource', mediaType: 'image/svg+xml', encoding: 'base64',
  data: btoa('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#123456"/></svg>') };
 const image = { ...group, id: newId('vnd'), kind: 'image', name: 'Image', assetId: resource.id, zIndex: 2 };
 view.visualNodes.push(note, image);
 source.assets.push(resource);
 const profile = { id: newId('prf'), name: 'Synthetic profile', purpose: 'specialization', targets: [{ kind: 'element', type: other.type }], attributes: {} };
 source.customizationProfiles = [profile];
 other.profileApplications = [{ profileId: profile.id, values: {} }];
 source.folders[0].members = [ref(other), ref(source.elements[0])];
 source.folders.splice(1, 0, { ...source.folders[0], id: newId('fld'), parentFolderId: source.folders[0].id, members: [] });
 const store = createStore(source);
 store.execute({ type: 'renameProject', name: 'Drawing exchange' }, store.revision);
 const before = store.exportFiles(), history = store.history, revision = store.revision;
 const out = exportExchangeXml(store.snapshot);
 await validateExchangeXml(out.bytes);

 const doc = parseExchange(out.bytes), diagram = exchangeRecord(doc, 'view', view.view.id);
 assert.equal(diagram.getAttributeNS(XSI, 'type'), 'Diagram');
 const groupXml = exchangeRecord(diagram, 'node', group.id);
 const firstXml = exchangeRecord(diagram, 'node', first.id), secondXml = exchangeRecord(diagram, 'node', second.id);
 const noteXml = exchangeRecord(diagram, 'node', note.id);
 assert.equal(groupXml.getAttributeNS(XSI, 'type'), 'Container');
 assert.equal(noteXml.getAttributeNS(XSI, 'type'), 'Label');
 assert.equal(noteXml.parentElement, groupXml);
 assert.equal(firstXml.getAttributeNS(XSI, 'type'), 'Element');
 assert.equal(firstXml.parentElement, groupXml);
 assert.deepEqual(attributes(firstXml, 'elementRef', 'x', 'y', 'w', 'h'), [first.concept.id, '20', '30', '100', '50']);
 assert.deepEqual(attributes(secondXml, 'elementRef', 'x', 'y', 'w', 'h'), [second.concept.id, '0', '23', '70', '40']);

 const rootFolder = exchangeRecord(doc, 'item', source.folders[0].id);
 assert.equal(exchangeRecord(doc, 'item', source.folders[1].id).parentElement, rootFolder);
 assert.deepEqual([...rootFolder.children].filter(item => item.hasAttribute('identifierRef')).map(item => item.getAttribute('identifierRef')),
  [other.id, source.elements[0].id]);

 const style = exchangeNodes(secondXml, 'style')[0], font = exchangeNodes(style, 'font')[0];
 assert.deepEqual(attributes(exchangeNodes(style, 'fillColor')[0], 'r', 'g', 'b'), ['170', '187', '204']);
 assert.deepEqual(attributes(exchangeNodes(style, 'lineColor')[0], 'r', 'g', 'b'), ['18', '52', '86']);
 assert.deepEqual(attributes(font, 'name', 'size', 'style'), ['Arial', '12.5', 'bold']);
 assert.deepEqual(attributes(exchangeNodes(font, 'color')[0], 'r', 'g', 'b'), ['1', '2', '3']);
 assert.equal(style.getAttribute('lineWidth'), null);

 const drawn = exchangeRecord(diagram, 'connection', connection.id);
 assert.equal(drawn.getAttributeNS(XSI, 'type'), 'Relationship');
 assert.deepEqual(attributes(drawn, 'relationshipRef', 'source', 'target'), [relation.id, first.id, second.id]);
 assert.equal(exchangeNodes(drawn, 'style')[0].getAttribute('lineWidth'), '3');
 assert.deepEqual(exchangeNodes(drawn, 'bendpoint').map(node => attributes(node, 'x', 'y')), [['25', '40'], ['35', '55'], ['65', '55']]);
 assert.equal(exchangeRecord(diagram, 'connection', attachedDrawing.id), undefined);
 assert.equal(exchangeRecord(diagram, 'node', image.id), undefined);
 for (const [id, fragment] of [
  [second.id, 'координата -1.2 преобразована в 0'], [second.id, 'координата 22.6 преобразована в 23'],
  [second.id, 'textAlign'], [second.id, 'толщина линии'], [relation.id, 'sourceMultiplicity'], [relation.id, 'targetMultiplicity'],
  [connection.id, 'точка привязки ' + anchor.id + ' переносится только как изгиб'], [attachedDrawing.id, 'с привязкой к другой линии'],
  [image.id, 'его ресурс не переносятся'], [resource.id, 'assets'], [profile.id, 'customizationProfiles'], [other.id, 'profileApplications']
 ]) assert.ok(out.losses.some(message => message.startsWith(id + ': ') && message.includes(fragment)), id + ': ' + fragment);
 const xmlText = new TextDecoder().decode(out.bytes);
 for (const dropped of [anchor.id, attachedDrawing.id, resource.id, resource.data, profile.id]) assert.ok(!xmlText.includes(dropped), dropped);

 const restored = importExchangeXml(out.bytes, { DOMParser }).snapshot;
 const [restoredView] = restored.views;
 assert.deepEqual(restoredView.view, view.view);
 assert.deepEqual(restoredView.occurrences, [first, {
  ...second, bounds: { x: 0, y: 23, width: 70, height: 40 },
  style: { fill: '#aabbcc', stroke: '#123456', fontFamily: 'Arial', fontSize: 12.5, fontWeight: 'bold', textColor: '#010203' }
 }]);
 assert.deepEqual(restoredView.visualNodes, [group, note]);
 assert.deepEqual(restoredView.connections, [{
  ...connection, routePoints: connection.routePoints.map(({ point }) => ({ kind: 'bend', point }))
 }]);
 const { sourceMultiplicity, targetMultiplicity, ...keptRelation } = relation;
 assert.deepEqual(restored.relationships, [keptRelation, attached]);
 assert.deepEqual(restored.folders, source.folders);
 assert.deepEqual(restored.assets, []);

 const outsideSchema = structuredClone(store.snapshot);
 outsideSchema.views[0].occurrences[1].style.fontSize = 12.25;
 await assert.rejects(validateExchangeXml(exportExchangeXml(outsideSchema).bytes), error => error.code === 'XML_XSD');
 assert.deepEqual(store.exportFiles(), before);
 assert.deepEqual(store.history, history);
 assert.equal(store.revision, revision);
});

test('Exchange reports an omitted folder label template without changing the XML or source', async () => {
 const source = model();
 const [parent, child] = source.folders;
 parent.childLabelTemplate = 'Синтетическая метка папки';
 parent.properties = [{ key: 'parent', value: 'property' }];
 child.parentFolderId = parent.id;
 child.properties = [{ key: 'child', value: 'property' }];

 const store = createStore(source);
 store.execute({ type: 'renameProject', name: 'Folder label diagnostics' }, store.revision);
 const before = store.exportFiles(), history = store.history, revision = store.revision;
 const out = exportExchangeXml(store.snapshot, { folders: true });
 const control = structuredClone(store.snapshot);
 delete control.folders[0].childLabelTemplate;
 assert.deepEqual(out.bytes, exportExchangeXml(control, { folders: true }).bytes);
 await validateExchangeXml(out.bytes);

 const lossesFor = id => out.losses.filter(message => message.startsWith(id + ': '));
 assert.deepEqual(lossesFor(parent.id), [
  parent.id + ': properties не переносится в Exchange.',
  parent.id + ': childLabelTemplate не переносится в Exchange.'
 ]);
 assert.deepEqual(lossesFor(child.id), [child.id + ': properties не переносится в Exchange.']);

 const restored = importExchangeXml(out.bytes, { DOMParser }).snapshot;
 assert.deepEqual(restored.folders, control.folders.map(folder => ({ ...folder, properties: [] })));
 assert.deepEqual(store.exportFiles(), before);
 assert.deepEqual(store.history, history);
 assert.equal(store.revision, revision);
});

test('Exchange reports the emitted minimum size and preserves zero positions and bendpoints', async () => {
 const source = model();
 const view = source.views[0], small = view.occurrences[0];
 small.bounds = { x: 0, y: 0, width: 0.1, height: 0.4 };
 const element = concept('ApplicationComponent');
 source.elements.push(element);
 const control = {
  ...small, id: newId('occ'), concept: ref(element), zIndex: 1,
  bounds: { x: 0, y: 0, width: 100, height: 50 }
 };
 view.occurrences.push(control);
 const relation = relationship('Association', small.concept, control.concept);
 source.relationships.push(relation);
 const connection = {
  id: newId('conn'), relationshipId: relation.id, source: ref(small, 'occurrence'), target: ref(control, 'occurrence'),
  routePoints: [{ kind: 'bend', point: { x: 0, y: 0 } }, { kind: 'bend', point: { x: 0, y: 20 } }],
  labelPosition: null, style: {}
 };
 view.connections.push(connection);

 const store = createStore(source);
 store.execute({ type: 'renameProject', name: 'Size and zero geometry' }, store.revision);
 const before = store.exportFiles(), history = store.history, revision = store.revision;
 const result = exportExchangeXml(store.snapshot);
 await validateExchangeXml(result.bytes);
 const doc = parseExchange(result.bytes);
 const smallXml = exchangeRecord(doc, 'node', small.id), controlXml = exchangeRecord(doc, 'node', control.id);
 assert.deepEqual(attributes(smallXml, 'x', 'y', 'w', 'h'), ['0', '0', '1', '1']);
 assert.deepEqual(attributes(controlXml, 'x', 'y', 'w', 'h'), ['0', '0', '100', '50']);
 const lossesFor = id => result.losses.filter(message => message.startsWith(id + ': '));
 assert.deepEqual(lossesFor(small.id), [
  small.id + ': размер 0.1 преобразован в 1; XSD требует положительные целые.',
  small.id + ': размер 0.4 преобразован в 1; XSD требует положительные целые.'
 ]);
 assert.deepEqual(lossesFor(control.id), []);
 assert.deepEqual(lossesFor(connection.id), []);

 const drawn = exchangeRecord(doc, 'connection', connection.id);
 assert.deepEqual(exchangeNodes(drawn, 'bendpoint').map(node => attributes(node, 'x', 'y')), [['0', '0'], ['0', '20']]);
 const restored = importExchangeXml(result.bytes, { DOMParser }).snapshot.views[0];
 assert.deepEqual(restored.occurrences, [{ ...small, bounds: { x: 0, y: 0, width: 1, height: 1 } }, control]);
 assert.deepEqual(restored.connections, [connection]);
 assert.deepEqual(store.exportFiles(), before);
 assert.deepEqual(store.history, history);
 assert.equal(store.revision, revision);
});

test('Exchange reports omitted and rounded fill opacity while preserving exact whole percentages', async () => {
 const source = model();
 const { occurrences } = source.views[0];
 const template = occurrences[0];
 const cases = [
  { style: { fillOpacity: 0.37 }, alpha: null, imported: {}, loss: 'fillOpacity не переносится без представимого цвета заливки.' },
  { style: { fill: 'none', fillOpacity: 0.37 }, alpha: null, imported: {}, loss: 'fillOpacity не переносится без представимого цвета заливки.' },
  { style: { fill: '#abcdef', fillOpacity: 0.333 }, alpha: '33', imported: { fill: '#abcdef', fillOpacity: 0.33 }, loss: 'fillOpacity 0.333 округлена до 0.33 для Exchange.' },
  { style: { fill: '#abcdef', fillOpacity: 0 }, alpha: '0', imported: { fill: '#abcdef', fillOpacity: 0 } },
  { style: { fill: '#abcdef', fillOpacity: 0.37 }, alpha: '37', imported: { fill: '#abcdef', fillOpacity: 0.37 } },
  { style: { fill: '#abcdef', fillOpacity: 1 }, alpha: '100', imported: { fill: '#abcdef', fillOpacity: 1 } }
 ].map((scenario, zIndex) => ({ ...scenario, drawing: { ...template, id: newId('occ'), zIndex, style: scenario.style } }));
 occurrences.splice(0, occurrences.length, ...cases.map(({ drawing }) => drawing));

 const store = createStore(source);
 store.execute({ type: 'renameProject', name: 'Opacity preview' }, store.revision);
 const before = store.exportFiles(), history = store.history, revision = store.revision;
 const result = exportExchangeXml(store.snapshot);
 await validateExchangeXml(result.bytes);

 const doc = new DOMParser().parseFromString(new TextDecoder().decode(result.bytes), 'application/xml');
 const nodes = [...doc.getElementsByTagNameNS(EXCHANGE_NAMESPACE, 'node')];
 const imported = importExchangeXml(result.bytes, { DOMParser }).snapshot.views[0].occurrences;
 for (const { drawing, alpha, imported: style, loss } of cases) {
  const node = nodes.find(item => item.getAttribute('identifier') === drawing.id);
  assert.ok(node, drawing.id);
  const fill = node.getElementsByTagNameNS(EXCHANGE_NAMESPACE, 'fillColor')[0];
  assert.equal(fill?.getAttribute('a') ?? null, alpha, drawing.id);
  assert.equal(Boolean(fill), alpha !== null, drawing.id);
  assert.deepEqual(imported.find(item => item.id === drawing.id)?.style, style, drawing.id);
  assert.deepEqual(result.losses.filter(message => message.startsWith(drawing.id + ': fillOpacity ')), loss ? [drawing.id + ': ' + loss] : []);
 }
 assert.deepEqual(store.exportFiles(), before);
 assert.deepEqual(store.history, history);
 assert.equal(store.revision, revision);
});

test('Exchange reports the lost view router by ID without changing the native model and still passes XSD', async () => {
  const s = model(); s.views[0].view.router = 'orthogonal';
  const before = exportFiles(s), out = exportExchangeXml(s);
  assert.deepEqual(out.losses.filter(message => message.includes(': router ')), [`${s.views[0].view.id}: router не переносится в Exchange.`]);
  assert.deepEqual(exportFiles(s), before);
  await validateExchangeXml(out.bytes);
  const result = importExchangeXml(out.bytes, { DOMParser }), expected = structuredClone(s);
  delete expected.views[0].view.router;
  assert.deepEqual(result.snapshot, expected);
  assert.deepEqual(exportFiles(s), before);
});
