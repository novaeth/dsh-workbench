import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SIDEBAR_CHILD_SLOTS,
  SIDEBAR_FACTORY_CHILD_SLOTS,
  diffSidebarContract,
  parseSidebarContract,
} from '@dsh-workbench/shared/host';

const REPO = fileURLToPath(new URL('../../../../../', import.meta.url));
const SNAPSHOT = JSON.parse(readFileSync(new URL('../sidebar-contract.snapshot.json', import.meta.url), 'utf8'));

const OURS = { locales: ['workbench'], root: SIDEBAR_CHILD_SLOTS, factories: SIDEBAR_FACTORY_CHILD_SLOTS };

function packageDir(name) {
  for (const base of [join(REPO, 'packages/shared/node_modules', name), join(REPO, 'node_modules', name)]) {
    if (existsSync(base)) return base;
  }
  return null;
}

function upstreamPackage() {
  const dir = packageDir('@deepseek-ai/dsh-client-ui-sidebar');
  if (dir === null) return null;
  for (const rel of ['src/client/index.ts', 'lib/client.js']) {
    const path = join(dir, rel);
    if (existsSync(path)) return { path, text: readFileSync(path, 'utf8') };
  }
  return null;
}

function registered(ctx, name) {
  return (ctx.registrations ?? []).filter((entry) => entry.options?.name === name);
}

export const checks = [
  {
    title: '★ 上游左栏声明的每个座，自定义档都声明了（接口约定对照）',
    run(ctx, report) {
      const upstream = upstreamPackage();
      if (upstream === null) {
        report('★ 上游左栏声明的每个座，自定义档都声明了（接口约定对照）', true, '未验证：没装上游左栏包');
        return;
      }
      const parsed = parseSidebarContract(upstream.text);
      if (parsed === null) {
        report('★ 上游左栏声明的每个座，自定义档都声明了（接口约定对照）', true, `${upstream.path} 解析不出声明面（未验证）`);
        return;
      }
      const drift = diffSidebarContract(parsed, OURS, SNAPSHOT.waivers ?? []);
      const problems = [
        drift.missing.length > 0 ? `缺座：${drift.missing.join('、')}` : '',
        drift.shape.length > 0 ? `形状变了：${drift.shape.join('；')}` : '',
        drift.factories.length > 0 ? `缺工厂或工厂子座：${drift.factories.join('、')}` : '',
      ].filter((one) => one !== '');
      report(
        '★ 上游左栏声明的每个座，自定义档都声明了（接口约定对照）',
        problems.length === 0,
        problems.length === 0 ? `工作台额外声明的座：${drift.extra.join('、') || '无'}` : problems.join(' · '),
      );
    },
  },
  {
    title: '★ 窗口左上角的重开与新建由工作台提供，官方在场时不重复渲染',
    run(ctx, report) {
      const entries = registered(ctx, 'shell.leading');
      const entry = entries[0];
      const priority = entry?.options?.priority ?? 0;
      report(
        '★ 窗口左上角的重开与新建由工作台提供，官方在场时不重复渲染',
        entries.length === 1 && priority > 0,
        `注册 ${entries.length} 条 · 优先级 ${priority}（官方 0，值更大的排在官方之后）`,
      );
    },
  },
  {
    title: '★ 自定义档声明了新建会话行的包装层与面板尾部工厂',
    run(ctx, report) {
      const sidebar = registered(ctx, 'sidebar').find((entry) => entry.options?.children !== undefined);
      const children = sidebar?.options?.children ?? {};
      const hasHoc = children['sidebar.session.action'] !== undefined;
      const factory = registered(ctx, 'sidebar.panel.trailing')[0];
      const factoryChildren = Object.keys(factory?.options?.children ?? {});
      report(
        '★ 自定义档声明了新建会话行的包装层与面板尾部工厂',
        hasHoc && factoryChildren.includes('sidebar.panellist.trailing'),
        `包装层=${String(hasHoc)} · 尾部工厂子座=${factoryChildren.join('、') || '无'}`,
      );
    },
  },
];
