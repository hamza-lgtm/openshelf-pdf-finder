# OpenShelf PDF Finder

A Windows desktop application that searches **legally free** books (public domain, Creative Commons, open access, and open source) across **22 repositories simultaneously**, deduplicates results, inspects PDF/EPUB availability and file sizes, and downloads verified ebook files straight to your chosen folder.

## Download & Install

1. Go to the [GitHub Releases page](https://github.com/hamza-lgtm/openshelf-pdf-finder/releases/latest).
2. Download **`OpenShelf-PDF-Finder-Setup-1.0.0.exe`**.
3. Run the installer to launch the Windows setup wizard — you can choose your install folder, it creates Desktop and Start Menu shortcuts, and registers an uninstaller in Windows Installed Apps.

## Features

- **Multi-mode book search**: Search by title, author, ISBN-10/ISBN-13 (with checksum validation & cross-conversion), DOI, arXiv ID, Open Library key, OCLC/LCCN, or Internet Archive ID.
- **22 extensible legal sources** (18 zero-config + 4 optional free key/email):
  - **Public domain & classics**: Internet Archive, Open Library, Project Gutenberg (OPDS), Standard Ebooks, Wikisource, HathiTrust (ISBN/OCLC/LCCN)
  - **Open-access academic books**: DOAB (via OpenSearch + `doab-check`), OAPEN Library (via OpenSearch + OAI-PMH), Zenodo, HAL Open Archive, OpenAlex, CORE, arXiv, NCBI Bookshelf, Unpaywall (DOI + email), Biodiversity Heritage Library (API key), Google Books Free (API key)
  - **Open textbooks & engineering guides**: OpenStax, Open Textbook Library, LibreTexts (4,000+ textbooks), Free Programming Books, GitHub Open Books
- **PDF & EPUB integrity verification**: Validates `%PDF-` magic bytes for PDFs and `PK\x03\x04` ZIP headers for EPUBs, rejecting HTML pages disguised as downloads.
- **Legal access alternatives panel**: When no free copy exists (commercial/paid titles), shows direct links to borrow on Open Library, search local libraries via WorldCat, or locate official publisher/bookstore editions.
- **Smart deduplication**: Merges duplicates across sources using ISBN-13, DOI, Internet Archive ID, and normalized title + author surname while preserving alternate download mirrors.
- **Detail inspector**: Preview cover art, metadata, identifiers, license, description, and live-verified link status / file size before downloading.
- **Verified PDF downloads**: Choose any destination folder, monitor real-time progress and speed, validate `%PDF-` magic bytes (rejects HTML pages disguised as PDFs), handle HTTP 404/failures/cancellations cleanly, and avoid overwriting existing files.
- **Themes & settings**: Warm Light and Deep Slate Dark themes, configurable default folder, source toggles, max results per source, and optional OpenAlex API key.

See [docs/SOURCE_RESEARCH.md](docs/SOURCE_RESEARCH.md) for the live feasibility report, legal compliance rules, and documented exclusions (including why PDFDrive, direct DOAB/OAPEN anti-bot gates, and Cloudflare-gated sources are excluded).

## Commands

```bash
npm install          # Install dependencies
npm start            # Build and launch the desktop app
npm test             # Run unit & integration tests (Vitest)
npm run test:live    # Run live end-to-end search-to-download smoke test
npm run build        # Compile TypeScript main process and Vite renderer
npm run package:win  # Build Windows NSIS installer .exe in release/
```

## Adding a New Source

1. Create `src/core/sources/<name>Source.ts` implementing the `BookSource` interface (`src/core/sources/BookSource.ts`).
2. Register it in `createDefaultSourceRegistry()` inside `src/core/sources/index.ts`.
3. Add a fixture-based unit test in `tests/sources.test.ts`.

## License

This project is licensed under the [MIT License](LICENSE).
