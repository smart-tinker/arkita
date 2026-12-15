import { createProject, validateProject } from '../../schemka-model-core/src/index.js';
import { newId } from '../../schemka-model-core/src/format.js';
import { checkImportedRelationships } from './model-transfer.js';
import { safeXmlText, xmlFailure } from './xml-safety.js';
import { collectArchiMappings } from './archi-provenance.js';
export const EXCHANGE_NAMESPACE='http://www.opengroup.org/xsd/archimate/3.0/';
export const EXCHANGE_VERSION='3.1';
const XSI='http://www.w3.org/2001/XMLSchema-instance',XML='http://www.w3.org/XML/1998/namespace',DC='http://purl.org/dc/elements/1.1/';
const common={Service:['BusinessService','ApplicationService','TechnologyService'],Process:['BusinessProcess','ApplicationProcess','TechnologyProcess'],Function:['BusinessFunction','ApplicationFunction','TechnologyFunction'],Event:['BusinessEvent','ApplicationEvent','TechnologyEvent'],Collaboration:['BusinessCollaboration','ApplicationCollaboration','TechnologyCollaboration'],Role:['BusinessRole']};
export const EXCHANGE_TYPE_CHOICES=Object.freeze(common);
// Explicit intersection of the pinned 3.1 XSD and native v4 catalogue; this is a syntax map, not a conformance declaration.
const direct=new Set(['Node','Device','SystemSoftware','CommunicationNetwork','Path','ApplicationComponent','ApplicationInterface','DataObject','BusinessActor','BusinessInterface','BusinessObject','Product','TechnologyInterface','Equipment','Facility','DistributionNetwork','Artifact','Material','Grouping','Location','Stakeholder','Driver','Assessment','Goal','Outcome','Principle','Requirement','Meaning','Value','Resource','Capability','ValueStream','CourseOfAction','WorkPackage','Deliverable','Plateau']);
const legacy=new Map(Object.entries(common).flatMap(([to,from])=>from.map(type=>[type,to])));
const relations=new Set(['Realization','Association','Flow','Composition','Aggregation','Assignment','Serving','Access','Influence','Triggering','Specialization']);
const text=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&apos;').replaceAll('\r','&#13;');
const fail=message=>{throw xmlFailure('XML_CONVERSION',message);};
function language(value) {if(value!==''&&!/^[a-zA-Z]{1,8}(?:-[a-zA-Z0-9]{1,8})*$/.test(value))fail('Язык должен соответствовать xs:language, например ru или en-US.');return value?` xml:lang="${text(value)}"`:'';}
function exportedType(type,typeMap) {if(direct.has(type))return type;const choices=common[type];if(!choices?.includes(typeMap[type]))fail(`Для ${type} явно выберите тип Exchange: ${(choices??[]).join(', ')}. Нотация 4 не определяет слой автоматически.`);return typeMap[type];}
function importedType(type,losses,id) {if(direct.has(type))return type;if(legacy.has(type)){const target=legacy.get(type);losses.push(`${id}: ${type} → ${target}; слой исходного типа не является отдельным типом Arkita 4.`);return target;}fail(`${id}: тип ${type} не имеет утверждённого преобразования в Arkita 4.`);}
const defaultNotice='Exchange XSD 3.1 (Preliminary): проверка схемы не подтверждает семантическую эквивалентность ArchiMate 3.1/3.2 и 4. UNKNOWN отношения не объявляются допустимыми.';

/** Detached standard XML; every non-representable native field is listed before the user saves. */
export function exportExchangeXml(state,{language:lang='',folders=true,typeMap={},metadata={}}={}) {
 validateProject(state);const langAttr=language(lang),losses=[defaultNotice],definitions=new Map();
 if(collectArchiMappings(state).length)losses.push('Исходные ID, типы и домены Archi (archiSource) не входят в выгрузку. Для сохранения прослеживаемости используйте .arkita; таблицу соответствий сохраните отдельно.');
 if(typeof folders!=='boolean')fail('Выберите включение организации папок.');
 const tag=(name,value)=>`<${name}${langAttr}>${text(value)}</${name}>`;
 const metadataFields=['title','creator','subject','description','publisher','contributor','date','type','format','identifier','source','language','relation','coverage','rights'];
 for(const [key,value]of Object.entries(metadata))if(!metadataFields.includes(key)||typeof value!=='string'||value.length>262144)fail(`Недопустимое поле Dublin Core: ${key}.`);
 const props=rows=>rows.length?`<properties>${rows.map(row=>{if(!definitions.has(row.key))definitions.set(row.key,`property-${definitions.size+1}`);return `<property propertyDefinitionRef="${definitions.get(row.key)}">${tag('value',row.value)}</property>`;}).join('')}</properties>`:'';
 const named=(item,name=item.name)=>tag('name',name??'')+tag('documentation',item.documentation??'')+props(item.properties??[]);
 const unsupported=(item,keys,label=item.id)=>{for(const key of keys)if(Object.hasOwn(item,key)&&item[key]!==undefined&&item[key]!==null&&JSON.stringify(item[key])!=='[]'&&JSON.stringify(item[key])!=='{}')losses.push(`${label}: ${key} не переносится в Exchange.`);};
 function rgb(name,value,alpha) {if(!value)return '';if(!/^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(value)){losses.push(`Цвет ${value}: alpha/none/transparent не переносится.`);return '';}let hex=value.slice(1);if(hex.length===3)hex=[...hex].map(c=>c+c).join('');return `<${name} r="${parseInt(hex.slice(0,2),16)}" g="${parseInt(hex.slice(2,4),16)}" b="${parseInt(hex.slice(4,6),16)}"${alpha===undefined?'':` a="${alpha}"`}/>`;}
 function style(item) {const s=item.style??{},allowed=['fill','fillOpacity','stroke','strokeWidth','fontFamily','fontSize','fontWeight','textColor'];unsupported(s,Object.keys(s).filter(k=>!allowed.includes(k)),item.id);let width='';if(s.strokeWidth!==undefined){if(Number.isInteger(s.strokeWidth)&&s.strokeWidth>0)width=` lineWidth="${s.strokeWidth}"`;else losses.push(`${item.id}: дробная/нулевая толщина линии не переносится.`);}let font='';if(s.fontFamily||s.fontSize||s.fontWeight||s.textColor){const size=s.fontSize===undefined?'':` size="${s.fontSize}"`;font=`<font${s.fontFamily?` name="${text(s.fontFamily)}"`:''}${size}${s.fontWeight?` style="${s.fontWeight==='bold'?'bold':'plain'}"`:''}>${rgb('color',s.textColor)}</font>`;}
  const alpha=s.fillOpacity===undefined?undefined:Math.round(s.fillOpacity*100);
  const stroke=rgb('lineColor',s.stroke),fill=rgb('fillColor',s.fill,alpha);
  if(alpha!==undefined){
   if(!fill)losses.push(`${item.id}: fillOpacity не переносится без представимого цвета заливки.`);
   else if(alpha/100!==s.fillOpacity)losses.push(`${item.id}: fillOpacity ${s.fillOpacity} округлена до ${alpha/100} для Exchange.`);
  }
  const body=stroke+fill+font;return body||width?`<style${width}>${body}</style>`:'';
 }
 let body=named(state.project);const dc=Object.entries(metadata).filter(([,value])=>value!=='');if(dc.length)body+=`<metadata><schema>${DC}</schema><schemaversion>1.1</schemaversion>${dc.map(([key,value])=>tag(`dc:${key}`,value)).join('')}</metadata>`;
 const allElements=[...state.elements,...state.junctions];if(allElements.length)body+=`<elements>${allElements.map(item=>{const type=item.type==='AndJunction'||item.type==='OrJunction'?item.type:exportedType(item.type,typeMap);if(type!==item.type)losses.push(`${item.id}: ${item.type} → ${type} — выбранное пользователем соответствие.`);unsupported(item,['profileApplications']);return `<element identifier="${item.id}" xsi:type="${type}">${named(item)}</element>`;}).join('')}</elements>`;
 if(state.relationships.length)body+=`<relationships>${state.relationships.map(item=>{let type=item.type,attr='';if(type.endsWith('Access')&&type!=='Access'){attr=` accessType="${type.replace('Access','')}"`;type='Access';}if(type==='DirectedAssociation'){type='Association';attr=' isDirected="true"';}if(!relations.has(type))fail(`${item.id}: отношение ${type} не поддерживается Exchange.`);unsupported(item,['sourceMultiplicity','targetMultiplicity','junctionRole','profileApplications']);return `<relationship identifier="${item.id}" xsi:type="${type}" source="${item.source.id}" target="${item.target.id}"${attr}>${named(item,item.label)}</relationship>`;}).join('')}</relationships>`;
 if(folders&&state.folders.length){const folderXml=parent=>state.folders.filter(f=>f.parentFolderId===parent).map(f=>{unsupported(f,['properties','childLabelTemplate']);return `<item identifier="${f.id}">${tag('label',f.name)}${tag('documentation',f.documentation)}${f.members.map(m=>`<item identifierRef="${m.id}"/>`).join('')}${folderXml(f.id)}</item>`;}).join('');body+=`<organizations>${folderXml(null)}</organizations>`;}else if(state.folders.length)losses.push('Организация папок выключена: членство и порядок папок не попадут в XML.');
 // Collect definitions before serializing them: views also own property rows.
 const viewXml=state.views.map(entry=>{
  losses.push(`${entry.view.id}: числовые zIndex нормализуются по порядку соседей; порядок отображения сохранён.`);
  const all=[...entry.occurrences,...entry.visualNodes],kept=new Set(all.filter(n=>!n.kind||['note','group'].includes(n.kind)).map(n=>n.id));
  for(const n of entry.visualNodes)if(!kept.has(n.id))losses.push(`${n.id}: визуальный ${n.kind} и его ресурс не переносятся.`);
  const integer = (value, id, minimum = 0) => {
   const normalized = Math.max(minimum, Math.round(value));
   if (normalized !== value) {
    const change = minimum ? `размер ${value} преобразован` : `координата ${value} преобразована`;
    const range = minimum ? 'положительные' : 'неотрицательные';
    losses.push(`${id}: ${change} в ${normalized}; XSD требует ${range} целые.`);
   }
   return normalized;
  };
  const nested=parent=>all.filter(n=>(n.parent&&kept.has(n.parent.id)?n.parent.id:null)===parent&&kept.has(n.id)).sort((a,b)=>a.zIndex-b.zIndex).map(n=>{
   if(n.kind==='note'&&n.name!==n.text)losses.push(`${n.id}: отдельное имя заметки не переносится; сохранён текст.`);const b=n.bounds,type=n.concept?'Element':n.kind==='group'?'Container':'Label';unsupported(n,['locked','instruction','properties']);const tags=n.concept?'':tag('label',n.kind==='note'?n.text:n.name)+tag('documentation',n.documentation);
   const body=tags+style(n)+nested(n.id);return `<node identifier="${n.id}" xsi:type="${type}"${n.concept?` elementRef="${n.concept.id}"`:''} x="${integer(b.x,n.id)}" y="${integer(b.y,n.id)}" w="${integer(b.width,n.id,1)}" h="${integer(b.height,n.id,1)}">${body}</node>`;
  }).join('');
  const lines=entry.connections.map(c=>{if(c.source.kind!=='occurrence'||c.target.kind!=='occurrence'){losses.push(`${c.id}: связь с привязкой к другой линии не переносится; семантическое отношение сохранено.`);return '';}unsupported(c,['labelPosition','hidden','locked']);for(const point of c.routePoints)if(point.kind==='anchor')losses.push(`${c.id}: точка привязки ${point.id} переносится только как изгиб.`);return `<connection identifier="${c.id}" xsi:type="Relationship" relationshipRef="${c.relationshipId}" source="${c.source.id}" target="${c.target.id}">${style(c)}${c.routePoints.map(p=>`<bendpoint x="${integer(p.point.x,c.id)}" y="${integer(p.point.y,c.id)}"/>`).join('')}</connection>`;}).join('');
  for(const c of entry.visualConnectors)losses.push(`${c.id}: визуальный коннектор не переносится.`);
  unsupported(entry.view,['viewpointId','kind','background','router']);return `<view identifier="${entry.view.id}" xsi:type="Diagram">${named(entry.view)}${nested(null)}${lines}</view>`;
 }).join('');
 if(definitions.size)body+=`<propertyDefinitions>${[...definitions].map(([key,id])=>`<propertyDefinition identifier="${id}" type="string">${tag('name',key)}</propertyDefinition>`).join('')}</propertyDefinitions>`;
 if(viewXml)body+=`<views><diagrams>${viewXml}</diagrams></views>`;
 for(const key of ['customizationProfiles','viewpoints','assets'])for(const item of state[key]??[])losses.push(`${item.id}: ${key} не представимы стандартным полем Exchange и не экспортируются.`);
 const xml=`<?xml version="1.0" encoding="UTF-8"?>\n<model xmlns="${EXCHANGE_NAMESPACE}" xmlns:xsi="${XSI}" xmlns:dc="${DC}" identifier="${state.project.id}" xsi:schemaLocation="${EXCHANGE_NAMESPACE} arkita-exchange.xsd">${body}</model>\n`;safeXmlText(xml);
 return {bytes:new TextEncoder().encode(xml),losses:[...new Set(losses)],version:EXCHANGE_VERSION};
}

function reader(bytes,DOMParser) {
 if(typeof DOMParser!=='function')fail('XML parser недоступен.');const xml=safeXmlText(bytes),doc=new DOMParser().parseFromString(xml,'application/xml');if(doc.querySelector('parsererror'))throw xmlFailure('XML_SYNTAX','XML не является корректным документом.');
 const consumed=new WeakSet(),attrs=new WeakMap(),losses=[defaultNotice],root=doc.documentElement;
 const children=(node,name,ns=node.namespaceURI)=>{const result=[...node.children].filter(n=>n.localName===name&&n.namespaceURI===ns);for(const n of result)consumed.add(n);return result;};
 const attr=(node,name,ns=null)=>{const a=ns?node.getAttributeNodeNS(ns,name):node.getAttributeNode(name);if(a){let set=attrs.get(node);if(!set)attrs.set(node,set=new Set());set.add(a);return a.value;}return '';};
 const txt=node=>{consumed.add(node);for(const child of node.children)fail(`Текст ${node.localName} содержит неизвестную разметку ${child.localName}.`);if(attr(node,'lang',XML))losses.push('Метки xml:lang не хранятся в native модели; текст выбранного языка сохранён.');attr(node,'space',XML);return node.textContent;};
 function finish(){function walk(node,path){for(const a of node.attributes)if(a.namespaceURI!=='http://www.w3.org/2000/xmlns/'&&!attrs.get(node)?.has(a))losses.push(`${path}/@${a.name}: атрибут не перенесён (${a.value.slice(0,160)}).`);for(const child of node.children){const p=`${path}/${child.localName}`;if(!consumed.has(child))losses.push(`${p}: неподдержанный узел и его содержимое не перенесены (${child.textContent.slice(0,160)}).`);walk(child,p);}}walk(root,root.localName);return [...new Set(losses)];}
 consumed.add(root);return{root,children,attr,txt,losses,finish};
}
/** The caller must first validate these exact bytes with validateExchangeXml. Conversion independently validates the native graph. */
export function importExchangeXml(bytes,{DOMParser,language:preferred=''}={}) {
 language(preferred);const r=reader(bytes,DOMParser),{root,children,attr,txt,losses}=r;if(root.localName!=='model'||root.namespaceURI!==EXCHANGE_NAMESPACE)fail('Ожидается Open Group Exchange XML namespace 3.0 (закреплённая XSD 3.1), не .archimate.');
 const state=createProject('Импорт Exchange'),ids=new Map(),refs=new Map();attr(root,'schemaLocation',XSI);
 function identity(node,prefix){const old=attr(node,'identifier');if(!old||ids.has(old))fail(`Пустой или повторный XML identifier: ${old}.`);const id=new RegExp(`^${prefix}-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`).test(old)?old:newId(prefix);ids.set(old,id);return id;}
 function label(node,key){
  const candidates=children(node,key),exact=candidates.find(n=>n.getAttributeNS(XML,'lang')===preferred),chosen=exact??candidates[0];
  if(preferred&&candidates.length&&!exact)losses.push(`${attr(node,'identifier')||node.localName}/${key}: запрошенный язык ${preferred} отсутствует; выбран ${chosen.getAttributeNS(XML,'lang')||'(без языка)'}.`);
  for(const item of candidates){const value=txt(item);if(item!==chosen)losses.push(`${attr(node,'identifier')||node.localName}/${key}: дополнительный язык ${item.getAttributeNS(XML,'lang')||'(без языка)'} не перенесён: ${value.slice(0,160)}.`);}
  return chosen?chosen.textContent:'';
 }
 const defs=new Map();for(const list of children(root,'propertyDefinitions'))for(const p of children(list,'propertyDefinition')){const id=attr(p,'identifier');if(!id||defs.has(id))fail(`Повторный propertyDefinition ${id}.`);const type=attr(p,'type');if(type!=='string')losses.push(`${id}: тип свойства ${type} переносится как текст.`);defs.set(id,label(p,'name'));}
 function properties(node){const rows=[];for(const ps of children(node,'properties'))for(const p of children(ps,'property')){const id=attr(p,'propertyDefinitionRef');if(!defs.has(id))fail(`Неизвестное определение свойства ${id}.`);const values=children(p,'value');for(const value of values)rows.push({key:defs.get(id),value:txt(value)});}return rows;}
 const metadata=node=>({name:label(node,'name'),documentation:label(node,'documentation'),properties:properties(node)});
 Object.assign(state.project,{id:identity(root,'prj'),...metadata(root)});
 for(const m of children(root,'metadata')){for(const info of [m,...children(m,'schemaInfo')]){for(const key of ['schema','schemaversion'])for(const n of children(info,key))txt(n);for(const n of [...info.children].filter(n=>n.namespaceURI===DC)){children(info,n.localName,DC);state.project.properties.push({key:`dc:${n.localName}`,value:txt(n)});losses.push(`Dublin Core ${n.localName} сохранён как свойство dc:${n.localName}; native модель не имеет отдельного блока DC.`);}}}
 for(const list of children(root,'elements'))for(const node of children(list,'element')){const type=attr(node,'type',XSI).split(':').at(-1),junction=['AndJunction','OrJunction'].includes(type),id=identity(node,junction?'jct':'el');const item={id,type:junction?type:importedType(type,losses,id),...metadata(node)};state[junction?'junctions':'elements'].push(item);refs.set(attr(node,'identifier'),{kind:junction?'junction':'element',id});}
 const relNodes=children(root,'relationships').flatMap(n=>children(n,'relationship'));for(const n of relNodes){const id=identity(n,'rel');refs.set(attr(n,'identifier'),{kind:'relationship',id});}
 for(const n of relNodes){let type=attr(n,'type',XSI).split(':').at(-1);if(!relations.has(type))fail(`Неизвестный тип отношения ${type}.`);if(type==='Access'){const access=attr(n,'accessType')||'Access';if(!['Access','Read','Write','ReadWrite'].includes(access))fail(`Неизвестный Access ${access}.`);type=access==='Access'?'Access':`${access}Access`;}if(type==='Association'&&['true','1'].includes(attr(n,'isDirected')))type='DirectedAssociation';if(type==='Influence'){const modifier=attr(n,'modifier');if(modifier)fail(`Influence modifier ${modifier} не представим в текущей Arkita 4 без потери смысла.`);}const source=refs.get(attr(n,'source')),target=refs.get(attr(n,'target'));if(!source||!target)fail('Отношение ссылается на неизвестный концепт.');const {name,...rest}=metadata(n);state.relationships.push({id:ids.get(attr(n,'identifier')),type,source,target,label:name,...rest});}
 function style(node){const result={};for(const s of children(node,'style')){const width=attr(s,'lineWidth');if(width)result.strokeWidth=Number(width);for(const [tag,key]of [['lineColor','stroke'],['fillColor','fill'],['color','textColor']])for(const c of children(s,tag)){result[key]='#'+['r','g','b'].map(ch=>Number(attr(c,ch)).toString(16).padStart(2,'0')).join('');const alpha=attr(c,'a');if(alpha){if(key==='fill')result.fillOpacity=Number(alpha)/100;else if(Number(alpha)!==100)losses.push(`${key}: alpha ${alpha} не перенесён.`);}}for(const font of children(s,'font')){const name=attr(font,'name'),size=attr(font,'size'),weight=attr(font,'style');if(name)result.fontFamily=name;if(size)result.fontSize=Number(size);if(weight){if(['plain','bold'].includes(weight))result.fontWeight=weight==='plain'?'normal':weight;else losses.push(`Стиль шрифта ${weight} не переносится.`);}for(const c of children(font,'color'))result.textColor='#'+['r','g','b'].map(ch=>Number(attr(c,ch)).toString(16).padStart(2,'0')).join('');}}return result;}
 for(const views of children(root,'views'))for(const diagrams of children(views,'diagrams'))for(const node of children(diagrams,'view')){
  const viewType=attr(node,'type',XSI);if(viewType.split(':').at(-1)!=='Diagram')fail(`Неизвестный вид ${viewType}.`);const id=identity(node,'view'),entry={view:{id,...metadata(node)},occurrences:[],connections:[],visualNodes:[],visualConnectors:[]},drawings=new Map();refs.set(attr(node,'identifier'),{kind:'view',id});state.views.push(entry);
  function nodes(parent,parentRef=null){for(const [siblingIndex,n] of children(parent,'node').entries()){const type=attr(n,'type',XSI).split(':').at(-1);if(!['Element','Label','Container'].includes(type))fail(`Неподдержанный узел вида ${type}.`);const bounds={x:Number(attr(n,'x')),y:Number(attr(n,'y')),width:Number(attr(n,'w')),height:Number(attr(n,'h'))},base={id:identity(n,type==='Element'?'occ':'vnd'),bounds,parent:parentRef,zIndex:siblingIndex,style:style(n)},ref={kind:type==='Element'?'occurrence':'visualNode',id:base.id};drawings.set(attr(n,'identifier'),ref);if(type==='Element'){const concept=refs.get(attr(n,'elementRef'));if(!concept||concept.kind==='relationship'||concept.kind==='view')fail('Узел вида ссылается на неизвестный элемент.');entry.occurrences.push({...base,concept});}else{const name=label(n,'label'),documentation=label(n,'documentation');entry.visualNodes.push({...base,kind:type==='Container'?'group':'note',name,documentation,properties:[],...(type==='Label'?{text:name}:{})});}nodes(n,ref);}}
  nodes(node);
  for(const c of children(node,'connection')){const type=attr(c,'type',XSI).split(':').at(-1);if(type!=='Relationship'&&type!=='NestingRelationship'){losses.push(`${attr(c,'identifier')}: визуальная линия ${type} не переносится.`);continue;}const source=drawings.get(attr(c,'source')),target=drawings.get(attr(c,'target')),relationship=refs.get(attr(c,'relationshipRef'));if(source?.kind!=='occurrence'||target?.kind!=='occurrence'||relationship?.kind!=='relationship')fail('Связь вида требует известных вхождений и семантического отношения.');entry.connections.push({id:identity(c,'conn'),relationshipId:relationship.id,source,target,style:style(c),routePoints:children(c,'bendpoint').map(p=>({kind:'bend',point:{x:Number(attr(p,'x')),y:Number(attr(p,'y'))}})),labelPosition:null});}
 }
 function folderItems(parent,parentId=null){for(const n of children(parent,'item')){const refId=attr(n,'identifierRef');if(refId){const ref=refs.get(refId);if(!ref)fail(`Организация ссылается на неизвестный объект ${refId}.`);if(!parentId)losses.push(`${refId}: ссылка в корне организации не имеет папки и не переносится.`);else state.folders.find(f=>f.id===parentId).members.push(ref);continue;}const old=attr(n,'identifier'),id=old?identity(n,'fld'):newId('fld');state.folders.push({id,name:label(n,'label'),documentation:label(n,'documentation'),properties:[],parentFolderId:parentId,members:[]});folderItems(n,id);}}
 for(const n of children(root,'organizations'))folderItems(n);
 validateProject(state);checkImportedRelationships(createProject('Empty'),state);
 return {snapshot:state,losses:r.finish(),ids:Object.fromEntries(ids),version:EXCHANGE_VERSION};
}
export { reader as readXmlTree, importedType as importLegacyElementType, defaultNotice as EXCHANGE_NOTICE };
