import React from 'react';
import { Download, Eye, ExternalLink } from 'lucide-react';
import { formatBytes } from '../../shared/formatters';
import { BookResult } from '../../shared/types';
import { BookCover } from './BookCover';

interface BookListRowProps {
  book: BookResult;
  selected: boolean;
  onInspect: (book: BookResult) => void;
  onDownload: (book: BookResult) => void;
  onOpenExternal: (url: string) => void;
}

export const BookListRow: React.FC<BookListRowProps> = ({
  book,
  selected,
  onInspect,
  onDownload,
  onOpenExternal
}) => {
  const shortSource = book.sourceName.split('(')[0].trim();
  const isLandingOnly = book.downloadUrlType === 'landing-page';

  return (
    <article
      className={`book-row ${selected ? 'selected' : ''}`}
      onClick={() => onInspect(book)}
    >
      <BookCover coverUrl={book.coverUrl} title={book.title} sourceName={shortSource} size="sm" />
      <div className="book-row-main">
        <h3 className="book-title" style={{ WebkitLineClamp: 1 }}>
          {book.title}
        </h3>
        <div className="book-author">
          {book.authors.length > 0 ? book.authors.join(', ') : 'Unknown author'}
        </div>
        <div className="book-row-meta">
          <span className="pill accent">{book.format}</span>
          {book.publishedYear && <span>{book.publishedYear}</span>}
          {(book.isbn13 || book.isbn10) && <span>ISBN {book.isbn13 || book.isbn10}</span>}
          <span>{book.fileSizeBytes ? formatBytes(book.fileSizeBytes) : 'Size on inspect'}</span>
          <span className="pill">{shortSource}</span>
          {book.alternateSources.length > 0 && (
            <span className="pill warm">+{book.alternateSources.length} more</span>
          )}
          {book.downloadUrlType === 'direct-pdf' && <span className="pill ok">Direct {book.format}</span>}
          {book.downloadUrlType === 'resolvable' && <span className="pill accent">Free {book.format}</span>}
          {book.downloadUrlType === 'landing-page' && <span className="pill warn">Web page</span>}
        </div>
      </div>
      <div className="book-row-actions" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="btn sm" onClick={() => onInspect(book)}>
          <Eye size={13} />
          Details
        </button>
        {isLandingOnly ? (
          <button
            type="button"
            className="btn sm"
            onClick={() => onOpenExternal(book.downloadUrl || book.sourceUrl)}
          >
            <ExternalLink size={13} />
            Open page
          </button>
        ) : (
          <button type="button" className="btn sm primary" onClick={() => onDownload(book)}>
            <Download size={13} />
            Download
          </button>
        )}
      </div>
    </article>
  );
};
