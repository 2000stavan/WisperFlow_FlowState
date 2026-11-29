'use strict';
/**
 * Lekhak exam kiosk (TASKS 9.3): a thin Electron shell that opens only the Lekhak server, full screen.
 * It adds no UI of its own; the exam page is the same web app students use in a browser.
 *
 *   LEKHAK_URL=https://lekhak.school.in npm start      (default http://localhost:8787)
 *
 * The invigilator leaves with Ctrl+Alt+Shift+Q.
 */
const { app, BrowserWindow, dialog, session } = require('electron');
const { originOf, allowNavigation, allowPermission, blockedKey, isInvigilatorExit } = require('./policy.cjs');

const START = new URL('/join', process.env.LEKHAK_URL || 'http://localhost:8787').toString();
/** LEKHAK_SMOKE=1: a hidden window loads Lekhak, tries to leave it, prints what happened and quits (for tests). */
const SMOKE = process.env.LEKHAK_SMOKE === '1';
const ORIGIN = originOf(START);
let leaving = false;

function createWindow() {
  const win = new BrowserWindow({
    kiosk: !SMOKE,
    fullscreen: !SMOKE,
    show: !SMOKE,
    autoHideMenuBar: true,
    backgroundColor: '#ffffff',
    title: 'Lekhak',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: false,
      spellcheck: false, // a spell checker would mark (and suggest) words: not allowed in an exam
    },
  });
  win.setMenu(null);

  // Only Lekhak's own pages; links elsewhere and new windows go nowhere.
  win.webContents.on('will-navigate', (event, url) => {
    if (!allowNavigation(ORIGIN, url)) event.preventDefault();
  });
  win.webContents.on('will-redirect', (event, url) => {
    if (!allowNavigation(ORIGIN, url)) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (isInvigilatorExit(input)) {
      event.preventDefault();
      leaving = true;
      app.quit();
      return;
    }
    if (blockedKey(input)) event.preventDefault();
  });

  // Closing the window (or the operating system asking) needs the invigilator.
  win.on('close', (event) => {
    if (!leaving) event.preventDefault();
  });

  // If the server can't be reached, say so and keep trying, rather than showing a browser error page.
  win.webContents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return; // -3: aborted by our own navigation guard
    win.loadURL(
      'data:text/html;charset=utf-8,' +
        encodeURIComponent(
          `<!doctype html><title>Lekhak</title><body style="font:20px system-ui;padding:48px">` +
            `<h1>Lekhak can't reach the exam server</h1><p>${ORIGIN} (${description}). Trying again every 5 seconds…</p>` +
            `<script>setTimeout(() => location.replace(${JSON.stringify(url || START)}), 5000)</script>`,
        ),
    );
  });

  win.loadURL(START);
  if (SMOKE) smokeTest(win);
}

function smokeTest(win) {
  win.webContents.once('did-finish-load', async () => {
    const page = win.webContents;
    const report = { loaded: page.getURL(), title: page.getTitle() };
    report.newWindow = await page.executeJavaScript("String(window.open('https://example.com'))");
    await page.executeJavaScript("location.href = 'https://example.com/'; 1");
    await new Promise((r) => setTimeout(r, 1500));
    report.afterLeaving = page.getURL();
    report.microphone = await page.executeJavaScript(
      "navigator.mediaDevices.getUserMedia({audio: true}).then((s) => { s.getTracks().forEach((t) => t.stop()); return 'granted'; }, (e) => 'refused: ' + e.name)",
    );
    report.camera = await page.executeJavaScript(
      "navigator.mediaDevices.getUserMedia({video: true}).then(() => 'granted', (e) => 'refused: ' + e.name)",
    );
    report.spellcheck = page.session.getSpellCheckerLanguages ? 'off (webPreferences.spellcheck=false)' : 'n/a';
    console.log('LEKHAK_SMOKE ' + JSON.stringify(report));
    leaving = true;
    app.quit();
  });
}

app.whenReady().then(() => {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
    callback(allowPermission(ORIGIN, permission, details.requestingUrl || webContents.getURL(), details));
  });
  ses.setPermissionCheckHandler((_webContents, permission, requestingOrigin) =>
    allowPermission(ORIGIN, permission, requestingOrigin, { mediaTypes: ['audio'] }),
  );
  ses.on('will-download', (event) => event.preventDefault()); // answer sheets are the teacher's, not the kiosk's

  createWindow();
});

app.on('window-all-closed', () => app.quit());

process.on('uncaughtException', (err) => {
  dialog.showErrorBox('Lekhak kiosk', String(err && err.message ? err.message : err));
});
