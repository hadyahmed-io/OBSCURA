# OBSCURA — Security Architecture & Documented Limitations

## Implemented Controls (Phases 1–2)

1. **Password Storage**: Passwords are hashed using Node.js `crypto.scrypt` (`N=16384, r=8, p=1`, 64-byte derived key) with a unique cryptographically random 16-byte salt per credential and verified via `crypto.timingSafeEqual`. Passwords are never logged or returned in API responses or audit snapshots.
2. **Session Security**: Authentication issues a 32-byte random opaque token stored in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` enabled automatically when `NODE_ENV=production`). The database stores only the SHA-256 digest of the token, never the plaintext token.
3. **CSRF Protection**: Every authenticated session carries a 32-byte random `csrfToken`. All mutating API endpoints (`POST`, `PUT`, `PATCH`, `DELETE`) under authenticated routes validate the `X-CSRF-Token` request header against the session's token using constant-time comparison.
4. **Authorization Boundaries**: Investigation and evidence queries, uploads, downloads, verification checks, notes, links, duplications, and deletions enforce server-side ownership checks (`owner_id === session.userId`) through centralized policy functions designed to extend to multi-user role/membership tables.
5. **Input Validation & Output Safety**: Every HTTP request body, query string, multipart metadata payload, and path parameter is validated with strict Zod schemas (`@obscura/shared`) before reaching service logic. React JSX escaping prevents reflected/stored HTML injection; no `dangerouslySetInnerHTML` is used.
6. **HTTP Hardening & Rate Limiting**: `@fastify/helmet` enforces restrictive headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, CSP). `@fastify/rate-limit` throttles global traffic and enforces stricter rate limits on authentication routes (`/api/v1/auth/login`, `/api/v1/auth/register`).
7. **Audit Redaction**: `@obscura/core/audit-engine` automatically strips sensitive keys (`password`, `passwordHash`, `token`, `tokenHash`, `csrfToken`, `secret`) before constructing `before_state` / `after_state` audit snapshots.
8. **Safe Evidence Handling (Phase 2)**:
   - Uploaded files are streamed to isolated UUID keys (`<investigationId>/<blobUuid>.blob`) with strict path containment checks, preventing path traversal.
   - Upload sizes are strictly enforced while streaming (`MAX_UPLOAD_BYTES`, default 50 MB), with immediate temporary file cleanup on abort or hash mismatch.
   - Magic-byte signature inspection identifies real file types independently of browser MIME declarations and flags MIME mismatches.
   - File downloads enforce `Content-Security-Policy: default-src 'none'; sandbox` and `X-Content-Type-Options: nosniff`; HTML, SVG, scripts, and non-image binaries are never served inline.
   - Client-side Web Worker SHA-256 digests are cross-checked against server-side streaming SHA-256 digests during upload, and on-demand `/verify` checks detect post-import disk tampering.

## Current Known Limitations

- **Single-Node Rate Limit Store**: Rate limiting currently uses an in-memory store appropriate for single-node local or small-team deployment; horizontal scaling requires a shared Redis store.
- **Local HTTP Development**: In `NODE_ENV=development` on `localhost`, session cookies omit the `Secure` attribute to work over plain HTTP. Production deployments MUST terminate TLS (HTTPS) and set `NODE_ENV=production`.
- **Single-User MVP Ownership**: While the data model includes `users.role` and server-side policy helpers, multi-user team sharing, ACLs, and SSO/MFA are not yet implemented.
- **Backup Encryption**: Export/backup and file-upload isolation controls will be documented and enforced in Phases 2 and 7 as those storage subsystems are introduced.
