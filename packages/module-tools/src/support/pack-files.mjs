import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, matchesGlob } from 'node:path';
import { looseJsonOf } from '@dsh-workbench/shared/host-internal/guards';
import { exportPathsOf } from '@dsh-workbench/shared/host-internal/supply';
import { outputTailOf } from '@dsh-workbench/shared/host-internal/platform';

export const REQUIRED_MODULE_FILES = ['dist/host.js', 'client.js', 'package.json', 'CHANGELOG.md'];
const GLOB_CHARS = /[*?[\]{}]/;
const PACK_ARGS = ['pack', '--dry-run', '--json', '--ignore-scripts'];

export function normalizePackPath(value) {
  return String(value).trim().replace(/^\.\//, '').replace(/\/+$/, '');
}

export function safePackPath(value) {
  const one = normalizePackPath(value);
  if (one === '' || one.startsWith('/') || one.includes('\\') || /^[a-zA-Z]:/.test(one)) return undefined;
  if (one.split('/').some((part) => part === '' || part === '.' || part === '..')) return undefined;
  return one;
}

export function isWorkbenchModule(manifest) {
  return typeof manifest?.dsh?.workbench?.unit === 'string' && manifest.dsh.workbench.unit !== '';
}

export function missingRequiredModuleFiles(files) {
  return REQUIRED_MODULE_FILES.filter((one) => !files.includes(one));
}

export function moduleBundleFileMissing(manifest, files) {
  return manifest?.dsh?.bundle !== undefined && !files.includes('cordis.patch.yml');
}

export function tailOfText(text) {
  return outputTailOf(text, { lines: 6, joiner: ' | ', trim: 'both', dropEmpty: true });
}

export function packResultOf(stdout, fail = (message) => new Error(message)) {
  const raw = String(stdout ?? '');
  const start = raw.search(/[[{]/);
  if (start === -1) throw fail(`npm pack 没有输出 JSON：${raw.slice(0, 200)}`);
  const parsed = looseJsonOf(raw);
  if (parsed === undefined) throw fail(`npm pack 输出不是合法 JSON：${raw.slice(start, start + 200)}`);
  const first = Array.isArray(parsed) ? parsed[0] : parsed;
  const files = Array.isArray(first?.files) ? first.files.map((one) => normalizePackPath(one?.path ?? one)) : [];
  if (files.length === 0) throw fail('npm pack 未列出包内容');
  return {
    files,
    entryCount: typeof first.entryCount === 'number' ? first.entryCount : files.length,
    size: typeof first.size === 'number' ? first.size : 0,
    unpackedSize: typeof first.unpackedSize === 'number' ? first.unpackedSize : 0,
  };
}

export function localPackOf(exec, root, fail = (message) => new Error(message)) {
  const result = exec('npm', [...PACK_ARGS, '--cache', join(tmpdir(), 'dsh-wb-npm-cache')], {
    cwd: root,
    capture: true,
    allowFailure: true,
  });
  if (result.status !== 0) {
    throw fail(`无法核对本地包内容：${tailOfText(`${result.stdout}\n${result.stderr}`)}`);
  }
  return packResultOf(result.stdout, fail);
}

function declaredFilesOf(manifest) {
  if (!Array.isArray(manifest?.files)) return [];
  return manifest.files
    .map((one) => normalizePackPath(one))
    .filter((one) => one !== '');
}

function declaredEntryHit(entry, files) {
  if (entry.startsWith('!')) return true;
  if (GLOB_CHARS.test(entry)) return files.some((file) => matchesGlob(file, entry));
  return files.some((file) => file === entry || file.startsWith(`${entry}/`));
}

function declaredProblemsOf(manifest, files) {
  return declaredFilesOf(manifest)
    .filter((one) => !declaredEntryHit(one, files))
    .map((one) => `files 中声明了 ${one}，但包中没有它（声明与产物不一致）`);
}

function exportProblemsOf(manifest, files) {
  const entries = exportPathsOf(manifest)
    .map((one) => normalizePackPath(one))
    .filter((one) => one !== '' && !one.endsWith('.css'));
  return entries
    .filter((one) => !files.includes(one))
    .map((one) => `exports 中的 ${one} 不在包中（files 未包含它）`);
}

function unsafePathProblemsOf(files) {
  const unsafe = files.filter((one) => safePackPath(one) === undefined);
  return unsafe.length === 0 ? [] : [`包中包含了不安全的路径：${unsafe.slice(0, 3).join('、')}`];
}

function leakedModuleFilesOf(files) {
  return files.filter(
    (one) =>
      one.startsWith('src/') ||
      one.startsWith('template') ||
      one.endsWith('.npmrc') ||
      one.includes('.env'),
  );
}

function moduleGuardProblemsOf(manifest, files) {
  const problems = [];
  const missing = missingRequiredModuleFiles(files);
  if (missing.length > 0) problems.push(`包中缺少 ${missing.join(' / ')} ；安装后无法启动`);
  if (moduleBundleFileMissing(manifest, files)) {
    problems.push('cordis.patch.yml 不在包中 —— 声明了 dsh.bundle 的包依靠它接入 dsh 组合');
  }
  const leaked = leakedModuleFilesOf(files);
  if (leaked.length > 0) problems.push(`包中包含了不应发布的文件：${leaked.slice(0, 3).join('、')}`);
  return problems;
}

export function modulePackProblems(manifest, files) {
  return [
    ...unsafePathProblemsOf(files),
    ...exportProblemsOf(manifest, files),
    ...moduleGuardProblemsOf(manifest, files),
    ...declaredProblemsOf(manifest, files),
  ];
}

function templateDirsOf(root) {
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('template'))
    .map((entry) => entry.name);
}

function templateDirProblemsOf(templateDirs, declared) {
  return templateDirs
    .filter((one) => !declared.includes(one))
    .map((one) => `模板目录 ${one}/ 不在 files 中（init --template 会立即找不到它）`);
}

export function publishPackProblems({ root, manifest, files }) {
  const templateDirs = templateDirsOf(root);
  const problems = [];
  if (isWorkbenchModule(manifest)) {
    problems.push(...modulePackProblems(manifest, files));
  } else {
    problems.push(...unsafePathProblemsOf(files));
    problems.push(...exportProblemsOf(manifest, files));
    problems.push(...templateDirProblemsOf(templateDirs, declaredFilesOf(manifest)));
    problems.push(...declaredProblemsOf(manifest, files));
  }
  if (existsSync(join(root, 'README.md')) && !files.includes('README.md')) {
    problems.push('README.md 已存在于项目目录但未进入包中');
  }
  const inTemplate = (one) => templateDirs.some((dir) => one.startsWith(`${dir}/`));
  const leftovers = files.filter((one) => !inTemplate(one) && (one.endsWith('.tpl') || one.includes('.init-')));
  if (leftovers.length > 0) problems.push(`包中包含了不应发布的文件：${leftovers.slice(0, 3).join('、')}`);
  return problems;
}

export class PackageManifestError extends Error {}

export function readPackageManifest(root) {
  const file = join(root, 'package.json');
  if (!existsSync(file)) {
    throw new PackageManifestError(`${root} 中没有 package.json —— 该目录不是包目录`);
  }
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new PackageManifestError('package.json 不是合法 JSON');
  }
  if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new PackageManifestError('package.json 不是对象');
  }
  return manifest;
}
