import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Browser, detectBrowserPlatform, install } from '@puppeteer/browsers';
import { FIXTURE } from '../../../scripts/desktop-smoke/fixture.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const runtime = path.join(root, 'tests', 'e2e', '.runtime');
mkdirSync(runtime, { recursive: true });
const explicit = process.env.WB_CHROME_EXECUTABLE?.trim();
if (explicit !== undefined && explicit !== '') {
  writeFileSync(path.join(runtime, 'chrome.json'), JSON.stringify({ executablePath: explicit }, null, 2) + '\n');
  console.log(`chrome: ${explicit}`);
  process.exit(0);
}
const platform = detectBrowserPlatform();
if (platform === undefined) throw new Error(`认不出平台：${process.platform}/${process.arch}`);
const buildId = FIXTURE.chromeForTesting.version;
const installed = await install({
  browser: Browser.CHROME,
  buildId,
  cacheDir: path.join(runtime, 'cft-cache'),
  platform,
});
writeFileSync(path.join(runtime, 'chrome.json'), JSON.stringify({ executablePath: installed.executablePath }, null, 2) + '\n');
console.log(`chrome: ${installed.executablePath}`);
