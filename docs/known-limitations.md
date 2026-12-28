# OBSCURA Known Limitations, Security Boundaries & Roadmap

OBSCURA is engineered for transparency, deterministic explainability, and honest documentation of architectural boundaries.

## 1. Known Functional & Analytical Limitations

1. **Cryptographic Hashes Verify Bytes, Not Provenance**:
   - SHA-256 verification confirms whether stored file bytes still match the digest computed at import time, and identifies byte-identical duplicates across records. A matching hash does **not** prove authenticity, chain of custody prior to import, or truthfulness of file contents.
2. **PDF & Binary Text Extraction Scope**:
   - The zero-dependency custom PDF extractor (`packages/core/src/evidence-engine/pdf-extractor.ts`) parses uncompressed and `FlateDecode`-compressed PDF text streams (`BT`/`ET`, `Tj`/`TJ`). Scanned image-only PDFs (requiring OCR), encrypted PDFs, and complex CMap/CID-keyed custom font encodings will fall back to metadata inspection without OCR text.
   - Video and audio files are stored immutably with SHA-256 integrity, size, MIME verification, and manual metadata/annotations, without automated speech-to-text transcription.
3. **Custom PDF Report Writer Character Set**:
   - The zero-dependency PDF 1.4 writer (`packages/core/src/report-engine/pdf-writer.ts`) uses built-in PDF Type 1 Helvetica and Courier fonts with WinAnsi (`CP1252`) encoding. Non-Latin scripts (e.g., Arabic, CJK, Cyrillic) are shown as `?` in PDF output, and the PDF says so on its first page. **Print** on the report page has no such limit, and the structured **JSON Report** and **Verified Backup Archive** preserve full UTF-8 fidelity.
4. **Graph Analytics Scaling Cap**:
   - Exact Brandes betweenness centrality has $O(V \cdot E)$ complexity. To preserve responsiveness on very large graphs, `computeBetweennessCentrality()` enforces a configurable `maxNodes` cap (default `500` nodes), cleanly reporting `computed: false` with an explicit `skippedReason` above that threshold rather than freezing the browser or worker.
5. **In-Memory Per-User Search Index Cache**:
   - `SearchService` maintains an application-level positional BM25F inverted index per user validated by a lightweight PostgreSQL watermark query. This yields sub-10ms query latency for single-node deployments up to tens of thousands of records, but multi-replica horizontal deployments would require a shared search backend or cross-node invalidation bus.
6. **Single-Investigator Workspace Ownership Model**:
   - The database schema (`users`, `sessions`, `audit_events.actor_id`, `investigations.owner_id`) and authorization layer are architected for multi-user extension, while the v1 release implements strict single-owner isolation per investigation (no shared case memberships or RBAC team grants yet).
7. **Deterministic Rules Are Decision Aids, Not Truth Oracles**:
   - Contradiction rules flag potential conflicts based on supplied dates, locations, attributes, hashes, and explicit relationships. Recurring events, remote attendance, or alias collisions can generate false positives; human triage (`confirmed` / `dismissed_false_positive` / `unresolved`) is always required.

---

## 2. Documented Security Boundaries

- **Untrusted File Execution**: Uploaded files are stored under randomized UUID filenames outside web roots, served only with `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, and `Content-Security-Policy: sandbox`. No uploaded file is ever executed or rendered as active HTML/JS.
- **No Arbitrary Custom Rule Code**: Investigator custom rules use 4 strictly validated declarative JSON templates (`entity_attribute_conflict`, `entity_missing_attribute`, `event_date_window_conflict`, `keyword_cooccurrence_conflict`). No `eval()`, `new Function()`, or dynamic script execution exists anywhere in the platform.
- **Local PGlite vs. Production PostgreSQL**: Embedded `PGlite` (`pglite://infrastructure/storage/pgdata`) provides zero-setup local persistence for development and standalone workstation use. For multi-user or production deployments, point `DATABASE_URL` to a dedicated PostgreSQL 16+ server (sample `docker-compose.yml` included) with TLS enabled and externalized encrypted blob storage.
- **Backup Confidentiality**: Exported `.json` backup archives are integrity-verified via canonical SHA-256 checksums to detect tampering or corruption, **not** encrypted at rest. Store exported backups and PDF dossiers on encrypted volumes appropriate to case sensitivity.

---

## 3. Roadmap

1. **Multi-User Collaboration & RBAC**: Case-level collaborator roles (`Lead`, `Analyst`, `Reviewer`, `Read-Only`), real-time WebSocket presence/diff broadcasts, and per-record commenting.
2. **Embedded Unicode Font Subsetting in PDF Writer**: TrueType/CIDFont embedding in `renderReportToPdf()` for full UTF-8 international script rendering (Arabic, Cyrillic, CJK) alongside Helvetica/Courier.
3. **Encrypted Backup Archives**: Optional Web Crypto AES-256-GCM passphrase encryption wrapping the canonical SHA-256 backup envelope.
4. **Pluggable External Extractors & Background Job Queue**: Dedicated worker queue (PostgreSQL `SKIP LOCKED` or Redis/BullMQ) for optional sandboxed OCR (Tesseract), audio transcription, and EXIF/GPS geospatial map correlation.
5. **Approximate Betweenness & Community Detection**: Brandes $k$-source sampling and Louvain modularity clustering for graphs exceeding 5,000 nodes.
