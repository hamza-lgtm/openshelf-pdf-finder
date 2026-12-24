import React from 'react';
import { Loader2, Search, Square, X } from 'lucide-react';
import { SearchMode } from '../../shared/types';

interface SearchBarProps {
  query: string;
  mode: SearchMode;
  isSearching: boolean;
  onQueryChange: (value: string) => void;
  onModeChange: (mode: SearchMode) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

export const SearchBar: React.FC<SearchBarProps> = ({
  query,
  mode,
  isSearching,
  onQueryChange,
  onModeChange,
  onSubmit,
  onCancel
}) => {
  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) onSubmit();
  };

  return (
    <form className="search-form" onSubmit={handleFormSubmit}>
      <select
        className="search-mode-select"
        value={mode}
        onChange={(e) => onModeChange(e.target.value as SearchMode)}
        aria-label="Search mode"
      >
        <option value="all">All fields</option>
        <option value="title">Title</option>
        <option value="author">Author</option>
        <option value="isbn">ISBN</option>
        <option value="identifier">DOI / ID</option>
      </select>

      <input
        className="search-input"
        type="text"
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        placeholder="Search title, author, ISBN-10/13, DOI, or arXiv ID..."
        aria-label="Search books"
      />

      {query && !isSearching && (
        <button
          type="button"
          className="search-clear-btn"
          onClick={() => onQueryChange('')}
          title="Clear search"
        >
          <X size={16} />
        </button>
      )}

      {isSearching ? (
        <button type="button" className="search-cancel-btn" onClick={onCancel}>
          <Square size={12} fill="currentColor" />
          Cancel
        </button>
      ) : (
        <button type="submit" className="search-submit-btn" disabled={!query.trim()}>
          {isSearching ? <Loader2 size={14} className="spinner" /> : <Search size={14} />}
          Search
        </button>
      )}
    </form>
  );
};
