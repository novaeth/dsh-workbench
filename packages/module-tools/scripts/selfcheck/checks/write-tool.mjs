import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { writeStamp } from '../../../src/support/stamp.mjs';
import { PACKAGES_DIR, declaration, manifestOf, runCheck, scaffoldModule } from '../lib.mjs';

const require = createRequire(import.meta.url);

const SHARED = pathToFileURL(require.resolve('@dsh-workbench/shared/host')).href;

const TITLE =
  '写工具契约：新 API 注册（宿主标记）的模块绿；绕过 API 的写工具点名并给迁移提示；' +
  '清空必填字段时解析拒绝与审批拒绝不同句就红；旧产物（源码改过没重建）不假绿';

const goodTool = `  writeTool({
    name: 'demo_write',
    description: '写一个演示对象',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string' } },
      required: ['path'],
    },
    output: {},
    approval: { headline: { zh: '写演示对象', en: 'Write the demo object' } },
    parse: (args) => (args?.path === undefined ? refuse('缺少 path') : ok(args)),
    run: async () => 'done',
  }),`;

const hostSource = (toolSource, extra = '') => `import { defineTools, ok, refuse, writeTool } from '${SHARED}';

const tools = [
${toolSource}
];

export const name = '@dsh-workbench/module-demo-write-tool';

export const inject = ['workbenchUnits'];

const face = {
  unit: 'demo-write-tool',
  mount: ({ ctx }) => ({
    routes: {},
    ...defineTools(tools, { register: (tool) => ctx.get('tools').register(tool) }),${extra}
  }),
};

export function apply(ctx) {
  const units = ctx.get('workbenchUnits');
  if (units === undefined) return;
  ctx.effect(() => units.register(face), 'demo-write-tool');
}
`;

const legacyHost = `const face = {
  unit: 'demo-write-tool',
  mount: ({ ctx }) => ({
    routes: {},
    registerTools: () => [ctx.get('tools').register({ name: 'demo_write' })],
    needsApproval: () => ({
      kind: 'ask',
      reason: '会写一个对象',
      headline: { zh: '写演示对象', en: 'Write the demo object' },
      question: { zh: '要写这个对象吗？', en: 'Write this object?' },
      fallback: { zh: '会覆盖演示对象', en: 'Overwrites the demo object' },
    }),
  }),
};
export const name = '@dsh-workbench/module-demo-write-tool';
export const inject = ['workbenchUnits'];
export function apply(ctx) {
  const units = ctx.get('workbenchUnits');
  if (units === undefined) return;
  ctx.effect(() => units.register(face), 'demo-write-tool');
}
`;

const clientSource = `window.__ModuleLoader__.load({
  id: "@dsh-workbench/module-demo-write-tool",
  factory() {
    const face = {
      unit: "demo-write-tool",
      approval: {
        tools: ["demo_write"],
        plan: (input, t) => ({
          object: "演示对象",
          change: "改一下",
          target: "本机",
          impact: "只改这一条",
        }),
      },
    };
    return {
      apply(ctx) {
        const units = ctx.get("workbenchUnits");
        if (units !== undefined) units.registerUnit(face);
      },
    };
  },
});
`;

export const checks = [
  {
    title: TITLE,
    run(_ctx, report) {
      const probe = mkdtempSync(join(PACKAGES_DIR, '.write-tool-'));
      try {
        scaffoldModule(probe);
        writeFileSync(
          join(probe, 'package.json'),
          manifestOf(
            'demo-write-tool',
            declaration('demo-write-tool', { tools: [{ name: 'demo_write', writes: true }] }),
          ),
        );
        writeFileSync(join(probe, 'client.js'), clientSource);
        writeFileSync(join(probe, 'dist/host.js'), hostSource(goodTool));
        writeStamp(probe);

        const green = runCheck(probe, 'contracts');
        if (green.failed) throw new Error(`新 API 的写工具判红了：\n${green.out}`);

        writeFileSync(
          join(probe, 'dist/host.js'),
          hostSource(goodTool, "\n    needsApproval: () => ({ kind: 'deny', reason: '参数不对' }),"),
        );
        writeStamp(probe);
        const mismatched = runCheck(probe, 'contracts');
        if (!mismatched.failed) throw new Error('拒绝两句不同，居然没被判红');
        if (!mismatched.out.includes('拒绝两句不同')) {
          throw new Error(`判红了，但没说清是「拒绝两句不同」那条：\n${mismatched.out}`);
        }

        writeFileSync(join(probe, 'dist/host.js'), legacyHost);
        writeStamp(probe);
        const legacy = runCheck(probe, 'contracts');
        if (!legacy.failed) throw new Error(`旧写法没有判红：运行时兼容不等于发布兼容\n${legacy.out}`);
        if (!legacy.out.includes('没有由 writeTool 构建')) {
          throw new Error(`旧写法判红了，但没有点名它绕过新 API：\n${legacy.out}`);
        }
        if (!legacy.out.includes('1.7.0')) {
          throw new Error(`旧写法判红了，但没说出从 1.7.0 起算未通过：\n${legacy.out}`);
        }
        if (!legacy.out.includes('仍能安装')) {
          throw new Error(`旧写法判红了，但没说清运行时还能用：\n${legacy.out}`);
        }

        writeFileSync(join(probe, 'dist/host.js'), hostSource(goodTool));
        writeStamp(probe);
        writeFileSync(join(probe, 'src/host.ts'), 'export const manifest = { changed: true };\n');
        const stale = runCheck(probe, 'contracts');
        if (!stale.failed) throw new Error('源码改过、产物没重建，居然没被判红');
        if (!stale.out.includes('旧产物')) throw new Error(`stale 判红了，但没说是旧产物：\n${stale.out}`);

        writeFileSync(join(probe, 'src/host.ts'), 'export const manifest = {};\n');
        rmSync(join(probe, 'dist/build-stamp.json'), { force: true });
        const unstamped = runCheck(probe, 'contracts');
        if (unstamped.failed) throw new Error(`没有构建戳时判红了（应当只提示重建）：\n${unstamped.out}`);
        if (!unstamped.out.includes('没有构建戳')) {
          throw new Error(`没有构建戳，但没有提示重建：\n${unstamped.out}`);
        }

        report(TITLE, true);
      } catch (error) {
        report(TITLE, false, `写工具契约判据坏了：${error.message}`);
      } finally {
        rmSync(probe, { recursive: true, force: true });
      }
    },
  },
];
