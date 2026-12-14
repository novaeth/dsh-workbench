import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { PACKAGES_DIR, declaration, manifestOf, runCheck, scaffoldModule } from '../lib.mjs';

const SHARED = import.meta.resolve('@dsh-workbench/shared/host');

const PARSE = "(args) => (typeof args?.env === 'string' && args.env !== '' ? ok(args) : refuse('缺少 env'))";

const SHAPE = "{ type: 'object', properties: { env: { type: 'string', enum: ['dev'] }, confirm: { type: 'boolean' } }, required: ['env'], additionalProperties: false }";

const text = (zh, en) => "{ zh: '" + zh + "', en: '" + en + "' }";

const APPROVAL = (detail) =>
  '{ headline: ' + text('重建 3 个模块', 'Rebuild 3 modules') +
  ', question: ' + text('要重建这 3 个模块吗？', 'Rebuild these 3 modules?') +
  ', fallback: ' + text('会覆盖它们的 dist 与 client.js', 'Overwrites their dist and client.js') +
  (detail === undefined ? '' : ', detail: ' + detail) +
  ' }';

const TOOL = (options = {}) =>
  "{ name: 'demo_write', description: '写一个演示对象', parameters: " + (options.parameters ?? SHAPE) +
  ', output: {}, parse: ' + (options.parse ?? PARSE) +
  ", run: async () => 'done', approval: " + (options.approval ?? APPROVAL()) + ' }';

const hostSource = (toolSource, options = {}) => {
  const mount = options.mount ?? 'tools';
  const body =
    mount === 'tools'
      ? [
          '    routes: {},',
          "    ...defineTools([tool], { register: (one) => ctx.get('tools').register(one) }),",
          options.extra ?? '',
        ]
      : [
          '    routes: {},',
          "    registerTools: () => [ctx.get('tools').register(tool)],",
          options.extra ?? '',
        ];
  return [
    "import { defineTools, ok, refuse, writeTool } from '" + SHARED + "';",
    '',
    'const tool = writeTool(' + toolSource + ');',
    '',
    'const face = {',
    "  unit: 'demo-approval',",
    '  mount: ({ ctx }) => ({',
    ...body,
    '  }),',
    '};',
    '',
    "export const name = '@dsh-workbench/module-demo-approval';",
    '',
    "export const inject = ['workbenchUnits'];",
    '',
    'export function apply(ctx) {',
    "  const units = ctx.get('workbenchUnits');",
    '  if (units === undefined) return;',
    "  ctx.effect(() => units.register(face), 'demo-approval');",
    '}',
    '',
  ].join('\n');
};

const clientSource = (planSource) => [
  'window.__ModuleLoader__.load({',
  '  id: "@dsh-workbench/module-demo-approval",',
  '  factory() {',
  '    const face = {',
  '      unit: "demo-approval",',
  '      approval: {',
  '        tools: ["demo_write"],',
  '        plan: ' + planSource + ',',
  '      },',
  '    };',
  '    return {',
  '      apply(ctx) {',
  '        const units = ctx.get("workbenchUnits");',
  '        if (units !== undefined) units.registerUnit(face);',
  '      },',
  '    };',
  '  },',
  '});',
  '',
].join('\n');

const PLAN = "(input, t) => ({ object: '演示对象', change: '改一下', target: '本机', impact: '只改这一条' })";

const PLAN_ARRAY =
  "(input, t) => ({ object: '演示对象', change: ['改一下', '再改一下'], target: '本机', impact: ['只改这一条', '不动别的'] })";

const PLAN_TOO_MANY =
  "(input, t) => ({ object: '演示对象', change: ['一', '二', '三', '四', '五', '六', '七'], target: '本机', impact: '只改这一条' })";

const PLAN_NO_OBJECT = "(input, t) => ({ object: '', change: '改一下', target: '本机', impact: '只改这一条' })";

const DETAIL_LONG =
  "{ zh: '改对象文件：对象「diep-dify」的「tencent-test-values.yaml」 仓库：helm 提交信息：chore(dify): upgrade tencent-test api/web images to hotfix-1.17.1-fix.4 修复自部署控制台「插件详情」弹窗内嵌 marketplace 被 CSP frame-ancestors 拦截的问题（上游 PR #42576：自部署改为新标签页打开详情）。', en: 'edit' }";

const DETAIL_NEWLINE = "{ zh: '要重建这 3 个模块\\n不碰源码', en: 'rebuild' }";

export const checks = [
  {
    title:
      '写工具的审批口径（新 API）：没给 needsApproval、headline 超长、明细太长或含换行、' +
      '没有 plan 或 plan 的「修改项」为空、plan 数组超过 6 行、deny 没给理由都红；' +
      '完整口径、省掉明细、plan 四行传数组、按声明必填项造的合成调用都绿',
    run(_ctx, report) {
      const title = this.title;
      const probe = mkdtempSync(join(PACKAGES_DIR, '.approval-'));
      const runContracts = () => runCheck(probe, 'contracts');
      const expectRed = (why, needle) => {
        const result = runContracts();
        if (!result.failed) throw new Error(why + '，居然没被判红');
        if (!result.out.includes(needle)) {
          throw new Error(why + '：判红了，但没说清是 ' + needle + ' 那条：\n' + result.out);
        }
        return result.out;
      };
      const expectGreen = (why) => {
        const result = runContracts();
        if (result.failed) throw new Error(why + '，却判红了（一刀切了）：\n' + result.out);
        return result.out;
      };
      const writeHost = (toolSource, options) => writeFileSync(join(probe, 'dist/host.js'), hostSource(toolSource, options));
      try {
        scaffoldModule(probe);
        writeFileSync(join(probe, 'package.json'), manifestOf('demo-approval', declaration('demo-approval', {
          tools: [{ name: 'demo_write', writes: true }],
        })));
        writeFileSync(join(probe, 'client.js'), clientSource(PLAN));

        writeHost(TOOL());
        expectGreen('新 API 的写工具（完整口径）');

        writeHost(TOOL(), { mount: 'bare' });
        expectRed('mount() 只给了 registerTools、没给 needsApproval', 'needsApproval');

        writeHost(TOOL({ approval: APPROVAL() }));
        expectGreen('有标题时明细可以省');

        writeHost(TOOL({ approval: APPROVAL().replace('重建 3 个模块', '动'.repeat(16)) }));
        expectRed('headline 超过 15 字', 'headline');

        writeHost(TOOL());
        writeFileSync(join(probe, 'client.js'), clientSource('undefined'));
        expectRed('有写工具、有标题，但客户端没有 plan', 'approval.plan');

        writeFileSync(join(probe, 'client.js'), clientSource(PLAN_NO_OBJECT));
        expectRed('plan 的「修改项」为空', '修改项');

        writeFileSync(join(probe, 'client.js'), clientSource(PLAN_ARRAY));
        expectGreen('plan 的 change / impact 可传数组');

        writeFileSync(join(probe, 'client.js'), clientSource(PLAN_TOO_MANY));
        expectRed('plan 的数组超过 6 行', '最多 6 行');

        writeFileSync(join(probe, 'client.js'), clientSource(PLAN));
        writeHost(TOOL({ approval: APPROVAL(DETAIL_LONG) }));
        expectRed('明细里塞了一整条 commit message', '太长');

        writeHost(TOOL({ approval: APPROVAL(DETAIL_NEWLINE) }));
        expectRed('明细里有换行', '换行');

        writeHost(TOOL({ parse: "() => refuse('  ')" }));
        expectRed('deny 没给理由', '没给出合法口径');

        writeHost(TOOL());
        expectGreen('恢复合法口径之后');

        report(title, true);
      } catch (error) {
        report(title, false, '写工具的审批判据坏了：' + error.message);
      } finally {
        rmSync(probe, { recursive: true, force: true });
      }
    },
  },
];
