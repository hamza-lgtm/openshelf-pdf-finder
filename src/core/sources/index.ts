import { HttpClient } from '../http/httpClient';
import { ArxivSource } from './arxivSource';
import { BhlSource } from './bhlSource';
import { CoreSource } from './coreSource';
import { DoabSource } from './doabSource';
import { FreeProgrammingBooksSource } from './freeProgrammingBooksSource';
import { GitHubBooksSource } from './githubBooksSource';
import { GoogleBooksSource } from './googleBooksSource';
import { HalSource } from './halSource';
import { HathiTrustSource } from './hathiTrustSource';
import { IaMetadataResolver } from './iaMetadataResolver';
import { InternetArchiveSource } from './internetArchiveSource';
import { LibreTextsSource } from './libreTextsSource';
import { NcbiBookshelfSource } from './ncbiBookshelfSource';
import { OapenSource } from './oapenSource';
import { OpenAlexSource } from './openAlexSource';
import { OpenLibrarySource } from './openLibrarySource';
import { OpenStaxSource } from './openStaxSource';
import { OpenTextbookLibrarySource } from './openTextbookLibrarySource';
import { ProjectGutenbergSource } from './projectGutenbergSource';
import { SourceRegistry } from './SourceRegistry';
import { StandardEbooksSource } from './standardEbooksSource';
import { UnpaywallSource } from './unpaywallSource';
import { WikisourceSource } from './wikisourceSource';
import { ZenodoSource } from './zenodoSource';

export interface RegistrySettingsProvider {
  getOpenAlexApiKey: () => string;
  getGitHubToken?: () => string;
  getGoogleBooksApiKey?: () => string;
  getCoreApiKey?: () => string;
  getBhlApiKey?: () => string;
  getContactEmail?: () => string;
}

export function createDefaultSourceRegistry(
  http: HttpClient,
  settings: RegistrySettingsProvider = { getOpenAlexApiKey: () => '' }
): SourceRegistry {
  const registry = new SourceRegistry();
  const iaResolver = new IaMetadataResolver(http);

  registry.register(new InternetArchiveSource(http, iaResolver));
  registry.register(new OpenLibrarySource(http, iaResolver));
  registry.register(new ProjectGutenbergSource(http));
  registry.register(new StandardEbooksSource(http));
  registry.register(new DoabSource(http));
  registry.register(new OapenSource(http));
  registry.register(new OpenStaxSource(http));
  registry.register(new OpenTextbookLibrarySource(http));
  registry.register(new LibreTextsSource(http));
  registry.register(new ZenodoSource(http));
  registry.register(new HalSource(http));
  registry.register(new OpenAlexSource(http, settings.getOpenAlexApiKey));
  registry.register(new CoreSource(http, settings.getCoreApiKey ?? (() => '')));
  registry.register(new ArxivSource(http));
  registry.register(new NcbiBookshelfSource(http));
  registry.register(new WikisourceSource(http));
  registry.register(new FreeProgrammingBooksSource(http));
  registry.register(new GitHubBooksSource(http, settings.getGitHubToken ?? (() => '')));
  registry.register(new HathiTrustSource(http));
  registry.register(new UnpaywallSource(http, settings.getContactEmail ?? (() => '')));
  registry.register(new BhlSource(http, settings.getBhlApiKey ?? (() => '')));
  registry.register(new GoogleBooksSource(http, settings.getGoogleBooksApiKey ?? (() => '')));

  return registry;
}

export type { BookSource, SourceSearchOptions } from './BookSource';
export { SourceRegistry } from './SourceRegistry';
export { IaMetadataResolver } from './iaMetadataResolver';
export { InternetArchiveSource } from './internetArchiveSource';
export { OpenLibrarySource } from './openLibrarySource';
export { ProjectGutenbergSource } from './projectGutenbergSource';
export { StandardEbooksSource } from './standardEbooksSource';
export { DoabSource } from './doabSource';
export { OapenSource } from './oapenSource';
export { OpenStaxSource } from './openStaxSource';
export { OpenTextbookLibrarySource } from './openTextbookLibrarySource';
export { LibreTextsSource } from './libreTextsSource';
export { ZenodoSource } from './zenodoSource';
export { HalSource } from './halSource';
export { OpenAlexSource } from './openAlexSource';
export { CoreSource } from './coreSource';
export { ArxivSource } from './arxivSource';
export { NcbiBookshelfSource } from './ncbiBookshelfSource';
export { WikisourceSource } from './wikisourceSource';
export { FreeProgrammingBooksSource } from './freeProgrammingBooksSource';
export { GitHubBooksSource } from './githubBooksSource';
export { HathiTrustSource } from './hathiTrustSource';
export { UnpaywallSource } from './unpaywallSource';
export { BhlSource } from './bhlSource';
export { GoogleBooksSource } from './googleBooksSource';
