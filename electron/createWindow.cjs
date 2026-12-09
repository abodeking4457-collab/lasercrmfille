'use strict';

const path = require('path');
const { app, BrowserWindow, Menu, shell, ipcMain } = require('electron');

function startDesktopApp(options) {
  const mode = options.mode === 'employee' ? 'employee' : 'admin';
  const isAdmin = mode === 'admin';

  const appTitle = isAdmin
    ? 'LASER CRM Admin — نظام إدارة ورشة ومطبعة الليزر'
    : 'LASER CRM Employee — تطبيق الموظف';

  const htmlFile = isAdmin ? 'admin.html' : 'employee.html';

  // Ensure each app has its own isolated userData directory if both are run on the same PC
  app.setName(isAdmin ? 'LASER CRM Admin' : 'LASER CRM Employee');

  const gotSingleInstanceLock = app.requestSingleInstanceLock();
  if (!gotSingleInstanceLock) {
    app.quit();
    return;
  }

  let mainWindow = null;
  let adminServer = null;
  let serverStartupError = null;

  async function ensureAdminServer() {
    if (!isAdmin) return;
    try {
      const { startAdminServer } = require('./server.cjs');
      adminServer = await startAdminServer({
        userDataDir: app.getPath('userData'),
        port: Number(process.env.LASER_CRM_PORT || 3000),
      });
    } catch (err) {
      serverStartupError = err ? String(err.message || err) : 'Unknown server error';
      console.error('[LASER CRM Admin] Failed to start embedded server:', err);
    }
  }

  function createMainWindow() {
    const serverPort = adminServer ? adminServer.port : Number(process.env.LASER_CRM_PORT || 3000);
    mainWindow = new BrowserWindow({
      width: isAdmin ? 1366 : 1200,
      height: isAdmin ? 860 : 820,
      minWidth: isAdmin ? 1024 : 960,
      minHeight: 640,
      title: appTitle,
      backgroundColor: '#f4f6fb',
      autoHideMenuBar: true,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        additionalArguments: [`--laser-mode=${mode}`, `--laser-server-port=${serverPort}`],
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });

    Menu.setApplicationMenu(null);

    const entryPath = path.join(__dirname, '..', htmlFile);
    mainWindow.loadFile(entryPath, { query: { app: mode } });

    mainWindow.once('ready-to-show', () => {
      if (!mainWindow) return;
      mainWindow.show();
      if (isAdmin) {
        mainWindow.maximize();
      }
    });

    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('http://') || url.startsWith('https://')) {
        shell.openExternal(url);
      }
      return { action: 'deny' };
    });

    mainWindow.on('closed', () => {
      mainWindow = null;
    });
  }

  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    if (isAdmin) {
      await ensureAdminServer();
      ipcMain.handle('desktop:get-server-info', () => {
        if (adminServer) {
          return adminServer.getInfo();
        }
        return {
          running: false,
          port: Number(process.env.LASER_CRM_PORT || 3000),
          localUrl: '',
          lanAddresses: [],
          lanUrls: [],
          dbFilePath: path.join(app.getPath('userData'), 'database.json'),
          connectedEmployees: [],
          error: serverStartupError || 'تعذر تشغيل الخادم المحلي',
        };
      });
    } else {
      ipcMain.handle('desktop:get-server-info', () => null);
    }

    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });

  app.on('before-quit', () => {
    if (adminServer) {
      void adminServer.close();
      adminServer = null;
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}

module.exports = { startDesktopApp };
