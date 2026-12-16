export function installExtensionsUI({ document, window, desktop, openDialog, onCatalog, blocked, status }) {
  const available = typeof desktop?.extensionsList === 'function';
  const $ = id => document.getElementById(id);
  const dialog = $('extensions-dialog'), list = $('extensions-list'), message = $('extensions-message');
  const detail = $('extensions-detail'), actions = $('extensions-actions');
  let catalog = null, mode = 'list', pending = null, busy = false, sequence = 0, disposed = false;
  const button = (label, action, disabled = false, key = label) => {
    const el = document.createElement('button'); el.type = 'button'; el.textContent = label; el.disabled = disabled; el.dataset.focusKey = key;
    el.addEventListener('click', action); return el;
  };
  const paragraph = text => { const el = document.createElement('p'); el.textContent = text; return el; };
  const say = text => { message.textContent = text; };
  async function call(method, ...args) {
    const result = await desktop[method](...args);
    if (!result || result.status === 'error') throw Error(result?.message || 'Не удалось выполнить действие.');
    return result;
  }
  function accept(result) {
    catalog = { revision: result.revision, entries: result.entries };
    onCatalog(catalog.entries);
  }
  function render() {
    const focusKey = dialog.contains(document.activeElement) ? document.activeElement?.dataset.focusKey : null;
    list.replaceChildren(); detail.replaceChildren(); actions.replaceChildren();
    list.hidden = mode !== 'list'; detail.hidden = mode === 'list';
    if (mode === 'list') {
      if (!catalog) { const item = document.createElement('li'); item.textContent = 'Каталог недоступен.'; list.append(item); }
      else if (!catalog.entries.length) { const item = document.createElement('li'); item.textContent = 'Локальных расширений пока нет.'; list.append(item); }
      for (const entry of catalog?.entries || []) {
        const item = document.createElement('li');
        item.append(paragraph(entry.manifest.name + ' · ' + entry.manifest.packageVersion + ' · ' + entry.manifest.id),
          paragraph(entry.manifest.description));
        if (!entry.compatibility.compatible) item.append(paragraph('Несовместимо с текущей версией Arkita.'));
        item.append(button('Удалить…', () => { pending = { id: entry.manifest.id, name: entry.manifest.name, revision: catalog.revision }; mode = 'remove'; say('Подтвердите удаление.'); render(); focusAction(); }, busy, 'remove:' + entry.manifest.id));
        list.append(item);
      }
      actions.append(button('Выбрать файл…', choose, busy || !available || !catalog));
    } else if (mode === 'preview') {
      const m = pending.manifest;
      detail.append(paragraph(m.name + ' · ' + m.packageVersion + ' · ' + m.id), paragraph(m.description),
        paragraph('Arkita: от ' + m.editor.min + ' до ' + m.editor.maxExclusive + ' (не включая). ' +
          (pending.compatibility.compatible ? 'Совместимо.' : 'Несовместимо: ' + pending.compatibility.reason)),
        paragraph('Возможности: ' + m.capabilities.join(', ')));
      const cards = document.createElement('ul');
      for (const card of m.contribution.cards) {
        const li = document.createElement('li'), title = document.createElement('strong'), body = paragraph(card.text);
        title.textContent = card.title; body.className = 'documentation-text'; li.append(title, body); cards.append(li);
      }
      detail.append(cards);
      if (!pending.token) detail.append(paragraph(pending.duplicate ? 'Расширение с этим ID уже установлено.' : pending.full ? 'Каталог заполнен.' : 'Версия Arkita несовместима.'));
      actions.append(button('Установить', () => commit('extensionsInstall', pending.token), busy || !pending.token),
        button('Отмена', reset, busy));
    } else {
      detail.append(paragraph('Удалить «' + pending.name + '» из локального каталога?'));
      actions.append(button('Удалить', () => commit('extensionsRemove', pending.id, pending.revision), busy), button('Отмена', reset, busy));
    }
    actions.append(button('Закрыть', () => dialog.close(), busy));
    if (focusKey) [...dialog.querySelectorAll('[data-focus-key]')].find(el => el.dataset.focusKey === focusKey && !el.disabled)?.focus();
  }
  function focusAction() { const target = mode !== 'list' ? actions.querySelector('[data-focus-key="Отмена"]') : actions.querySelector('button:not(:disabled)'); target?.focus(); }
  function reset() { mode = 'list'; pending = null; say('Действие отменено.'); render(); focusAction(); }
  async function refresh() {
    if (!available || disposed) return;
    const n = ++sequence;
    try {
      const result = await call('extensionsList');
      if (n !== sequence || disposed) return;
      if (catalog && catalog.revision !== result.revision && mode !== 'list') {
        mode = 'list'; pending = null; say('Каталог изменился. Повторите выбор.');
      }
      accept(result); render();
    } catch (error) { if (n === sequence && !disposed) { say(error.message); render(); } }
  }
  async function choose() {
    if (busy) return;
    busy = true; render(); say('Выберите файл расширения.');
    try {
      const result = await call('extensionsPreview');
      if (result.cancelled) say('Выбор файла отменён.');
      else { pending = result; mode = 'preview'; say('Проверьте расширение перед установкой.'); }
    } catch (error) { say(error.message); }
    finally { busy = false; render(); focusAction(); }
  }
  async function commit(method, ...args) {
    if (busy) return;
    busy = true; ++sequence; render();
    try {
      const result = await call(method, ...args);
      ++sequence; accept(result); say(method === 'extensionsInstall' ? 'Расширение установлено. Перезапуск не нужен.' : 'Расширение удалено. Перезапуск не нужен.');
    } catch (error) { say(error.message); }
    finally { busy = false; mode = 'list'; pending = null; render(); focusAction(); void refresh(); }
  }
  $('extensions-button').addEventListener('click', () => {
    if (busy) return;
    if (blocked()) { status('Завершите или отмените текущую правку перед этой командой.', 'blocking'); return; }
    mode = 'list'; pending = null; say(available ? '' : 'Управление расширениями доступно в настольной Arkita.');
    openDialog('extensions-dialog'); render(); void refresh();
  });
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  dialog.addEventListener('close', () => { mode = 'list'; pending = null; });
  const unsubscribe = desktop?.onExtensionsChanged?.(() => { void refresh(); });
  window.addEventListener('pagehide', () => { disposed = true; ++sequence; unsubscribe?.(); }, { once: true });
  void refresh();
}
