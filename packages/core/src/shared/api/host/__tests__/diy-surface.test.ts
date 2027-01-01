import { createPublicTypeMemo } from '../diy-recon/diy-types';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { surfaceCallOf } from '../diy-recon/diy-surface';
import {
  DEPS_NAMES,
  depDeclarationFiles,
  depDeclarationOf,
  depDeclarationsOf,
  isDepName,
  renderDepText,
  renderDepsText,
  surfaceCoreRoot,
} from '../diy/diy-deps';
import { kit, primitives } from './diy-surface-samples';
import { surfaceRigOf, type SurfaceReplies, type SurfaceRig } from './diy-surface-rig';

const TWO_FACE_ALL = '⚠️ 要全表就指名一面：scope=kit / primitives / tokens / platform / deps。';

const rigs: SurfaceRig[] = [];

function rig(replies?: SurfaceReplies, options?: { readonly toolchain?: boolean }): SurfaceRig {
  const made = surfaceRigOf(replies, options);
  rigs.push(made);
  return made;
}

afterEach(() => {
  for (const made of rigs.splice(0)) made.dispose();
});

describe('workbench_diy_surface · 一次调用的参数与分派', () => {
  it('多个名称按逗号 / 中文逗号 / 空白拆开，并去重', () => {
    expect(surfaceCallOf({ name: 'Card, CardProps useApiResource' }).names).toEqual(['Card', 'CardProps', 'useApiResource']);
    expect(surfaceCallOf({ name: ' Card，Card ' }).names).toEqual(['Card']);
    expect(surfaceCallOf({}).names).toEqual([]);
  });

  it('scope 只认已知面，别的都当 all', () => {
    expect(surfaceCallOf({ scope: 'kit' }).scope).toBe('kit');
    expect(surfaceCallOf({ scope: 'primitives' }).scope).toBe('primitives');
    expect(surfaceCallOf({ scope: 'platform' }).scope).toBe('platform');
    expect(surfaceCallOf({ scope: 'deps' }).scope).toBe('deps');
    expect(surfaceCallOf({ scope: '' }).scope).toBe('all');
    expect(surfaceCallOf({ scope: 'nonsense' }).scope).toBe('all');
  });

  it('★ 该查哪一面就只查哪一面（scope=kit 只发 kit 一条命令；deps / platform 一条也不发）', async () => {
    const query = rig({ kit, primitives });

    await query.answer({ scope: 'kit' });
    expect(query.commands).toHaveLength(1);
    expect(query.commands[0]).toContain('--only kit');
    await query.answer({ scope: 'primitives' });
    expect(query.commands).toHaveLength(2);
    expect(query.commands[1]).toContain('--only primitives');
    await query.answer({ scope: 'all' });
    expect(query.commands).toHaveLength(4);

    const deps = await query.answer({ scope: 'deps' });
    expect(deps.scope).toBe('deps');
    const platform = await query.answer({ scope: 'platform' });
    expect(platform.scope).toBe('platform');
    expect(platform.text).toContain('运行平台能力（不返回 OS）');
    expect(platform.capabilities?.siteExplore).toBe(true);
    expect(platform.text).toContain('siteExplore: true');
    expect(query.commands).toHaveLength(4);
  });

  it('deps 面覆盖工作台 kit 与单元挂载口：24 个成员，含 drafts 与目录根', () => {
    expect(DEPS_NAMES).toHaveLength(24);
    expect(new Set(DEPS_NAMES).size).toBe(24);
    for (const name of ['surface', 'flow', 'libs', 'seam', 'data', 'store', 'longTasks', 'drafts']) {
      expect(DEPS_NAMES).toContain(name);
    }
    expect(isDepName('drafts')).toBe(true);
    expect(isDepName('nope')).toBe(false);
  });

  it('★ deps 每个成员都在声明里带 JSDoc（路径:行 + JSDoc + 声明；drafts 在 host-kit，probe 跨行）', () => {
    const root = surfaceCoreRoot();
    const files = depDeclarationFiles(root);
    expect(files).toHaveLength(2);

    const facts = depDeclarationsOf(root);
    expect(facts).toHaveLength(24);
    for (const fact of facts) expect(fact.text.trimStart().startsWith('/**'), fact.name).toBe(true);

    const drafts = facts.find((one) => one.name === 'drafts');
    expect(drafts?.path).toMatch(/host-kit\.(?:d\.ts|ts)$/);
    expect(drafts?.line).toBeGreaterThan(0);
    expect(drafts?.text).toContain('会话草稿库');
    expect(drafts?.text).toContain('readonly drafts');

    const probe = facts.find((one) => one.name === 'probe');
    expect(probe?.text.split('\n').length).toBeGreaterThan(1);
    expect(probe?.text).toContain('Promise<UnitCapability');
    expect(probe?.text.trimEnd().endsWith(';')).toBe(true);
    expect(depDeclarationOf('nope', root)).toBeNull();
  });

  it('deps 列表：先给声明文件，每项首句来自 JSDoc；单点给 路径:行 + JSDoc + 声明', () => {
    const root = surfaceCoreRoot();
    const text = renderDepsText(root);
    expect(text.startsWith('工作台 deps（UnitMountDeps，24 项）：')).toBe(true);
    expect(text).toContain('声明：');
    expect(text).toContain('drafts: 会话草稿库');

    const one = renderDepText('seam', root, createPublicTypeMemo());
    expect(one.split('\n')[0]).toMatch(/^seam → .+host-kit\.(?:d\.ts|ts):\d+$/);
    expect(one).toContain('/**');
    expect(one).toContain('受控执行缝');
    expect(one).toContain('readonly seam');
    expect(one).toContain('类型：UnitSeam → ');
    expect(renderDepText('nope', root, createPublicTypeMemo())).toContain('「nope」不在工作台 deps 里');
  });

  it('★ 给名字回那一件的文件：kit 与原语都认，两个面都有同名时先给原语', async () => {
    const both = { ...primitives, files: { ...primitives.files, Shared: '/w/primitives/lib/types/Shared.d.ts' } };
    const query = rig({ primitives: both, kit });

    const card = await query.answer({ name: 'Card' });
    expect(card.file).toBe(kit.files.Card);
    expect(card.from).toBe('kit');
    const button = await query.answer({ name: 'Button' });
    expect(button.file).toBe(primitives.files.Button);
    expect(button.from).toBe('primitives');
    const shared = await query.answer({ name: 'Shared' });
    expect(shared.from).toBe('primitives');
    const missing = await query.answer({ name: 'NopeNotHere' });
    expect(missing.file).toBeNull();
    expect(missing.from).toBeNull();
  });

  it('★ 找不到时的近似名：两边一起找、封顶 8 个、单字母不凑数', async () => {
    const query = rig({ primitives, kit });

    expect((await query.answer({ name: 'button' })).text).toContain('近似的名字：Button');
    expect((await query.answer({ name: 'Icon' })).text).toContain('近似的名字：IconSearchOutlineRegular');
    expect((await query.answer({ name: 'Buton' })).text).toContain('近似的名字：Button');
    expect((await query.answer({ name: 'zzz' })).text).not.toContain('近似的名字');
    const nearLine = /近似的名字：(.*)$/m.exec((await query.answer({ name: 'e' })).text)?.[1] ?? '';
    expect(nearLine.split(', ').length).toBeLessThanOrEqual(8);
  });

  it('文件摘录：切掉 sourceMappingURL、超行数就截断并说还剩多少', async () => {
    const holder = rig();
    const short = join(holder.root, 'Short.d.ts');
    writeFileSync(short, '/** 一句话。 */\nexport declare const A: string;\n//# sourceMappingURL=A.d.ts.map\n');
    const long = join(holder.root, 'Long.d.ts');
    writeFileSync(long, Array.from({ length: 70 }, (_unused, index) => `line ${String(index)}`).join('\n'));
    const query = rig({ kit: { files: { Short: short, Long: long } } });

    const brief = (await query.answer({ name: 'Short', scope: 'kit' })).text;
    expect(brief).toContain('/** 一句话。 */\nexport declare const A: string;');
    expect(brief).not.toContain('sourceMappingURL');
    const cut = (await query.answer({ name: 'Long', scope: 'kit' })).text;
    expect(cut).toContain('还有 10 行');
    expect(cut).toContain('line 59');
    expect(cut).not.toContain('line 60');
  });
});

describe('workbench_diy_surface · 人话', () => {
  it('清单档：两个面都在、按落点分组、"只有原语有"在、末尾是类型面根', async () => {
    const text = (await rig({ primitives, kit }).answer({})).text;

    expect(text).toContain('kit 2：组件 1 · shared/hooks 1');
    expect(text).toContain('组件(1)：Card');
    expect(text).toContain('shared/hooks(1)：useApiResource');
    expect(text).toContain('shared=/w/core/node_modules/@dsh-workbench/shared/dist');
    expect(text).toContain('原语 0.2.1-rc.2：只有它有 components Button, Modal · icons IconSearchOutlineRegular');
    expect(text).toContain('kit 里已有：relativeTime');
  });

  it('默认档每桶封顶 12 个并提示 all:true；指名一面给了 all 就列全', async () => {
    const many = Array.from({ length: 30 }, (_unused, index) => `Thing${String(index)}`);
    const payload = { ...primitives, onlyPrimitives: { ...primitives.onlyPrimitives, components: many } };
    const query = rig({ primitives: payload, kit });

    expect((await query.answer({ scope: 'primitives', all: false })).text).toContain('…+18');
    expect((await query.answer({ scope: 'primitives', all: true })).text).toContain('Thing29');
  });

  it('★ 不指名 scope 又要 all：只回那一句，不带任何目录数据（这一格原来会超预算，现在连数据都不发）', async () => {
    const many = Array.from({ length: 400 }, (_unused, index) => `Thing${String(index)}WithALongName`);
    const payload = {
      ...primitives,
      files: Object.fromEntries(many.map((one) => [one, `/w/primitives/lib/types/${one}.d.ts`])),
      onlyPrimitives: { ...primitives.onlyPrimitives, components: many },
    };
    const query = rig({ primitives: payload, kit }, { toolchain: false });
    const answer = await query.answer({ all: true });

    expect(answer.text).toBe(TWO_FACE_ALL);
    expect(answer.text).not.toMatch(/kit \d+/u);
    expect(answer.text).not.toContain('类型面');
    expect(answer.text).not.toContain('Thing399WithALongName');
    expect(answer.kit).toBeNull();
    expect(answer.primitives).toBeNull();
    expect(query.commands).toEqual([]);
  });

  it('★ 那一句只认"两面 + all"这一格：指名一面、不给 all、或带 bucket，都照常出清单', async () => {
    const query = rig({ primitives, kit });

    expect((await query.answer({ all: false })).text).toContain('kit 2：组件 1');
    expect((await query.answer({ scope: 'kit', all: true })).text).toContain('组件(1)：Card');
    expect((await query.answer({ all: true, bucket: 'components' })).text).toContain('  组件(1)：Card');
  });

  it('★ 目录档自己长到超预算时不再自己截断：全表原样给出，预算归平台的 post-execute 策略', async () => {
    const files = Object.fromEntries(
      Array.from({ length: 30 }, (_unused, bi) => `b${String(bi)}`).flatMap((b) =>
        Array.from({ length: 14 }, (_unused, index) => [
          `${b}Name${String(index)}WithAVeryLongTailIndeed`,
          `/w/core/dist/types/${b}/Name${String(index)}.d.ts`,
        ]),
      ),
    );
    const big = { roots: { shell: '/w/core/dist/types' }, files };
    const query = rig({ primitives, kit: big });
    const text = (await query.answer({ all: false })).text;

    expect(text.length).toBeGreaterThan(8192);
    expect(text).not.toContain('这份清单');
    expect((await query.answer({ scope: 'kit', all: false })).text).not.toContain('这份清单');
  });

  it('★ 单面全表自己也长到超预算时（原语长大以后）：整份给全，不再警告', async () => {
    const many = Array.from({ length: 400 }, (_unused, index) => `Thing${String(index)}WithALongName`);
    const payload = {
      ...primitives,
      files: Object.fromEntries(many.map((one) => [one, `/w/primitives/lib/types/${one}.d.ts`])),
      onlyPrimitives: { ...primitives.onlyPrimitives, components: many },
    };
    const text = (await rig({ primitives: payload }).answer({ scope: 'primitives', all: true })).text;

    expect(text.length).toBeGreaterThan(8192);
    expect(text).not.toContain('这份清单');
  });

  it('装机那份没装：把那句能照做的补法说出来，不假装有清单', async () => {
    const text = (
      await rig({ primitives: { installed: null, snippet: { devDependency: { name: 'x', version: '0.2.1-rc.2' } } } }).answer({
        scope: 'primitives',
      })
    ).text;

    expect(text).toContain('原语：没装');
    expect(text).toContain('0.2.1-rc.2');
  });
});

describe('workbench_diy_surface · 清单按类型文件落点分（桶的计数会骗人）', () => {
  const real = {
    roots: { shell: '/w/core/dist/types', shared: '/w/core/node_modules/@dsh-workbench/shared/dist' },
    buckets: { api: ['Card', 'CardHead'], components: ['Card', 'CardHead'], lib: ['Card'] },
    files: {
      Card: '/w/core/node_modules/@dsh-workbench/shared/dist/components/Card.d.ts',
      CardHead: '/w/core/node_modules/@dsh-workbench/shared/dist/components/CardHead.d.ts',
      BlockerState: '/w/core/dist/types/shared/components/blocker/BlockerState.d.ts',
      readText: '/w/core/dist/types/modules/panels/model/diy-report.d.ts',
      useApiResource: '/w/core/node_modules/@dsh-workbench/shared/dist/hooks/use-api-resource.d.ts',
    },
  };

  it('类型面扫不到（files 空）但桶里有名字：先把名字列出来，别装成"清单是空的"', async () => {
    const text = (
      await rig({ kit: { buckets: { components: ['Card', 'CardHead'] }, files: {} } }).answer({ scope: 'kit', all: false })
    ).text;

    expect(text).toContain('类型面扫不到，只有名字');
    expect(text).toContain('Card, CardHead');
  });

  it('★ 摘要按落点报真计数（组件那两个目录归并），不出现 CLI 那几个重叠的桶', async () => {
    const text = (await rig({ kit: real }).answer({ scope: 'kit', all: true })).text;

    expect(text.split('\n')[0]).toBe('kit 5：组件 3 · hooks 1 · modules/panels/model 1');
    expect(text).toContain('  组件(3)：BlockerState, Card, CardHead');
    expect(text).toContain('  hooks(1)：useApiResource');
    expect(text).toContain('  modules/panels/model(1)：readText');
    expect(text).not.toContain('共用面(');
    expect(text).not.toContain('api 2');
  });
});

describe('workbench_diy_surface · 给 bucket 就把那一桶列全（一桶装得下，不必去 shell）', () => {
  const many = Array.from({ length: 30 }, (_unused, index) => `Thing${String(index)}`);
  const wide = { ...primitives, onlyPrimitives: { ...primitives.onlyPrimitives, icons: many } };

  it('原语那一桶：整桶列全（不再封顶 12），其余桶只靠头部那行计数', async () => {
    const text = (await rig({ primitives: wide, kit }).answer({ scope: 'all', all: false, bucket: 'icons' })).text;

    expect(text).toContain('原语 0.2.1-rc.2：只有它有 components 2 · icons 30');
    expect(text).toContain('  icons(30)：Thing0,');
    expect(text).toContain('Thing29');
    expect(text).not.toContain('…+18');
    expect(text.length).toBeLessThan(8192);
  });

  it('kit 那一桶：按落点分组；末段同名也认（hooks 命中 shared/hooks）', async () => {
    const query = rig({ kit });

    expect((await query.answer({ scope: 'kit', all: false, bucket: 'components' })).text).toContain('  组件(1)：Card');
    expect((await query.answer({ scope: 'kit', all: false, bucket: 'hooks' })).text).toContain(
      '  shared/hooks(1)：useApiResource',
    );
  });

  it('★ 没有这一桶：说没有、把可用的桶名列出来，不装成清单是空的', async () => {
    const text = (await rig({ primitives, kit }).answer({ scope: 'all', all: false, bucket: 'nope' })).text;

    expect(text).toContain('没有「nope」这一桶');
    expect(text).toContain('kit → components / shared/hooks');
    expect(text).toContain('primitives → components / icons');
    expect(text).toContain('kit 2：组件 1 · shared/hooks 1');
    expect(text).not.toContain('  组件(1)：Card');
  });

  it('两个面都有 components 时都列：kit 走落点、原语走它自己的桶', async () => {
    const text = (await rig({ primitives, kit }).answer({ scope: 'all', all: false, bucket: 'components' })).text;

    expect(text).toContain('  组件(1)：Card');
    expect(text).toContain('  components(2)：Button, Modal');
  });

  it('★ 归并口径与摘要同源：shared/components 那类折进"组件"，头部计数与展开条数不许对不上', async () => {
    const real = {
      roots: { shell: '/w/core/dist/types', shared: '/w/core/node_modules/@dsh-workbench/shared/dist' },
      files: {
        Card: '/w/core/node_modules/@dsh-workbench/shared/dist/components/Card.d.ts',
        CardHead: '/w/core/node_modules/@dsh-workbench/shared/dist/components/CardHead.d.ts',
        BlockerState: '/w/core/dist/types/shared/components/blocker/BlockerState.d.ts',
        readText: '/w/core/dist/types/modules/panels/model/diy-report.d.ts',
      },
    };
    const text = (await rig({ kit: real }).answer({ scope: 'kit', all: false, bucket: 'components' })).text;

    expect(text).toContain('kit 4：组件 3 · modules/panels/model 1');
    expect(text).toContain('  组件(3)：BlockerState, Card, CardHead');
  });

  it('★ 参数在工具定义里写着，清单里不复述一遍（其余桶也不另起一行）', async () => {
    const text = (await rig({ primitives: wide, kit }).answer({ scope: 'all', all: false, bucket: 'icons' })).text;

    expect(text).not.toContain('name=<件>');
    expect(text).not.toContain('all=true 出全表');
    expect(text).not.toContain('其余桶');
    expect(text.split('\n').at(-1)).toBe(
      '类型面：shell=/w/core/dist/types · shared=/w/core/node_modules/@dsh-workbench/shared/dist · primitives=/w/primitives/lib/types',
    );
  });
});