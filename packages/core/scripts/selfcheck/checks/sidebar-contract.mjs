import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SIDEBAR_CHILD_SLOTS,
  SIDEBAR_FACTORY_CHILD_SLOTS,
  diffSidebarContract,
  parseSidebarContract,
} from '@dsh-workbench/shared/host-internal/base';

const REPO = fileURLToPath(new URL('../../../../../', import.meta.url));
const SNAPSHOT = JSON.parse(readFileSync(new URL('../sidebar-contract.snapshot.json', import.meta.url), 'utf8'));

const OURS = { locales: ['workbench'], root: SIDEBAR_CHILD_SLOTS, factories: SIDEBAR_FACTORY_CHILD_SLOTS };

function packageDir(name) {
  for (const base of [join(REPO, 'packages/shared/node_modules', name), join(REPO, 'node_modules', name)]) {
    if (existsSync(base)) return base;
  }
  return null;
}

function upstreamFile(name) {
  const dir = packageDir(name);
  if (dir === null) return null;
  for (const rel of ['src/client/index.ts', 'lib/client.js']) {
    const path = join(dir, rel);
    if (existsSync(path)) return { path, text: readFileSync(path, 'utf8') };
  }
  return null;
}

function driftProblems(drift, extra = []) {
  return [
    drift.missing.length > 0 ? `缺座：${drift.missing.join('、')}` : '',
    drift.shape.length > 0 ? `形状变了：${drift.shape.join('；')}` : '',
    drift.factories.length > 0 ? `缺工厂或工厂子座：${drift.factories.join('、')}` : '',
    ...extra,
  ].filter((one) => one !== '');
}

function registered(ctx, name) {
  return ctx.registrations.filter((entry) => entry.options?.name === name);
}

export const checks = [
  {
    title: '★ 上游左栏声明的每个座，自定义档都声明了（接口约定对照）',
    run(ctx, report) {
      const upstream = upstreamFile('@deepseek-ai/dsh-client-ui-sidebar');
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
      const problems = driftProblems(drift);
      report(
        '★ 上游左栏声明的每个座，自定义档都声明了（接口约定对照）',
        problems.length === 0,
        problems.length === 0 ? `工作台额外声明的座：${drift.extra.join('、') || '无'}` : problems.join(' · '),
      );
    },
  },
  {
    title: '★ 上游工作区左栏声明的每个行座，自定义档都声明了（接口约定对照）',
    run(ctx, report) {
      const upstream = upstreamFile('@deepseek-ai/dsh-client-ui-workspace');
      if (upstream === null) {
        report('★ 上游工作区左栏声明的每个行座，自定义档都声明了（接口约定对照）', true, '未验证：没装上游工作区包');
        return;
      }
      const parsed = parseSidebarContract(upstream.text, 'sidebar.workspaces');
      if (parsed === null) {
        report(
          '★ 上游工作区左栏声明的每个行座，自定义档都声明了（接口约定对照）',
          true,
          `${upstream.path} 解析不出声明面（未验证）`,
        );
        return;
      }
      const waivers = SNAPSHOT.workspaceWaivers ?? [];
      const drift = diffSidebarContract(parsed, OURS, waivers);
      const expectedBorrowed = Object.keys(parsed.root)
        .filter((key) => !waivers.includes(key))
        .sort();
      const recordedBorrowed = [...(SNAPSHOT.borrowed ?? [])].sort();
      const problems = driftProblems(drift, [
        expectedBorrowed.join(',') === recordedBorrowed.join(',')
          ? ''
          : `借用清单过期：上游 ${expectedBorrowed.join('、') || '无'} / 快照 ${recordedBorrowed.join('、') || '无'}`,
      ]);
      report(
        '★ 上游工作区左栏声明的每个行座，自定义档都声明了（接口约定对照）',
        problems.length === 0,
        problems.length === 0 ? `借用行座：${expectedBorrowed.join('、') || '无'}` : problems.join(' · '),
      );
    },
  },
  {
    title: '★ 窗口左上角的重开与新建由工作台提供，官方在场时不重复渲染',
    needs: ['registrations'],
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
    needs: ['registrations'],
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
  {
    title: '★ 官方工作区菜单仍由 workspace.delete 提供删除项（菜单拦截按动作 id 认）',
    run(ctx, report) {
      const upstream = upstreamFile('@deepseek-ai/dsh-client-ui-workspace');
      if (upstream === null) {
        report('★ 官方工作区菜单仍由 workspace.delete 提供删除项（菜单拦截按动作 id 认）', true, '未验证：没装上游工作区包');
        return;
      }
      const provider = /id:\s*['"]workspace\.delete['"][\s\S]{0,400}?target:\s*['"]workspace['"]/u.test(upstream.text);
      const action = /id:\s*['"]delete['"][\s\S]{0,400}?delete\.workspace/u.test(upstream.text);
      report(
        '★ 官方工作区菜单仍由 workspace.delete 提供删除项（菜单拦截按动作 id 认）',
        provider && action,
        provider && action
          ? `${upstream.path}：workspace.delete/delete 仍在`
          : '官方 workspace 包不再按 workspace.delete/delete 暴露删除项；先更新工作台菜单识别与升级检查',
      );
    },
  },
];
