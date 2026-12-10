import { readFileSync } from 'node:fs';

const FIXTURE = JSON.parse(readFileSync(new URL('../desktop-smoke/fixture.json', import.meta.url), 'utf8'));
const CONSTANTS = readFileSync(new URL('../../packages/shared/src/config/constants.ts', import.meta.url), 'utf8');
const EXTENSION_BACKGROUND = readFileSync(
  new URL('../../packages/adapter-runtime/vendor/browser-extension/dist/background.js', import.meta.url),
  'utf8',
);
const CLI_PIN = /OPENCLI_PIN\s*=\s*"([^"]+)"/u.exec(CONSTANTS)?.[1] ?? '';
const EXTENSION_COMPAT_RANGE = /compatRange:\s*"([^"]+)"/u.exec(EXTENSION_BACKGROUND)?.[1] ?? '';
const json = process.argv.includes('--json');
const heartbeat = process.argv.includes('--heartbeat');

function versionPartsOf(text) {
  const found = /(\d+)\.(\d+)\.(\d+)/u.exec(text ?? '');
  return found === null ? undefined : [Number(found[1]), Number(found[2]), Number(found[3])];
}

function compareVersions(left, right) {
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index] < right[index] ? -1 : 1;
  }
  return 0;
}

function rangeTestOf(range) {
  const found = /^(>=|>|\^)?\s*(\d+)\.(\d+)\.(\d+)$/u.exec(range.trim());
  if (found === null) return undefined;
  const operator = found[1] ?? '';
  const target = [Number(found[2]), Number(found[3]), Number(found[4])];
  return (version) => {
    const order = compareVersions(version, target);
    if (operator === '>') return order > 0;
    if (operator === '>=') return order >= 0;
    if (operator === '^') return order >= 0 && version[0] === target[0];
    return order === 0;
  };
}

async function headDesktop(url) {
  const response = await fetch(url, { method: 'HEAD', redirect: 'follow' });
  if (!response.ok) throw new Error(`${url} -> ${response.status}`);
  const disposition = response.headers.get('content-disposition') ?? '';
  const version = /filename="deepseek-harness-([^"]+?)-(?:mac|win)-/u.exec(disposition)?.[1];
  return {
    url,
    etag: (response.headers.get('etag') ?? '').replace(/^"|"$/gu, ''),
    version: version ?? '',
  };
}

const cftMeta = await fetch(
  'https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json',
).then((response) => response.json());
const opencliLatest = await fetch('https://github.com/jackwener/opencli/releases/latest', { redirect: 'follow' });
const opencliTag = opencliLatest.url.split('/').pop() ?? '';
const opencliAssets = await fetch(`https://github.com/jackwener/opencli/releases/expanded_assets/${opencliTag}`).then(
  (response) => response.text(),
);
const opencliAsset = /opencli-extension-v[0-9.]+\.zip/u.exec(opencliAssets)?.[0] ?? '';
const opencliCliResponse = await fetch('https://registry.npmjs.org/@jackwener%2Fopencli/latest');
const opencliCli = opencliCliResponse.ok ? await opencliCliResponse.json() : {};
const opencliCliVersion = typeof opencliCli.version === 'string' ? opencliCli.version : '';
const cliChanged = opencliCliVersion !== '' && CLI_PIN !== '' && opencliCliVersion !== CLI_PIN;

function extensionCompatOf() {
  const parts = versionPartsOf(opencliCliVersion);
  const test = rangeTestOf(EXTENSION_COMPAT_RANGE);
  if (parts === undefined || test === undefined) return 'unknown';
  return test(parts) ? 'ok' : 'unsatisfied';
}
const extensionCompat = extensionCompatOf();
const extensionIncompatible = extensionCompat === 'unsatisfied';

const desktopMac = await headDesktop(FIXTURE.desktop.macosArm64.url);
const desktopWin = await headDesktop(FIXTURE.desktop.windowsX64.url);
const desktopVersion = desktopMac.version || desktopWin.version;
const desktopVersionChanged = desktopVersion !== '' && desktopVersion !== FIXTURE.desktop.version;
const desktopEtagChanged =
  desktopMac.etag !== FIXTURE.desktop.macosArm64.etag || desktopWin.etag !== FIXTURE.desktop.windowsX64.etag;
const desktopChanged = desktopEtagChanged || desktopVersionChanged;
const chromeChanged = cftMeta.channels.Stable.version !== FIXTURE.chromeForTesting.version;
const opencliChanged =
  opencliTag !== FIXTURE.opencliExtension.tag || opencliAsset !== FIXTURE.opencliExtension.asset;
const browserChanged = chromeChanged || opencliChanged;
const changes = [];

if (desktopVersionChanged) {
  changes.push(
    `desktop version: ${FIXTURE.desktop.version} -> ${desktopVersion}（产物 ETag ${desktopEtagChanged ? '也变了' : '没变'}）`,
  );
}
if (desktopMac.etag !== FIXTURE.desktop.macosArm64.etag) changes.push(`desktop macos: ${desktopMac.etag}`);
if (desktopWin.etag !== FIXTURE.desktop.windowsX64.etag) changes.push(`desktop windows: ${desktopWin.etag}`);
if (chromeChanged) changes.push(`chrome: ${cftMeta.channels.Stable.version}`);
if (cliChanged) {
  changes.push(
    `opencli CLI: ${CLI_PIN} -> ${opencliCliVersion}（跑 opencli-latest canary；扩展钉在 ${FIXTURE.opencliExtension.tag}）`,
  );
}
if (extensionIncompatible) {
  changes.push(`opencli 扩展不认 CLI ${opencliCliVersion}：随包扩展要求 ${EXTENSION_COMPAT_RANGE}，该抬扩展 pin 了`);
}

const result = {
  changed: desktopChanged || chromeChanged || cliChanged || extensionIncompatible,
  desktopChanged,
  chromeChanged,
  cliChanged,
  extensionIncompatible,
  opencliChanged,
  browserChanged,
  heartbeat,
  changes,
  desktop: {
    pinnedVersion: FIXTURE.desktop.version,
    latestVersion: desktopVersion,
    versionChanged: desktopVersionChanged,
    etagChanged: desktopEtagChanged,
    macos: { pinnedEtag: FIXTURE.desktop.macosArm64.etag, latestEtag: desktopMac.etag, url: desktopMac.url },
    windows: { pinnedEtag: FIXTURE.desktop.windowsX64.etag, latestEtag: desktopWin.etag, url: desktopWin.url },
  },
  chrome: { pinnedVersion: FIXTURE.chromeForTesting.version, latestVersion: cftMeta.channels.Stable.version },
  opencli: {
    pinnedTag: FIXTURE.opencliExtension.tag,
    latestTag: opencliTag,
    pinnedAsset: FIXTURE.opencliExtension.asset,
    latestAsset: opencliAsset,
  },
  cli: {
    pinnedVersion: CLI_PIN,
    latestVersion: opencliCliVersion,
    extensionPinnedTag: FIXTURE.opencliExtension.tag,
    extensionCompatRange: EXTENSION_COMPAT_RANGE,
    extensionCompat,
  },
};

if (json) {
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
} else {
  process.stdout.write(
    [
      `changed: ${String(result.changed)}`,
      `desktop: ${result.desktop.pinnedVersion} -> ${result.desktop.latestVersion} (${desktopMac.etag} / ${desktopWin.etag})`,
      `chrome: ${result.chrome.pinnedVersion} -> ${result.chrome.latestVersion}`,
      `opencli CLI: ${result.cli.pinnedVersion} -> ${result.cli.latestVersion}（扩展 ${result.cli.extensionPinnedTag} 要求 ${result.cli.extensionCompatRange || '?'}：${result.cli.extensionCompat}）`,
      `opencli（不跟上游）: ${result.opencli.pinnedTag} -> ${result.opencli.latestTag} (${result.opencli.latestAsset})`,
      ...changes.map((one) => `  - ${one}`),
    ].join('\n'),
  );
  process.stdout.write('\n');
}
