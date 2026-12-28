import os from 'node:os';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Without this, tests that upload files would leave them in the real evidence store.
    env: { STORAGE_ROOT: path.join(os.tmpdir(), `obscura-api-tests-${process.pid}`) },
    environment: 'node',
    pool: 'forks',
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
