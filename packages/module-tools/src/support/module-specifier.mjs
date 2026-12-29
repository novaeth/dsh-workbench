import { join } from 'node:path';

export function moduleSpecifierOf(specifier, options = {}) {
  const text = String(specifier ?? '');
  if (!text.startsWith('@/')) return { kind: 'external' };
  if (text === '@/app' || text.startsWith('@/app/')) return { kind: 'app' };
  const moduleMatch = /^@\/modules\/([^/]+)\/(.+)$/u.exec(text);
  if (moduleMatch !== null) {
    const name = moduleMatch[1];
    const path = moduleMatch[2];
    if (name === options.unit) return { kind: 'own', path };
    return { kind: 'other-module', module: name, path };
  }
  const platformMatch = /^@\/platforms\/([^/]+)\/(.+)$/u.exec(text);
  if (platformMatch !== null) {
    return { kind: 'platform', scope: platformMatch[1], path: platformMatch[2] };
  }
  return { kind: 'unknown' };
}

export function resolveModuleSpecifier(specifier, options = {}) {
  const classification = moduleSpecifierOf(specifier, options);
  const srcRoot = options.srcRoot;
  if (srcRoot === undefined) return undefined;
  if (classification.kind === 'own') return join(srcRoot, classification.path);
  if (classification.kind === 'platform') return join(srcRoot, 'platforms', classification.path);
  return undefined;
}
