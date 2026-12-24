import React from 'react';
import { BookMarked, ExternalLink, Library, ShoppingBag } from 'lucide-react';

interface LegalAccessPanelProps {
  query: string;
  compact?: boolean;
  onOpenExternal: (url: string) => void;
}

export const LegalAccessPanel: React.FC<LegalAccessPanelProps> = ({
  query,
  compact = false,
  onOpenExternal
}) => {
  const q = encodeURIComponent(query.trim());
  if (!q) return null;

  const links = [
    {
      label: 'Borrow on Open Library',
      desc: 'Controlled digital lending library',
      url: `https://openlibrary.org/search?q=${q}`,
      icon: Library
    },
    {
      label: 'Find at a Local Library (WorldCat)',
      desc: 'Check print & ebook availability nearby',
      url: `https://search.worldcat.org/search?q=${q}`,
      icon: BookMarked
    },
    {
      label: 'Bookshop.org',
      desc: 'Support independent bookstores',
      url: `https://bookshop.org/beta-search?keywords=${q}`,
      icon: ShoppingBag
    },
    {
      label: 'Google Books',
      desc: 'Previews, publisher pages & stores',
      url: `https://www.google.com/search?tbm=bks&q=${q}`,
      icon: ExternalLink
    }
  ];

  return (
    <section
      className={`legal-access-panel ${compact ? 'compact' : ''}`}
      aria-label="Legal access alternatives"
    >
      <div className="legal-access-header">
        <strong>{compact ? 'No free copy of the exact book?' : 'No free copy? Find it legally'}</strong>
        <span>Borrow from a library or locate the official publisher edition.</span>
      </div>
      <div className="legal-access-grid">
        {links.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.label}
              type="button"
              className="legal-access-card"
              onClick={() => onOpenExternal(item.url)}
            >
              <Icon size={16} className="legal-access-icon" />
              <div className="legal-access-text">
                <span className="legal-access-label">{item.label}</span>
                <span className="legal-access-desc">{item.desc}</span>
              </div>
              <ExternalLink size={13} className="legal-access-ext" />
            </button>
          );
        })}
      </div>
    </section>
  );
};
