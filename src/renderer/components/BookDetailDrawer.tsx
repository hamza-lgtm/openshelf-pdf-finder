import React from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  Loader2,
  AlertCircle,
  X
} from 'lucide-react';
import { formatBytes } from '../../shared/formatters';
import { AlternateSource, BookResult, InspectBookResult } from '../../shared/types';
import { BookCover } from './BookCover';

interface BookDetailDrawerProps {
  book: BookResult;
  inspection: InspectBookResult | null;
  inspecting: boolean;
  downloadDir: string;
  onClose: () => void;
  onDownload: (book: BookResult, customAlt?: AlternateSource) => void;
  onChooseFolder: () => void;
  onOpenExternal: (url: string) => void;
}

export const BookDetailDrawer: React.FC<BookDetailDrawerProps> = ({
  book,
  inspection,
  inspecting,
  downloadDir,
  onClose,
  onDownload,
  onChooseFolder,
  onOpenExternal
}) => {
  const displayBook = inspection?.book ?? book;
  const isLandingOnly = displayBook.downloadUrlType === 'landing-page';

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <h2>Book Details</h2>
          <button type="button" className="search-clear-btn" onClick={onClose} title="Close">
            <X size={18} />
          </button>
        </div>

        <div className="drawer-body">
          <div className="drawer-hero">
            <BookCover
              coverUrl={displayBook.coverUrl}
              title={displayBook.title}
              sourceName={displayBook.sourceName}
              size="lg"
            />
            <div className="drawer-hero-info">
              <h3 className="drawer-book-title">{displayBook.title}</h3>
              <div className="drawer-authors">
                {displayBook.authors.length > 0
                  ? displayBook.authors.join(', ')
                  : 'Unknown author'}
              </div>
              <div className="book-meta-row" style={{ marginTop: 6 }}>
                <span className="pill accent">{displayBook.format}</span>
                {displayBook.publishedYear && (
                  <span className="pill">{displayBook.publishedYear}</span>
                )}
                {displayBook.downloadUrlType === 'direct-pdf' && (
                  <span className="pill ok">Direct {displayBook.format}</span>
                )}
                {displayBook.downloadUrlType === 'resolvable' && (
                  <span className="pill accent">Resolvable {displayBook.format}</span>
                )}
                {displayBook.downloadUrlType === 'landing-page' && (
                  <span className="pill warn">Landing page</span>
                )}
              </div>
              {inspecting && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--accent)', marginTop: 6 }}>
                  <Loader2 size={13} className="spinner" />
                  Checking PDF link and file size...
                </div>
              )}
              {!inspecting && inspection && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, marginTop: 6 }}>
                  {inspection.reachable ? (
                    <>
                      <CheckCircle2 size={14} style={{ color: 'var(--ok)' }} />
                      <span style={{ color: 'var(--ok)', fontWeight: 600 }}>
                        Link verified ({inspection.statusCode || 200})
                      </span>
                    </>
                  ) : (
                    <>
                      <AlertCircle size={14} style={{ color: 'var(--warn)' }} />
                      <span style={{ color: 'var(--warn)' }}>
                        {inspection.error || 'Could not verify link directly'}
                      </span>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="meta-grid">
            <div>
              <div className="meta-cell-label">Primary Source</div>
              <div className="meta-cell-value">{displayBook.sourceName}</div>
            </div>
            <div>
              <div className="meta-cell-label">File Size</div>
              <div className="meta-cell-value">
                {displayBook.fileSizeBytes
                  ? formatBytes(displayBook.fileSizeBytes)
                  : inspecting
                    ? 'Checking...'
                    : 'Unknown'}
              </div>
            </div>
            <div>
              <div className="meta-cell-label">ISBN-13</div>
              <div className="meta-cell-value">{displayBook.isbn13 || '—'}</div>
            </div>
            <div>
              <div className="meta-cell-label">ISBN-10</div>
              <div className="meta-cell-value">{displayBook.isbn10 || '—'}</div>
            </div>
            <div>
              <div className="meta-cell-label">License</div>
              <div className="meta-cell-value">{displayBook.license || 'Open / Public Domain'}</div>
            </div>
            <div>
              <div className="meta-cell-label">Language</div>
              <div className="meta-cell-value">{displayBook.language || '—'}</div>
            </div>
            {displayBook.identifiers.doi && (
              <div style={{ gridColumn: 'span 2' }}>
                <div className="meta-cell-label">DOI</div>
                <div className="meta-cell-value">{displayBook.identifiers.doi}</div>
              </div>
            )}
            {displayBook.identifiers.arxivId && (
              <div>
                <div className="meta-cell-label">arXiv ID</div>
                <div className="meta-cell-value">{displayBook.identifiers.arxivId}</div>
              </div>
            )}
            {displayBook.identifiers.iaId && (
              <div>
                <div className="meta-cell-label">Internet Archive ID</div>
                <div className="meta-cell-value">{displayBook.identifiers.iaId}</div>
              </div>
            )}
          </div>

          {displayBook.description && (
            <div>
              <div className="meta-cell-label" style={{ marginBottom: 6 }}>
                Description
              </div>
              <p className="drawer-description">
                {displayBook.description.length > 700
                  ? `${displayBook.description.slice(0, 700)}...`
                  : displayBook.description}
              </p>
            </div>
          )}

          {displayBook.downloadUrl && (
            <div>
              <div className="meta-cell-label" style={{ marginBottom: 6 }}>
                Download URL
              </div>
              <div className="url-box">{displayBook.downloadUrl}</div>
            </div>
          )}

          {displayBook.alternateSources.length > 0 && (
            <div>
              <div className="meta-cell-label" style={{ marginBottom: 8 }}>
                Alternate Free Sources ({displayBook.alternateSources.length})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {displayBook.alternateSources.map((alt, i) => (
                  <div key={`${alt.sourceId}-${i}`} className="alt-source-card">
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 600, fontSize: 12.5 }}>{alt.sourceName}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-faint)' }}>
                        {alt.downloadUrlType === 'direct-pdf'
                          ? `Direct ${alt.format || 'PDF'}`
                          : alt.downloadUrlType === 'resolvable'
                            ? `Resolvable ${alt.format || 'PDF'}`
                            : 'Web page'}
                        {alt.fileSizeBytes ? ` · ${formatBytes(alt.fileSizeBytes)}` : ''}
                      </div>
                    </div>
                    {alt.downloadUrl && alt.downloadUrlType === 'direct-pdf' ? (
                      <button
                        type="button"
                        className="btn sm"
                        onClick={() => onDownload(displayBook, alt)}
                      >
                        <Download size={12} />
                        {alt.format || 'PDF'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn sm"
                        onClick={() => onOpenExternal(alt.downloadUrl || alt.sourceUrl)}
                      >
                        <ExternalLink size={12} />
                        Open
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="drawer-footer">
          <div className="drawer-dest-row">
            <span className="drawer-dest-path" title={downloadDir}>
              Save to: {downloadDir}
            </span>
            <button type="button" className="link-btn" onClick={onChooseFolder}>
              Change
            </button>
          </div>
          <div className="drawer-actions">
            <button
              type="button"
              className="btn"
              onClick={() => onOpenExternal(displayBook.sourceUrl)}
            >
              <ExternalLink size={14} />
              Source Page
            </button>
            {isLandingOnly ? (
              <button
                type="button"
                className="btn warm flex1"
                onClick={() => onOpenExternal(displayBook.downloadUrl || displayBook.sourceUrl)}
              >
                <FolderOpen size={14} />
                Open Download Page
              </button>
            ) : (
              <button
                type="button"
                className="btn primary flex1"
                onClick={() => onDownload(displayBook)}
              >
                <Download size={14} />
                Download {displayBook.format}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
