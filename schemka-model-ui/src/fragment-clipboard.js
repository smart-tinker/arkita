import { captureFragment, capturePortableFragment, readPortableFragment, portableFragmentInfo, createStore, DRAWING_COLLECTIONS } from '../../schemka-model-core/src/index.js';
import { serializeFragmentText, deserializeFragmentText } from '../../schemka-model-io/src/fragment-file.js';
import { shortcutKey } from './workbench.js';
import { rasterDimensions, rasterizeViewSvg } from './raster-export.js';

const controls = { 'fragment-paste-default':'paste', 'fragment-copy':'copy', 'fragment-cut':'cut', 'fragment-paste-reuse':'reuse', 'fragment-paste-clone':'clone', 'fragment-copy-image':'image' };
const pointSnap = value => Math.round(value * 10) / 10 || 0;
function origin(fragment) {
  const points = [...fragment.occurrences,...fragment.visualNodes].map(item => item.bounds).concat([...fragment.connections,...fragment.visualConnectors].flatMap(item => [...item.routePoints.map(route => route.point),...(item.labelPosition ? [item.labelPosition] : [])]));
  return { x:points.length ? Math.min(...points.map(point => point.x)) : 0, y:points.length ? Math.min(...points.map(point => point.y)) : 0 };
}
const selectedCreated = created => Object.entries(DRAWING_COLLECTIONS).flatMap(([kind]) => (created[`${kind}Ids`] ?? []).map(id => ({ kind,id })));

/** Local reuse remains exact and stale-checked; portable input always has an explicit clone preview. */
export function installFragmentClipboard({ document, model, session, blocked, perform, render, status, focus, readPastePoint,
  desktop = document.defaultView?.schemkaDesktop, openDialog = id => document.getElementById(id).showModal(), imageSnapshot, rasterizeImage = rasterizeViewSvg, readPasteMode = () => 'reuse', acknowledgementTimeoutMs = 5000 }) {
  const $ = id => document.getElementById(id), node = (tag,text) => { const item = document.createElement(tag); if (text !== undefined) item.textContent = text; return item; };
  const defaultPaste=node('button','Вставить');defaultPaste.id='fragment-paste-default';defaultPaste.type='button';const editMenu=[...document.querySelectorAll('.app-menu')].find(item=>item.querySelector('summary')?.textContent.trim()==='Правка');if(editMenu)editMenu.querySelector('.menu-items').append(defaultPaste);else defaultPaste.hidden=true;if(!editMenu)document.body.append(defaultPaste);
  let clipboard = null, portableBuffer = null, placement = null, pending = null, pendingCutTransfer = null, pendingImage = null, imageAbort = null, lastImageTrigger = null, generation = 0, busy = false, acknowledging = false;
  const cuts = new Map(), dialog = node('dialog'), form = node('form'), heading = node('h2','Вставить переносимую копию'), summary = node('p'), warnings = node('ul'), error = node('p'), cancelButton = node('button','Отмена'), applyButton = node('button','Вставить независимую копию');
  dialog.id = 'fragment-dialog'; dialog.className = 'fragment-dialog'; heading.id = 'fragment-heading'; dialog.setAttribute('aria-labelledby',heading.id); form.id = 'fragment-form'; error.id = 'fragment-error'; error.setAttribute('role','alert'); cancelButton.id = 'fragment-cancel'; cancelButton.type = 'button'; applyButton.id = 'fragment-apply'; applyButton.type = 'submit';
  const actions = node('div'); actions.className = 'dialog-actions'; actions.append(cancelButton,applyButton); form.append(heading,summary,warnings,error,actions); dialog.append(form); document.body.append(dialog);
  const imageDialog=node('dialog'), imageForm=node('form'), imageHeading=node('h2','Копировать диаграмму как изображение'), imageHelp=node('p','Размер в пикселях определяется выбранным масштабом. DPI и масштаб экрана на него не влияют.'), imageScaleLabel=node('label'), imageScaleText=node('span','Масштаб изображения'), imageScale=node('select'), imageDimensions=node('p'), imageError=node('p'), imageCancelButton=node('button','Отмена'), imageCopyButton=node('button','Копировать изображение');
  imageDialog.id='fragment-image-dialog'; imageDialog.className='fragment-dialog fragment-image-dialog'; imageDialog.setAttribute('aria-labelledby','fragment-image-heading'); imageDialog.setAttribute('aria-describedby','fragment-image-help fragment-image-dimensions');
  imageForm.id='fragment-image-form'; imageHeading.id='fragment-image-heading'; imageHelp.id='fragment-image-help'; imageHelp.className='inspector-note';
  imageScale.id='fragment-image-scale'; imageScale.name='scale'; imageScale.setAttribute('aria-describedby','fragment-image-dimensions fragment-image-error');
  for(const [value,label] of [['0.25','25%'],['0.5','50%'],['1','100% · логический размер'],['1.5','150%'],['2','200%'],['4','400%']]){const option=node('option',label);option.value=value;imageScale.append(option);}
  imageScaleLabel.htmlFor=imageScale.id; imageScaleLabel.className='fragment-image-scale-label'; imageScaleLabel.append(imageScaleText,imageScale);
  imageDimensions.id='fragment-image-dimensions'; imageDimensions.className='fragment-image-dimensions'; imageDimensions.setAttribute('role','status'); imageDimensions.setAttribute('aria-live','polite');
  imageError.id='fragment-image-error'; imageError.className='fragment-image-error'; imageError.setAttribute('role','alert');
  imageCancelButton.id='fragment-image-cancel'; imageCancelButton.type='button'; imageCopyButton.id='fragment-image-copy'; imageCopyButton.type='submit';
  const imageActions=node('div'); imageActions.className='dialog-actions'; imageActions.append(imageCancelButton,imageCopyButton);
  imageForm.append(imageHeading,imageHelp,imageScaleLabel,imageDimensions,imageError,imageActions); imageDialog.append(imageForm); document.body.append(imageDialog);
  const capture = () => ({ store:model.store,token:session.documentToken,revision:model.store.revision,viewId:model.viewId,generation });
  const current = request => request && request.store === model.store && request.token === session.documentToken && request.revision === model.store.revision && request.viewId === model.viewId && request.generation === generation;
  const transferCurrent = request => request && request.store === model.store && request.token === session.documentToken && request.revision === model.store.revision;
  function restoreImageFocus(request) {
    const target=request?.focusOrigin, closedMenu=target?.closest?.('details:not([open])');
    if(target?.isConnected&&!target.disabled&&!target.hidden&&!closedMenu){target.focus({preventScroll:true});return;}
    const summaryTarget=target?.closest?.('.app-menu')?.querySelector('summary');
    if(summaryTarget?.isConnected){summaryTarget.focus({preventScroll:true});return;}
    focus();
  }
  function finishImageDialog(request) {
    if(pendingImage!==request)return false;
    pendingImage=null;
    if(imageDialog.open)imageDialog.close();
    restoreImageFocus(request);
    return true;
  }
  function cancel() {
    if(pendingImage?.writeStarted)return false;
    const active=Boolean(pending||busy||dialog.open||pendingImage||imageDialog.open);
    if(pendingImage){const request=pendingImage;imageAbort?.abort();imageAbort=null;pendingImage=null;if(imageDialog.open)imageDialog.close();restoreImageFocus(request);}
    pending=null;busy=false;generation++;
    if(dialog.open)dialog.close();
    return active;
  }
  function currentClipboard() {
    if (clipboard && (clipboard.store !== model.store || clipboard.token !== session.documentToken)) { clipboard = null; placement = null; }
    return clipboard;
  }
  function refresh() {
    const buffer = currentClipboard();
    if (pendingCutTransfer && (pendingCutTransfer.store !== model.store || pendingCutTransfer.token !== session.documentToken ||
        pendingCutTransfer.revision !== model.store.revision)) {
      pendingCutTransfer = null; status('Состояние переноса изменилось после вставки. Перенос не завершён; исходник остаётся.');
    }
    defaultPaste.disabled=!model.view||!(buffer||portableBuffer||desktop?.clipboardReadFragment);defaultPaste.textContent=readPasteMode()==='clone'?'Вставить: независимые концепты':'Вставить: общие концепты';defaultPaste.title='Выбранная семантика вставки. Изменяется в настройках; явные команды общих и независимых копий остаются доступны.';
    if (pending && !current(pending)) { cancel(); status('Модель или представление изменились. Вставка отменена.', 'blocking'); }
    if (pendingImage && !current(pendingImage) && !pendingImage.writeStarted) { cancel(); status('Представление изменилось. Изображение не скопировано.', 'blocking'); }
    if ($('fragment-copy')) $('fragment-copy').disabled = !model.selections.length;
    if ($('fragment-cut')) $('fragment-cut').disabled = !model.selections.length;
    if ($('fragment-paste-reuse')) $('fragment-paste-reuse').disabled = !buffer || !model.view;
    if ($('fragment-paste-clone')) $('fragment-paste-clone').disabled = !model.view || !(buffer || portableBuffer || desktop?.clipboardReadFragment);
    if ($('fragment-copy-image')) $('fragment-copy-image').disabled = !model.view || !imageSnapshot || !desktop?.clipboardWriteImage;
  }
  function placementFor(fragment) {
    if (!placement || placement.viewId !== model.viewId) placement = { viewId:model.viewId,point:readPastePoint(),count:0 };
    const start = origin(fragment), offset = placement.count * 24;
    return { dx:pointSnap(placement.point.x+offset-start.x),dy:pointSnap(placement.point.y+offset-start.y) };
  }
  function finishPaste(result) { placement.count++; model.selectMany(selectedCreated(result.created)); render(); focus(); }
  async function copy(cut) {
    generation++;
    const state = model.store.snapshot, fragment = captureFragment(state,model.viewId,model.selections), portable = capturePortableFragment(state,model.viewId,model.selections), request = capture();
    if (cut) { const check = createStore(state); check.execute({ type:'removeFragment',fragment },check.revision); }
    cuts.clear(); clipboard = { fragment,portable,store:model.store,token:session.documentToken,revision:model.store.revision,cut:cut ? { consumed:false } : null }; portableBuffer = { fragment:portable,cutId:null }; placement = null;
    const buffer = clipboard; refresh();
    status(`${cut ? 'Подготовлен перенос' : 'Скопировано'}: ${fragment.occurrences.length} фигур, ${fragment.connections.length} внутренних связей, ${fragment.visualNodes.length} аннотаций. ${cut ? 'Исходник остаётся до успешной вставки.' : 'Выберите reuse или независимую копию.'}`);
    if (desktop?.clipboardWriteFragment) {
      busy = true;
      let response;
      try { response = await desktop.clipboardWriteFragment({ text:serializeFragmentText(portable),token:request.token,cut }); }
      catch (failure) { if (current(request)) status(`Фрагмент сохранён только в этом окне. Системный буфер недоступен: ${failure.message}`); return; }
      finally { if (request.generation === generation) busy = false; }
      if (response?.status !== 'ok') { if (current(request)) status(`Фрагмент сохранён только в этом окне. Системный буфер недоступен: ${response?.message || response?.reason || 'ошибка записи'}`); return; }
      if (cut && response.cutId && clipboard === buffer && current(request)) { buffer.cut.cutId = response.cutId; portableBuffer.cutId = response.cutId; cuts.set(response.cutId,buffer); }
    }
  }
  function pasteLocal(buffer,action) {
    let committed = false;
    try {
      const moving = buffer.cut && !buffer.cut.consumed, command = { type:moving ? 'moveFragment' : 'pasteFragment',viewId:model.viewId,fragment:buffer.fragment,mode:action,...placementFor(buffer.fragment) };
      if (moving && buffer.revision !== model.store.revision) throw Error('Исходник переноса изменён. Подготовьте вырезание заново.');
      const result = perform(command,moving ? 'Фрагмент перенесён; Undo возвращает обе стороны.' : action === 'reuse' ? 'Вставлены рисунки общих концептов' : 'Вставлена независимая копия фрагмента'); if (!result) return;
      committed = true;
      if (moving) { buffer.cut.consumed = true; if (buffer.cut.cutId) cuts.delete(buffer.cut.cutId); clipboard = null; }
      finishPaste(result);
    } catch (failure) { status(committed ? `Вставка сохранена, но интерфейс не обновлён полностью: ${failure.message}. Не повторяйте вставку; используйте Undo при необходимости.` : `Не выполнено: ${failure.message}`); }
  }
  function showPortable(buffer,request) {
    if (!current(request) || blocked()) { status('Модель изменилась во время чтения. Вставка отменена.', 'blocking'); return; }
    const info = portableFragmentInfo(buffer.fragment), { source:main } = readPortableFragment(buffer.fragment);
    const stage = createStore(model.store.snapshot), result = stage.execute({ type:'pastePortableFragment',viewId:model.viewId,fragment:buffer.fragment,...placementFor(main) },stage.revision);
    summary.textContent = `Модель «${info.projectName}»: объектов ${info.concepts}, отношений ${info.relationships}, аннотаций ${info.drawings.visualNodes}, ресурсов ${info.assets}, профилей ${info.profiles.length}, связанных представлений ${info.referencedViews.length}. Все концепты и ресурсы получат новые ID; совпадения имён не объединяются.`;
    warnings.replaceChildren();
    for (const text of [...info.warnings,...info.profiles.map(name => `Будет скопирован профиль «${name}».`),...info.referencedViews.map(name => `Представление «${name}» будет скопировано целиком.`),...(buffer.cutId ? ['После Apply рисунки появятся в целевой модели, а исходник останется. Сохраните целевую модель явно; удаление исходника будет запрошено только после успешной записи точного состояния. В разных окнах отдельные Undo.'] : [])]) warnings.append(node('li',text));
    error.textContent = ''; openDialog(dialog.id); if (!dialog.open) throw Error('Диалог не открылся.');
    pending = { ...request,files:stage.exportFiles(),created:result.created,cutId:buffer.cutId ?? null }; applyButton.focus();
  }
  async function pastePortable() {
    generation++;
    const request = capture(); busy = true;
    try {
      let buffer = portableBuffer;
      if (desktop?.clipboardReadFragment) {
        const response = await desktop.clipboardReadFragment();
        if (response?.status !== 'ok') throw Error(response?.message || response?.reason || 'Системный буфер недоступен.');
        buffer = { fragment:deserializeFragmentText(response.text),cutId:response.cutId ?? null };
      }
      if (!buffer) throw Error('Сначала скопируйте фрагмент Arkita.');
      if (current(request)) { busy = false; showPortable(buffer,request); }
    } catch (failure) { if (current(request)) status(`Не выполнено: ${failure.message}`); }
    finally { if (request.generation === generation) busy = false; }
  }
  async function pasteConfirmed() {
    const request = pending; if (!current(request) || !dialog.open) { cancel(); status('Модель или представление изменились. Вставка отменена.', 'blocking'); return; }
    let committed = false;
    try {
      const result = perform({ type:'applyProjectSnapshot',files:request.files },'Вставлена переносимая копия фрагмента'); if (!result) return;
      committed = true; pending = null; dialog.close(); finishPaste({ created:request.created });
      if (request.cutId && desktop?.clipboardAcknowledgeCut) {
        const delivered = capture();
        pendingCutTransfer = { cutId:request.cutId, store:delivered.store, token:delivered.token, revision:delivered.revision };
        status(`Вставка применена. Сохраните целевую модель, чтобы завершить перенос; исходник пока остаётся.`);
        refresh();
      } else if (request.cutId) status('Вставлено как копия. Подтверждение переноса недоступно; исходник остаётся.');
    } catch (failure) { if (committed) status(`Вставка применена, но интерфейс не обновлён полностью: ${failure.message}. Проверьте модель; не повторяйте вставку.`); else error.textContent = `Не выполнено: ${failure.message}`; }
  }
  async function afterNativeSave(receipt) {
    const transfer = pendingCutTransfer;
    if (!transfer) return;
    const stayOpen = message => { status(message); refresh(); return { keepOpen:true, message }; };
    pendingCutTransfer = null;
    if (transfer.store !== model.store || transfer.token !== session.documentToken || receipt?.native !== true || receipt.token !== transfer.token ||
        transfer.revision !== model.store.revision || receipt.revision !== transfer.revision || receipt.dirty !== false || session.dirty) {
      return stayOpen('Сохранение не завершило перенос: состояние изменилось после Apply. Исходник оставлен.');
    }
    if (!desktop?.clipboardAcknowledgeCut) return stayOpen('Модель назначения записана, но подтверждение недоступно. Исходник остаётся.');
    const delivered = { store:model.store, token:session.documentToken, revision:model.store.revision }; let timer = null;
    busy = true; acknowledging = true; refresh();
    try {
      const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(Error('истёк срок ожидания')), acknowledgementTimeoutMs); });
      const response = await Promise.race([Promise.resolve().then(() => desktop.clipboardAcknowledgeCut(transfer.cutId,transfer.token)),timeout]);
      if (!transferCurrent(delivered)) return stayOpen('Модель назначения изменилась во время подтверждения. Проверьте обе модели и сохранённые файлы.');
      if (response?.sourceRemoved === null) return stayOpen(response.reason || 'Результат удаления исходника не подтверждён. Проверьте обе модели.');
      if (response?.sourceRemoved !== true) return stayOpen(`Сохранённая вставка осталась копией; исходник ${response?.reason || 'изменился или недоступен'}.`);
      const message = 'Фрагмент перенесён. Вставка и удаление отменяются отдельно в своих окнах.';
      status(message);
      return { keepOpen:false, message };
    } catch (failure) {
      const message = transferCurrent(delivered)
        ? `Модель назначения записана. Результат удаления исходника не подтверждён: ${failure.message}. Проверьте обе модели; не повторяйте вставку.`
        : 'Модель назначения записана. Состояние изменилось во время подтверждения; проверьте обе модели и сохранённые файлы.';
      return stayOpen(message);
    } finally { if (timer !== null) clearTimeout(timer); busy = false; acknowledging = false; refresh(); }
  }
  function updateImagePreview() {
    const request=pendingImage;
    imageDimensions.textContent=''; imageDimensions.removeAttribute('data-width'); imageDimensions.removeAttribute('data-height');
    if(!request?.svg){imageCopyButton.disabled=true;return;}
    try {
      const dimensions=rasterDimensions(request.svg,Number(imageScale.value));
      imageDimensions.textContent=dimensions.width+' × '+dimensions.height+' px'; imageDimensions.dataset.width=String(dimensions.width); imageDimensions.dataset.height=String(dimensions.height);
      imageCopyButton.disabled=busy||request.writeStarted||!desktop?.clipboardWriteImage;
    } catch(failure) {
      imageDimensions.textContent='Размер недоступен'; imageError.textContent=failure.message; imageCopyButton.disabled=true;
    }
  }
  async function copyImage(trigger) {
    if(!model.view)throw Error('Откройте представление для копирования изображения.');
    if(!imageSnapshot||!rasterizeImage||!desktop?.clipboardWriteImage)throw Error('Буфер изображений доступен в приложении Windows.');
    generation++;
    const opener=lastImageTrigger||trigger||document.activeElement;lastImageTrigger=null;
    const request={...capture(),svg:null,focusOrigin:opener,rasterizing:false,writeStarted:false};
    pendingImage=request;busy=true;imageError.textContent='';imageDimensions.textContent='Подготовка снимка…';imageScale.value='1';imageScale.disabled=false;imageCancelButton.disabled=false;imageCopyButton.disabled=true;
    try {
      const svg=await imageSnapshot();
      if(!current(request)||pendingImage!==request)throw Error('Представление изменилось во время подготовки изображения.');
      if(typeof svg!=='string')throw Error('Не удалось получить SVG-снимок представления.');
      request.svg=svg;busy=false;
      openDialog(imageDialog.id);if(!imageDialog.open)throw Error('Диалог масштаба не открылся.');
      updateImagePreview();imageScale.focus();
    } catch(failure) {
      if(pendingImage===request){if(imageDialog.open)finishImageDialog(request);else{pendingImage=null;restoreImageFocus(request);}if(request.generation===generation)status('Не выполнено: '+failure.message);}
    } finally { if(request.generation===generation&&!request.writeStarted)busy=false; }
  }
  async function saveImage() {
    const request=pendingImage;
    if(!request||!imageDialog.open||request.rasterizing||request.writeStarted)return;
    if(!current(request)){cancel();status('Представление изменилось. Изображение не скопировано.','blocking');return;}
    let dimensions;
    try{dimensions=rasterDimensions(request.svg,Number(imageScale.value));}
    catch(failure){imageError.textContent=failure.message;imageCopyButton.disabled=true;return;}
    request.rasterizing=true;busy=true;imageScale.disabled=true;imageCopyButton.disabled=true;imageError.textContent='';
    const controller=new AbortController();imageAbort=controller;
    try {
      const bytes=await rasterizeImage(request.svg,{document,window:document.defaultView,scale:Number(imageScale.value),signal:controller.signal});
      if(pendingImage!==request)return;
      if(!current(request)){cancel();status('Представление изменилось. Изображение не скопировано.','blocking');return;}
      if(!ArrayBuffer.isView(bytes)||bytes.byteLength===0)throw Error('PNG encoder не создал изображение.');
      request.writeStarted=true;imageAbort=null;imageCancelButton.disabled=true;imageScale.disabled=true;imageCopyButton.disabled=true;imageDimensions.textContent=dimensions.width+' × '+dimensions.height+' px · запись в буфер…';
      const response=await desktop.clipboardWriteImage(bytes,request.token), changed=!current(request);
      finishImageDialog(request);
      status(response?.status==='ok'?(changed?'Снимок представления скопирован; модель успела измениться во время записи.':'Изображение представления скопировано в системный буфер.'):'Изображение не скопировано: '+(response?.message||response?.reason||'ошибка записи'));
    } catch(failure) {
      if(pendingImage!==request)return;
      if(request.writeStarted){finishImageDialog(request);status('Изображение не скопировано: '+failure.message);}
      else if(current(request)){request.rasterizing=false;busy=false;imageAbort=null;imageScale.disabled=false;imageCancelButton.disabled=false;imageError.textContent='Не удалось подготовить PNG: '+failure.message;imageCopyButton.disabled=false;}
      else {cancel();status('Представление изменилось. Изображение не скопировано.','blocking');}
    } finally {
      if(imageAbort===controller)imageAbort=null;
      if(request.generation===generation){busy=false;if(pendingImage===request&&!request.writeStarted){request.rasterizing=false;imageScale.disabled=false;imageCancelButton.disabled=false;updateImagePreview();}}
    }
  }
  function run(action,source) {
    if(action==='paste')action=readPasteMode();
    if (blocked() || pending || pendingImage || busy) { status('Завершите или отмените текущую правку перед копированием или вставкой.', 'blocking'); return; }
    try {
      if (action === 'copy' || action === 'cut') { copy(action === 'cut').catch(failure => status(`Не выполнено: ${failure.message}`)); return; }
      if (action === 'image') { copyImage(source).catch(failure => status(`Не выполнено: ${failure.message}`)); return; }
      if (!model.view) { status('Откройте представление для вставки.'); return; }
      const buffer = currentClipboard(); if (buffer) { pasteLocal(buffer,action); return; }
      if (portableBuffer || desktop?.clipboardReadFragment) { pastePortable(); return; }
      refresh(); status('Сначала скопируйте рисунки в этой модели.');
    } catch (failure) { status(`Не выполнено: ${failure.message}`); }
  }
  if (desktop?.onClipboardCutDelivered) desktop.onClipboardCutDelivered(async request => {
    const buffer = cuts.get(request.cutId); cuts.delete(request.cutId); let removed = false, claimed = false, reason = 'изменился или недоступен';
    try {
      claimed = (await desktop.clipboardClaimCut?.(request.cutId,request.sourceToken))?.status === 'ok';
      if (claimed && buffer && !buffer.cut.consumed && buffer.store === model.store && buffer.token === request.sourceToken && buffer.token === session.documentToken && buffer.revision === model.store.revision && !blocked() && !pending && !pendingImage && !busy) {
        const result = perform({ type:'removeFragment',fragment:buffer.fragment },'Исходные рисунки удалены после успешной вставки в другом окне. Undo доступен в этом окне.');
        if (result) { removed = true; buffer.cut.consumed = true; if (clipboard === buffer) clipboard = null; render(); }
      }
    } catch (failure) { reason = failure?.message || 'удаление не выполнено'; }
    try { if (claimed) await desktop.clipboardCompleteCut(request.cutId,request.sourceToken,{ removed,reason:removed ? '' : reason.slice(0,500) }); } catch { /* Destination retains its copy when acknowledgement cannot be delivered. */ }
    if (!removed) status(`Вставлено как копия в другом окне; исходник ${reason}.`); refresh();
  });
  document.addEventListener('click',event=>{const target=event.target.closest?.('[data-command="fragment-copy-image"]');if(target)lastImageTrigger=target;},true);
  for (const [id,action] of Object.entries(controls)) $(id)?.addEventListener('click',event => run(action,event.currentTarget));
  for (const type of ['pointerdown','click']) document.addEventListener(type,event => {
    const button = event.target.closest?.('[data-command],button');
    if (!button || !Object.hasOwn(controls,button.dataset.command || button.id) || !blocked()) return;
    event.preventDefault(); event.stopImmediatePropagation(); status('Завершите или отмените текущую правку перед копированием или вставкой.', 'blocking');
  },true);
  document.addEventListener('keydown',event => {
    if (event.defaultPrevented || event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey) || !event.target.closest?.('#canvas') || event.target.closest('input,textarea,select,[contenteditable="true"]')) return;
    const key = shortcutKey(event); if (!['c','v','x'].includes(key) || key === 'c' && event.shiftKey) return;
    event.preventDefault(); event.stopImmediatePropagation(); run(key === 'c' ? 'copy' : key === 'x' ? 'cut' : event.shiftKey ? 'clone' : 'paste');
  },true);
  cancelButton.addEventListener('click',cancel); dialog.addEventListener('cancel',event => { event.preventDefault(); cancel(); }); form.addEventListener('submit',event => { event.preventDefault(); pasteConfirmed(); });
  imageScale.addEventListener('change',()=>{imageError.textContent='';updateImagePreview();});imageCancelButton.addEventListener('click',cancel);imageDialog.addEventListener('cancel',event=>{event.preventDefault();cancel();});imageForm.addEventListener('submit',event=>{event.preventDefault();saveImage();});
  refresh(); return { refresh,cancel,run,afterNativeSave,get active() { return Boolean(pending || pendingImage || busy); },get acknowledging() { return acknowledging; },get generation() { return generation; } };
}
