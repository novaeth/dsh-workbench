import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { managedBinDirsOf, pathInManagedBins } from '../managed-bins.js';

const ROOT = '/opt/workbench';

describe('managedBinDirsOf：工作台辖下的 bin 目录只有一份清单', () => {
  it('运行时根下的几处都在：入口、opencli、隔离 libs、工具链', () => {
    const dirs = managedBinDirsOf(ROOT, 'linux', () => false);

    expect(dirs).toContain(join(ROOT, 'bin'));
    expect(dirs).toContain(join(ROOT, 'opencli', 'bin'));
    expect(dirs).toContain(join(ROOT, 'opencli', 'libs', 'node_modules', '.bin'));
    expect(dirs).toContain(join(ROOT, 'bin', 'desktop'));
  });

  it('本地 npm / pnpm 装出来才把它们的 bin 目录算进来', () => {
    expect(managedBinDirsOf(ROOT, 'linux', () => false)).toHaveLength(4);
    const withLocal = managedBinDirsOf(ROOT, 'linux', () => true);
    expect(withLocal.length).toBeGreaterThan(4);
  });
});

describe('pathInManagedBins：命令路径是不是我们那份', () => {
  const dirs = ['/opt/workbench/bin', '/opt/workbench/opencli/libs/node_modules/.bin'];

  it('★ 目录里的命令算我们的（含 .bin 里的链接）', () => {
    expect(pathInManagedBins('/opt/workbench/bin/gh', dirs, 'darwin')).toBe(true);
    expect(pathInManagedBins('/opt/workbench/opencli/libs/node_modules/.bin/gitops', dirs, 'darwin')).toBe(true);
  });

  it('★ 机器上别处的同名命令不算 —— 不会因为前缀像就混进来', () => {
    expect(pathInManagedBins('/opt/homebrew/bin/gh', dirs, 'darwin')).toBe(false);
    expect(pathInManagedBins('/usr/local/bin/gitops', dirs, 'darwin')).toBe(false);
    expect(pathInManagedBins('/opt/workbench/binx/gh', dirs, 'darwin')).toBe(false);
  });

  it('★ Windows 上大小写与反斜杠都不影响判定', () => {
    const win = ['C:\\Users\\You\\.dsh\\workbench\\bin'];
    expect(pathInManagedBins('C:\\Users\\You\\.dsh\\workbench\\bin\\gh.exe', win, 'win32')).toBe(true);
    expect(pathInManagedBins('c:\\users\\you\\.dsh\\workbench\\BIN\\gh.exe', win, 'win32')).toBe(true);
    expect(pathInManagedBins('C:\\Tools\\gh.exe', win, 'win32')).toBe(false);
  });

  it('空输出（command -v 没打出路径）不算找到', () => {
    expect(pathInManagedBins('  ', dirs, 'darwin')).toBe(false);
  });
});
