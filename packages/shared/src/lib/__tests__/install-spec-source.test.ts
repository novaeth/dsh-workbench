import { describe, expect, it } from 'vitest';
import { gitAddressOf } from '../git-address.js';
import { installSpecSourceOf, localSpecPathOf, type InstallSpecKind } from '../install-spec-source.js';

interface Row {
  readonly spec: string;
  readonly kind: InstallSpecKind;
  readonly path: string | undefined;
  readonly direct: boolean;
  readonly registry: boolean;
  readonly updatable: boolean;
  readonly git: string | undefined;
}

const ROWS: readonly Row[] = [
  { spec: './local-module', kind: 'local', path: './local-module', direct: true, registry: false, updatable: false, git: undefined },
  { spec: 'file:./rel-pkg', kind: 'local', path: './rel-pkg', direct: true, registry: false, updatable: false, git: undefined },
  { spec: 'link:../linked', kind: 'local', path: '../linked', direct: true, registry: false, updatable: false, git: undefined },
  { spec: '/abs/local', kind: 'local', path: '/abs/local', direct: true, registry: false, updatable: false, git: undefined },
  { spec: 'C:\\work\\local-module', kind: 'local', path: 'C:\\work\\local-module', direct: true, registry: false, updatable: false, git: undefined },
  { spec: 'C:/work/local-module', kind: 'local', path: 'C:/work/local-module', direct: true, registry: false, updatable: false, git: undefined },
  { spec: '.\\local-module', kind: 'local', path: '.\\local-module', direct: true, registry: false, updatable: false, git: undefined },
  { spec: '..\\linked', kind: 'local', path: '..\\linked', direct: true, registry: false, updatable: false, git: undefined },
  { spec: '\\\\server\\share\\local-module', kind: 'local', path: '\\\\server\\share\\local-module', direct: true, registry: false, updatable: false, git: undefined },
  { spec: 'git@github.com:user/repo.git', kind: 'git', path: undefined, direct: true, registry: false, updatable: false, git: 'ssh' },
  { spec: 'git+https://github.com/a/b.git#main', kind: 'git', path: undefined, direct: true, registry: false, updatable: false, git: 'https' },
  { spec: 'github:user/repo', kind: 'git', path: undefined, direct: true, registry: false, updatable: false, git: undefined },
  { spec: 'workspace:*', kind: 'other', path: undefined, direct: true, registry: false, updatable: false, git: undefined },
  { spec: 'npm:other@1.0.0', kind: 'registry', path: undefined, direct: false, registry: true, updatable: true, git: undefined },
  { spec: 'https://example.com/a.tgz', kind: 'packed', path: undefined, direct: true, registry: false, updatable: false, git: 'https' },
  { spec: 'foo@1.2.3', kind: 'registry', path: undefined, direct: false, registry: true, updatable: true, git: undefined },
];

describe('安装 spec 来源归类：一张表六个回答同源', () => {
  it.each(ROWS)('$spec', (row) => {
    const source = installSpecSourceOf(row.spec);

    expect(source.kind, 'kind').toBe(row.kind);
    expect(source.localPath, 'localPath').toBe(row.path);
    expect(localSpecPathOf(row.spec), 'localSpecPathOf').toBe(row.kind === 'local' ? row.path : undefined);
    expect(source.direct, 'direct').toBe(row.direct);
    expect(source.registry, 'registry').toBe(row.registry);
    expect(source.updatable, 'updatable').toBe(row.updatable);
    expect(gitAddressOf(row.spec)?.kind, 'gitAddressOf').toBe(row.git);
  });

  it('相对 file: / link: 归成本地：本地路径原样给，空本地不瞎指路径', () => {
    expect(installSpecSourceOf('file:./rel-pkg').localPath).toBe('./rel-pkg');
    expect(installSpecSourceOf('link:../linked').localPath).toBe('../linked');
    expect(installSpecSourceOf('file:').localPath).toBeUndefined();
    expect(installSpecSourceOf('file:').kind).toBe('local');
  });

  it('本地压缩包归 packed：本地路径还在，但不再算本地目录、也不算注册表', () => {
    for (const [spec, path] of [
      ['file:../x.tgz', '../x.tgz'],
      ['./x.tgz', './x.tgz'],
      ['/tmp/x.tgz', '/tmp/x.tgz'],
      ['C:\\tmp\\x.tgz', 'C:\\tmp\\x.tgz'],
      ['https://example.com/a.tgz', undefined],
    ] as const) {
      const source = installSpecSourceOf(spec);
      expect(source.kind, spec).toBe('packed');
      expect(source.localPath, spec).toBe(path);
      expect(localSpecPathOf(spec), spec).toBeUndefined();
      expect(source.registry, spec).toBe(false);
    }
  });

  it('空串、版本范围、裸名都归注册表；git / 别名 / 路径 / 坏串不能更新', () => {
    for (const spec of ['', '^0.1.2', '0.1.2', 'latest', 'foo', 'npm:@scope/pkg@^1.0.0']) {
      expect(installSpecSourceOf(spec), spec).toMatchObject({ registry: true, updatable: true, direct: false });
    }
    for (const spec of [
      'git+ssh://git@example.com/o/r.git#main',
      'https://example.com/a.tgz',
      'file:../local',
      'link:../repo/packages/core',
      'workspace:*',
      'github:o/r',
      'npm:workbench@file:../local',
      'npm:file:../local',
      'workbench.tgz',
    ]) {
      expect(installSpecSourceOf(spec).updatable, spec).toBe(false);
      expect(installSpecSourceOf(spec).registry, spec).toBe(false);
    }
    expect(installSpecSourceOf('..').updatable).toBe(false);
  });

  it('不认识的协议词不当注册表依赖，也不冒充直连来源', () => {
    expect(installSpecSourceOf('ftp://example.com/a.zip')).toMatchObject({
      kind: 'other',
      direct: false,
      registry: false,
      updatable: false,
    });
  });
});
