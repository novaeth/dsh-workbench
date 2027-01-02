import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DESIGN_FILE } from '@dsh-workbench/shared/contract/readme';
import { outputTailOf } from '@dsh-workbench/shared/host-internal/platform';
import { WORKBENCH_API_VERSION } from '@dsh-workbench/shared/host-internal/unit';

export { WORKBENCH_API_VERSION };

export function tailOfText(text, lines = 4) {
  return outputTailOf(text, { lines, joiner: ' | ', trim: 'text' });
}

export const PKG_ROOT = fileURLToPath(new URL('../../', import.meta.url)).replace(/[/\\]+$/, '');
export const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url)).replace(/[/\\]+$/, '');
export const PACKAGES_DIR = join(REPO_ROOT, 'packages');

export const BIN = join(PKG_ROOT, 'bin', 'dsh-wb-module.mjs');
export const HELLO = join(PACKAGES_DIR, 'module-hello');

const textCache = new Map();

export function read(path) {
  const key = typeof path === 'string' ? path : fileURLToPath(path);
  if (!textCache.has(key)) textCache.set(key, readFileSync(key, 'utf8'));
  return textCache.get(key);
}

export const FACES = { host: 'src/host.ts', client: 'src/client.tsx' };

export function scaffoldModule(
  dir,
  { host = 'export const manifest = {};\n', client = 'export const card = null;\n', patch = '- id: workbench\n' } = {},
) {
  mkdirSync(join(dir, 'dist'), { recursive: true });
  mkdirSync(join(dir, 'src'), { recursive: true });
  writeFileSync(join(dir, 'cordis.patch.yml'), patch);
  writeFileSync(join(dir, 'src/host.ts'), host);
  writeFileSync(join(dir, 'src/client.tsx'), client);
}

export function runBin(args, cwd, env = process.env) {
  try {
    const out = execFileSync(process.execPath, [BIN, ...args], { cwd, env, encoding: 'utf8', stdio: 'pipe' });
    return { failed: false, out: String(out) };
  } catch (error) {
    return { failed: true, out: `${error.stdout ?? ''}${error.stderr ?? ''}` };
  }
}

export function runCheck(probe, only, workspace) {
  return runBin(
    ['check', '--only', only],
    probe,
    workspace === undefined ? process.env : { ...process.env, DSH_WB_ROOT: workspace },
  );
}

export function expectRedOf(run) {
  return (only, needles) => {
    const result = run(only);
    if (!result.failed) throw new Error(`负例没被判红：check --only ${only}`);
    const missing = needles.filter((needle) => !result.out.includes(needle));
    if (missing.length > 0) {
      throw new Error(`check --only ${only} 判红了，但没说清「${missing.join('、')}」：\n${result.out}`);
    }
    return result;
  };
}

export function runProbe(dir, problems, body) {
  try {
    body();
  } catch (error) {
    problems.push(String(error?.message ?? error).split('\n')[0]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function probeFiles(prefix, files) {
  const dir = mkdtempSync(join(PACKAGES_DIR, prefix));
  return {
    dir,
    ...Object.fromEntries(Object.entries(files).map(([name, path]) => [name, join(dir, path)])),
  };
}

export async function withCleanup(title, report, dirs, body) {
  try {
    await body();
    report(title, true);
  } catch (error) {
    report(title, false, error.message.slice(0, 200));
  } finally {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  }
}

export const declaration = (unit, extra = {}) => ({
  apiVersion: WORKBENCH_API_VERSION,
  unit,
  title: { zh: `${unit} 模块`, en: `${unit} module` },
  card: null,
  tools: [],
  host: { inject: [] },
  ...extra,
});

export function manifestOf(unit, workbench = declaration(unit)) {
  return `${JSON.stringify(
    {
      name: `@dsh-workbench/module-${unit}`,
      version: '0.0.1',
      private: true,
      type: 'module',
      peerDependencies: { '@dsh-workbench/core': '^0.1.0' },
      scripts: { build: 'x', typecheck: 'x', test: 'x', selfcheck: 'x' },
      dsh: {
        bundle: { patch: './cordis.patch.yml' },
        client: { platform: 'web', inject: ['@dsh-workbench/core'], external: ['@dsh-workbench/core/client'] },
        workbench,
        workbenchFaces: FACES,
      },
    },
    null,
    2,
  )}\n`;
}

export function linkToolchain(toolchain, modules) {
  mkdirSync(modules, { recursive: true });
  const from = join(toolchain, 'node_modules');
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    if (!entry.name.startsWith('@')) {
      symlinkSync(join(from, entry.name), join(modules, entry.name), 'junction');
      continue;
    }
    mkdirSync(join(modules, entry.name), { recursive: true });
    for (const inner of readdirSync(join(from, entry.name))) {
      symlinkSync(join(from, entry.name, inner), join(modules, entry.name, inner), 'junction');
    }
  }
  mkdirSync(join(modules, '@dsh-workbench'), { recursive: true });
  const fromBin = join(from, '.bin');
  if (existsSync(fromBin)) {
    mkdirSync(join(modules, '.bin'), { recursive: true });
    for (const entry of readdirSync(fromBin)) {
      const target = join(modules, '.bin', entry);
      copyFileSync(join(fromBin, entry), target);
      if (process.platform !== 'win32') chmodSync(target, 0o755);
    }
  }
}

export function linkIfMissing(target, path) {
  if (!existsSync(path)) symlinkSync(target, path, 'junction');
}

export function findToolchain() {
  const candidates = readdirSync(PACKAGES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => join(PACKAGES_DIR, entry.name))
    .filter(
      (dir) =>
        existsSync(join(dir, 'node_modules', '@dsh-workbench', 'core')) &&
        existsSync(join(dir, 'node_modules', '@dsh-workbench', 'module-tools')) &&
        existsSync(join(dir, 'node_modules', '.bin', 'vitest')),
    );
  return candidates.find((dir) => existsSync(join(dir, 'node_modules', '.bin', 'jscpd'))) ?? candidates[0];
}

const PENDING = '（待填）';

export function fillPending(value) {
  if (typeof value === 'string') return value === PENDING ? '填好' : value;
  if (Array.isArray(value)) return value.map(fillPending);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fillPending(item)]));
  }
  return value;
}

export function fillPendingDesign(dir) {
  const file = join(dir, DESIGN_FILE);
  writeFileSync(file, `${JSON.stringify(fillPending(JSON.parse(readFileSync(file, 'utf8'))), null, 2)}\n`);
  const sourceFile = join(dir, 'readme.json');
  if (existsSync(sourceFile)) {
    const source = JSON.parse(readFileSync(sourceFile, 'utf8'));
    for (const key of ['title', 'summary', 'see', 'do', 'agent', 'data', 'install', 'trouble']) {
      const value = source[key];
      if (typeof value === 'string' && value.includes('（待填')) source[key] = '填好';
      if (Array.isArray(value)) {
        source[key] = value.map((one) => {
          if (typeof one === 'string') return one.includes('（待填') ? '填好' : one;
          if (one !== null && typeof one === 'object' && typeof one.text === 'string' && one.text.includes('（待填')) {
            return { ...one, text: '填好' };
          }
          return one;
        });
      }
    }
    if (Array.isArray(source.shots)) {
      source.shots = source.shots.map((one) => ({ ...one, ascii: '┌─ 卡片 ─┐\n│ ● 标题 │\n└────────┘' }));
    }
    writeFileSync(sourceFile, `${JSON.stringify(source, null, 2)}\n`);
  }
}

export function writeCoverageReport(dir) {
  const src = join(dir, 'src');
  const output = [];
  const walk = (folder, prefix) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const next = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) walk(join(folder, entry.name), next);
      else output.push(next);
    }
  };
  walk(src, '');
  const rels = output
    .filter((rel) => /\.(ts|tsx)$/.test(rel) && !rel.includes('__tests__/') && !/\.(test|spec)\./.test(rel))
    .sort();
  const metric = { total: 1, covered: 1, skipped: 0, pct: 100 };
  const report = { total: { lines: metric, statements: metric, functions: metric, branches: metric, branchesTrue: metric } };
  for (const rel of rels) {
    report[join(src, rel)] = { lines: metric, statements: metric, functions: metric, branches: metric };
  }
  mkdirSync(join(dir, 'coverage'), { recursive: true });
  writeFileSync(join(dir, 'coverage', 'coverage-summary.json'), JSON.stringify(report));
  return rels.length;
}
