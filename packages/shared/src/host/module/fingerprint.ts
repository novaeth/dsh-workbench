import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

export type FingerprintPurpose = 'gate' | 'dist';

interface FingerprintRules {
  readonly sourceRoots: readonly string[];
  readonly skippedNames: readonly string[];
  readonly configFiles: readonly RegExp[];
  readonly manifest: 'normalized' | 'raw';
  readonly artifacts: 'tree' | 'fixed';
}

const RULES: Readonly<Record<FingerprintPurpose, FingerprintRules>> = {
  gate: {
    sourceRoots: ['src', 'tests', 'scripts', 'fixtures'],
    skippedNames: ['node_modules', '.git', 'dist', 'coverage', 'artifacts'],
    configFiles: [
      /^tsconfig(\..+)?\.json$/,
      /^eslint\.config\.mjs$/,
      /^arch\.config\.mjs$/,
      /^vitest\.config\.ts$/,
      /^design\.json$/,
      /^pnpm-lock\.yaml$/,
      /^\.npmrc$/,
      /^jscpd\.json$/,
      /^\.jscpd\.json$/,
    ],
    manifest: 'normalized',
    artifacts: 'tree',
  },
  dist: {
    sourceRoots: ['src'],
    skippedNames: ['node_modules'],
    configFiles: [],
    manifest: 'raw',
    artifacts: 'fixed',
  },
};

const FIXED_ARTIFACTS = ['dist/host.js', 'client.js'];

function digestOf(content: Buffer | string): string {
  return createHash('sha256').update(content).digest('hex');
}

function walk(dir: string, skippedNames: readonly string[], found: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (skippedNames.includes(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, skippedNames, found);
    else if (entry.isFile()) found.push(full);
  }
}

function manifestTextOf(file: string, mode: 'normalized' | 'raw'): string {
  const text = readFileSync(file, 'utf8');
  if (mode === 'raw') return text;
  const parsed = JSON.parse(text) as Record<string, unknown>;
  delete parsed.version;
  delete parsed.author;
  return JSON.stringify(parsed);
}

function fileRows(root: string, files: readonly string[], read: (file: string) => string | Buffer): string[] {
  return files
    .map((file) => ({
      rel: relative(root, file).split('\\').join('/'),
      hash: digestOf(read(file)),
    }))
    .sort((left, right) => left.rel.localeCompare(right.rel))
    .map((row) => `${row.rel}:${row.hash}`);
}

function sourceFilesOf(root: string, rules: FingerprintRules): string[] {
  const files: string[] = [];
  for (const name of rules.sourceRoots) {
    const dir = join(root, name);
    if (existsSync(dir) && statSync(dir).isDirectory()) walk(dir, rules.skippedNames, files);
  }
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isFile() || !rules.configFiles.some((pattern) => pattern.test(entry.name))) continue;
    files.push(join(root, entry.name));
  }
  const manifest = join(root, 'package.json');
  if (existsSync(manifest)) files.push(manifest);
  return files;
}

function artifactFilesOf(root: string, rules: FingerprintRules): string[] {
  const files: string[] = [];
  if (rules.artifacts === 'fixed') {
    for (const rel of FIXED_ARTIFACTS) {
      const full = join(root, rel);
      if (existsSync(full)) files.push(full);
    }
    return files;
  }
  const dist = join(root, 'dist');
  if (existsSync(dist)) walk(dist, rules.skippedNames, files);
  const client = join(root, 'client.js');
  if (existsSync(client)) files.push(client);
  return files;
}

export function sourceDigestOf(root: string, purpose: FingerprintPurpose): string {
  const rules = RULES[purpose];
  const manifest = join(root, 'package.json');
  const read = (file: string): string =>
    file === manifest ? manifestTextOf(file, rules.manifest) : readFileSync(file, 'utf8');
  return digestOf(fileRows(root, sourceFilesOf(root, rules), read).join('\n'));
}

export function artifactDigestsOf(root: string, purpose: FingerprintPurpose): Readonly<Record<string, string>> {
  const digests: Record<string, string> = {};
  for (const file of artifactFilesOf(root, RULES[purpose])) {
    const rel = relative(root, file).split('\\').join('/');
    digests[rel] = digestOf(readFileSync(file));
  }
  return digests;
}

export function artifactDigestOf(root: string, purpose: FingerprintPurpose): string {
  const rows = Object.entries(artifactDigestsOf(root, purpose))
    .map(([rel, hash]) => ({ rel, hash }))
    .sort((left, right) => left.rel.localeCompare(right.rel))
    .map((row) => `${row.rel}:${row.hash}`);
  return digestOf(rows.join('\n'));
}
