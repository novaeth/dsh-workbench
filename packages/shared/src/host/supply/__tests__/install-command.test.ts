import { describe, expect, it } from 'vitest';
import { installCommandOf, installVerbAt } from '../install/install-command.js';

describe('installCommandOf：命令串只经一份分词与结构解析', () => {
  it('非装包命令 / 不认识的子命令 → undefined', () => {
    expect(installCommandOf("'opencli' plugin update 'b'")).toBeUndefined();
    expect(installCommandOf("pnpm remove --dir '/w' 'a'")).toBeUndefined();
    expect(installVerbAt("pnpm remove --dir '/w' 'a'")).toBeUndefined();
  });

  it('单引号、双引号、裸写都拆成同一套结构与原始引号形状', () => {
    const command = installCommandOf(
      `pnpm add --dir "/w/libs" a@1.0.0 'b@2.0.0' --registry https://r.example/ --save-exact --store-dir '/store' --allow-build=a --allow-build 'b'`,
    );
    expect(command).toMatchObject({
      launcher: ['pnpm', 'add'],
      launcherRaw: 'pnpm add',
      verbAt: 1,
      verb: 'add',
      dir: '/w/libs',
      dirRaw: '"/w/libs"',
      registry: 'https://r.example/',
      specs: ['a@1.0.0', 'b@2.0.0'],
      specsRaw: ['a@1.0.0', "'b@2.0.0'"],
      allowBuilds: ['a', 'b'],
      allowBuildsRaw: ['--allow-build=a', "--allow-build 'b'"],
      optionsRaw: ['--registry https://r.example/', '--save-exact', "--store-dir '/store'"],
      targets: ['/w/libs', '/store'],
      trailing: '',
    });
  });

  it('--dir=value 与 --allow-build=value 这类合并写法也认，值按同一 quote 规则回填', () => {
    const command = installCommandOf(
      "pnpm add --dir=/w 'a' --allow-build=b --registry=https://r.example/",
    );
    expect(command).toMatchObject({
      dir: '/w',
      dirRaw: "'/w'",
      registry: 'https://r.example/',
      specs: ['a'],
      specsRaw: ["'a'"],
      allowBuilds: ['b'],
      allowBuildsRaw: ['--allow-build=b'],
      optionsRaw: ['--registry=https://r.example/'],
      targets: ['/w'],
    });
  });

  it('&& 之后是另一条命令：留在 trailing，不算进 add 的 spec 或 allow', () => {
    const command = installCommandOf(
      `pnpm add --dir '/w/plugins' 'a@1.0.0' --allow-build='a' && mkdir -p '/w/plugins/@scope'`,
    );
    expect(command?.specs).toEqual(['a@1.0.0']);
    expect(command?.allowBuilds).toEqual(['a']);
    expect(command?.trailing).toBe(` && mkdir -p '/w/plugins/@scope'`);
  });

  it('带引号路径的 node + pnpm.cjs 启动器仍定位到 verb 并保留原样前缀', () => {
    const command = installCommandOf(
      `'/Applications/a b/node' '/x/pnpm.cjs' add --dir '/w' foo --allow-build=foo`,
    );
    expect(command).toMatchObject({
      verbAt: 2,
      launcherRaw: `'/Applications/a b/node' '/x/pnpm.cjs' add`,
      dir: '/w',
      specs: ['foo'],
      allowBuilds: ['foo'],
    });
    expect(installVerbAt(`'/Applications/a b/node' '/x/pnpm.cjs' add --dir '/w' foo`)).toBe(2);
  });
});
