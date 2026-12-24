import React from 'react';
import { Download, Eye, ExternalLink } from 'lucide-react';
import { formatBytes } from '../../shared/formatters';
import { BookResult } from '../../shared/types';
import { BookCover } from './BookCover';

interface BookCardProps {
  book: BookResult;
  selected: boolean;
  onInspect: (book: BookResult) => void;
  onDownload: (book: BookResult) => void;
  onOpenExternal: (url: string) => void;
}

export const BookCard: React.FC<BookCardProps> = ({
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
      className={`book-card ${selected ? 'selected' : ''}`}
      onClick={() => onInspect(book)}
    >
      <div className="book-card-top">
        <BookCover coverUrl={book.coverUrl} title={book.title} sourceName={shortSource} />
        <div className="book-card-info">
          <h3 className="book-title" title={book.title}>
            {book.title}
          </h3>
          <div className="book-author" title={book.authors.join(', ')}>
            {book.authors.length > 0 ? book.authors.slice(0, 2).join(', ') : 'Unknown author'}
          </div>
          <div className="book-meta-row">
            <span className="pill accent">{book.format}</span>
            {book.publishedYear && <span className="pill">{book.publishedYear}</span>}
            {book.downloadUrlType === 'direct-pdf' && (
              <span className="pill ok">Direct {book.format}</span>
            )}
            {book.downloadUrlType === 'resolvable' && (
              <span className="pill accent">Free {book.format}</span>
            )}
            {book.downloadUrlType === 'landing-page' && (
              <span className="pill warn">Web page</span>
            )}
          </div>
        </div>
      </div>

      <div className="book-card-details">
        <span title={book.sourceName}>
          {shortSource}
          {book.alternateSources.length > 0 && ` (+${book.alternateSources.length})`}
        </span>
        <span>
          {book.fileSizeBytes
            ? formatBytes(book.fileSizeBytes)
            : book.isbn13 || book.isbn10
              ? `ISBN ${book.isbn13 || book.isbn10}`
              : 'Inspect for size'}
        </span>
      </div>

      <div className="book-card-footer" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="btn sm" onClick={() => onInspect(book)}>
          <Eye size={13} />
          Details
        </button>
        {isLandingOnly ? (
          <button
            type="button"
            className="btn sm flex1"
            onClick={() => onOpenExternal(book.downloadUrl || book.sourceUrl)}
          >
            <ExternalLink size={13} />
            Open page
          </button>
        ) : (
          <button
            type="button"
            className="btn sm primary flex1"
            onClick={() => onDownload(book)}
          >
            <Download size={13} />
            Download {book.format}
          </button>
        )}
      </div>
    </article>
  );
};
