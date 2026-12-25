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

async function listRows(args, parse, label) {
  const run = await raw(args);
  const text = outputOf(run);
  if (run.exitCode !== 0) fail(label + ' failed: ' + text.trim().slice(-1200));
  const rows = parse(text);
  if (rows === undefined) fail(label + ' output did not parse: ' + text.trim().slice(-1200));
  return { rows, text };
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
}

const listing = adapterModel
  ? {
      args: ['list', '--catalog', '-f', 'json'],
      parse: parseCommandRows,
      field: 'site',
      label: 'opencli list --catalog',
      missing: 'opencli catalog does not contain site ',
      success: 'catalog lists site',
    }
  : {
      args: ['plugin', 'list', '-f', 'json'],
      parse: parsePluginRows,
      field: 'name',
      label: 'legacy plugin list',
      missing: 'legacy plugin list does not contain ',
      success: 'legacy plugin listed',
    };
const listed = await listRows(listing.args, listing.parse, listing.label);
if (!listed.rows.some((row) => row[listing.field] === pluginId)) {
  fail(listing.missing + pluginId + ': ' + listed.text.trim().slice(-1200));
}
console.log(listing.success + ': ' + pluginId);

const commandRun = await raw([pluginId, 'hello']);
const commandText = outputOf(commandRun);
if (commandRun.exitCode !== 0) {
  fail('opencli ' + pluginId + ' hello failed: ' + commandText.trim().slice(-1200));
}
if (!commandText.includes('hello from opencli-plugin-hello')) {
  fail('opencli ' + pluginId + ' hello returned an unexpected result: ' + commandText.trim().slice(-1200));
}
console.log('command ok: opencli ' + pluginId + ' hello');
