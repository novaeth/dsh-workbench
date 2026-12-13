import { readFileSync } from 'node:fs';
import { desktopUrlOf } from '../desktop-smoke/fixture.mjs';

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

function orderKeyOf(text) {
  const found = /(\d+)\.(\d+)\.(\d+)/u.exec(text ?? '');
  return found === null ? undefined : [found[1], found[2], found[3]].map((one) => one.padStart(8, '0')).join('.');
}

function rangeAcceptsOf(range) {
  const found = /^(>=|>|\^)?\s*(\d+)\.(\d+)\.(\d+)$/u.exec(range.trim());
  if (found === null) return undefined;
  const operator = found[1] ?? '';
  const floor = orderKeyOf(`${found[2]}.${found[3]}.${found[4]}`);
  return (key) => {
    if (operator === '>') return key > floor;
    if (operator === '>=') return key >= floor;
    if (operator === '^') return key >= floor && key.slice(0, 8) === floor.slice(0, 8);
    return key === floor;
  };
}

function driftOf(pinned, latest) {
  const pinnedKey = orderKeyOf(pinned);
  const latestKey = orderKeyOf(latest);
  if (pinnedKey === undefined || latestKey === undefined) return 'unknown';
  if (pinnedKey === latestKey) return 'none';
  return pinnedKey > latestKey ? 'ahead' : 'behind';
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
  const key = orderKeyOf(opencliCliVersion);
  const accepts = rangeAcceptsOf(EXTENSION_COMPAT_RANGE);
  if (key === undefined || accepts === undefined) return 'unknown';
  return accepts(key) ? 'ok' : 'unsatisfied';
}
const extensionCompat = extensionCompatOf();
const extensionIncompatible = extensionCompat === 'unsatisfied';

const desktopMac = await headDesktop(desktopUrlOf(FIXTURE.desktop.macosArm64.url));
const desktopWin = await headDesktop(desktopUrlOf(FIXTURE.desktop.windowsX64.url));
const desktopVersion = desktopMac.version || desktopWin.version;
const desktopVersionChanged = desktopVersion !== '' && desktopVersion !== FIXTURE.desktop.version;
const desktopEtagChanged =
  desktopMac.etag !== FIXTURE.desktop.macosArm64.etag || desktopWin.etag !== FIXTURE.desktop.windowsX64.etag;
const desktopChanged = desktopEtagChanged || desktopVersionChanged;
const chromeChanged = cftMeta.channels.Stable.version !== FIXTURE.chromeForTesting.version;
const opencliChanged =
  opencliTag !== FIXTURE.opencliExtension.tag || opencliAsset !== FIXTURE.opencliExtension.asset;
const browserChanged = chromeChanged || opencliChanged;
const desktopDrift = desktopVersionChanged
  ? driftOf(FIXTURE.desktop.version, desktopVersion)
  : desktopEtagChanged
    ? 'etag'
    : 'none';
const chromeDrift = driftOf(FIXTURE.chromeForTesting.version, cftMeta.channels.Stable.version);
const cliDrift = driftOf(CLI_PIN, opencliCliVersion);
const driftWords = {
  none: '一致',
  behind: '上游前进',
  ahead: '上游回退',
  etag: '产物变了、版本没变',
  unknown: '认不出方向',
};
const changes = [];

if (desktopVersionChanged) {
  changes.push(
    desktopDrift === 'ahead'
      ? `desktop version: 上游从 ${FIXTURE.desktop.version} 回退到 ${desktopVersion}（fixture 在前，不要升级；回退 fixture 到 ${desktopVersion}）`
      : `desktop version: ${FIXTURE.desktop.version} -> ${desktopVersion}（上游前进，升级 fixture；产物 ETag ${desktopEtagChanged ? '也变了' : '没变'}）`,
  );
}
if (desktopMac.etag !== FIXTURE.desktop.macosArm64.etag) changes.push(`desktop macos: ${desktopMac.etag}`);
if (desktopWin.etag !== FIXTURE.desktop.windowsX64.etag) changes.push(`desktop windows: ${desktopWin.etag}`);
if (chromeChanged) {
  changes.push(
    chromeDrift === 'ahead'
      ? `chrome: 上游从 ${FIXTURE.chromeForTesting.version} 回退到 ${cftMeta.channels.Stable.version}（fixture 在前，不要升级；回退 fixture 到 ${cftMeta.channels.Stable.version}）`
      : `chrome: ${FIXTURE.chromeForTesting.version} -> ${cftMeta.channels.Stable.version}（上游前进，升级 fixture）`,
  );
}
if (cliChanged) {
  changes.push(
    cliDrift === 'ahead'
      ? `opencli CLI: 上游从 ${CLI_PIN} 撤回到 ${opencliCliVersion}（fixture 在前，不要抬 OPENCLI_PIN）`
      : `opencli CLI: ${CLI_PIN} -> ${opencliCliVersion}（跑 opencli-latest canary；扩展钉在 ${FIXTURE.opencliExtension.tag}）`,
  );
}
if (extensionIncompatible) {
  changes.push(`opencli 扩展不认 CLI ${opencliCliVersion}：随包扩展要求 ${EXTENSION_COMPAT_RANGE}，该抬扩展 pin 了`);
}

const drifts = [desktopDrift, chromeDrift, cliDrift];
const title = drifts.includes('ahead') && !drifts.includes('behind') ? 'compat: 上游版本漂移（回退）' : 'compat: 上游版本漂移';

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
  drift: { desktop: desktopDrift, chrome: chromeDrift, cli: cliDrift },
  title,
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
      `desktop: ${result.desktop.pinnedVersion} -> ${result.desktop.latestVersion}（${driftWords[desktopDrift]}）`,
      `chrome: ${result.chrome.pinnedVersion} -> ${result.chrome.latestVersion}（${driftWords[chromeDrift]}）`,
      `opencli CLI: ${result.cli.pinnedVersion} -> ${result.cli.latestVersion}（扩展 ${result.cli.extensionPinnedTag} 要求 ${result.cli.extensionCompatRange || '?'}：${result.cli.extensionCompat}）`,
      `opencli（不跟上游）: ${result.opencli.pinnedTag} -> ${result.opencli.latestTag} (${result.opencli.latestAsset})`,
      ...changes.map((one) => `  - ${one}`),
    ].join('\n'),
  );
  process.stdout.write('\n');
}
