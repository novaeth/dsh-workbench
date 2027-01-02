import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import ts from 'typescript';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gateScannedPackages } from '../../../../scripts/lib/gate-packages.mjs';

export const PKG_URL = new URL('../../', import.meta.url);
const strip = (path) => path.replace(/[/\\]+$/, '');
export const PKG = strip(fileURLToPath(PKG_URL));
export const REPO = strip(fileURLToPath(new URL('../../../../', import.meta.url)));
export const SRC = join(PKG, 'src');
export const SHARED_SRC = join(PKG, '../shared/src');
export { gateScannedPackages };

export const pkg = (rel) => join(PKG, rel);

export function appHostSource() {
  const dir = pkg('src/app/host');
  const parts = [read(pkg('src/app/host.ts'))];
  if (existsSync(dir)) {
    for (const name of readdirSync(dir)) {
      if (name.endsWith('.ts') && !name.endsWith('.test.ts')) parts.push(read(join(dir, name)));
    }
  }
  return parts.join('\n');
}

export function slotsSource() {
  const dir = pkg('src/app/units');
  const parts = [read(pkg('src/app/units/slots.ts'))];
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith('slots-') && name.endsWith('.ts') && !name.endsWith('.test.ts')) {
      parts.push(read(join(dir, name)));
    }
  }
  return parts.join('\n');
}

export function check(title, run, declaration = {}) {
  return { title, run, ...declaration };
}

export function reportFindings(report, title, findings, okText) {
  report(title, findings.length === 0, findings.length === 0 ? okText : findings.slice(0, 8).join('；'));
}

export function exemptionFilesOf(rows) {
  return new Set(rows.map((row) => row.file));
}

export function staleExemptionsOf(rows, hits) {
  const keys = new Set();
  const files = new Set();
  for (const hit of hits) {
    keys.add(`${hit.file}|${hit.binding}`);
    files.add(hit.file);
  }
  return rows.filter((row) =>
    row.binding === '*' ? !files.has(row.file) : !keys.has(`${row.file}|${row.binding}`),
  );
}

export function exemptionProblemsOf(rows, hits) {
  return staleExemptionsOf(rows, hits).map(
    (row) => `豁免未命中真实绑定：${row.file} ${row.binding}（${row.why}）`,
  );
}

export function posixProbeOf(script) {
  return bashProbeOf([script]);
}

export function posixLineProbeOf(line) {
  return bashProbeOf(['-c', line]);
}

function bashProbeOf(args) {
  try {
    return execFileSync('bash', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch (error) {
    const detail = `${error.stdout ?? ''}${error.stderr ?? ''}`.trim();
    if (detail !== '') return detail;
    const hint = process.platform === 'win32' ? 'Windows 上装 Git for Windows 就有' : 'PATH 里没有 bash';
    return `这台机器上起不来 bash（${hint}）：${error.code ?? error.message}`;
  }
}

const textCache = new Map();

export function read(path) {
  const key = typeof path === 'string' ? path : fileURLToPath(path);
  if (!textCache.has(key)) textCache.set(key, readFileSync(key, 'utf8'));
  return textCache.get(key);
}

const JUNK = new Set(['node_modules', 'dist', 'coverage', '.git']);

export function walk(dir, { withTests = false, skip, match } = {}) {
  const skipped = skip === undefined ? JUNK : new Set([...JUNK, ...skip]);
  const out = [];
  const visit = (here) => {
    for (const entry of readdirSync(here, { withFileTypes: true })) {
      if (skipped.has(entry.name)) continue;
      if (!withTests && entry.name === '__tests__') continue;
      const full = join(here, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (match === undefined || match(entry.name)) out.push(full);
    }
  };
  if (existsSync(dir)) visit(dir);
  return out;
}

export function markdownFilesUnder(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return markdownFilesUnder(full);
    return entry.name.endsWith('.md') ? [full] : [];
  });
}

export function sourceIndex() {
  const out = [];
  for (const root of [SRC, SHARED_SRC]) {
    if (!existsSync(root)) continue;
    for (const name of readdirSync(root, { recursive: true })) {
      if (!name.endsWith('.ts') && !name.endsWith('.tsx')) continue;
      out.push({ name, source: read(join(root, name)) });
    }
  }
  return out;
}

export function allSourceCss() {
  return walk(SRC)
    .filter((file) => file.endsWith('.css'))
    .map((file) => read(file))
    .join('\n');
}

const CODE_EXT = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.css']);
const CODE_SKIP = new Set([...JUNK, 'site-dist', 'private-docs', '.doc-audit', '.verify', '.pnpm-store', '.worktrees', 'worktrees', 'golden', 'vendor', '.runtime']);

const SHARED_ENTRIES = ['index.ts', 'host.ts', 'testing.ts'];
const SHELL_CLIENT = 'packages/core/src/app/client.tsx';
const publicSurfaceCache = { files: undefined };

function resolveLocalModule(fromFile, spec) {
  const clean = spec.replace(/\.js$/, '');
  let base;
  if (clean.startsWith('@/')) base = join(SRC, clean.slice(2));
  else if (clean.startsWith('.')) base = resolve(dirname(fromFile), clean);
  else return undefined;
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return undefined;
}

function sharedEntryFiles() {
  const out = [];
  for (const entry of SHARED_ENTRIES) {
    const file = join(SHARED_SRC, entry);
    if (!existsSync(file)) continue;
    out.push(file);
    for (const match of read(file).matchAll(/from\s+'(\.[^']+)'/g)) {
      const resolved = resolveLocalModule(file, match[1]);
      if (resolved !== undefined) out.push(resolved);
    }
  }
  return out;
}

function importedBindings(source) {
  const bindings = new Map();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const specifier = statement.moduleSpecifier;
    if (!ts.isStringLiteral(specifier)) continue;
    const clause = statement.importClause;
    if (clause === undefined) continue;
    if (clause.name !== undefined) bindings.set(clause.name.text, specifier.text);
    const named = clause.namedBindings;
    if (named === undefined) continue;
    if (ts.isNamespaceImport(named)) {
      bindings.set(named.name.text, specifier.text);
      continue;
    }
    for (const element of named.elements) bindings.set(element.name.text, specifier.text);
  }
  return bindings;
}

function kitObjectOf(source) {
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.name.text !== 'kit') continue;
      if (declaration.initializer !== undefined && ts.isObjectLiteralExpression(declaration.initializer)) {
        return declaration.initializer;
      }
    }
  }
  return undefined;
}

function kitIdentifiersOf(object) {
  const names = new Set();
  const visit = (node) => {
    for (const property of node.properties) {
      if (ts.isShorthandPropertyAssignment(property)) names.add(property.name.text);
      else if (ts.isSpreadAssignment(property) && ts.isIdentifier(property.expression)) {
        names.add(property.expression.text);
      } else if (ts.isPropertyAssignment(property)) {
        if (ts.isIdentifier(property.initializer)) names.add(property.initializer.text);
        else if (ts.isObjectLiteralExpression(property.initializer)) visit(property.initializer);
      }
    }
  };
  visit(object);
  return names;
}

function kitSourceFiles() {
  const file = join(REPO, SHELL_CLIENT);
  if (!existsSync(file)) return [];
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const kit = kitObjectOf(source);
  if (kit === undefined) return [];
  const bindings = importedBindings(source);
  const out = [];
  for (const name of kitIdentifiersOf(kit)) {
    const specifier = bindings.get(name);
    if (specifier === undefined) continue;
    const resolved = resolveLocalModule(file, specifier);
    if (resolved !== undefined) out.push(resolved);
  }
  return out;
}

export function publicSurfaceFiles() {
  if (publicSurfaceCache.files !== undefined) return publicSurfaceCache.files;
  const files = new Set();
  const contractFiles = walkCode(join(REPO, 'packages/core/src/kernel/contract')).filter((file) => file.endsWith('.ts'));
  const kitFiles = kitSourceFiles();
  const expanded = new Set(kitFiles);
  const follow = (file) => {
    for (const match of read(file).matchAll(/export\s+(?:type\s+)?(?:\*|\{[^}]*\})\s+from\s+'(\.[^']+)'/g)) {
      const resolved = resolveLocalModule(file, match[1]);
      if (resolved === undefined || expanded.has(resolved)) continue;
      expanded.add(resolved);
      follow(resolved);
    }
  };
  for (const file of kitFiles) follow(file);
  for (const file of [...sharedEntryFiles(), ...expanded, ...contractFiles]) {
    files.add(relative(REPO, file).split('\\').join('/'));
  }
  publicSurfaceCache.files = files;
  return files;
}

export function allowsJsDoc(rel) {
  return publicSurfaceFiles().has(rel);
}

const GATE_CODE_EXT = /\.(?:ts|tsx|mjs|cjs|js)$/;

export function gateSourceFiles() {
  const out = [];
  for (const name of gateScannedPackages()) {
    for (const sub of ['src', 'scripts', 'bin']) out.push(...walk(join(REPO, 'packages', name, sub)));
  }
  out.push(...walk(join(REPO, 'scripts')));
  return out;
}

export function gateSourceFace() {
  const out = [];
  for (const file of gateSourceFiles()) {
    if (!GATE_CODE_EXT.test(file) || /\.test\.|\.spec\./.test(file)) continue;
    const rel = file.slice(REPO.length + 1).split('\\').join('/');
    if (rel.endsWith('.d.ts')) continue;
    out.push(rel);
  }
  return [...new Set(out)].sort();
}

export function walkCode(dir = REPO) {
  return walk(dir, {
    withTests: true,
    skip: CODE_SKIP,
    match: (name) => name !== 'client.js' && CODE_EXT.has(name.slice(name.lastIndexOf('.'))),
  });
}

export function fakeRes() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(key, value) {
      this.headers[key] = value;
    },
    end(chunk) {
      this.body = chunk ?? '';
    },
  };
}

export const fakePost = (url, body) => ({
  method: 'POST',
  url,
  async *[Symbol.asyncIterator]() {
    yield Buffer.from(body, 'utf8');
  },
});

export function fakeStreamRes() {
  const chunks = [];
  return {
    statusCode: 0,
    headers: {},
    chunks,
    setHeader(key, value) {
      this.headers[key] = value;
    },
    writeHead(status, headers) {
      this.statusCode = status;
      Object.assign(this.headers, headers);
    },
    write(chunk) {
      chunks.push(chunk);
    },
    end() {},
    on() {},
  };
}

export function makeFakeDom(injectedStyles, isSeatOnScreen) {
  const created = [];
  const node = (tagName) => {
    const element = {
      tagName,
      className: '',
      id: '',
      textContent: '',
      hidden: false,
      inert: false,
      dataset: {},
      children: [],
      attrs: {},
      setAttribute(name, value) {
        this.attrs[name] = value;
      },
      addEventListener() {},
      remove() {},
      append(...kids) {
        this.children.push(...kids);
      },
      appendChild(kid) {
        this.children.push(kid);
        return kid;
      },
      replaceChildren(...kids) {
        this.children = [...kids];
      },
      insertBefore(kid, ref) {
        const at = this.children.indexOf(ref);
        if (at < 0) this.children.push(kid);
        else this.children.splice(at, 0, kid);
        return kid;
      },
    };
    created.push(element);
    return element;
  };
  const body = node('body');
  const head = node('head');

  head.appendChild = (kid) => {
    injectedStyles.push(kid);
    head.children.push(kid);
    return kid;
  };
  const root = node('div');
  root.id = 'root';
  return {
    created,
    body,
    head,
    createElement: node,

    createElementNS: (_namespace, tagName) => node(tagName),
    getElementById: (id) => (id === 'root' ? root : null),
    querySelector: (selector) => {
      if (selector === '[data-sidebar-right-session]' && isSeatOnScreen()) return node('div');
      if (selector.includes('data-plugin=') && injectedStyles.length > 0) return injectedStyles[0];
      return null;
    },
  };
}
