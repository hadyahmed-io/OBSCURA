import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STORAGE_KEY_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.blob$/i;

export class StorageSecurityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StorageSecurityError';
  }
}

export class StorageSizeLimitError extends Error {
  readonly maxBytes: number;
  constructor(maxBytes: number) {
    super(`Uploaded file exceeds maximum permitted size of ${maxBytes} bytes.`);
    this.name = 'StorageSizeLimitError';
    this.maxBytes = maxBytes;
  }
}

export interface StoredBlobResult {
  readonly storageKey: string;
  readonly byteLength: number;
  readonly sha256Hash: string;
}

function findWorkspaceRoot(startDir: string): string {
  let current = path.resolve(startDir);
  for (let i = 0; i < 8; i += 1) {
    if (fs.existsSync(path.join(current, 'pnpm-workspace.yaml'))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return startDir;
}

export class LocalEvidenceStorage {
  readonly rootDir: string;

  constructor(rootDirPath?: string) {
    const rawRoot = rootDirPath ?? process.env.STORAGE_ROOT ?? 'infrastructure/storage/uploads';
    this.rootDir = path.isAbsolute(rawRoot)
      ? path.resolve(rawRoot)
      : path.resolve(findWorkspaceRoot(process.cwd()), rawRoot);
    fs.mkdirSync(this.rootDir, { recursive: true });
  }

  private resolveSafePath(storageKey: string): string {
    if (!STORAGE_KEY_RE.test(storageKey)) {
      throw new StorageSecurityError('Invalid evidence storage key format.');
    }
    const resolved = path.resolve(this.rootDir, storageKey);
    const rootWithSep = this.rootDir.endsWith(path.sep) ? this.rootDir : `${this.rootDir}${path.sep}`;
    if (!resolved.startsWith(rootWithSep)) {
      throw new StorageSecurityError('Storage path escapes isolated evidence root.');
    }
    return resolved;
  }

  private assertUuid(id: string, label: string): void {
    if (!UUID_RE.test(id)) {
      throw new StorageSecurityError(`Invalid ${label} identifier.`);
    }
  }

  /**
   * Streams untrusted upload bytes into an isolated temporary path while computing
   * SHA-256 and enforcing maxBytes, then atomically commits to an immutable .blob key.
   */
  async storeStream(
    investigationId: string,
    readable: Readable,
    maxBytes: number,
  ): Promise<StoredBlobResult> {
    this.assertUuid(investigationId, 'investigationId');
    const blobId = crypto.randomUUID();
    const storageKey = `${investigationId}/${blobId}.blob`;
    const finalPath = this.resolveSafePath(storageKey);
    const invDir = path.dirname(finalPath);
    await fsp.mkdir(invDir, { recursive: true });

    const tmpPath = `${finalPath}.tmp-${crypto.randomBytes(6).toString('hex')}`;
    const writeStream = fs.createWriteStream(tmpPath, { flags: 'wx', mode: 0o600 });
    const hasher = crypto.createHash('sha256');
    let byteLength = 0;

    try {
      for await (const rawChunk of readable) {
        const buf = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk);
        byteLength += buf.length;
        if (byteLength > maxBytes) {
          throw new StorageSizeLimitError(maxBytes);
        }
        hasher.update(buf);
        if (!writeStream.write(buf)) {
          await new Promise<void>((resolve, reject) => {
            writeStream.once('drain', resolve);
            writeStream.once('error', reject);
          });
        }
      }

      await new Promise<void>((resolve, reject) => {
        writeStream.end((err?: Error | null) => {
          if (err) reject(err);
          else resolve();
        });
      });

      await fsp.rename(tmpPath, finalPath);
      return {
        storageKey,
        byteLength,
        sha256Hash: hasher.digest('hex'),
      };
    } catch (error) {
      await new Promise<void>((resolve) => {
        if (writeStream.closed) {
          resolve();
          return;
        }
        writeStream.once('close', () => resolve());
        writeStream.destroy();
      });
      await fsp.rm(tmpPath, { force: true }).catch(() => {});
      throw error;
    }
  }

  async storeBuffer(
    investigationId: string,
    bytes: Uint8Array,
    maxBytes: number,
  ): Promise<StoredBlobResult> {
    if (bytes.byteLength > maxBytes) {
      throw new StorageSizeLimitError(maxBytes);
    }
    this.assertUuid(investigationId, 'investigationId');
    const blobId = crypto.randomUUID();
    const storageKey = `${investigationId}/${blobId}.blob`;
    const finalPath = this.resolveSafePath(storageKey);
    await fsp.mkdir(path.dirname(finalPath), { recursive: true });

    const tmpPath = `${finalPath}.tmp-${crypto.randomBytes(6).toString('hex')}`;
    try {
      await fsp.writeFile(tmpPath, bytes, { mode: 0o600 });
      await fsp.rename(tmpPath, finalPath);
      const sha256Hash = crypto.createHash('sha256').update(bytes).digest('hex');
      return {
        storageKey,
        byteLength: bytes.byteLength,
        sha256Hash,
      };
    } catch (error) {
      await fsp.rm(tmpPath, { force: true }).catch(() => {});
      throw error;
    }
  }

  async exists(storageKey: string): Promise<boolean> {
    try {
      const fullPath = this.resolveSafePath(storageKey);
      await fsp.access(fullPath, fs.constants.R_OK);
      return true;
    } catch {
      return false;
    }
  }

  async readBuffer(storageKey: string): Promise<Uint8Array> {
    const fullPath = this.resolveSafePath(storageKey);
    const buf = await fsp.readFile(fullPath);
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  createReadStream(storageKey: string): fs.ReadStream {
    const fullPath = this.resolveSafePath(storageKey);
    return fs.createReadStream(fullPath);
  }

  async computeFileSha256(storageKey: string): Promise<string> {
    const fullPath = this.resolveSafePath(storageKey);
    const hasher = crypto.createHash('sha256');
    const stream = fs.createReadStream(fullPath);
    for await (const chunk of stream) {
      hasher.update(chunk);
    }
    return hasher.digest('hex');
  }

  async deleteBlob(storageKey: string): Promise<void> {
    const fullPath = this.resolveSafePath(storageKey);
    await fsp.rm(fullPath, { force: true });
  }

  async deleteInvestigationBlobs(investigationId: string): Promise<void> {
    this.assertUuid(investigationId, 'investigationId');
    const dir = path.resolve(this.rootDir, investigationId);
    const rootWithSep = this.rootDir.endsWith(path.sep) ? this.rootDir : `${this.rootDir}${path.sep}`;
    if (!dir.startsWith(rootWithSep)) {
      throw new StorageSecurityError('Investigation directory escapes isolated storage root.');
    }
    await fsp.rm(dir, { recursive: true, force: true });
  }
}
