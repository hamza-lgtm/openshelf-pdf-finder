import dns from 'node:dns';
import nodeNet from 'node:net';
import path from 'node:path';
import { app, BrowserWindow, net, shell } from 'electron';
import { DownloadManager } from '../core/download/downloadManager';
import { FetchHttpClient } from '../core/http/httpClient';
import { SearchOrchestrator } from '../core/search/searchOrchestrator';
import { createDefaultSourceRegistry } from '../core/sources';
import { registerIpcHandlers } from './ipcHandlers';
import { SettingsStore } from './settingsStore';

// Prefer IPv4 and disable Happy Eyeballs 250ms timeouts on NAT64/high-latency networks.
dns.setDefaultResultOrder('ipv4first');
if (typeof nodeNet.setDefaultAutoSelectFamily === 'function') {
  nodeNet.setDefaultAutoSelectFamily(false);
}

let mainWindow: BrowserWindow | null = null;

function createWindow(): void {
  const iconPath = path.join(__dirname, '../../build/icon.png');
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: 'OpenShelf PDF Finder',
    icon: iconPath,
    backgroundColor: '#f7f4ee',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  // Never navigate inside the desktop shell for external links.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        void shell.openExternal(parsed.toString());
      }
    } catch {
      // Ignore malformed URLs.
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  // Use Chromium's native Windows network/TLS stack via electron.net.fetch
  const httpClient = new FetchHttpClient((input, init) => net.fetch(input, init));
  let settingsStore: SettingsStore;

  const registry = createDefaultSourceRegistry(httpClient, {
    getOpenAlexApiKey: () => settingsStore?.get().openAlexApiKey || '',
    getGitHubToken: () => settingsStore?.get().githubToken || '',
    getGoogleBooksApiKey: () => settingsStore?.get().googleBooksApiKey || '',
    getCoreApiKey: () => settingsStore?.get().coreApiKey || '',
    getBhlApiKey: () => settingsStore?.get().bhlApiKey || '',
    getContactEmail: () => settingsStore?.get().contactEmail || ''
  });

  const defaultDownloadDir = path.join(app.getPath('downloads'), 'OpenShelf Books');
  const defaultSourceIds = registry
    .getDescriptors()
    .filter((s) => s.defaultEnabled)
    .map((s) => s.id);

  settingsStore = new SettingsStore(app.getPath('userData'), defaultDownloadDir, defaultSourceIds);

  const orchestrator = new SearchOrchestrator(registry, httpClient, {
    perSourceTimeoutMs: 12000,
    defaultMaxResults: 12
  });

  const downloadManager = new DownloadManager(
    httpClient,
    registry,
    () => settingsStore.get().downloadDir
  );

  registerIpcHandlers({
    getMainWindow: () => mainWindow,
    registry,
    orchestrator,
    downloadManager,
    settingsStore
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
