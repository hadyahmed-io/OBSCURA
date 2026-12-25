import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  LocalEvidenceStorage,
  StorageSecurityError,
  StorageSizeLimitError,
} from './index.js';

describe('@obscura/storage LocalEvidenceStorage', () => {
  let tempRoot: string;
  let storage: LocalEvidenceStorage;
  const invId = '11111111-1111-4111-8111-111111111111';

  beforeEach(async () => {
    tempRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'obscura-storage-test-'));
    storage = new LocalEvidenceStorage(tempRoot);
  });

  afterEach(async () => {
    await fsp.rm(tempRoot, { recursive: true, force: true });
  });

  it('streams blobs into isolated storage keys and verifies SHA-256 integrity', async () => {
    const payload = Buffer.from('Forensic chain-of-custody test payload 2026', 'utf8');
    const expectedHash = crypto.createHash('sha256').update(payload).digest('hex');

    const stored = await storage.storeStream(invId, Readable.from([payload]), 1024 * 1024);
    expect(stored.byteLength).toBe(payload.length);
    expect(stored.sha256Hash).toBe(expectedHash);
    expect(await storage.exists(stored.storageKey)).toBe(true);
    expect(await storage.computeFileSha256(stored.storageKey)).toBe(expectedHash);

    await storage.deleteBlob(stored.storageKey);
    expect(await storage.exists(stored.storageKey)).toBe(false);
  });

  it('rejects uploads exceeding maxBytes and cleans up temporary files', async () => {
    const oversized = Buffer.alloc(2048, 0x41);
    await expect(
      storage.storeStream(invId, Readable.from([oversized]), 1024),
    ).rejects.toThrow(StorageSizeLimitError);

    const invDir = path.join(tempRoot, invId);
    const entries = await fsp.readdir(invDir).catch(() => []);
    expect(entries).toHaveLength(0);
  });

  it('rejects path traversal and malformed storage keys', async () => {
    await expect(storage.readBuffer('../../etc/passwd')).rejects.toThrow(StorageSecurityError);
    await expect(storage.readBuffer(`${invId}/../escape.blob`)).rejects.toThrow(
      StorageSecurityError,
    );
    await expect(storage.deleteInvestigationBlobs('../outside')).rejects.toThrow(
      StorageSecurityError,
    );
  });
});
