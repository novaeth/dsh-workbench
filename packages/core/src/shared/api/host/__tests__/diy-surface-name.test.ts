import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { skillDirOf } from '../diy/diy-deps';
import { kit, primitives } from './diy-surface-samples';
import { surfaceRigOf, type SurfaceReplies, type SurfaceRig } from './diy-surface-rig';

const rigs: SurfaceRig[] = [];

function rig(replies?: SurfaceReplies): SurfaceRig {
  const made = surfaceRigOf(replies);
  rigs.push(made);
  return made;
}

afterEach(() => {
  for (const made of rigs.splice(0)) made.dispose();
});

describe('workbench_diy_surface · 给名字', () => {
  it('★ 给名字：回绝对路径 + 那份类型文件的原文；找不到就回近似的名字', async () => {
    const holder = rig();
    const file = join(holder.root, 'Button.d.ts');
    writeFileSync(file, '/** Render a button. */\nexport declare const Button: 1;\n');
    const query = rig({ primitives: { ...primitives, files: { ...primitives.files, Button: file } }, kit });
    const found = (await query.answer({ name: 'Button', scope: 'primitives' })).text;
    expect(found).toContain(`Button → ${file}（原语）`);
    expect(found).toContain('/** Render a button. */');
    expect(found).toContain('原语件要先在 dsh.client.external 里声明它');
    const bare = join(holder.root, 'Bare.d.ts');
    writeFileSync(bare, 'export declare function bare(one: string): void;\n');
    const noDoc = (await rig({ kit: { files: { Bare: bare } } }).answer({ name: 'Bare', scope: 'kit' })).text;
    expect(noDoc).toContain('声明没说明文字');
    expect(noDoc).toContain('LINKAGE.md');
    const missing = (await rig({ primitives, kit }).answer({ name: 'Buton' })).text;
    expect(missing).toContain('没有「Buton」');
    expect(missing).toContain('Button');
  });
});

describe('workbench_diy_surface · kit 那批的说明文字', () => {
  it('skillDirOf 从深处往上找 skills/workbench-module-diy（找不到回 null）', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-wb-skill-'));
    try {
      expect(skillDirOf(root)).toBeNull();
      const skill = join(root, 'skills', 'workbench-module-diy');
      mkdirSync(skill, { recursive: true });
      writeFileSync(join(skill, 'KIT.md'), '# KIT\n');
      const deep = join(root, 'dist', 'host');
      mkdirSync(deep, { recursive: true });
      expect(skillDirOf(deep)).toBe(skill);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('★ 没说明的 kit 件：说清"该有而没有"（通常是外壳比工具旧），只给跨件文档，不塞别人的话', async () => {
    const holder = rig();
    const bare = join(holder.root, 'useVisibleBusy.d.ts');
    writeFileSync(bare, 'export declare function useVisibleBusy(active: boolean, floorMs: number): BusyView;\n');
    const text = (await rig({ kit: { files: { useVisibleBusy: bare } } }).answer({ name: 'useVisibleBusy', scope: 'kit' })).text;
    expect(text).toContain('声明没说明文字（没有 JSDoc）');
    expect(text).toContain('通常是你手上这份工作台比工具旧');
    expect(text).toContain('KIT.md');
    expect(text).not.toContain('指引里没有专门讲');
  });
});

describe('workbench_diy_surface · 找不到的时候别撒谎', () => {
  it('★ 名字在清单里、只是扫不到文件：说"扫不到类型文件"，不说"没有这个东西"', async () => {
    const noFiles = { buckets: { components: ['Card'], hooks: ['useApiResource'] }, files: {} };
    const text = (await rig({ kit: noFiles }).answer({ name: 'Card', scope: 'kit' })).text;

    expect(text).toContain('「Card」在清单里');
    expect(text).toContain('扫不到它的类型文件');
    expect(text).not.toContain('没有「Card」');
  });

  it('★ 原语侧同理（onlyPrimitives 里点过名，但没有 files）', async () => {
    const noFiles = { onlyPrimitives: { components: ['Button'] }, files: {}, installed: { version: '0.2.1-rc.2' } };
    const text = (await rig({ primitives: noFiles }).answer({ name: 'Button', scope: 'primitives' })).text;

    expect(text).toContain('「Button」在清单里');
    expect(text).not.toContain('没有「Button」');
  });

  it('清单里真没有：说"没有"，并给近似名（打错也认）', async () => {
    const text = (await rig({ primitives, kit }).answer({ name: 'Buton' })).text;

    expect(text).toContain('没有「Buton」这个东西');
    expect(text).toContain('近似的名字：Button');
  });

  it('名字清单把三个来源并起来：files / buckets / onlyPrimitives / kitCovered（去重、排序）', async () => {
    const text = (await rig({ primitives, kit }).answer({ name: 'relativeTime' })).text;

    expect(text).toContain('「relativeTime」在清单里（7 个名字里有它）');
  });
});

describe('workbench_diy_surface · 不知道 ≠ 没有（2026-10-20 真机假阴性）', () => {
  const notInstalled = { installed: null, pinned: null, modules: [], snippet: { devDependency: { name: '@deepseek-ai/dsh-client-ui-primitives', version: '0.2.1-rc.2' } } };

  it('★ 原语没装：kit 那一面照旧拍板("kit 里没有")，只有"在不在原语里"说不了 + 给补法', async () => {
    const text = (await rig({ primitives: notInstalled, kit }).answer({ name: 'MockStrip' })).text;

    expect(text).toContain('「MockStrip」kit 里没有');
    expect(text).toContain('原语那一面读不到（没装）');
    expect(text).toContain('"@deepseek-ai/dsh-client-ui-primitives": "0.2.1-rc.2"');
    expect(text).not.toContain('没法确认');
    expect(text).not.toContain('没有「MockStrip」');
  });

  it('★ 现编的乱码也一样：能拍板的先拍板，不含糊过去', async () => {
    const text = (await rig({ primitives: notInstalled, kit }).answer({ name: 'ZzzNotAThing' })).text;

    expect(text).toContain('「ZzzNotAThing」kit 里没有');
    expect(text).not.toContain('没法确认');
  });

  it('两个面都读不到，才是"没法确认"', async () => {
    const text = (
      await rig({ kit: { files: {}, roots: {} }, primitives: notInstalled }).answer({ name: 'Whatever' })
    ).text;

    expect(text).toContain('没法确认「Whatever」在不在');
    expect(text).not.toContain('kit 里没有');
  });

  it('★ 只查了 kit（scope=kit）：说"原语那一面这次没查"，不是"没有"', async () => {
    const text = (await rig({ kit }).answer({ name: 'Button', scope: 'kit' })).text;

    expect(text).toContain('「Button」kit 里没有');
    expect(text).toContain('原语那一面没查');
    expect(text).toContain('不给 scope 就都查');
    expect(text).not.toContain('没有「Button」');
  });

  it('两个面都查了、都读得到，才敢说"没有"', async () => {
    expect((await rig({ primitives, kit }).answer({ name: 'Nope' })).text).toContain('没有「Nope」这个东西');
  });

  it('三态都说对：没查 / 读得到 / 读不到', async () => {
    expect((await rig({ kit }).answer({ name: 'Button', scope: 'kit' })).text).toContain('原语那一面没查');
    expect((await rig({ primitives }).answer({ name: 'Nope', scope: 'all' })).text).toContain('kit 那一面读不到');
    expect((await rig({ primitives, kit }).answer({ name: 'Nope', scope: 'all' })).text).toContain(
      '没有「Nope」这个东西',
    );
  });

  it('★ 近似名不再拿单字母凑数（kit 面里真有 h / cx / zh）', async () => {
    const short = {
      installed: { version: '1.0.0' },
      files: {
        IconSearchOutlineRegular: '/x/icons.d.ts',
        h: '/x/h.d.ts',
        cx: '/x/cx.d.ts',
        zh: '/x/zh.d.ts',
        en: '/x/en.d.ts',
      },
    };
    const query = rig({ primitives: short });
    const near = /近似的名字：(.*)$/m.exec((await query.answer({ name: 'Icon', scope: 'primitives' })).text)?.[1] ?? '';

    expect(near).toBe('IconSearchOutlineRegular');
    expect((await query.answer({ name: 'Zzz', scope: 'primitives' })).text).not.toContain('近似的名字');
  });

  it('★ 原语没装时：输出里给一遍补法（只一遍），页脚不拿 Button 这类举例', async () => {
    const text = (await rig({ primitives: notInstalled, kit }).answer({ scope: 'all', all: false })).text;

    expect(text).toContain('原语：没装 —— devDependencies 加');
    expect(text).toContain('0.2.1-rc.2');
    expect(text.match(/devDependencies 加/gu)).toHaveLength(1);
    expect(text).not.toContain('name=Button');
  });
});

describe('workbench_diy_surface · 清单就是清单（诊断不进这里）', () => {
  it('★ 就算载荷里带着 problems，渲染出来也不出现判据 / 诊断字样', async () => {
    const dirty = {
      ...kit,
      problems: ['@neg/module-kit: 用了这份外壳里没有的 kit.components.StateBlock'],
    };
    const query = rig({ primitives, kit: dirty });
    const summary = await query.answer({ scope: 'all', all: false });
    const one = await query.answer({ name: 'Card', scope: 'all' });

    expect(summary.kit).not.toHaveProperty('problems');
    for (const text of [summary.text, one.text]) {
      expect(text).not.toContain('problems');
      expect(text).not.toContain('判据');
      expect(text).not.toContain('StateBlock:');
      expect(text).not.toContain('红着');
    }
  });
});