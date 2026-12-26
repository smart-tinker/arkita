import { randomUUID } from 'node:crypto';
import { buildPrintDocument } from '../schemka-model-io/src/print-layout.js';

const reportPdfOptions = {
  printBackground: true,
  preferCSSPageSize: true,
  margins: { top: 0, bottom: 0, left: 0, right: 0 },
  scale: 1,
};
const reportLimit = 64 * 1024 * 1024;
const reportUrlPattern = /^schemka:\/\/report\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const reportHeaders = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; script-src 'none'; style-src 'unsafe-inline' data:; img-src data:; font-src data:; connect-src 'none'; media-src data:; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'",
};

function reportResponse(body = null, status = 404) {
  return new Response(body, { status, headers: reportHeaders });
}

function hiddenPrintWindow(BrowserWindow, session, owner) {
  const window = new BrowserWindow({
    show: false,
    parent: owner,
    width: 900,
    height: 1100,
    webPreferences: {
      session,
      javascript: false,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      navigateOnDragDrop: false,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  for (const name of ['will-navigate', 'will-frame-navigate', 'will-redirect', 'will-attach-webview']) {
    window.webContents.on(name, event => event.preventDefault());
  }
  return window;
}

export function createPrintService({ BrowserWindow, session, reportSession }) {
  const reportBodies = new Map();
  const blockedRequests = { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*', 'file://*/*'] };
  let closed = false;
  const reportHandler = request => {
    if (closed || request.method !== 'GET' || typeof request.url !== 'string' || !reportUrlPattern.test(request.url)) return reportResponse();
    const body = reportBodies.get(request.url);
    return body ? reportResponse(body, 200) : reportResponse();
  };
  const denyRequest = (_details, callback) => callback({ cancel: true });
  reportSession.protocol.handle('schemka', reportHandler);
  reportSession.webRequest.onBeforeRequest(blockedRequests, denyRequest);

  const print = async (owner, svg, options, pdf = false, current = () => {}) => {
    const { html, layout } = buildPrintDocument(svg, options);
    const window = hiddenPrintWindow(BrowserWindow, session, owner);
    try {
      await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
      if (owner.isDestroyed()) return { status: 'cancelled' };
      current();
      if (pdf) {
        const bytes = await window.webContents.printToPDF(reportPdfOptions);
        if (!bytes.length || bytes.length > reportLimit) throw Error('PDF превышает 64 MiB.');
        return { status: 'prepared', bytes, pages: layout.pages, columns: layout.columns, rows: layout.rows };
      }
      return await new Promise(resolve => window.webContents.print({
        silent: false,
        printBackground: true,
        margins: { marginType: 'none' },
        pageSize: {
          width: Math.round(layout.pageWidthMm * 1000),
          height: Math.round(layout.pageHeightMm * 1000),
        },
        scaleFactor: 100,
      }, (success, reason) => resolve(
        success ? { status: 'printed', pages: layout.pages, columns: layout.columns, rows: layout.rows }
          : /cancel/i.test(reason || '') ? { status: 'cancelled' }
            : { status: 'error', code: 'PRINT_FAILED', message: reason || 'Печать не выполнена.' },
      )));
    } finally {
      if (!window.isDestroyed()) window.destroy();
    }
  };

  Object.defineProperty(print, 'reportPdf', {
    value: async (owner, html, current = () => {}) => {
      if (closed) throw Object.assign(Error('Экспорт PDF недоступен после закрытия приложения.'), { code: 'PRINT_UNAVAILABLE' });
      if (typeof html !== 'string' || !html.length || Buffer.byteLength(html, 'utf8') > reportLimit) {
        throw Object.assign(Error('Размер HTML-отчёта недопустим.'), { code: 'EXTERNAL_SIZE' });
      }
      const body = Buffer.from(html, 'utf8');
      if (body.toString('utf8') !== html) throw Object.assign(Error('Текст HTML-отчёта некорректен.'), { code: 'REPORT_HTML' });
      const url = `schemka://report/${randomUUID()}`;
      reportBodies.set(url, body);
      let window;
      try {
        window = hiddenPrintWindow(BrowserWindow, reportSession, owner);
        await window.loadURL(url);
        if (owner.isDestroyed()) return { status: 'cancelled' };
        current();
        const bytes = await window.webContents.printToPDF(reportPdfOptions);
        if (!bytes.length || bytes.length > reportLimit) throw Object.assign(Error('PDF превышает 64 MiB.'), { code: 'EXTERNAL_SIZE' });
        current();
        return { status: 'prepared', bytes };
      } finally {
        reportBodies.delete(url);
        if (window && !window.isDestroyed()) window.destroy();
      }
    },
  });

  Object.defineProperty(print, 'close', {
    value: () => {
      if (closed) return;
      closed = true;
      reportBodies.clear();
      try { reportSession.protocol.unhandle('schemka'); } catch { /* Shutdown cleanup is best effort. */ }
      try { reportSession.webRequest.onBeforeRequest(blockedRequests, null); } catch { /* Session is already shutting down. */ }
    },
  });
  return print;
}
