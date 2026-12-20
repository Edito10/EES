const { app, BrowserWindow, Menu, shell } = require('electron');
const path = require('path');

const APP_URL =
  process.env.EDWARDS_ESCALE_STUDENT_URL ||
  'https://ais-pre-5iiewzkf3jbfuirn7lxtml-499343651546.europe-west3.run.app/student/';

const AUTH_HOSTS = new Set([
  'accounts.google.com',
  'hip-quill-wm2sj.firebaseapp.com',
  'apis.google.com',
  'ssl.gstatic.com',
]);

let mainWindow = null;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function isSameAppOrAuth(targetUrl) {
  try {
    const parsed = new URL(targetUrl);
    const base = new URL(APP_URL);
    if (parsed.origin === base.origin) return true;
    if (AUTH_HOSTS.has(parsed.hostname)) return true;
    if (parsed.hostname.endsWith('.firebaseapp.com')) return true;
    if (parsed.hostname.endsWith('.google.com')) return true;
    return false;
  } catch {
    return false;
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 960,
    minHeight: 640,
    title: 'EDWARDS ESCALE',
    backgroundColor: '#09090E',
    icon: path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    autoHideMenuBar: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSameAppOrAuth(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          backgroundColor: '#09090E',
          autoHideMenuBar: true,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        },
      };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isSameAppOrAuth(url)) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  mainWindow.loadURL(APP_URL);

  const menu = Menu.buildFromTemplate([
    {
      label: 'App',
      submenu: [
        { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => mainWindow.reload() },
        { label: 'Open in Browser', click: () => shell.openExternal(APP_URL) },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
  ]);
  Menu.setApplicationMenu(menu);
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
