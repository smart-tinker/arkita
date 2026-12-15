export function installCanvasPaneWindow({ document, window, pane, onStatus = () => {} }) {
  const subscriptions = { document: [], documentBoth: [], window: [], visualViewport: [] };
  let popup = null, placeholder = null, restoreFocus = null, observer = null, pageHide = null, returning = false;

  const livePopup = () => popup && !popup.closed ? popup : null;
  const activeWindow = () => livePopup() || window;
  const activeDocument = () => livePopup()?.document || document;
  const targetFor = (kind, type = '') => {
    if (kind === 'document') return activeDocument();
    if (kind === 'documentBoth') return type === 'pagehide' || !livePopup() ? [document] : [document, livePopup().document];
    if (kind === 'visualViewport') return activeWindow().visualViewport;
    return activeWindow();
  };
  const capture = options => typeof options === 'boolean' ? options : Boolean(options?.capture);

  function detachRecord(record) {
    for (const target of record.targets) target.removeEventListener(record.type, record.wrapped, record.capture);
    record.targets = [];
  }
  function removeRecord(record) {
    detachRecord(record);
    record.signal?.removeEventListener('abort', record.abort);
    const list = subscriptions[record.kind], index = list.indexOf(record);
    if (index >= 0) list.splice(index, 1);
  }
  function attachRecord(record) {
    const found = targetFor(record.kind, record.type);
    const targets = Array.isArray(found) ? found : found ? [found] : [];
    if (!targets.length || record.signal?.aborted) return;
    record.targets = targets;
    for (const target of targets) target.addEventListener(record.type, record.wrapped, { capture: record.capture, passive: record.passive });
  }
  function add(kind, type, listener, options) {
    const list = subscriptions[kind], captureValue = capture(options);
    if (list.some(item => item.type === type && item.listener === listener && item.capture === captureValue)) return;
    const settings = typeof options === 'boolean' ? { capture: options } : options || {};
    const record = { kind, type, listener, capture: captureValue, passive: Boolean(settings.passive), signal: settings.signal,
      targets: [], abort: null, wrapped: null };
    record.wrapped = function (event) {
      if (settings.once) removeRecord(record);
      return typeof listener === 'function' ? listener.call(this, event) : listener.handleEvent(event);
    };
    if (record.signal?.aborted) return;
    list.push(record);
    attachRecord(record);
    if (record.signal) {
      record.abort = () => removeRecord(record);
      record.signal.addEventListener('abort', record.abort, { once: true });
    }
  }
  function remove(kind, type, listener, options) {
    const captureValue = capture(options);
    const record = [...subscriptions[kind]].reverse().find(item =>
      item.type === type && item.listener === listener && item.capture === captureValue);
    if (record) removeRecord(record);
  }
  function switchTargets(next) {
    for (const records of Object.values(subscriptions)) for (const record of records) detachRecord(record);
    popup = next;
    for (const records of Object.values(subscriptions)) for (const record of records) attachRecord(record);
  }

  const documentBridge = new Proxy(Object.create(null), {
    get(_target, key) {
      if (key === 'addEventListener') return (type, listener, options) => add('document', type, listener, options);
      if (key === 'removeEventListener') return (type, listener, options) => remove('document', type, listener, options);
      if (key === 'getElementById') return id => { const active = activeDocument(); return active.getElementById(id) || (active === document ? null : document.getElementById(id)); };
      if (key === 'querySelector') return selector => { const active = activeDocument(); return active.querySelector(selector) || (active === document ? null : document.querySelector(selector)); };
      if (key === 'querySelectorAll') return selector => { const active = activeDocument(), matches = active.querySelectorAll(selector); return matches.length || active === document ? matches : document.querySelectorAll(selector); };
      const current = activeDocument(), value = Reflect.get(current, key, current);
      return typeof value === 'function'
        ? (...args) => { const active = activeDocument(); return Reflect.get(active, key, active).apply(active, args); }
        : value;
    }
  });
  const viewportBridge = new Proxy(Object.create(null), {
    get(_target, key) {
      if (key === 'addEventListener') return (type, listener, options) => add('visualViewport', type, listener, options);
      if (key === 'removeEventListener') return (type, listener, options) => remove('visualViewport', type, listener, options);
      const current = activeWindow().visualViewport;
      if (!current) return undefined;
      const value = Reflect.get(current, key, current);
      return typeof value === 'function' ? value.bind(current) : value;
    }
  });
  const windowBridge = new Proxy(Object.create(null), {
    get(_target, key) {
      if (key === 'document') return documentBridge;
      if (key === 'visualViewport') return activeWindow().visualViewport ? viewportBridge : undefined;
      if (key === 'addEventListener') return (type, listener, options) => add('window', type, listener, options);
      if (key === 'removeEventListener') return (type, listener, options) => remove('window', type, listener, options);
      if (key === 'schemkaDesktop') return window.schemkaDesktop;
      const current = activeWindow();
      const timerHost = ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame'].includes(key) ? window : current;
      const value = Reflect.get(timerHost, key, timerHost);
      return typeof value === 'function' && !Object.hasOwn(value, 'prototype') ? value.bind(timerHost) : value;
    }
  });

  function syncPresentation(target = livePopup()?.document) {
    if (!target) return;
    for (const [source, destination] of [[document.documentElement, target.documentElement], [document.body, target.body]]) {
      for (const attribute of [...destination.attributes]) destination.removeAttribute(attribute.name);
      for (const attribute of [...source.attributes]) {
        if (attribute.name === 'style') {
          for (const property of source.style) destination.style.setProperty(property, source.style.getPropertyValue(property), source.style.getPropertyPriority(property));
        } else destination.setAttribute(attribute.name, attribute.value);
      }
    }
    target.body.classList.add('canvas-pane-window');
  }
  function updateControls(detached) {
    pane.querySelector('#canvas-detach').hidden = detached;
    pane.querySelector('#canvas-return').hidden = !detached;
    document.getElementById('canvas-detach-menu').hidden = detached;
    document.getElementById('canvas-return-menu').hidden = !detached;
  }
  function focus(target) {
    if (target?.isConnected && !target.matches(':disabled,[hidden],[inert]') && target.getClientRects().length) {
      target.focus({ preventScroll: true });
      return;
    }
    pane.querySelector('#canvas')?.focus({ preventScroll: true });
  }
  function openOwnerDialog(id, open) {
    const child = livePopup();
    const origin = child?.document.hasFocus() && pane.contains(child.document.activeElement) ? child.document.activeElement : null;
    if (!origin) return open();
    window.focus();
    open();
    document.getElementById(id)?.addEventListener('close', () => {
      window.focus();
      livePopup()?.focus();
      focus(origin);
    }, { once: true });
  }
  function returnToOwner(closePopup = false) {
    if (!popup || returning) return;
    returning = true;
    const child = popup;
    child.removeEventListener('pagehide', pageHide, true);
    observer?.disconnect(); observer = null;
    if (placeholder?.isConnected) placeholder.replaceWith(pane);
    switchTargets(null);
    placeholder = null; pageHide = null;
    const focusTarget = restoreFocus;
    restoreFocus = null;
    updateControls(false);
    if (closePopup && !child.closed) child.close();
    window.focus();
    focus(focusTarget);
    onStatus('Полотно возвращено в основное окно.', 'info');
    returning = false;
  }
  function detach() {
    const existing = livePopup();
    if (existing) { existing.focus(); return; }
    const focused = document.activeElement;
    const home = pane.parentNode, nextSibling = pane.nextSibling;
    const child = window.open('about:blank', 'arkita-canvas-pane', 'width=1100,height=760');
    if (!child) { onStatus('Не удалось открыть отдельное окно полотна.', 'error'); return; }
    restoreFocus = pane.contains(focused) || focused?.id === 'canvas-detach-menu' ? focused : pane.querySelector('#canvas-detach');
    try {
      child.document.title = 'Arkita — полотно';
      for (const link of document.querySelectorAll('link[rel="stylesheet"]')) {
        const copy = child.document.createElement('link');
        copy.rel = 'stylesheet'; copy.href = new URL(link.href, window.location.href).href;
        child.document.head.append(copy);
      }
      child.document.documentElement.lang = document.documentElement.lang;
      const host = child.document.createElement('main');
      host.className = 'canvas-pane-window-host';
      child.document.body.className = 'canvas-pane-window';
      child.document.body.append(host);
      placeholder = document.createElement('section');
      placeholder.id = 'canvas-pane-placeholder';
      placeholder.className = 'canvas-panel-placeholder';
      placeholder.setAttribute('aria-labelledby', 'canvas-pane-placeholder-title');
      const title = document.createElement('h2');
      title.id = 'canvas-pane-placeholder-title';
      title.textContent = 'Полотно открыто в отдельном окне';
      const description = document.createElement('p');
      description.textContent = 'Выбор, активный вид и изменения модели остаются общими.';
      const back = document.createElement('button');
      back.type = 'button'; back.textContent = 'Вернуть полотно';
      back.addEventListener('click', () => returnToOwner(true));
      placeholder.append(title, description, back);
      pane.before(placeholder);
      host.append(pane);
      switchTargets(child);
      updateControls(true);
      syncPresentation(child.document);
      observer = new window.MutationObserver(() => syncPresentation(child.document));
      observer.observe(document.documentElement, { attributes: true });
      observer.observe(document.body, { attributes: true });
      pageHide = () => returnToOwner(false);
      // Rehome the pane before window-scoped pagehide listeners dispose its state.
      child.addEventListener('pagehide', pageHide, { once: true, capture: true });
      focus(pane.querySelector('#canvas'));
      onStatus('Полотно открыто в отдельном окне.', 'info');
    } catch (error) {
      observer?.disconnect(); observer = null;
      if (pageHide) child.removeEventListener('pagehide', pageHide, true);
      if (placeholder?.isConnected) placeholder.replaceWith(pane);
      else if (pane.ownerDocument !== document && home?.isConnected) home.insertBefore(pane, nextSibling);
      switchTargets(null);
      placeholder = null; pageHide = null; restoreFocus = null;
      updateControls(false);
      if (!child.closed) child.close();
      window.focus();
      focus(focused);
      onStatus(`Не удалось отделить полотно: ${error.message}`, 'error');
    }
  }

  function listenDocumentBoth(type, listener, options) { add('documentBoth', type, listener, options); }
  document.getElementById('canvas-detach').addEventListener('click', detach);
  document.getElementById('canvas-detach-menu').addEventListener('click', detach);
  document.getElementById('canvas-return-menu').addEventListener('click', () => returnToOwner(true));
  pane.querySelector('#canvas-return').addEventListener('click', () => returnToOwner(true));
  updateControls(false);
  return { document: documentBridge, window: windowBridge, listenDocumentBoth, openOwnerDialog, detach,
    get detached() { return Boolean(livePopup()); } };
}
