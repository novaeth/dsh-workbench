import { describe, expect, it } from 'vitest';
import {
  gitInstallPackageOf,
  gitInstallPartsOf,
  gitInstallPathOf,
  gitInstallSourceOf,
  gitInstallSpecOf,
  gitInstallUrlOf,
  marketInstallOf,
} from '../git-install-spec.js';

describe('git 安装 spec 的构造与规范化', () => {
  it('拼出 git+<url>#<ref> 与可选的 path', () => {
    expect(gitInstallSpecOf('https://git.company.com/wb/repo.git', 'abc123')).toBe(
      'git+https://git.company.com/wb/repo.git#abc123',
    );
    expect(gitInstallSpecOf('https://git.company.com/wb/repo.git', 'abc123', 'packages/module-x')).toBe(
      'git+https://git.company.com/wb/repo.git#abc123&path:/packages/module-x',
    );
  });

  it('scp 写法规范成 https，其余原样', () => {
    expect(gitInstallUrlOf(' git@e.coding.net:org/repo.git ')).toBe('https://e.coding.net/org/repo.git');
    expect(gitInstallUrlOf('https://host/org/repo.git')).toBe('https://host/org/repo.git');
    expect(gitInstallUrlOf('ssh://git@host/org/repo.git')).toBe('ssh://git@host/org/repo.git');
    expect(gitInstallUrlOf('git@host:')).toBe('https://host/');
  });

  it('市场来源的地址只去空白与 git+ 前缀', () => {
    expect(gitInstallSourceOf(' git+https://host/org/repo.git ')).toBe('https://host/org/repo.git');
    expect(gitInstallSourceOf('git@host:org/repo.git')).toBe('git@host:org/repo.git');
  });

  it('市场发布安装串按旧口径省略空路径与 .', () => {
    expect(marketInstallOf('git@host:org/repo.git', 'abc', '/artifacts/x')).toBe(
      'git+https://host/org/repo.git#abc&path:/artifacts/x',
    );
    expect(marketInstallOf('https://host/org/repo.git', 'abc', '')).toBe('git+https://host/org/repo.git#abc');
    expect(marketInstallOf('https://host/org/repo.git', 'abc', '.')).toBe('git+https://host/org/repo.git#abc');
    expect(marketInstallOf('https://host/org/repo.git', 'abc', undefined)).toBe('git+https://host/org/repo.git#abc');
  });
});

describe('git 安装 spec 的解析', () => {
  it('从 &path: 取路径并去掉两端斜杠', () => {
    const spec = `git+https://git.company.com/wb/market.git#${'a'.repeat(40)}&path:/artifacts/@scope/module-x`;
    expect(gitInstallPathOf(spec)).toBe('artifacts/@scope/module-x');
    expect(gitInstallPathOf('git+https://host/repo.git#abc&path:////packages/x//')).toBe('packages/x');
    expect(gitInstallPathOf('git+https://host/repo.git#abc&path:/')).toBeUndefined();
    expect(gitInstallPathOf('@scope/module-x@0.1.1')).toBeUndefined();
  });

  it('从路径末段取包名，带 scope 的父目录也算', () => {
    expect(gitInstallPackageOf('git+https://host/repo.git#abc&path:/artifacts/@scope/module-x')).toBe('@scope/module-x');
    expect(gitInstallPackageOf('git+https://host/repo.git#abc&path:/packages/module-y')).toBe('module-y');
    expect(gitInstallPackageOf('@scope/module-x@0.1.1')).toBeUndefined();
  });

  it('拆出 url / ref / path / 包名', () => {
    expect(gitInstallPartsOf('git+https://host/repo.git#v1.2.3&path:/packages/module-y')).toEqual({
      url: 'https://host/repo.git',
      ref: 'v1.2.3',
      path: 'packages/module-y',
      package: 'module-y',
    });
    expect(gitInstallPartsOf(`git+https://host/repo.git#${'a'.repeat(40)}`)).toEqual({
      url: 'https://host/repo.git',
      ref: 'a'.repeat(40),
    });
    expect(gitInstallPartsOf('@scope/module-x@0.1.1')).toBeUndefined();
    expect(gitInstallPartsOf('git+https://host/repo.git')).toBeUndefined();
    expect(gitInstallPartsOf('git+https://host/repo.git#')).toBeUndefined();
  });
});
