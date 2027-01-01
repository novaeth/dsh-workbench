import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeSeamOf } from '@dsh-workbench/shared/testing';
import type { BundleInspection, BundleRegistry } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { refusalReason, splitNpmSpec } from '@dsh-workbench/shared/host-internal/data';
import { createPackageRouter, setUserRegistry } from '@dsh-workbench/shared/host-internal/supply';
import { declarationRefusalOf, pathDeclarationOf } from '@dsh-workbench/shared/host-internal/unit';
import { bundlePreflightOf, type BundlePreflightFacts } from '../release/bundle-preflight';

const PLUGIN_MANIFEST_FILE = 'opencli-plugin.json';
const RESOLVED = 'https://npm.example.com/team/';

const REFUSED: BundleInspection = {
  status: 'refused',
  problem: 'not-a-bundle',
  reason: '这个包没有声明组合包，无法作为模块安装',
};

function fixtureDir(files: Readonly<Record<string, unknown>>): { dir: string; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-inspect-kind-'));
  for (const [name, body] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), typeof body === 'string' ? body : JSON.stringify(body), 'utf8');
  }
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

function packShell(options: { readonly view?: string; readonly files?: Readonly<Record<string, string>> }): unknown {
  const shell = {
    resolve: (request: { readonly command: string }) => request,
    execute: async (spec: { readonly command?: string }) => {
      const command = String(spec?.command ?? '');
      let exitCode = 0;
      let stdout = '';
      if (command.startsWith('npm view')) {
        stdout = options.view ?? '';
        exitCode = options.view === undefined ? 1 : 0;
      } else if (command.startsWith('npm pack')) {
        const packTo = /--pack-destination '([^']+)'/.exec(command)?.[1] ?? '';
        fs.writeFileSync(path.join(packTo, 'demo-1.0.0.tgz'), 'tgz');
        stdout = '[{"filename":"demo-1.0.0.tgz"}]';
      } else {
        const unpackTo = /-C '([^']+)'/.exec(command)?.[1] ?? '';
        for (const [name, body] of Object.entries(options.files ?? {})) {
          const target = path.join(unpackTo, 'package', name);
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.writeFileSync(target, body, 'utf8');
        }
      }
      return {
        result: async () => ({
          exitCode,
          timedOut: false,
          aborted: false,
          stdout: { text: stdout, truncated: false },
          stderr: { text: '', truncated: false },
        }),
      };
    },
  };
  return shell;
}

function factsOf(over: Partial<BundlePreflightFacts> = {}): BundlePreflightFacts {
  const router = createPackageRouter({ manifestFile: PLUGIN_MANIFEST_FILE });
  return {
    spec: '',
    inspected: REFUSED,
    managerDefault: async () => RESOLVED,
    splitNpmSpec,
    routeOf: router.packageRouteOf,
    refusalReason,
    declarationRefusalOf,
    pathDeclarationOf,
    registryDeclarationOf: async () => undefined,
    ...over,
  };
}

function shellFacts(
  options: { readonly view?: string; readonly files?: Readonly<Record<string, string>> },
  over: Partial<BundlePreflightFacts> = {},
): Partial<BundlePreflightFacts> {
  return { seam: fakeSeamOf(packShell(options) as never), ...over };
}

describe('装机预检判定：dsh 拒了也自己按内容再判一次（不走假 ctx）', () => {
  it('★ 拒了 + 按内容判成 opencli 插件 → 回插件态（不是 dsh 那句 not-a-bundle）', async () => {
    const { dir, cleanup } = fixtureDir({
      'package.json': { name: 'opencli-plugin-dashboards', version: '1.0.16' },
      [PLUGIN_MANIFEST_FILE]: { name: 'dashboards' },
      'commands.js': 'x',
    });
    try {
      const facts = factsOf({ ...shellFacts({}), spec: dir });
      expect(await bundlePreflightOf(facts)).toEqual({
        status: 'plugin',
        pkg: 'opencli-plugin-dashboards',
        registry: RESOLVED,
        pluginName: 'dashboards',
      });
    } finally {
      cleanup();
    }
  });

  it('★ 按包名来的也一样：元数据里没有信号就把包拉下来看内容，版本从 spec 带过来', async () => {
    const facts = factsOf(
      shellFacts(
        {
          view: '{}',
          files: {
            'package.json': '{"name":"opencli-plugin-dashboards"}',
            'opencli-plugin.json': '{"name":"dashboards"}',
            'commands.js': 'x',
          },
        },
        { spec: 'opencli-plugin-dashboards@1.0.16' },
      ),
    );
    expect(await bundlePreflightOf(facts)).toEqual({
      status: 'plugin',
      pkg: 'opencli-plugin-dashboards',
      registry: RESOLVED,
      pluginName: 'dashboards',
      version: '1.0.16',
    });
  });

  it('★ 判不出来就照旧交回 dsh 的结论：普通包 / 读不动的目录 / git / tarball', async () => {
    const plain = fixtureDir({ 'package.json': { name: 'some-plain-package' } });
    const empty = fixtureDir({ 'readme.md': 'not a package' });
    try {
      for (const spec of [
        plain.dir,
        empty.dir,
        path.join(os.tmpdir(), 'wb-inspect-kind-nope'),
        'github:o/r',
        'https://example.test/a.tgz',
      ]) {
        expect(await bundlePreflightOf(factsOf({ spec })), spec).toEqual(REFUSED);
      }
    } finally {
      plain.cleanup();
      empty.cleanup();
    }
  });

  it('★ 本地绝对路径按 path 归类：file: / link: 前缀与首尾空白都认', async () => {
    const { dir, cleanup } = fixtureDir({
      'package.json': { name: '@t/local-mod', version: '1.0.0', dsh: { workbench: { unit: 'localmod' } } },
    });
    try {
      for (const spec of [dir, `file:${dir}`, `link:${dir}`, `  ${dir}  `, `  file:${dir}  `]) {
        expect(await bundlePreflightOf(factsOf({ spec })), spec).toEqual({
          status: 'accepted',
          kind: 'path',
          name: '@t/local-mod',
          bundle: false,
          registry: RESOLVED,
        });
      }
    } finally {
      cleanup();
    }
  });

  it('★ 只在"拒了"那一支插一脚：dsh 认了的照旧按 dsh 走（不抢它的结论）', async () => {
    const { dir, cleanup } = fixtureDir({
      'package.json': { name: 'both-a', dsh: { bundle: {} } },
      [PLUGIN_MANIFEST_FILE]: { name: 'botha' },
      'commands.js': 'x',
    });
    try {
      const inspected: BundleInspection = {
        status: 'accepted',
        kind: 'path',
        name: 'both-a',
        bundle: true,
        registry: null,
      };
      expect(await bundlePreflightOf(factsOf({ ...shellFacts({}), spec: dir, inspected }))).toEqual(inspected);
    } finally {
      cleanup();
    }
  });

  it('★ accepted + 内容里两样都没有 → 还是老那句 not-a-module-or-plugin（这条判据没被放松）', async () => {
    const { dir, cleanup } = fixtureDir({ 'package.json': { name: 'plain-module' } });
    try {
      const inspected: BundleInspection = {
        status: 'accepted',
        kind: 'path',
        name: 'plain-module',
        bundle: null,
        registry: null,
      };
      expect(await bundlePreflightOf(factsOf({ ...shellFacts({}), spec: dir, inspected }))).toMatchObject({
        status: 'refused',
        problem: 'not-a-module-or-plugin',
      });
    } finally {
      cleanup();
    }
  });

  it('预检按有效来源解析：显式 registry 优先于 manager 默认', async () => {
    const seen: (string | undefined)[] = [];
    const facts = factsOf({
      spec: '@t/some-module',
      asked: 'https://asked.example/' as BundleRegistry,
      routeOf: async (options) => {
        seen.push(options.registry);
        return { kind: 'dsh-module', pkg: '@t/some-module' };
      },
    });
    expect(await bundlePreflightOf(facts)).toMatchObject({ status: 'accepted', kind: 'registry' });
    expect(seen).toEqual(['https://asked.example/']);
  });

  it('预检按有效来源解析：profile 记下的该包来源优先于 manager 默认', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-inspect-registry-'));
    try {
      setUserRegistry(dir, '@t/some-module', 'https://recorded.example/');
      const seen: (string | undefined)[] = [];
      const facts = factsOf({
        spec: '@t/some-module',
        inspected: {
          status: 'accepted',
          kind: 'registry',
          name: '@t/some-module',
          bundle: true,
          registry: null,
        },
        profileDir: dir,
        routeOf: async (options) => {
          seen.push(options.registry);
          return { kind: 'dsh-bundle' };
        },
      });
      await bundlePreflightOf(facts);
      expect(seen).toEqual(['https://recorded.example/']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
