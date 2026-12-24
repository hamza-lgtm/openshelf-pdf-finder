import fs from 'node:fs';
import path from 'node:path';
import { AppSettings } from '../shared/types';

export class SettingsStore {
  private readonly filePath: string;
  private settings: AppSettings;

  constructor(userDataDir: string, defaultDownloadDir: string, defaultSourceIds: string[]) {
    this.filePath = path.join(userDataDir, 'settings.json');
    const defaults: AppSettings = {
      downloadDir: defaultDownloadDir,
      enabledSources: [...defaultSourceIds],
      knownSources: [...defaultSourceIds],
      maxResultsPerSource: 12,
      openAlexApiKey: '',
      githubToken: '',
      googleBooksApiKey: '',
      coreApiKey: '',
      bhlApiKey: '',
      contactEmail: '',
      theme: 'light',
      directPdfOnlyDefault: false
    };
    this.settings = this.load(defaults, defaultSourceIds);
  }

  private load(defaults: AppSettings, defaultSourceIds: string[]): AppSettings {
    try {
      if (!fs.existsSync(this.filePath)) return { ...defaults };
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<AppSettings>;

      const validSourceIds = new Set(defaultSourceIds);
      const persistedEnabled = Array.isArray(parsed.enabledSources)
        ? parsed.enabledSources.filter((s): s is string => typeof s === 'string' && validSourceIds.has(s))
        : [];
      let enabledSources =
        persistedEnabled.length > 0 ? persistedEnabled : [...defaults.enabledSources];

      // Auto-enable newly added default sources that did not exist when settings were last saved.
      const prevKnown = new Set(Array.isArray(parsed.knownSources) ? parsed.knownSources : enabledSources);
      for (const id of defaultSourceIds) {
        if (!prevKnown.has(id) && !enabledSources.includes(id)) {
          enabledSources.push(id);
        }
      }

      return {
        downloadDir: typeof parsed.downloadDir === 'string' && parsed.downloadDir.trim()
          ? parsed.downloadDir
          : defaults.downloadDir,
        enabledSources,
        knownSources: [...defaultSourceIds],
        maxResultsPerSource:
          typeof parsed.maxResultsPerSource === 'number' &&
          parsed.maxResultsPerSource >= 5 &&
          parsed.maxResultsPerSource <= 30
            ? Math.round(parsed.maxResultsPerSource)
            : defaults.maxResultsPerSource,
        openAlexApiKey: typeof parsed.openAlexApiKey === 'string' ? parsed.openAlexApiKey : '',
        githubToken: typeof parsed.githubToken === 'string' ? parsed.githubToken : '',
        googleBooksApiKey: typeof parsed.googleBooksApiKey === 'string' ? parsed.googleBooksApiKey : '',
        coreApiKey: typeof parsed.coreApiKey === 'string' ? parsed.coreApiKey : '',
        bhlApiKey: typeof parsed.bhlApiKey === 'string' ? parsed.bhlApiKey : '',
        contactEmail: typeof parsed.contactEmail === 'string' ? parsed.contactEmail : '',
        theme: parsed.theme === 'dark' ? 'dark' : 'light',
        directPdfOnlyDefault: Boolean(parsed.directPdfOnlyDefault)
      };
    } catch {
      return { ...defaults };
    }
  }

  get(): AppSettings {
    return {
      ...this.settings,
      enabledSources: [...this.settings.enabledSources],
      knownSources: this.settings.knownSources ? [...this.settings.knownSources] : undefined
    };
  }

  update(patch: Partial<AppSettings>): AppSettings {
    const next: AppSettings = {
      ...this.settings,
      ...patch
    };
    if (next.maxResultsPerSource < 5) next.maxResultsPerSource = 5;
    if (next.maxResultsPerSource > 30) next.maxResultsPerSource = 30;
    this.settings = next;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.settings, null, 2), 'utf8');
    } catch {
      // Ignore write failures in read-only environments.
    }
    return this.get();
  }
}
