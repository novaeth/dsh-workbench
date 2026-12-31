import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { PublishPreview } from '@dsh-workbench/shared/contract/protocol/market-index';

import { publishStatusOf } from '../diy/diy-report';
import { publishCoordinateOf } from '../publish/publish-request';
import { publishVerdict } from '../publish/publish-approval';
import { createGatePassStore, gateStateOf } from '../diy/diy-gate';
import {
  GATE_PASS_TTL_MS,
  gatePassInputOf,
  gatePassKeyOf,
  gatePassProblemOf,
  issueGatePass,
} from '@/shared/api/host/diy/diy-gate-pass';
import { toolchainStampOf } from '@/shared/api/host/diy/diy-toolchain';

const NOW = 1_700_000_000_000;
const gates = createGatePassStore();

const MARKET: PublishPreview = {
  name: '@dsh-workbench/module-demo',
  version: '1.2.8',
  market: {
    sourceId: 'source-a',
    url: 'git@example.test:team/market.git',
    indexPath: 'market',
    artifactPath: 'artifacts/demo',
    files: ['dist', 'client.js'],
    nextVersion: '1.2.9',
    latestPublished: '1.2.8',
  },
  acceptance: { checked: 5, total: 5 },
  changelog: { version: '1.2.9' },
  category: '任务与协作',
  labels: ['发布'],
};

describe('发布状态：同一份事实的投影', () => {
  it('市场：坐标带 source id；来源不止一个时列清单并标出只读', () => {
    const text = publishStatusOf(
      {
        ...MARKET,
        sources: [
          { id: 'source-a', label: '团队市场', url: 'git@a', policy: 'artifacts-in-repo', selected: true },
          { id: 'source-b', label: '公共市场', url: 'git@b', policy: 'artifacts-in-repo', selected: false },
          { id: 'source-c', label: '只读市场', url: 'http://c', policy: 'catalog-only', selected: false },
        ],
      },
      { now: NOW },
    );
    expect(text).toContain('发布出口：市场索引 git@example.test:team/market.git');
    expect(text).toContain('坐标：target=market、source=source-a');
    expect(text).toContain('高于 1.2.8');
    expect(text).toContain('不低于 1.2.8');
    expect(text).toContain('例如 1.2.9');
    expect(text).toContain('● source-a · 团队市场');
    expect(text).toContain('○ source-b · 公共市场');
    expect(text).toContain('（仅读取）');
    expect(text).toContain('验收已勾选（5/5）');
    expect(text).toContain('分类：任务与协作');
    expect(text).not.toContain('未提供 target');
  });

  it('非市场出口也读顶层版本事实：给出已发布最高与下一版建议', () => {
    const text = publishStatusOf(
      { ...MARKET, market: undefined, latestPublished: '1.2.8', nextVersion: '1.2.9' },
      { now: NOW },
    );
    expect(text).toContain('高于 1.2.8');
    expect(text).toContain('不低于 1.2.8');
    expect(text).toContain('例如 1.2.9');
  });

  it('已安装时说明本机那一份不随发布更新；没装就不提', () => {
    const installed = publishStatusOf(MARKET, { installed: true });
    expect(installed).toContain('本机：已安装的那一份不随发布更新');
    expect(installed).toContain('由安装 / 更新决定');
    expect(publishStatusOf(MARKET)).not.toContain('本机：');
  });

  it('有可发布源但当前选中的不能发：说未定，不说「未配置」', () => {
    const text = publishStatusOf(
      {
        ...MARKET,
        market: undefined,
        sources: [{ id: 'source-a', label: '团队市场', url: 'git@a', policy: 'artifacts-in-repo', selected: false }],
      },
      { now: NOW },
    );
    expect(text).toContain('发布出口：未定');
    expect(text).toContain('可发布的：source-a');
    expect(text).not.toContain('没有可发布的模块来源');
  });

  it('source id 缺失时不编造 source=', () => {
    const text = publishStatusOf({ ...MARKET, market: { ...MARKET.market!, sourceId: undefined } }, { now: NOW });
    expect(text).toContain('坐标：target=market\n版本：');
    expect(text).toContain('高于 1.2.8');
    expect(text).not.toContain('source=');
  });

  it('这次要用的源与设置默认不是一个：● 跟着坐标走，设置默认另标', () => {
    const text = publishStatusOf(
      {
        ...MARKET,
        market: { ...MARKET.market!, sourceId: 'source-b' },
        sources: [
          { id: 'source-a', label: '团队市场', url: 'git@a', policy: 'artifacts-in-repo', selected: true },
          { id: 'source-b', label: '测试市场', url: 'git@b', policy: 'artifacts-in-repo', selected: false },
        ],
      },
      { now: NOW },
    );
    expect(text).toContain('○ source-a · 团队市场 · git@a（设置默认）');
    expect(text).toContain('● source-b · 测试市场');
  });

  it('指定的来源不能发布：点名它，并列出可发布 id', () => {
    const text = publishStatusOf(
      {
        ...MARKET,
        market: undefined,
        sources: [
          { id: 'source-a', label: '团队市场', url: 'git@a', policy: 'artifacts-in-repo', selected: true },
          { id: 'source-read', label: '只读市场', url: 'https://r', policy: 'catalog-only', selected: false },
        ],
        sourceProblem: { id: 'source-read', reason: 'read-only', known: ['source-a'] },
      },
      { now: NOW },
    );
    expect(text).toContain('来源 source-read 只能读取');
    expect(text).toContain('可发布的：source-a');
    expect(text).toContain('（仅读取）');
  });

  it('来源配置读不出来：如实说读不到，不冒充「没有来源」', () => {
    const text = publishStatusOf(
      { name: '@t/demo', version: '0.1.0', sourcesProblem: 'unreadable', acceptance: { checked: 1, total: 1 } },
      { now: NOW },
    );
    expect(text).toContain('读不到模块来源配置');
    expect(text).not.toContain('没有可发布的模块来源');
  });

  it('自动检查四态：已过带剩余时间、未跑、过期、作废', () => {
    const fresh = publishStatusOf(MARKET, {
      now: NOW,
      gate: { state: 'fresh', at: NOW - 60_000, expiresAt: NOW + 11 * 60_000 },
    });
    expect(fresh).toContain('自动检查 已过');
    expect(fresh).toContain('还剩 11 分钟');

    const none = publishStatusOf(MARKET, { now: NOW, gate: { state: 'none', problem: '未跑 —— 先调 workbench_diy_gate' } });
    expect(none).toContain('自动检查 未跑');

    const stale = publishStatusOf(MARKET, {
      now: NOW,
      gate: { state: 'stale', problem: '源码在检查之后改过 —— 重跑 workbench_diy_gate' },
    });
    expect(stale).toContain('源码在检查之后改过');

    const expired = publishStatusOf(MARKET, {
      now: NOW,
      gate: { state: 'expired', problem: '已过期（超过 15 分钟）—— 重跑 workbench_diy_gate' },
    });
    expect(expired).toContain('已过期');
  });

  it('验收三种：没有 design.json、差 N 条、已勾', () => {
    expect(publishStatusOf({ ...MARKET, acceptance: undefined }, { now: NOW })).toContain('还没有 design.json');
    expect(publishStatusOf({ ...MARKET, acceptance: { checked: 3, total: 5 } }, { now: NOW })).toContain(
      '验收还差 2 条（3/5）',
    );
    expect(publishStatusOf(MARKET, { now: NOW })).toContain('验收已勾选（5/5）');
  });

  it('团队源与安装包：坐标不带 source', () => {
    const team = publishStatusOf(
      { name: '@t/demo', version: '0.1.0', registry: 'https://npm.demo.test/', acceptance: { checked: 1, total: 1 } },
      { now: NOW },
    );
    expect(team).toContain('发布出口：团队源 https://npm.demo.test/');
    expect(team).toContain('坐标：target=team');
    expect(team).not.toContain('source=');

    const tarball = publishStatusOf(
      { name: '@t/demo', version: '0.1.0', acceptance: { checked: 1, total: 1 } },
      { now: NOW },
    );
    expect(tarball).toContain('发布出口：安装包');
    expect(tarball).toContain('坐标：target=tarball');
  });
});

describe('坐标一致性：审批与状态报告读同一个 helper', () => {
  const cases: readonly { readonly preview: PublishPreview; readonly argued: string }[] = [
    { preview: MARKET, argued: 'market' },
    {
      preview: { ...MARKET, market: undefined, registry: 'https://npm.example.test/' },
      argued: 'team',
    },
    { preview: { ...MARKET, market: undefined }, argued: 'tarball' },
  ];

  it('状态报告写出的 target / source 就是 helper 的返回', () => {
    for (const { preview } of cases) {
      const coordinate = publishCoordinateOf(preview);
      const source = coordinate.source === undefined ? '' : `、source=${coordinate.source}`;
      expect(publishStatusOf(preview, { now: NOW })).toContain(
        `坐标：target=${coordinate.target}${source}\n`,
      );
    }
  });

  it('审批按同一 helper 解出默认出口', () => {
    for (const { preview, argued } of cases) {
      const verdict = publishVerdict(
        { name: 'workbench_diy_publish', arguments: { unit: 'demo', version: '9.9.9' } },
        () => ({ ok: true, preview }),
      );
      expect(verdict.kind).toBe('ask');
      expect(verdict.kind === 'ask' ? verdict.reason : '').toContain(`→ ${argued}`);
    }
  });
});

describe('自动检查状态：从通行证到可渲染的状态', () => {
  const roots: string[] = [];

  function moduleDir(): string {
    const root = mkdtempSync(join(tmpdir(), 'wb-gate-state-'));
    roots.push(root);
    mkdirSync(join(root, 'src'), { recursive: true });
    mkdirSync(join(root, 'dist'), { recursive: true });
    writeFileSync(join(root, 'src', 'host.ts'), 'export const a = 1;\n');
    writeFileSync(join(root, 'dist', 'host.js'), 'built\n');
    writeFileSync(join(root, 'client.js'), 'built\n');
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: '@t/demo', version: '1.0.0' }));
    return root;
  }

  afterEach(() => {
    gates.clear();
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  it('没跑过 → none；跑过且没变 → fresh；改了源码 → stale', () => {
    const dir = moduleDir();
    const workspace = moduleDir();
    const bin = join(workspace, 'node_modules', '.bin', 'dsh-wb-module');
    mkdirSync(join(workspace, 'node_modules', '.bin'), { recursive: true });
    writeFileSync(bin, '');
    const scope = { workspace, unit: 'demo', name: '@t/demo', dir };
    const input = gatePassInputOf({ workspace, unit: 'demo', name: '@t/demo' }, dir, toolchainStampOf(bin));
    const none = gateStateOf(gates, scope, NOW);
    expect(none.state).toBe('none');
    expect(none.state === 'none' ? none.problem : '').toBe(gatePassProblemOf(undefined, input, NOW));
    expect(none.state === 'none' ? none.problem : '').toContain('15 分钟内有效');

    const pass = issueGatePass(input, NOW);
    gates.set(gatePassKeyOf(scope), pass);
    expect(gateStateOf(gates, scope, NOW + 1000).state).toBe('fresh');
    const expired = gateStateOf(gates, scope, NOW + GATE_PASS_TTL_MS + 1);
    expect(expired).toMatchObject({ state: 'expired', problem: gatePassProblemOf(pass, input, NOW + GATE_PASS_TTL_MS + 1) });

    writeFileSync(join(dir, 'src', 'host.ts'), 'export const a = 2;\n');
    const stale = gateStateOf(gates, scope, NOW + 1000);
    expect(stale.state).toBe('stale');
    const staleProblem = stale.state === 'stale' ? stale.problem : '';
    expect(staleProblem).toContain('源码在自动检查之后改过');
    expect(staleProblem).toBe(gatePassProblemOf(pass, input, NOW + 1000));
  });
});
