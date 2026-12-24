# Source Research & Technical Feasibility Report

## Scope & Legal Compliance

OpenShelf PDF Finder searches **only legitimately free** books:
- Public-domain works
- Creative Commons publications
- Institutional and publisher open-access books and lecture monographs

The application **never** bypasses paywalls, authentication, DRM, lending queues, CAPTCHAs, proof-of-work challenges, or IP restrictions.

---

## Verified Active Sources (22 Extensible Adapters)

18 work out of the box with zero configuration; 4 unlock additional archives when you provide a free email or API key in **Settings**.

| Source | Endpoint / Protocol | Legal Basis | Format / Direct? | Config |
| --- | --- | --- | --- | --- |
| **Internet Archive** | `archive.org/advancedsearch.php` + `/metadata/{id}/files` | Public domain / open items (`NOT access-restricted-item:true`, excludes DRM) | PDF (resolved) | Zero-config |
| **Open Library** | `openlibrary.org/search.json` + IA metadata resolver | Strictly `ebook_access=public` / `public_scan_b === true` | PDF (resolved) | Zero-config |
| **Project Gutenberg** | `gutenberg.org/ebooks/search.opds/` | Public domain (70,000+ classics) | EPUB (direct) | Zero-config |
| **Standard Ebooks** | `standardebooks.org/ebooks?query=` | Public domain / CC0 carefully typeset editions | EPUB (direct) | Zero-config |
| **DOAB** | `directory.doabooks.org/open-search/` + `doab-check.ebookfoundation.org` | Peer-reviewed open-access books | PDF (resolved) | Zero-config |
| **OAPEN Library** | `library.oapen.org/open-search/` + OAI-PMH (`xoai`) | Open-access academic books | PDF (resolved) | Zero-config |
| **OpenStax** | `openstax.org/apps/cms/api/v2/pages/?type=books.Book` | Peer-reviewed CC-BY college textbooks | PDF (direct) | Zero-config |
| **Open Textbook Library** | `open.umn.edu/opentextbooks/textbooks.json?q=...&formats[]=PDF` | Open-licensed academic textbooks | PDF (mixed) | Zero-config |
| **LibreTexts** | `commons.libretexts.org/api/v1/commons/catalog?limit=5000` | 4,000+ CC / open textbooks | PDF (direct) | Zero-config |
| **Zenodo Open Books** | `zenodo.org/api/records?type=publication&subtype=book&access_right=open` | Open-access monographs & books | PDF (direct) | Zero-config |
| **HAL Open Archive** | `api.archives-ouvertes.fr/search/?fq=docType_s:OUV&fq=submitType_s:file` | Open-access scholarly books | PDF (direct) | Zero-config |
| **OpenAlex** | `api.openalex.org/works?filter=type:book,open_access.is_oa:true` | Aggregates OA books across publishers & repos | PDF (direct) | Optional key |
| **CORE** | `api.core.ac.uk/v3/search/works/?q=...documentType:"book"` | Global open-access research & books aggregator | PDF (direct/page) | Optional key |
| **arXiv** | `export.arxiv.org/api/query` | Open-access preprints, monographs, lecture notes | PDF (direct) | Zero-config |
| **NCBI Bookshelf** | `eutils.ncbi.nlm.nih.gov` (`db=books`) | Free NIH / NLM biomedical books | PDF (landing page) | Zero-config |
| **Wikisource** | `en.wikisource.org/w/api.php` | Public domain / CC-BY-SA texts (exportable to PDF) | PDF (landing page) | Zero-config |
| **Free Programming Books** | `raw.githubusercontent.com/EbookFoundation/free-programming-books` | Curated CC / open-access CS & engineering books | PDF (mixed) | Zero-config |
| **GitHub Open Books** | `api.github.com/search/repositories` + `/contents` & `/releases/latest` | Open-source handbooks & textbooks (MIT/Apache/CC) | PDF (resolved) | Optional token |
| **HathiTrust** | `catalog.hathitrust.org/api/volumes/brief/` | Full-view public-domain scans (ISBN / `oclc:` / `lccn:`) | PDF (landing page) | Zero-config |
| **Unpaywall** | `api.unpaywall.org/v2/{doi}` | Legal open-access PDF lookup for DOIs | PDF (direct/page) | Contact email |
| **Biodiversity Heritage Library** | `biodiversitylibrary.org/api3` | Public-domain natural history & science books | PDF (landing page) | Free API key |
| **Google Books (Free)** | `googleapis.com/books/v1/volumes?filter=free-ebooks` | Public-domain / explicitly free ebooks | PDF/EPUB (direct/page) | API key |

---

## Excluded Sources (Documented Reasons)

| Source | Reason for Exclusion |
| --- | --- |
| **PDFDrive** (`pdfdrive.com`) | No official API; mixes unauthorized copyrighted uploads; unstable domains and frequent downtime. |
| **DOAB / OAPEN direct REST & HTML** | `/rest/` API returns HTTP 403 IP access restriction; `/handle/` pages present an Anubis proof-of-work anti-bot challenge. These protections are respected and **not** bypassed. Many DOAB/OAPEN open-access books remain legitimately discoverable through **OpenAlex**. |
| **Library of Congress** (`loc.gov`) | Protected by a Cloudflare anti-bot challenge. Respected and excluded. |
| **Google Books unauthenticated API** | Returns HTTP 429 (`Too Many Requests`) without a paid/quota key. Excluded from default keyless sources. |
| **Gutendex** | Read timeouts observed during live probing; Project Gutenberg public-domain editions are frequently available via Internet Archive and Open Library. |

---

## Desktop Architecture

```mermaid
flowchart LR
  UI["React Renderer (Vite)"] -->|Typed IPC via preload| Main["Electron Main Process"]
  Main --> Orchestrator["SearchOrchestrator"]
  Orchestrator --> Parser["QueryParser (ISBN / DOI / arXiv / OL)"]
  Orchestrator --> Registry["SourceRegistry (Extensible)"]
  Registry --> IA["Internet Archive"]
  Registry --> OL["Open Library"]
  Registry --> OS["OpenStax"]
  Registry --> OTL["Open Textbook Library"]
  Registry --> ZN["Zenodo"]
  Registry --> HAL["HAL"]
  Registry --> OA["OpenAlex"]
  Registry --> AX["arXiv"]
  Orchestrator --> Dedup["Deduplicator & Ranker"]
  Main --> DL["DownloadManager (Streaming + %PDF- Verification)"]
  Main --> Settings["SettingsStore (userData JSON)"]
```

### Key Reliability Choices
- **Electron `net.fetch`**: Uses Chromium's native Windows TLS/certificate stack, eliminating intermediate CA errors observed on `open.umn.edu` with default Python OpenSSL.
- **IPv4-first DNS resolution**: `dns.setDefaultResultOrder('ipv4first')` prevents NAT64 (`64:ff9b::`) `ENETUNREACH` connection timeouts observed in Node `undici`.
- **Magic-byte PDF validation**: Every download checks the leading `%PDF-` signature before committing `.part` to `.pdf`, rejecting HTML landing pages gracefully.
- **Extensible adapter interface**: Adding a new source only requires implementing `BookSource` and registering it in `src/core/sources/index.ts`.
