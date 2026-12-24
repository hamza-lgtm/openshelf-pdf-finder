import React, { useState } from 'react';

interface BookCoverProps {
  coverUrl?: string;
  title: string;
  sourceName: string;
  size?: 'sm' | 'md' | 'lg';
}

const PALETTE = [
  'linear-gradient(155deg, #195e58, #2c8a80)',
  'linear-gradient(155deg, #7c4d2f, #b57343)',
  'linear-gradient(155deg, #2d4c69, #467299)',
  'linear-gradient(155deg, #544163, #7a5f8e)',
  'linear-gradient(155deg, #3c5c3e, #5a875e)',
  'linear-gradient(155deg, #7a3b3b, #a85454)'
];

function pickColor(title: string): string {
  let hash = 0;
  for (let i = 0; i < title.length; i++) {
    hash = (hash * 31 + title.charCodeAt(i)) | 0;
  }
  return PALETTE[Math.abs(hash) % PALETTE.length];
}

export const BookCover: React.FC<BookCoverProps> = ({ coverUrl, title, sourceName, size = 'md' }) => {
  const [failed, setFailed] = useState(false);

  const wrapClass = size === 'md' ? 'book-cover-wrap' : `book-cover-wrap ${size}`;
  const fallbackClass = size === 'md' ? 'book-cover-fallback' : `book-cover-fallback ${size}`;

  if (!coverUrl || failed) {
    return (
      <div className={wrapClass}>
        <div className={fallbackClass} style={{ background: pickColor(title) }}>
          <span className="book-cover-fallback-title">{title}</span>
          <span className="book-cover-fallback-tag">{sourceName.split('(')[0].trim()}</span>
        </div>
      </div>
    );
  }

  return (
    <div className={wrapClass}>
      <img
        src={coverUrl}
        alt={title}
        className="book-cover-img"
        loading="lazy"
        onError={() => setFailed(true)}
      />
    </div>
  );
};
