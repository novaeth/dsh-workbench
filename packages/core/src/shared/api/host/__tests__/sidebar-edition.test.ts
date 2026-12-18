import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  editionOfPatch,
  mountSidebarEdition,
  readPreferredEdition,
  releaseSidebarEdition,
  reapplySidebarEdition,
  sidebarEditionApply,
  sidebarEditionHandler,
  withEdition,
  workbenchWanted,
  writePreferredEdition,
} from '../workbench/sidebar-edition';

const OFFICIAL = `- id: ui-theme\n  config:\n    preference: dark\n`;

const CUSTOM = `${OFFICIAL}\n- id: ui-sidebar\n  disabled: true\n`;

const crlf = (text: string): string => text.replace(/\n/g, '\r\n');

function profile(files: { readonly bundles?: readonly string[]; readonly patch?: string }): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-sidebar-'));
  writeFileSync(
    join(dir, 'package.json'),
    `${JSON.stringify({ name: 'p', dsh: { profile: { bundles: files.bundles ?? [] } } }, null, 2)}\n`,
    'utf8',
  );
  if (files.patch !== undefined) writeFileSync(join(dir, 'cordis.patch.yml'), files.patch, 'utf8');
  return dir;
}

function patchOf(dir: string): string {
  return readFileSync(join(dir, 'cordis.patch.yml'), 'utf8');
}

const WORKBENCH = ['@deepseek-ai/dsh-base', '@dsh-workbench/core'];

describe('editionOfPatch', () => {
  it('没有 ui-sidebar 那一行就是官方', () => {
    expect(editionOfPatch(OFFICIAL)).toBe('official');
    expect(editionOfPatch('[]\n')).toBe('official');
  });

  it('有 disabled: true 才是自定义', () => {
    expect(editionOfPatch(`${OFFICIAL}\n- id: ui-sidebar\n  disabled: true\n`)).toBe('custom');
    expect(editionOfPatch(`${OFFICIAL}\n- id: ui-sidebar\n  disabled: false\n`)).toBe('official');
  });

  it('insert 里的同名 id 不算', () => {
    const text = `- insert:\n    - id: ui-sidebar\n      disabled: true\n`;
    expect(editionOfPatch(text)).toBe('official');
  });
});

describe('withEdition', () => {
  it('自定义：追加一行，幂等', () => {
    const once = withEdition(OFFICIAL, 'custom');
    expect(editionOfPatch(once)).toBe('custom');
    expect(withEdition(once, 'custom')).toBe(once);
    expect(once).toContain('- id: ui-sidebar\n  disabled: true');
  });

  it('官方：把只有我们那一行的块整块删掉', () => {
    const custom = withEdition(OFFICIAL, 'custom');
    const back = withEdition(custom, 'official');
    expect(editionOfPatch(back)).toBe('official');
    expect(back).not.toContain('ui-sidebar');
    expect(back).toContain('ui-theme');
  });

  it('块里还有别的字段时只删 disabled', () => {
    const text = `${OFFICIAL}\n- id: ui-sidebar\n  name: '@deepseek-ai/dsh-client-ui-sidebar'\n  disabled: true\n`;
    const back = withEdition(text, 'official');
    expect(back).toContain("name: '@deepseek-ai/dsh-client-ui-sidebar'");
    expect(back).not.toContain('disabled: true');
    expect(editionOfPatch(back)).toBe('official');
  });

  it('空数组占位与末尾注释都保住', () => {
    const text = `[]\n# 我的设置\n- id: ui-theme\n  config:\n    preference: dark\n`;
    const custom = withEdition(text, 'custom');
    expect(custom).not.toContain('[]');
    expect(custom.split('\n')[0]).toBe('# 我的设置');
    expect(editionOfPatch(custom)).toBe('custom');
    const back = withEdition(custom, 'official');
    expect(back).toContain('# 我的设置');
    expect(back).toContain('ui-theme');
  });
});

describe('CRLF 的 cordis.patch.yml（Windows 记事本编辑 / autocrlf 检出）', () => {
  it('★ 档位照读：disabled: true 就是自定义', () => {
    expect(editionOfPatch(crlf(CUSTOM))).toBe('custom');
    expect(editionOfPatch(crlf(`${OFFICIAL}\n- id: ui-sidebar\n  disabled: false\n`))).toBe('official');
    expect(editionOfPatch(crlf(CUSTOM).replace('  disabled: true', '  disabled: true # 关掉右栏'))).toBe('custom');
  });

  it('★ insert 里的同名 id 照旧不算（CRLF 下也算得对）', () => {
    expect(editionOfPatch(crlf('- insert:\n    - id: ui-sidebar\n      disabled: true\n'))).toBe('official');
  });

  it('★ 已经是自定义再点自定义：不追加第二个块，也不吐出混行尾', () => {
    const next = withEdition(crlf(CUSTOM), 'custom');
    expect(next.match(/- id: ui-sidebar/g)).toHaveLength(1);
    expect(next).not.toContain('\r');
    expect(editionOfPatch(next)).toBe('custom');
  });

  it('★ CRLF 下也能切回官方，且不带残留', () => {
    const back = withEdition(crlf(CUSTOM), 'official');
    expect(back).not.toContain('ui-sidebar');
    expect(back).toContain('ui-theme');
    expect(back).not.toContain('\r');
    expect(editionOfPatch(back)).toBe('official');
  });

  it('★ 落到盘上：CRLF 文件改档位，写进去再读回来还是目标档位', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wb-sidebar-'));
    try {
      const path = join(dir, 'cordis.patch.yml');
      writeFileSync(path, crlf(CUSTOM), 'utf8');
      expect(await sidebarEditionApply({ profileDir: dir }, { edition: 'official' })).toEqual({
        ok: true,
        edition: 'official',
        reloadRequired: true,
      });
      const back = readFileSync(path, 'utf8');
      expect(back).not.toContain('ui-sidebar');
      expect(back).not.toContain('\r');
      expect(readPreferredEdition(dir)).toBe('official');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('左栏偏好与"工作台还要不要"', () => {
  it('★ 读的是 profile 里的偏好文件，官档也会记下来', () => {
    const dir = profile({ bundles: WORKBENCH, patch: OFFICIAL });
    expect(readPreferredEdition(dir)).toBeUndefined();
    writePreferredEdition(dir, 'custom');
    expect(readPreferredEdition(dir)).toBe('custom');
    writePreferredEdition(dir, 'official');
    expect(readPreferredEdition(dir)).toBe('official');
    expect(readPreferredEdition(null)).toBeUndefined();
  });

  it('★ 快照同时给"现在生效的"和"用户选过的"', () => {
    const dir = profile({ bundles: WORKBENCH, patch: OFFICIAL });
    writePreferredEdition(dir, 'custom');
    expect(sidebarEditionHandler({ profileDir: dir })(new URLSearchParams())).toEqual({
      ok: true,
      edition: 'official',
      preferred: 'custom',
    });
  });

  it('★ 没有偏好文件时，preferred 跟着生效档位走（老版本升级上来的）', () => {
    const dir = profile({ bundles: WORKBENCH, patch: CUSTOM });
    expect(sidebarEditionHandler({ profileDir: dir })(new URLSearchParams())).toEqual({
      ok: true,
      edition: 'custom',
      preferred: 'custom',
    });
  });

  it('★ bundle 还在、行也开着：工作台是"还要"', () => {
    const dir = profile({ bundles: WORKBENCH, patch: CUSTOM });
    expect(workbenchWanted({ profileDir: dir })).toBe(true);
    expect(releaseSidebarEdition({ profileDir: dir })).toBe(false);
    expect(editionOfPatch(patchOf(dir))).toBe('custom');
    expect(readPreferredEdition(dir)).toBeUndefined();
  });

  it('★ 行被禁：算"不要了"，左栏还回去，并把用户原来的自定义记下来', () => {
    const dir = profile({
      bundles: WORKBENCH,
      patch: `${CUSTOM}- id: workbench\n  disabled: true\n`,
    });
    expect(workbenchWanted({ profileDir: dir })).toBe(false);
    expect(releaseSidebarEdition({ profileDir: dir })).toBe(true);
    expect(editionOfPatch(patchOf(dir))).toBe('official');
    expect(readPreferredEdition(dir)).toBe('custom');
  });

  it('★ bundle 被摘掉：同样还回去；已经记过官方就不改偏好', () => {
    const dir = profile({ bundles: ['@deepseek-ai/dsh-base'], patch: CUSTOM });
    writePreferredEdition(dir, 'official');
    expect(releaseSidebarEdition({ profileDir: dir })).toBe(true);
    expect(editionOfPatch(patchOf(dir))).toBe('official');
    expect(readPreferredEdition(dir)).toBe('official');
  });

  it('★ 生效档位本来就是官方：没有可还的，也不写偏好', () => {
    const dir = profile({ bundles: ['@deepseek-ai/dsh-base'], patch: OFFICIAL });
    expect(releaseSidebarEdition({ profileDir: dir })).toBe(false);
    expect(readPreferredEdition(dir)).toBeUndefined();
  });

  it('★ package.json 读不了：不敢动左栏（宁可留着）', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wb-sidebar-'));
    try {
      writeFileSync(join(dir, 'cordis.patch.yml'), CUSTOM, 'utf8');
      expect(workbenchWanted({ profileDir: dir })).toBe(true);
      expect(releaseSidebarEdition({ profileDir: dir })).toBe(false);
      expect(editionOfPatch(patchOf(dir))).toBe('custom');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('重新启用时按偏好再借一次左栏', () => {
  it('★ 偏好是自定义、盘上还是官方：写回自定义', () => {
    const dir = profile({ bundles: WORKBENCH, patch: OFFICIAL });
    writePreferredEdition(dir, 'custom');
    expect(reapplySidebarEdition({ profileDir: dir })).toBe(true);
    expect(editionOfPatch(patchOf(dir))).toBe('custom');
    expect(reapplySidebarEdition({ profileDir: dir })).toBe(false);
  });

  it('★ 偏好是官方、盘上还是自定义：改成官方', () => {
    const dir = profile({ bundles: WORKBENCH, patch: CUSTOM });
    writePreferredEdition(dir, 'official');
    expect(reapplySidebarEdition({ profileDir: dir })).toBe(true);
    expect(editionOfPatch(patchOf(dir))).toBe('official');
  });

  it('★ 没有偏好：不动盘上的档位', () => {
    const dir = profile({ bundles: WORKBENCH, patch: CUSTOM });
    expect(reapplySidebarEdition({ profileDir: dir })).toBe(false);
    expect(editionOfPatch(patchOf(dir))).toBe('custom');
  });
});

describe('宿主生命周期接线：apply 时按偏好补、卸载时还', () => {
  interface FakeHost {
    readonly ctx: Parameters<typeof mountSidebarEdition>[0];
    unload(): void;
  }

  function host(): FakeHost {
    const cleanups: Array<() => void> = [];
    const ctx = {
      effect: (run: () => () => void) => {
        cleanups.push(run());
        return () => undefined;
      },
    };
    return {
      ctx: ctx as unknown as Parameters<typeof mountSidebarEdition>[0],
      unload() {
        for (const cleanup of cleanups.splice(0).reverse()) cleanup();
      },
    };
  }

  it('★ apply 时把偏好写回组合（重新启用工作台）', () => {
    const dir = profile({ bundles: WORKBENCH, patch: OFFICIAL });
    writePreferredEdition(dir, 'custom');
    const fake = host();
    mountSidebarEdition(fake.ctx, { profileDir: dir });
    expect(editionOfPatch(patchOf(dir))).toBe('custom');
  });

  it('★ 正常重启（bundle 还在）：卸载时不还、不动偏好', () => {
    const dir = profile({ bundles: WORKBENCH, patch: CUSTOM });
    writePreferredEdition(dir, 'custom');
    const fake = host();
    mountSidebarEdition(fake.ctx, { profileDir: dir });
    fake.unload();
    expect(editionOfPatch(patchOf(dir))).toBe('custom');
    expect(readPreferredEdition(dir)).toBe('custom');
  });

  it('★ 被禁用：卸载时还回官方，并把原来的自定义记进偏好', () => {
    const dir = profile({ bundles: [], patch: CUSTOM });
    const fake = host();
    mountSidebarEdition(fake.ctx, { profileDir: dir });
    fake.unload();
    expect(editionOfPatch(patchOf(dir))).toBe('official');
    expect(readPreferredEdition(dir)).toBe('custom');
  });
});
