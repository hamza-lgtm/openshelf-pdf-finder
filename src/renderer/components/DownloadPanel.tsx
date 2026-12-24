import React from 'react';
import {
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  RotateCcw,
  Trash2,
  X
} from 'lucide-react';
import { formatBytes, formatSpeed } from '../../shared/formatters';
import { DownloadTask } from '../../shared/types';

interface DownloadPanelProps {
  tasks: DownloadTask[];
  downloadDir: string;
  onSelectFolder: () => void;
  onCancel: (id: string) => void;
  onRetry: (id: string) => void;
  onRemove: (id: string) => void;
  onClearCompleted: () => void;
  onOpenPath: (filePath: string) => void;
  onShowInFolder: (filePath: string) => void;
  onOpenExternal: (url: string) => void;
}

function statusPillClass(status: DownloadTask['status']): string {
  switch (status) {
    case 'completed':
      return 'pill ok';
    case 'failed':
      return 'pill err';
    case 'cancelled':
      return 'pill warn';
    case 'downloading':
    case 'resolving':
    case 'verifying':
      return 'pill accent';
    default:
      return 'pill';
  }
}

function statusLabel(status: DownloadTask['status']): string {
  switch (status) {
    case 'queued':
      return 'Queued';
    case 'resolving':
      return 'Resolving PDF link...';
    case 'downloading':
      return 'Downloading';
    case 'verifying':
      return 'Verifying PDF...';
    case 'completed':
      return 'Completed';
    case 'failed':
      return 'Failed';
    case 'cancelled':
      return 'Cancelled';
  }
}

export const DownloadPanel: React.FC<DownloadPanelProps> = ({
  tasks,
  downloadDir,
  onSelectFolder,
  onCancel,
  onRetry,
  onRemove,
  onClearCompleted,
  onOpenPath,
  onShowInFolder,
  onOpenExternal
}) => {
  const hasClearable = tasks.some(
    (t) => t.status === 'completed' || t.status === 'cancelled'
  );

  return (
    <div className="downloads-container">
      <div className="results-header">
        <div className="results-summary">
          <h2 className="results-title">Downloads</h2>
          <span className="pill">{tasks.length} items</span>
        </div>
        {hasClearable && (
          <button type="button" className="btn sm" onClick={onClearCompleted}>
            <Trash2 size={13} />
            Clear finished
          </button>
        )}
      </div>

      <div className="folder-bar">
        <div className="folder-bar-path">
          <FolderOpen size={18} style={{ color: 'var(--accent)', flexShrink: 0 }} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 11, color: 'var(--text-faint)', fontWeight: 600 }}>
              Destination folder
            </div>
            <code title={downloadDir}>{downloadDir}</code>
          </div>
        </div>
        <button type="button" className="btn sm" onClick={onSelectFolder}>
          Change Folder
        </button>
      </div>

      {tasks.length === 0 ? (
        <div className="empty-state" style={{ paddingTop: 60 }}>
          <div className="empty-icon">
            <Download size={28} />
          </div>
          <h3 className="empty-title">No downloads yet</h3>
          <p className="empty-desc">
            Search for a book, inspect its details, and click <strong>Download PDF</strong> to save
            it straight to your chosen folder with automatic PDF integrity verification.
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {tasks.map((task) => {
            const isActive =
              task.status === 'queued' ||
              task.status === 'resolving' ||
              task.status === 'downloading' ||
              task.status === 'verifying';
            const percent =
              task.totalBytes && task.totalBytes > 0
                ? Math.min(100, Math.round((task.downloadedBytes / task.totalBytes) * 100))
                : undefined;

            return (
              <div key={task.id} className="download-card">
                <div className="download-card-top">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <h3 className="download-title">{task.title}</h3>
                    <div className="download-sub">
                      {task.authors.length > 0 ? `${task.authors.slice(0, 2).join(', ')} · ` : ''}
                      {task.sourceName} · {task.fileName}
                    </div>
                  </div>
                  <span className={statusPillClass(task.status)}>
                    {statusLabel(task.status)}
                    {task.status === 'downloading' && percent !== undefined ? ` ${percent}%` : ''}
                  </span>
                </div>

                <div className="progress-track">
                  <div
                    className={`progress-fill ${
                      task.status === 'completed'
                        ? 'completed'
                        : task.status === 'failed'
                          ? 'failed'
                          : isActive && percent === undefined
                            ? 'indeterminate'
                            : ''
                    }`}
                    style={
                      task.status === 'completed'
                        ? { width: '100%' }
                        : percent !== undefined
                          ? { width: `${percent}%` }
                          : undefined
                    }
                  />
                </div>

                <div className="download-stats">
                  <span>
                    {formatBytes(task.downloadedBytes)}
                    {task.totalBytes ? ` / ${formatBytes(task.totalBytes)}` : ''}
                  </span>
                  <span>
                    {task.status === 'downloading' && task.speedBytesPerSec > 0
                      ? formatSpeed(task.speedBytesPerSec)
                      : task.destinationDir}
                  </span>
                </div>

                {task.error && task.status === 'failed' && (
                  <div className="download-error-box">{task.error}</div>
                )}

                <div className="download-actions">
                  {isActive && (
                    <button type="button" className="btn sm danger" onClick={() => onCancel(task.id)}>
                      <X size={13} />
                      Cancel
                    </button>
                  )}
                  {task.status === 'completed' && task.filePath && (
                    <>
                      <button
                        type="button"
                        className="btn sm primary"
                        onClick={() => onOpenPath(task.filePath!)}
                      >
                        <FileText size={13} />
                        Open {task.fileName.toLowerCase().endsWith('.epub') ? 'EPUB' : 'PDF'}
                      </button>
                      <button
                        type="button"
                        className="btn sm"
                        onClick={() => onShowInFolder(task.filePath!)}
                      >
                        <FolderOpen size={13} />
                        Show in Folder
                      </button>
                    </>
                  )}
                  {(task.status === 'failed' || task.status === 'cancelled') && (
                    <>
                      <button type="button" className="btn sm primary" onClick={() => onRetry(task.id)}>
                        <RotateCcw size={13} />
                        Retry
                      </button>
                      <button
                        type="button"
                        className="btn sm"
                        onClick={() => onOpenExternal(task.sourceUrl)}
                      >
                        <ExternalLink size={13} />
                        Open Source Page
                      </button>
                    </>
                  )}
                  {!isActive && (
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() => onRemove(task.id)}
                      style={{ marginLeft: 'auto' }}
                    >
                      <Trash2 size={13} />
                      Remove
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
