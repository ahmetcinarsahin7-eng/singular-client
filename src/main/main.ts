import { app, BrowserWindow, dialog, ipcMain, safeStorage, shell } from 'electron';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { isNovaMethod } from '../shared/api';
import { NovaService } from '../core/service';
import type { SecretCipher } from '../core/store';
import { NovaError } from '../core/util';

const isDev = !app.isPackaged;

// %APPDATA%\SingularClient on Windows.
app.setName('SingularClient');
app.setPath('userData', join(app.getPath('appData'), 'SingularClient'));
if (process.platform === 'win32') app.setAppUserModelId('net.singularclient.launcher');

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

/** Tokens are encrypted with the OS keystore (DPAPI on Windows). Nothing is stored if that is unavailable. */
const cipher: SecretCipher = {
  get secure() { return safeStorage.isEncryptionAvailable(); },
  encrypt(plain) {
    if (!safeStorage.isEncryptionAvailable()) throw new NovaError('NO_KEYSTORE', 'İşletim sistemi şifreleme servisi kullanılamıyor; hesap güvenli saklanamaz.');
    return safeStorage.encryptString(plain).toString('base64');
  },
  decrypt(b64) {
    return safeStorage.decryptString(Buffer.from(b64, 'base64'));
  },
};

let win: BrowserWindow | null = null;
let service: NovaService;

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: '#07040d',
    title: 'SINGULAR CLIENT',
    icon: join(__dirname, '..', '..', 'assets', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#07040d', symbolColor: '#c4b5fd', height: 36 },
    show: false,
    webPreferences: {
      preload: join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  win.once('ready-to-show', () => win?.show());
  // Never navigate the app window away; open links in the user's browser.
  win.webContents.setWindowOpenHandler(({ url }: { url: string }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e: { preventDefault(): void }) => e.preventDefault());
  void win.loadFile(join(__dirname, '..', 'renderer', 'index.html'));
  if (isDev && process.env.SINGULAR_DEVTOOLS) win.webContents.openDevTools({ mode: 'detach' });
}

app.on('second-instance', () => {
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
});

app.whenReady().then(async () => {
  service = new NovaService({
    dataDir: app.getPath('userData'),
    cipher,
    host: {
      appVersion: app.getVersion(),
      openPath: async (p) => { const err = await shell.openPath(p); if (err) throw new NovaError('OPEN_PATH', err); },
      openExternal: (url) => shell.openExternal(url),
      // Install the downloaded update. On Windows, run the one-click installer and quit so
      // it can replace the app in place. On macOS, open the .dmg for the user to drag the
      // app into Applications (unsigned build can't self-replace).
      installUpdate: async (installerPath: string) => {
        if (process.platform === 'darwin') {
          await shell.openPath(installerPath);
          setTimeout(() => app.quit(), 1200);
          return;
        }
        const child = spawn(installerPath, ['--updated'], { detached: true, stdio: 'ignore' });
        child.unref();
        setTimeout(() => app.quit(), 800);
      },
      pickFile: async (filters: { name: string; extensions: string[] }[]) => {
        const r = await dialog.showOpenDialog(win ?? undefined as any, { properties: ['openFile'], filters });
        return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
      },
    },
  });
  await service.init();

  ipcMain.handle('nova:rpc', async (_e: unknown, method: unknown, args: unknown) => {
    if (!isNovaMethod(method) || !Array.isArray(args)) return { ok: false, error: { code: 'BAD_CALL', message: 'Geçersiz çağrı.' } };
    try {
      service.checkAccess(method);
      const value = await (service[method] as (...a: unknown[]) => Promise<unknown>).apply(service, args);
      return { ok: true, value };
    } catch (e: any) {
      return { ok: false, error: { code: e?.code ?? 'ERROR', message: e?.message ?? String(e) } };
    }
  });

  service.events.on((event) => {
    win?.webContents.send('nova:event', event);
    if (event.type === 'game-state' && event.state === 'running' && service.store.get().settings.closeLauncherOnLaunch) win?.minimize();
  });

  createWindow();
});

app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => service?.dispose());
