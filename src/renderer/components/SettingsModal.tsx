import React, { useState } from 'react';
import { FolderOpen, X } from 'lucide-react';
import { AppSettings } from '../../shared/types';

interface SettingsModalProps {
  settings: AppSettings;
  onSave: (patch: Partial<AppSettings>) => void;
  onClose: () => void;
  onPickFolder: (currentPath: string) => Promise<string | null>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onSave,
  onClose,
  onPickFolder
}) => {
  const [downloadDir, setDownloadDir] = useState(settings.downloadDir);
  const [maxResults, setMaxResults] = useState(settings.maxResultsPerSource);
  const [openAlexApiKey, setOpenAlexApiKey] = useState(settings.openAlexApiKey);
  const [githubToken, setGithubToken] = useState(settings.githubToken || '');
  const [googleBooksApiKey, setGoogleBooksApiKey] = useState(settings.googleBooksApiKey || '');
  const [coreApiKey, setCoreApiKey] = useState(settings.coreApiKey || '');
  const [bhlApiKey, setBhlApiKey] = useState(settings.bhlApiKey || '');
  const [contactEmail, setContactEmail] = useState(settings.contactEmail || '');
  const [theme, setTheme] = useState<'light' | 'dark'>(settings.theme);
  const [directOnly, setDirectOnly] = useState(settings.directPdfOnlyDefault);

  const handleBrowse = async () => {
    const picked = await onPickFolder(downloadDir);
    if (picked) setDownloadDir(picked);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      downloadDir: downloadDir.trim() || settings.downloadDir,
      maxResultsPerSource: maxResults,
      openAlexApiKey: openAlexApiKey.trim(),
      githubToken: githubToken.trim(),
      googleBooksApiKey: googleBooksApiKey.trim(),
      coreApiKey: coreApiKey.trim(),
      bhlApiKey: bhlApiKey.trim(),
      contactEmail: contactEmail.trim(),
      theme,
      directPdfOnlyDefault: directOnly
    });
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal-panel" onClick={(e) => e.stopPropagation()} onSubmit={handleSave}>
        <div className="modal-header">
          <h2>Settings</h2>
          <button type="button" className="search-clear-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="field">
            <label>Default Download Folder</label>
            <div className="input-row">
              <input
                type="text"
                className="text-input"
                value={downloadDir}
                onChange={(e) => setDownloadDir(e.target.value)}
              />
              <button type="button" className="btn" onClick={handleBrowse}>
                <FolderOpen size={14} />
                Browse
              </button>
            </div>
          </div>

          <div className="field">
            <label>Max Results per Source ({maxResults})</label>
            <input
              type="range"
              min={5}
              max={25}
              value={maxResults}
              onChange={(e) => setMaxResults(Number(e.target.value))}
            />
            <span className="field-hint">
              Higher limits discover more books but may take slightly longer to fetch.
            </span>
          </div>

          <div className="field">
            <label>Appearance Theme</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className={`btn flex1 ${theme === 'light' ? 'primary' : ''}`}
                onClick={() => setTheme('light')}
              >
                Warm Light
              </button>
              <button
                type="button"
                className={`btn flex1 ${theme === 'dark' ? 'primary' : ''}`}
                onClick={() => setTheme('dark')}
              >
                Deep Slate Dark
              </button>
            </div>
          </div>

          <label className="toggle-row">
            <span>Filter to Direct PDF ready results by default</span>
            <input
              type="checkbox"
              checked={directOnly}
              onChange={(e) => setDirectOnly(e.target.checked)}
            />
          </label>

          <div className="field">
            <label>OpenAlex API Key (optional)</label>
            <input
              type="text"
              className="text-input"
              placeholder="Leave blank to use OpenAlex shared free tier"
              value={openAlexApiKey}
              onChange={(e) => setOpenAlexApiKey(e.target.value)}
            />
            <span className="field-hint">
              A free personal key increases your daily OpenAlex request allowance.
            </span>
          </div>

          <div className="field">
            <label>GitHub Token (optional)</label>
            <input
              type="password"
              className="text-input"
              placeholder="Leave blank for unauthenticated GitHub search"
              value={githubToken}
              onChange={(e) => setGithubToken(e.target.value)}
            />
            <span className="field-hint">
              Raises GitHub Open Books rate limit from 60 to 5,000 requests/hour.
            </span>
          </div>

          <div className="field">
            <label>Contact Email for Unpaywall (optional)</label>
            <input
              type="email"
              className="text-input"
              placeholder="you@example.org (unlocks Unpaywall DOI lookups)"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
            />
            <span className="field-hint">
              Unpaywall requires an email parameter for free, legal open-access DOI lookups.
            </span>
          </div>

          <div className="field">
            <label>Google Books API Key (optional)</label>
            <input
              type="password"
              className="text-input"
              placeholder="Unlocks Google Books public-domain / free ebooks"
              value={googleBooksApiKey}
              onChange={(e) => setGoogleBooksApiKey(e.target.value)}
            />
          </div>

          <div className="field">
            <label>CORE API Key (optional)</label>
            <input
              type="password"
              className="text-input"
              placeholder="Optional — raises CORE open-access rate limits"
              value={coreApiKey}
              onChange={(e) => setCoreApiKey(e.target.value)}
            />
          </div>

          <div className="field">
            <label>Biodiversity Heritage Library API Key (optional)</label>
            <input
              type="password"
              className="text-input"
              placeholder="Free key from biodiversitylibrary.org unlocks BHL"
              value={bhlApiKey}
              onChange={(e) => setBhlApiKey(e.target.value)}
            />
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary">
            Save Settings
          </button>
        </div>
      </form>
    </div>
  );
};
