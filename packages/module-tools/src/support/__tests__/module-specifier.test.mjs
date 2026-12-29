import { describe, expect, it } from 'vitest';
import { join } from 'node:path';

import { moduleSpecifierOf, resolveModuleSpecifier } from '../module-specifier.mjs';

describe('moduleSpecifierOf', () => {
  it('classifies @/ specifiers into the shared categories', () => {
    expect(moduleSpecifierOf('@/modules/demo/model/x', { unit: 'demo' })).toEqual({
      kind: 'own',
      path: 'model/x',
    });
    expect(moduleSpecifierOf('@/modules/other/model/x', { unit: 'demo' })).toEqual({
      kind: 'other-module',
      module: 'other',
      path: 'model/x',
    });
    expect(moduleSpecifierOf('@/platforms/web/notes', { unit: 'demo' })).toEqual({
      kind: 'platform',
      scope: 'web',
      path: 'notes',
    });
    expect(moduleSpecifierOf('@/app/host', { unit: 'demo' })).toEqual({ kind: 'app' });
    expect(moduleSpecifierOf('@/app', { unit: 'demo' })).toEqual({ kind: 'app' });
    expect(moduleSpecifierOf('@/shared/hooks/x', { unit: 'demo' })).toEqual({ kind: 'unknown' });
    expect(moduleSpecifierOf('@/modules/demo', { unit: 'demo' })).toEqual({ kind: 'unknown' });
    expect(moduleSpecifierOf('@/platforms/web', { unit: 'demo' })).toEqual({ kind: 'unknown' });
    expect(moduleSpecifierOf('./x', { unit: 'demo' })).toEqual({ kind: 'external' });
    expect(moduleSpecifierOf('react', { unit: 'demo' })).toEqual({ kind: 'external' });
  });

  it('resolves owned and platform paths under the source root only', () => {
    expect(resolveModuleSpecifier('@/modules/demo/model/x', { unit: 'demo', srcRoot: '/pkg/src' })).toBe(
      join('/pkg/src', 'model/x'),
    );
    expect(resolveModuleSpecifier('@/platforms/web/notes', { unit: 'demo', srcRoot: '/pkg/src' })).toBe(
      join('/pkg/src', 'platforms/notes'),
    );
    expect(resolveModuleSpecifier('@/modules/other/x', { unit: 'demo', srcRoot: '/pkg/src' })).toBeUndefined();
    expect(resolveModuleSpecifier('@/app/x', { unit: 'demo', srcRoot: '/pkg/src' })).toBeUndefined();
    expect(resolveModuleSpecifier('@/modules/demo/x', { unit: 'demo' })).toBeUndefined();
  });
});
