import React from 'react';
import { ShieldCheck } from 'lucide-react';
import { SourceDescriptor, SourceSearchStatus } from '../../shared/types';

interface SourceSidebarProps {
  sources: SourceDescriptor[];
  enabledSources: string[];
  statuses: SourceSearchStatus[];
  isSearching: boolean;
  directPdfOnly: boolean;
  onToggleSource: (id: string) => void;
  onEnableAll: () => void;
  onDirectPdfOnlyChange: (value: boolean) => void;
}

export const SourceSidebar: React.FC<SourceSidebarProps> = ({
  sources,
  enabledSources,
  statuses,
  isSearching,
  directPdfOnly,
  onToggleSource,
  onEnableAll,
  onDirectPdfOnlyChange
}) => {
  const statusMap = new Map(statuses.map((s) => [s.sourceId, s]));
  const enabledSet = new Set(enabledSources);

  return (
    <aside className="sidebar">
      <div className="sidebar-section">
        <div className="sidebar-heading">
          <span>Filters</span>
        </div>
        <label className="toggle-row">
          <span>Direct PDF ready only</span>
          <input
            type="checkbox"
            checked={directPdfOnly}
            onChange={(e) => onDirectPdfOnlyChange(e.target.checked)}
          />
        </label>
      </div>

      <div className="sidebar-section">
        <div className="sidebar-heading">
          <span>Sources ({enabledSources.length}/{sources.length})</span>
          <button type="button" className="link-btn" onClick={onEnableAll}>
            All
          </button>
        </div>

        {sources.map((src) => {
          const checked = enabledSet.has(src.id);
          const st = statusMap.get(src.id);
          return (
            <label
              key={src.id}
              className="source-item"
              title={st?.error ? `${src.description}\nLast status: ${st.error}` : src.description}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => onToggleSource(src.id)}
              />
              <div className="source-item-body">
                <div className="source-item-top">
                  <span className="source-name">{src.name}</span>
                  {checked && isSearching && <span className="status-dot loading" />}
                  {!isSearching && st && <span className={`status-dot ${st.status}`} />}
                </div>
                <div className="source-meta">
                  {st ? (
                    st.status === 'ok' ? (
                      <span>
                        {st.count} {st.count === 1 ? 'hit' : 'hits'} · {(st.durationMs / 1000).toFixed(1)}s
                      </span>
                    ) : st.status === 'skipped' ? (
                      <span>
                        {st.error?.toLowerCase().includes('key') || st.error?.toLowerCase().includes('email')
                          ? 'Needs key/email'
                          : st.error?.toLowerCase().includes('doi')
                            ? 'DOI only'
                            : st.error?.toLowerCase().includes('isbn') || st.error?.toLowerCase().includes('identifier')
                              ? 'ISBN/ID only'
                              : 'Skipped'}
                      </span>
                    ) : st.status === 'timeout' ? (
                      <span>Timed out</span>
                    ) : (
                      <span>Unavailable</span>
                    )
                  ) : (
                    <span>{src.licenseSummary}</span>
                  )}
                </div>
              </div>
            </label>
          );
        })}
      </div>

      <div className="legal-note">
        <ShieldCheck size={16} />
        <div>
          <strong>Legal Free Books Only.</strong> Searches public-domain, Creative Commons, and
          open-access repositories. No paywalls, DRM, or lending bypasses.
        </div>
      </div>
    </aside>
  );
};
