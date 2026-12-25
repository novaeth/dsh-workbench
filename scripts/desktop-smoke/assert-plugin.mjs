import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execa } from 'execa';
import semver from 'semver';
import {
  OPENCLI_MANIFEST_FILE,
  installModelOfVersion,
  userAdapterSiteDir,
} from '../../packages/adapter-runtime/dist/index.js';
import { parseCommandRows, parsePluginRows } from '../../packages/adapter-supply/dist/index.js';

const pkgName = (process.env.DESKTOP_SMOKE_PLUGIN ?? '').trim();
const bin = (process.env.DESKTOP_SMOKE_OPENCLI ?? '').trim();
if (pkgName === '') throw new Error('DESKTOP_SMOKE_PLUGIN is empty');
if (bin === '') throw new Error('DESKTOP_SMOKE_OPENCLI is empty');

const manifestFile = join('scripts', 'desktop-smoke', 'plugins', pkgName, 'opencli-plugin.json');
const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
const pluginId = typeof manifest.name === 'string' ? manifest.name.trim() : '';
if (pluginId === '') throw new Error('plugin manifest has no name: ' + manifestFile);

function raw(args) {
  if (process.platform === 'win32') {
    return execa(process.env.ComSpec ?? 'cmd.exe', ['/d', '/c', bin, ...args], {
      reject: false,
      timeout: 120_000,
    });
  }
  return execa(bin, args, { reject: false, timeout: 120_000 });
}

function outputOf(run) {
  return [String(run.stdout ?? ''), String(run.stderr ?? '')].filter((one) => one !== '').join('\n');
}

function fail(message) {
  throw new Error(message);
}

const versionRun = await raw(['--version']);
const versionText = outputOf(versionRun).trim();
const version = /\bv?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/u.exec(versionText)?.[1] ?? '';
if (versionRun.exitCode !== 0 || semver.valid(version) === null) {
  fail('opencli --version failed: ' + JSON.stringify({ exitCode: versionRun.exitCode, text: versionText }));
}

const adapterModel = installModelOfVersion(version) === 'adapter';
console.log('opencli ' + version + ' · ' + (adapterModel ? 'user adapter model' : 'legacy plugin model'));

if (adapterModel) {
  const site = userAdapterSiteDir(pluginId);
  if (!existsSync(join(site, OPENCLI_MANIFEST_FILE))) {
    fail('adapter site is missing: ' + site);
  }
  console.log('adapter site present: ' + site);

  const catalogRun = await raw(['list', '--catalog', '-f', 'json']);
  const catalogText = outputOf(catalogRun);
  if (catalogRun.exitCode !== 0) {
    fail('opencli list --catalog failed: ' + catalogText.trim().slice(-1200));
  }
  const catalogRows = parseCommandRows(catalogText);
  if (catalogRows === undefined) {
    fail('opencli list --catalog output did not parse: ' + catalogText.trim().slice(-1200));
  }
  if (!catalogRows.some((row) => row.site === pluginId)) {
    fail('opencli catalog does not contain site ' + pluginId + ': ' + catalogText.trim().slice(-1200));
  }
  console.log('catalog lists site: ' + pluginId);
} else {
  const listRun = await raw(['plugin', 'list', '-f', 'json']);
  const listText = outputOf(listRun);
  if (listRun.exitCode !== 0) {
    fail('legacy plugin list failed: ' + listText.trim().slice(-1200));
  }
  const rows = parsePluginRows(listText);
  if (rows === undefined) {
    fail('legacy plugin list output did not parse: ' + listText.trim().slice(-1200));
  }
  if (!rows.some((row) => row.name === pluginId)) {
    fail('legacy plugin list does not contain ' + pluginId + ': ' + listText.trim().slice(-1200));
  }
  console.log('legacy plugin listed: ' + pluginId);
}

const commandRun = await raw([pluginId, 'hello']);
const commandText = outputOf(commandRun);
if (commandRun.exitCode !== 0) {
  fail('opencli ' + pluginId + ' hello failed: ' + commandText.trim().slice(-1200));
}
if (!commandText.includes('hello from opencli-plugin-hello')) {
  fail('opencli ' + pluginId + ' hello returned an unexpected result: ' + commandText.trim().slice(-1200));
}
console.log('command ok: opencli ' + pluginId + ' hello');
