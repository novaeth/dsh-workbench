import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { walkFiles } from '../fs/walk.js';

let root = '';

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-walk-'));
  mkdirSync(join(root, 'src', 'nested'), { recursive: true });
  mkdirSync(join(root, 'node_modules', 'dep'), { recursive: true });
  mkdirSync(join(root, '.git'), { recursive: true });
  mkdirSync(join(root, '.hidden'), { recursive: true });
  writeFileSync(join(root, 'src', 'a.ts'), '');
  writeFileSync(join(root, 'src', 'nested', 'b.tsx'), '');
  writeFileSync(join(root, 'src', 'note.md'), '');
  writeFileSync(join(root, 'node_modules', 'dep', 'ignored.ts'), '');
  writeFileSync(join(root, '.git', 'ignored.ts'), '');
  writeFileSync(join(root, '.hidden', 'secret.ts'), '');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('walkFiles 目录遍历 owner', () => {
  it('默认递归列文件并跳过 node_modules 与 .git，返回绝对路径且按目录名有序', () => {
    expect(walkFiles(root)).toEqual([
      join(root, '.hidden', 'secret.ts'),
      join(root, 'src', 'a.ts'),
      join(root, 'src', 'nested', 'b.tsx'),
      join(root, 'src', 'note.md'),
    ]);
  });

  it('扩展名、skipDirs、skipNames、skipHidden 与相对路径口径统一', () => {
    expect(walkFiles(join(root, 'src'), { extensions: ['.ts', '.tsx'] })).toEqual([
      join(root, 'src', 'a.ts'),
      join(root, 'src', 'nested', 'b.tsx'),
    ]);
    expect(walkFiles(root, { skipDirs: ['nested'], skipNames: ['note.md'], skipHidden: true })).toEqual([
      join(root, 'src', 'a.ts'),
    ]);
    expect(walkFiles(root, { relativeTo: root, extensions: ['.tsx'] })).toEqual(['src/nested/b.tsx']);
  });

  it('不存在的目录按 missingOk 返回空，显式关闭时抛出', () => {
    expect(walkFiles(join(root, 'missing'))).toEqual([]);
    expect(() => walkFiles(join(root, 'missing'), { missingOk: false })).toThrow();
  });

  it('默认不跟符号链接，followSymlinks 跟过去且循环链接不无限展开', () => {
    try {
      symlinkSync(join(root, 'src', 'a.ts'), join(root, 'link.ts'));
      symlinkSync(join(root, 'src'), join(root, 'link-dir'));
      symlinkSync(root, join(root, 'src', 'loop'));
    } catch {
      return;
    }
    expect(walkFiles(root, { relativeTo: root, extensions: ['.ts'], skipHidden: true })).toEqual(['src/a.ts']);
    expect(
      walkFiles(root, { relativeTo: root, extensions: ['.ts'], skipHidden: true, followSymlinks: true }),
    ).toEqual(['link-dir/a.ts', 'link.ts']);
  });
});
