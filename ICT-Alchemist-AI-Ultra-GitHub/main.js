/* ============================================================================
 * ICT x Alchemist — Electron Desktop Main Process
 * Automatically starts the local Node server (chart + TradingView webhook
 * + Gemini AI Ultra proxy) inside the desktop app.
 * ============================================================================ */

const { app, BrowserWindow, shell } = require('electron');
const { startServer, PORT } = require('./server.js');

let mainWindow = null;
let localServer = null;

async function createWindow() {
  if (!localServer) {
    try {
      localServer = await startServer(PORT);
    } catch (_) {
      // Fallback: if port 8080 is already busy, reuse ephemeral port
      localServer = await startServer(0);
    }
  }

  const addr = localServer.address();
  const activePort = addr && typeof addr === 'object' ? addr.port : PORT;
  const appUrl = `http://127.0.0.1:${activePort}`;

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 860,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: '#070a0f',
    title: 'ICT x Alchemist — AI Ultra Chart',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  mainWindow.loadURL(appUrl);

  // Open external links (twelvedata.com, aistudio.google.com) in default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      if (!url.startsWith(appUrl)) {
        shell.openExternal(url);
        return { action: 'deny' };
      }
    }
    return { action: 'allow' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (localServer) {
    try {
      localServer.close();
    } catch (_) {}
    localServer = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (mainWindow === null) createWindow();
});
