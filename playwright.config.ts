import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';

/**
 * Reuses a pre-installed Chromium binary in the local ms-playwright cache if present,
 * avoiding redundant browser downloads on developer workstations while remaining fully
 * portable when Playwright's default browser is installed in CI.
 */
function detectCachedChromium(): string | undefined {
  const candidates: string[] = [];
  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    candidates.push(path.join(localAppData, 'ms-playwright'));
  }
  candidates.push(path.join(os.homedir(), '.cache', 'ms-playwright'));

  for (const root of candidates) {
    if (!fs.existsSync(root)) continue;
    const dirs = fs
      .readdirSync(root)
      .filter((d) => d.startsWith('chromium-'))
      .sort()
      .reverse();
    for (const dir of dirs) {
      const winBin = path.join(root, dir, 'chrome-win64', 'chrome.exe');
      if (fs.existsSync(winBin)) return winBin;
      const linuxBin = path.join(root, dir, 'chrome-linux', 'chrome');
      if (fs.existsSync(linuxBin)) return linuxBin;
    }
  }
  return undefined;
}

const cachedChromium = detectCachedChromium();

// The tests create accounts and cases, so the app they start keeps its data in a throwaway folder.
const testData = path.join(os.tmpdir(), `obscura-e2e-${process.pid}`);

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: {
    timeout: 12_000,
  },
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: cachedChromium ? { executablePath: cachedChromium } : undefined,
  },
  webServer: {
    command: 'pnpm dev',
    // Through the page's own address, so both the page and the server behind it are ready.
    url: 'http://127.0.0.1:5173/api/v1/health',
    reuseExistingServer: true,
    timeout: 45_000,
    env: {
      DATABASE_URL: `pglite://${path.join(testData, 'db').replaceAll('\\', '/')}`,
      STORAGE_ROOT: path.join(testData, 'uploads'),
    },
  },
});
