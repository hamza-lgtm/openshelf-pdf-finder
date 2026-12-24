import { BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { AppSettings, BookResult, DownloadStartRequest, DownloadTask, SearchQuery } from '../shared/types';
import { DownloadManager } from '../core/download/downloadManager';
import { SearchOrchestrator } from '../core/search/searchOrchestrator';
import { SourceRegistry } from '../core/sources/SourceRegistry';
import { SettingsStore } from './settingsStore';

export interface IpcContext {
  getMainWindow: () => BrowserWindow | null;
  registry: SourceRegistry;
  orchestrator: SearchOrchestrator;
  downloadManager: DownloadManager;
  settingsStore: SettingsStore;
}

export function registerIpcHandlers(ctx: IpcContext): void {
  let activeSearchController: AbortController | null = null;

  const onDownloadUpdated = (tasks: DownloadTask[]) => {
    const win = ctx.getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('download:updated', tasks);
    }
  };
  ctx.downloadManager.on('updated', onDownloadUpdated);

  ipcMain.handle('sources:list', () => {
    return ctx.registry.getDescriptors();
  });

  ipcMain.handle('search:execute', async (_event, query: SearchQuery) => {
    if (activeSearchController) {
      activeSearchController.abort();
    }
    activeSearchController = new AbortController();
    const controller = activeSearchController;
    try {
      return await ctx.orchestrator.search(query, controller.signal);
    } finally {
      if (activeSearchController === controller) {
        activeSearchController = null;
      }
    }
  });

  ipcMain.handle('search:cancel', () => {
    if (activeSearchController) {
      activeSearchController.abort();
      activeSearchController = null;
    }
  });

  ipcMain.handle('book:inspect', async (_event, book: BookResult) => {
    return await ctx.orchestrator.inspectBook(book);
  });

  ipcMain.handle('download:start', async (_event, req: DownloadStartRequest) => {
    return await ctx.downloadManager.startDownload(req);
  });

  ipcMain.handle('download:cancel', (_event, id: string) => {
    ctx.downloadManager.cancelDownload(id);
  });

  ipcMain.handle('download:retry', async (_event, id: string) => {
    return await ctx.downloadManager.retryDownload(id);
  });

  ipcMain.handle('download:remove', (_event, id: string) => {
    ctx.downloadManager.removeDownload(id);
  });

  ipcMain.handle('download:clearCompleted', () => {
    ctx.downloadManager.clearCompleted();
  });

  ipcMain.handle('download:list', () => {
    return ctx.downloadManager.getTasks();
  });

  ipcMain.handle('dialog:selectFolder', async (_event, defaultPath?: string) => {
    const win = ctx.getMainWindow();
    const result = win
      ? await dialog.showOpenDialog(win, {
          title: 'Choose PDF Download Folder',
          defaultPath: defaultPath || ctx.settingsStore.get().downloadDir,
          properties: ['openDirectory', 'createDirectory']
        })
      : await dialog.showOpenDialog({
          title: 'Choose PDF Download Folder',
          defaultPath: defaultPath || ctx.settingsStore.get().downloadDir,
          properties: ['openDirectory', 'createDirectory']
        });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  });

  ipcMain.handle('shell:openExternal', async (_event, url: string) => {
    if (typeof url !== 'string') return;
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        await shell.openExternal(parsed.toString());
      }
    } catch {
      // Ignore invalid URLs.
    }
  });

  ipcMain.handle('shell:openPath', async (_event, filePath: string) => {
    if (typeof filePath !== 'string' || !filePath) return 'Invalid path';
    return await shell.openPath(filePath);
  });

  ipcMain.handle('shell:showInFolder', (_event, filePath: string) => {
    if (typeof filePath !== 'string' || !filePath) return;
    shell.showItemInFolder(filePath);
  });

  ipcMain.handle('settings:get', () => {
    return ctx.settingsStore.get();
  });

  ipcMain.handle('settings:update', (_event, patch: Partial<AppSettings>) => {
    return ctx.settingsStore.update(patch);
  });
}
