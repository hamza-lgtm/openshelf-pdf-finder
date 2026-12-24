import { contextBridge, ipcRenderer } from 'electron';
import {
  AppSettings,
  BookResult,
  DownloadStartRequest,
  DownloadTask,
  OpenShelfApi,
  SearchQuery
} from '../shared/types';

const api: OpenShelfApi = {
  listSources: () => ipcRenderer.invoke('sources:list'),
  executeSearch: (query: SearchQuery) => ipcRenderer.invoke('search:execute', query),
  cancelSearch: () => ipcRenderer.invoke('search:cancel'),
  inspectBook: (book: BookResult) => ipcRenderer.invoke('book:inspect', book),
  startDownload: (req: DownloadStartRequest) => ipcRenderer.invoke('download:start', req),
  cancelDownload: (id: string) => ipcRenderer.invoke('download:cancel', id),
  retryDownload: (id: string) => ipcRenderer.invoke('download:retry', id),
  removeDownload: (id: string) => ipcRenderer.invoke('download:remove', id),
  clearCompletedDownloads: () => ipcRenderer.invoke('download:clearCompleted'),
  listDownloads: () => ipcRenderer.invoke('download:list'),
  onDownloadUpdated: (callback: (tasks: DownloadTask[]) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, tasks: DownloadTask[]) => {
      callback(tasks);
    };
    ipcRenderer.on('download:updated', handler);
    return () => {
      ipcRenderer.removeListener('download:updated', handler);
    };
  },
  selectFolder: (defaultPath?: string) => ipcRenderer.invoke('dialog:selectFolder', defaultPath),
  openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),
  openPath: (filePath: string) => ipcRenderer.invoke('shell:openPath', filePath),
  showInFolder: (filePath: string) => ipcRenderer.invoke('shell:showInFolder', filePath),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch: Partial<AppSettings>) => ipcRenderer.invoke('settings:update', patch)
};

contextBridge.exposeInMainWorld('openshelf', api);
