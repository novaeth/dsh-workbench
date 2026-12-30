import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { setUserRegistry } from '@dsh-workbench/shared/host-internal/supply';
import {
  effectiveRegistryOf,
  managerDefaultRegistryOf,
  managerRegistriesOf,
  managerResolvedRegistryOf,
} from '../market/effective-registry';

const RECORDED = 'https://recorded.example/';
const INSTALLED = 'https://installed.example/';
const MANAGER = 'https://manager.example/';
const EXPLICIT = 'https://explicit.example/';

function recordedOf(value: string | undefined) {
  const seen: (readonly [string, string])[] = [];
  return {
    deps: {
      recordedOf: (profileDir: string, pkg: string) => {
        seen.push([profileDir, pkg]);
        return value;
      },
    },
    seen,
  };
}

const managerDefault = (value: string | undefined) => async () => value;

describe('有效安装源：优先级只定义一处', () => {
  it('显式永远第一：盖过记录、已装与 manager 默认', async () => {
    const recorded = recordedOf(RECORDED);
    expect(
      await effectiveRegistryOf(
        {
          explicit: EXPLICIT,
          pkg: '@t/mod',
          profileDir: '/p',
          installed: { registry: INSTALLED },
          managerDefault: managerDefault(MANAGER),
        },
        recorded.deps,
      ),
    ).toBe(EXPLICIT);
    expect(recorded.seen).toEqual([]);
  });

  it('profile 记下的该包来源排第二：盖过已装与 manager 默认', async () => {
    const recorded = recordedOf(RECORDED);
    expect(
      await effectiveRegistryOf(
        {
          pkg: '@t/mod',
          profileDir: '/p',
          installed: { registry: INSTALLED },
          managerDefault: managerDefault(MANAGER),
        },
        recorded.deps,
      ),
    ).toBe(RECORDED);
    expect(recorded.seen).toEqual([['/p', '@t/mod']]);
  });

  it('已装模块自己的 registry 排第三：盖过 manager 默认', async () => {
    const recorded = recordedOf(undefined);
    expect(
      await effectiveRegistryOf(
        {
          pkg: '@t/mod',
          profileDir: '/p',
          installed: { registry: INSTALLED },
          managerDefault: managerDefault(MANAGER),
        },
        recorded.deps,
      ),
    ).toBe(INSTALLED);
  });

  it('manager 默认永远最后', async () => {
    const recorded = recordedOf(undefined);
    expect(
      await effectiveRegistryOf(
        { pkg: '@t/mod', profileDir: '/p', managerDefault: managerDefault(MANAGER) },
        recorded.deps,
      ),
    ).toBe(MANAGER);
  });

  it('什么都没有就回 undefined', async () => {
    const recorded = recordedOf(undefined);
    expect(await effectiveRegistryOf({ managerDefault: managerDefault(undefined) }, recorded.deps)).toBeUndefined();
  });

  it('没有包名 / 没有 profile 目录时不读记录', async () => {
    const recorded = recordedOf(RECORDED);
    expect(
      await effectiveRegistryOf(
        { pkg: '', profileDir: '/p', managerDefault: managerDefault(MANAGER) },
        recorded.deps,
      ),
    ).toBe(MANAGER);
    expect(
      await effectiveRegistryOf(
        { pkg: '@t/mod', profileDir: null, managerDefault: managerDefault(MANAGER) },
        recorded.deps,
      ),
    ).toBe(MANAGER);
    expect(recorded.seen).toEqual([]);
  });

  it('manager 默认查询失败时按没有默认处理', async () => {
    const recorded = recordedOf(undefined);
    expect(
      await effectiveRegistryOf(
        {
          managerDefault: async () => {
            throw new Error('boom');
          },
        },
        recorded.deps,
      ),
    ).toBeUndefined();
  });

  it('默认依赖读 profile 里的按包记录（.dsh-workbench-user-registries.json）', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-effective-registry-'));
    try {
      setUserRegistry(dir, '@t/mod', RECORDED);
      expect(
        await effectiveRegistryOf({
          pkg: '@t/mod',
          profileDir: dir,
          installed: { registry: INSTALLED },
          managerDefault: managerDefault(MANAGER),
        }),
      ).toBe(RECORDED);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('manager 默认安装源只读一处', () => {
  const managerOf = (
    registries: () => Promise<{ readonly resolved?: string | undefined } | null>,
  ): Parameters<typeof managerResolvedRegistryOf>[0] =>
    ({ registries }) as unknown as Parameters<typeof managerResolvedRegistryOf>[0];

  it('取 resolved；没有 resolved 或回空都回 undefined', async () => {
    expect(await managerResolvedRegistryOf(managerOf(async () => ({ resolved: MANAGER })))).toBe(MANAGER);
    expect(await managerResolvedRegistryOf(managerOf(async () => ({})))).toBeUndefined();
    expect(await managerResolvedRegistryOf(managerOf(async () => null))).toBeUndefined();
  });

  it('manager.registries 抛错由 effectiveRegistryOf 吸收，不把读源失败带到安装', async () => {
    const manager = managerOf(async () => {
      throw new Error('boom');
    });
    expect(
      await effectiveRegistryOf({ managerDefault: managerDefaultRegistryOf(manager) }),
    ).toBeUndefined();
  });

  it('managerDefaultRegistryOf 每次调用都重新问 manager', async () => {
    let calls = 0;
    const ask = managerDefaultRegistryOf(
      managerOf(async () => {
        calls += 1;
        return { resolved: MANAGER };
      }),
    );
    expect(await ask()).toBe(MANAGER);
    expect(await ask()).toBe(MANAGER);
    expect(calls).toBe(2);
  });

  it('managerRegistriesOf 原样透传整包注册表 payload（含 null 与 resolved 原值）', async () => {
    const payload = {
      registry: 'https://r.example/',
      fallbackRegistries: [],
      resolved: 'https://resolved.example/',
    };
    const manager = managerOf(async () => payload);
    expect(await managerRegistriesOf(manager)).toBe(payload);
    expect(await managerRegistriesOf(managerOf(async () => null))).toBeNull();
  });

  it('managerRegistriesOf 不吞 manager.registries 的错，交给路由如实失败', async () => {
    const manager = managerOf(async () => {
      throw new Error('boom');
    });
    await expect(managerRegistriesOf(manager)).rejects.toThrow('boom');
  });

  it('managerResolvedRegistryOf 自己也不吞错（回落由调用方决定）', async () => {
    const manager = managerOf(async () => {
      throw new Error('boom');
    });
    await expect(managerResolvedRegistryOf(manager)).rejects.toThrow('boom');
  });
});
