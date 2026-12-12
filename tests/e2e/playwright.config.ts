import { defineConfig } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

function reportsDir(): string {
  const value = process.env.WB_E2E_REPORTS_DIR?.trim() ?? '';
  return value === '' ? path.join(here, 'reports') : path.resolve(value);
}

const reports = reportsDir();

export default defineConfig({
  testDir: './specs',
  outputDir: path.join(reports, 'test-results'),
  globalSetup: './global-setup.ts',
  globalTeardown: './global-teardown.ts',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI === 'true' ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [
    ['list'],
    ['html', { outputFolder: path.join(reports, 'html'), open: 'never' }],
    ['json', { outputFile: path.join(reports, 'results.json') }],
  ],
  use: {
    locale: 'zh-CN',
    viewport: { width: 1440, height: 900 },
  },
  projects: [
    { name: 'scenes', testMatch: ['**/scenes.spec.ts', '**/groups/**/*.spec.ts', '**/coverage.spec.ts'] },
    { name: 'flows', testMatch: ['**/flows/**/*.spec.ts'] },
    { name: 'lifecycle', testMatch: ['**/disable-restart.spec.ts'] },
    { name: 'shots', testMatch: ['**/shots/**/*.spec.ts'] },
  ],
});
