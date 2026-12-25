# OBSCURA — Evidence Management Engine (Phase 2)

## 1. Architecture & Separation of Concerns

OBSCURA strictly separates **immutable source artifacts** from **derived extractions** and **analyst interpretations**:

- **Immutable Blob Storage (`@obscura/storage`)**: Uploaded files are streamed directly into isolated UUID-based paths (`<STORAGE_ROOT>/<investigationId>/<blobUuid>.blob`). User-supplied filenames are sanitized for display only and are never used on the filesystem. Original blobs are never overwritten.
- **Version Tracking (`evidence_versions`)**: Every import creates immutable Version 1 capturing the SHA-256 digest, storage key, byte length, and detected MIME type.
- **Derived Extractions (`extracted_contents`)**: Modular processors extract text and structured metadata into separate records that can be re-executed at any time via `POST /api/v1/investigations/:id/evidence/:evidenceId/reprocess` without touching the original file.
- **Analyst Annotations (`evidence.notes`, `evidence.description`, `evidence_tags`)**: Mutable metadata edits are diffed and logged in `audit_events`.

## 2. Core Algorithms (`@obscura/core/evidence-engine`)

### 2.1 Incremental FIPS 180-4 SHA-256 (`sha256.ts`)
- **Problem**: Compute cryptographic SHA-256 digests of large files in browser Web Workers with live progress reporting and cancellation without loading the entire file into a single `ArrayBuffer`.
- **Data Structure**: Fixed 64-byte block buffer (`Uint8Array`), 8×32-bit state registers (`Uint32Array`), 64×32-bit message schedule (`Uint32Array`), and 64-bit byte-length counter.
- **Complexity**: Time `O(N)` over input bytes; Space `O(1)` constant memory (~400 bytes of state regardless of file size).
- **Execution**: Runs in 2 MB `File.slice()` chunks inside `apps/web/src/workers/evidence-hash.worker.ts` before upload; the server independently streams incoming multipart chunks through Node `crypto.createHash('sha256')` and rejects uploads if `clientSha256 !== serverSha256`.
- **Forensic Limitation**: A matching SHA-256 hash demonstrates byte-for-byte equivalence between two files. It does not independently establish authenticity, authorship, or pre-import chain of custody.

### 2.2 Magic-Byte File Signature Detection (`file-signature.ts`)
- **Problem**: Browser-supplied MIME types and filename extensions are untrusted and easily spoofed.
- **Algorithm**: Inspects leading binary signatures (PNG, JPEG, GIF, WebP, PDF, ZIP/OOXML, MP3/ID3, WAV, FLAC, MP4/ISO-BMFF) and UTF-8 null-byte heuristics (JSON, RFC-5322 `.eml`, CSV/TSV, Markdown, plain text).
- **Complexity**: Time `O(1)` bounded sample inspection (at most 4 KB–256 KB); Space `O(1)`.
- **Security Signal**: Computes `mimeMismatch` whenever declared MIME conflicts with detected magic bytes and stores the finding in `provenance`.

### 2.3 Custom RFC-4180 CSV & JSON Profiler (`structured-data.ts`)
- **Algorithm**: Single-pass finite-state scanner handling quoted cells, escaped double quotes (`""`), embedded newlines, BOM stripping, and automatic delimiter detection (`,`, `;`, `\t`), followed by column type inference (`number`, `boolean`, `date_like`, `string`, `empty`).
- **Complexity**: Time `O(N)` over characters; Space `O(N)` for parsed rows (preview capped to 12 sample rows).

### 2.4 Binary Image Header & EXIF Parser (`image-metadata.ts`)
- **Algorithm**: Binary offset walker parsing PNG `IHDR` + `tEXt` chunks, JPEG `SOF0`/`SOF2` dimensions + `APP1` TIFF `IFD0`/`ExifIFD` (both little-endian `II` and big-endian `MM`), GIF headers, and WebP `VP8X` dimensions.
- **Limitation**: Extracts standard TIFF/EXIF tags (`Make`, `Model`, `Software`, `DateTimeOriginal`, `Orientation`, GPS IFD presence); proprietary vendor MakerNote blobs are intentionally ignored.

### 2.5 PDF Metadata & Text Stream Extractor (`pdf-extractor.ts`)
- **Algorithm**: Extracts PDF version, `/Page` count, `/Encrypt` status, `/Info` dictionary fields, and `BT ... ET` text operators (`Tj`, `TJ`) across uncompressed and `/FlateDecode` streams (via injected `zlib.inflateSync` on Node).
- **Limitation**: Encrypted PDFs, image-only scanned PDFs (no OCR), and CMap/CID-keyed custom font encodings without standard glyph strings may yield metadata without full text.

## 3. File Handling Security Controls

- **Zero Path Traversal**: `LocalEvidenceStorage` enforces strict UUID regex validation on storage keys and verifies `path.resolve(root, key).startsWith(root + sep)`.
- **Upload Size Cap**: Enforced during streaming ingestion (`MAX_UPLOAD_BYTES`, default 50 MB); oversized temp files are immediately deleted.
- **No Active Content Execution**: `GET /api/v1/investigations/:id/evidence/:evidenceId/file` attaches `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`. Only inert raster images (`png`, `jpeg`, `webp`, `gif`) and `text/plain` may be served inline; HTML, SVG, JavaScript, PDF, and binary formats are forced to `Content-Disposition: attachment` with `application/octet-stream`.
