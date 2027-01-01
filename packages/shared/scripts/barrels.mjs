import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { HOST_INTERNAL_DOMAINS, HOST_INTERNAL_SOURCES } from './host-internal-domains.mjs';
import { PUBLIC_HOST_NAMES } from './host-public.mjs';

const DEFAULT_ROOT = fileURLToPath(new URL('..', import.meta.url));
const ROOT = process.env.WB_SHARED_BARRELS_ROOT ?? DEFAULT_ROOT;
const REPO = join(DEFAULT_ROOT, '..', '..');
const SRC = join(ROOT, 'src');
const BARRELS = ['index.ts', 'host.ts'];
const CHECK = process.argv.includes('--check');

const INTERNAL = new Set([
  'lib/react.ts',
  'host/supply/npm/npm-auth.ts',
  'host/supply/npm/registry-view.ts',
  'host/data/page-probe-auth.ts',
  'host/data/page-probe-request.ts',
  'host/data/page-probe-response.ts',
  'host/data/page-probe-runtime.ts',
  'host/data/page-probe-script.ts',
  'host/data/page-probe-types.ts',
  'host/diy/hold-release.ts',
  'host/schema/json-schema.ts',
  'host/patch/patch-document.ts',
  'host/supply/install/workbench-manifest.ts',
  'host/supply/release/release-versions.ts',
  'host/workshop/workshop-lock.ts',
  'host/workshop/workshop-skeleton.ts',
  'host/workshop/workshop-util.ts',
]);


function isTestingEntry(rel) {
  return rel === 'testing.ts' || rel.startsWith('testing/');
}

function isInternal(rel) {
  return INTERNAL.has(rel);
}

function walk(dir, acc = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === '__tests__' || full === join(SRC, 'host-internal')) continue;
      walk(full, acc);
    } else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)) acc.push(full);
  }
  return acc;
}

function relOf(file, base) {
  return relative(base, file).replace(/\\/g, '/');
}

function specOf(file) {
  return './' + relOf(file, SRC).replace(/\.tsx?$/, '.js');
}

function fileOfSpec(spec, base) {
  const stem = spec.replace(/^\.\//, '').replace(/\.js$/, '');
  for (const ext of ['.ts', '.tsx']) {
    if (existsSync(join(base, `${stem}${ext}`))) return join(base, `${stem}${ext}`);
  }
  throw new Error(`barrel 里保留的再导出指向不存在的文件：${spec}`);
}

const sourceFiles = walk(SRC).filter((file) => !BARRELS.includes(relOf(file, SRC)));
const program = ts.createProgram(sourceFiles, {
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  target: ts.ScriptTarget.ESNext,
  strict: false,
  skipLibCheck: true,
  noEmit: true,
  jsx: ts.JsxEmit.ReactJSX,
});
const checker = program.getTypeChecker();

function moduleExportsOf(file) {
  const source = program.getSourceFile(file);
  if (source === undefined) throw new Error(`读不到源文件：${file}`);
  const moduleSymbol = checker.getSymbolAtLocation(source);
  const out = new Map();
  if (moduleSymbol === undefined) return out;
  for (const exported of checker.getExportsOfModule(moduleSymbol)) {
    let target = exported;
    if ((exported.flags & ts.SymbolFlags.Alias) !== 0) {
      try {
        target = checker.getAliasedSymbol(exported);
      } catch {
        target = exported;
      }
    }
    const declarations = target.declarations ?? [];
    const declKey =
      declarations.length === 0
        ? `external:${exported.getName()}`
        : declarations.map((decl) => `${relOf(decl.getSourceFile().fileName, ROOT)}:${decl.pos}`).join('|');
    const typeOnly = checker.getTypeOnlyAliasDeclaration(exported) !== undefined;
    out.set(exported.getName(), {
      name: exported.getName(),
      value: !typeOnly && (target.flags & ts.SymbolFlags.Value) !== 0,
      type: (target.flags & ts.SymbolFlags.Type) !== 0,
      declKey,
      file: relOf(file, SRC),
      spec: specOf(file),
    });
  }
  return out;
}

function collectExportsOf(files) {
  const byName = new Map();
  for (const file of files) {
    for (const entry of moduleExportsOf(file).values()) {
      const list = byName.get(entry.name) ?? [];
      list.push(entry);
      byName.set(entry.name, list);
    }
  }
  for (const [name, entries] of byName) {
    const keys = new Set(entries.map((entry) => entry.declKey));
    if (keys.size > 1) {
      const owners = [...new Set(entries.map((entry) => entry.file))].join(' 与 ');
      throw new Error(`重名导出 ${name}：${owners} —— export * 会静默丢掉一个`);
    }
  }
  return byName;
}

function emit(name, content) {
  const path = join(SRC, name);
  if (CHECK) {
    const before = existsSync(path) ? readFileSync(path, 'utf8') : '';
    if (before !== content) {
      console.error(`✘ ${name} 与生成器输出不一致；跑 pnpm run barrels 重生成`);
      process.exitCode = 1;
      return;
    }
    console.log(`✔ ${name} 已是最新`);
    return;
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, 'utf8');
  console.log(`✔ ${name} 已生成`);
}

function starBarrel(specs) {
  return specs.map((spec) => `export * from '${spec}';`).join('\n') + '\n';
}

const browserFiles = sourceFiles.filter((file) => {
  const rel = relOf(file, SRC);
  return !rel.startsWith('host/') && !rel.startsWith('adapters/') && !isTestingEntry(rel) && !isInternal(rel);
});
const browserSpecs = browserFiles.map(specOf).sort();
const browserExports = collectExportsOf(browserFiles);
emit('index.ts', starBarrel(browserSpecs));
console.log(`  index.ts：${browserSpecs.length} 个模块 / ${browserExports.size} 个导出`);

const hostModuleFiles = sourceFiles.filter((file) => {
  const rel = relOf(file, SRC);
  return (rel.startsWith('host/') || rel.startsWith('adapters/')) && !isInternal(rel);
});
const extraSpecs = [...HOST_INTERNAL_SOURCES].sort();
const hostFiles = [...extraSpecs.map((rel) => fileOfSpec(rel, SRC)), ...hostModuleFiles];
const hostExports = collectExportsOf(hostFiles);
const HOST_DOMAIN_MERGES = {
  drafts: 'plugin',
  module: 'plugin',
  patch: 'plugin',
  workshop: 'workspace',
};
const domainOf = (file) => {
  const rel = relOf(file, SRC);
  if (!rel.startsWith('host/')) return 'base';
  const dir = rel.split('/')[1];
  return HOST_DOMAIN_MERGES[dir] ?? dir;
};
const domainSpecs = new Map();
for (const file of hostModuleFiles) {
  const domain = domainOf(file);
  const list = domainSpecs.get(domain) ?? [];
  list.push(specOf(file));
  domainSpecs.set(domain, list);
}
const internalDir = join(SRC, 'host-internal');
const domains = [...new Set([...domainSpecs.keys(), ...Object.keys(HOST_INTERNAL_DOMAINS)])].sort();
if (CHECK) {
  const onDisk = existsSync(internalDir)
    ? readdirSync(internalDir).filter((name) => name.endsWith('.ts')).sort()
    : [];
  const expected = domains.map((domain) => `${domain}.ts`);
  if (onDisk.join(',') !== expected.join(',')) {
    console.error(`✘ host-internal 生成目录文件集不一致：磁盘 ${onDisk.join('、')} / 期望 ${expected.join('、')}`);
    process.exitCode = 1;
  }
} else {
  rmSync(internalDir, { recursive: true, force: true });
  mkdirSync(internalDir, { recursive: true });
}
function explicitBarrelOf(domain) {
  const specs = HOST_INTERNAL_DOMAINS[domain] ?? {};
  const lines = [];
  for (const relSpec of Object.keys(specs).sort()) {
    const spec = `../${relSpec}`;
    const valueNames = [];
    const typeNames = [];
    for (const name of specs[relSpec]) {
      const entry = hostExports.get(name)?.[0];
      if (entry === undefined) throw new Error(`host-internal 名字表里的 ${name} 在源码里找不到`);
      if (entry.spec !== `./${relSpec}`) {
        throw new Error(`host-internal 名字表把 ${name} 记在 ${relSpec}，实际来源是 ${entry.spec}`);
      }
      (entry.value ? valueNames : typeNames).push(name);
    }
    if (valueNames.length > 0) lines.push(`export { ${valueNames.join(', ')} } from '${spec}';`);
    if (typeNames.length > 0) lines.push(`export type { ${typeNames.join(', ')} } from '${spec}';`);
  }
  return lines.join('\n');
}
function referencedHostInternalByDomain() {
  const out = new Map();
  const scanned = [];
  function walkWorkspace(dir) {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        if (entry === 'node_modules' || entry === 'dist' || entry === '.verify' || entry === '.git') continue;
        walkWorkspace(full);
      } else if (/\.(?:ts|tsx|mjs|js)$/.test(entry)) {
        scanned.push(full);
      }
    }
  }
  walkWorkspace(join(REPO, 'packages'));
  walkWorkspace(join(REPO, 'scripts'));
  const named = /(?:import|export)\s+(?:type\s+)?\{([^}]*)\}\s+from\s+['"][^'"]*host-internal\/([a-z0-9-]+)(?:\.js)?['"]/g;
  const inline = /import\(['"][^'"]*host-internal\/([a-z0-9-]+)(?:\.js)?['"]\)\.([A-Za-z_$][A-Za-z0-9_$]*)/g;
  for (const file of scanned) {
    const text = readFileSync(file, 'utf8');
    if (!text.includes('host-internal/')) continue;
    for (const match of text.matchAll(named)) {
      const domain = match[2];
      const set = out.get(domain) ?? new Set();
      for (const raw of match[1].split(',')) {
        const part = raw.trim().replace(/^type\s+/, '');
        if (part === '') continue;
        const name = part.split(/\s+as\s+/)[0].trim();
        if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) set.add(name);
      }
      out.set(domain, set);
    }
    for (const match of text.matchAll(inline)) {
      const domain = match[1];
      const set = out.get(domain) ?? new Set();
      set.add(match[2]);
      out.set(domain, set);
    }
  }
  return out;
}
function assertDomainTablesLive() {
  if (ROOT !== DEFAULT_ROOT) return;
  const refs = referencedHostInternalByDomain();
  const dead = [];
  const missing = [];
  for (const [domain, specs] of Object.entries(HOST_INTERNAL_DOMAINS)) {
    const tableNames = Object.values(specs).flat();
    const used = refs.get(domain) ?? new Set();
    for (const name of tableNames) if (!used.has(name)) dead.push(`${domain}.${name}`);
    if (!(domainSpecs.get(domain)?.length > 0)) {
      for (const name of used) if (!tableNames.includes(name)) missing.push(`${domain}.${name}`);
    }
  }
  if (dead.length > 0) throw new Error(`host-internal 名字表里有零引用死导出：${dead.join('、')}`);
  if (missing.length > 0) throw new Error(`host-internal 具名入口里漏登记了正在导入的名字：${missing.join('、')}`);
}
for (const domain of domains) {
  const parts = [];
  const starSpecs = [...(domainSpecs.get(domain) ?? [])].sort().map((spec) => spec.replace(/^\.\//, '../'));
  if (starSpecs.length > 0) parts.push(starBarrel(starSpecs).trimEnd());
  const explicit = explicitBarrelOf(domain);
  if (explicit !== '') parts.push(explicit);
  emit(`host-internal/${domain}.ts`, parts.join('\n') + '\n');
}
if (CHECK) assertDomainTablesLive();
const internalCount = domains.reduce((sum, domain) => sum + (domainSpecs.get(domain)?.length ?? 0) + Object.keys(HOST_INTERNAL_DOMAINS[domain] ?? {}).length, 0);
console.log(`  host-internal/：${domains.length} 个域 / ${internalCount} 个模块 / ${hostExports.size} 个导出`);

const publicNames = [...new Set(
  process.env.WB_SHARED_BARRELS_PUBLIC === undefined
    ? PUBLIC_HOST_NAMES
    : process.env.WB_SHARED_BARRELS_PUBLIC.split(','),
)].sort();
const missing = publicNames.filter((name) => !hostExports.has(name));
if (missing.length > 0) throw new Error(`host 公开名单里有当前 /host 没有的名字：${missing.join('、')}`);
const publicLines = publicNames.map((name) => {
  const entry = hostExports.get(name)[0];
  const keyword = entry.value ? 'export' : 'export type';
  return `${keyword} { ${name} } from '${entry.spec}';`;
});
emit('host.ts', publicLines.join('\n') + '\n');
console.log(`  host.ts：${publicNames.length} 个公开名字`);
