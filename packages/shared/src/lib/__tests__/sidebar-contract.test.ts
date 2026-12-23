import { describe, expect, it } from 'vitest';
import { diffSidebarContract, parseSidebarContract } from '../sidebar-contract.js';

const UPSTREAM = [
  "const NS = 'sidebar'",
  "ctx.slots.registerFactory({",
  "  name: 'sidebar.panel.icon', scope: 'root', inline: true,",
  "  children: { 'sidebar.panellist': { kind: 'list', scope: 'root' } },",
  "}, PanelIcon)",
  "ctx.slots.register({",
  "  name: 'sidebar',",
  "  locale: NS,",
  "  children: {",
  "    'sidebar.brand.mark': { kind: 'single', scope: 'root' },",
  "    'sidebar.workspaces': { kind: 'single', scope: 'root', inject: SECTION },",
  "    'sidebar.session.action': { kind: 'hoc', scope: 'root' },",
  "  },",
  "}, SidebarRoot)",
  "ctx.effect(() => ctx.locale.register(NS, { zh }), 'dict')",
].join('');

const OURS = [
  "ctx.slots.registerFactory({",
  "  name: 'sidebar.panel.icon', scope: 'root', inline: true,",
  "  children: { 'sidebar.panellist': { kind: 'list', scope: 'root' } },",
  "}, PanelIcon)",
  "ctx.slots.register({",
  "  name: 'sidebar',",
  "  children: {",
  "    'sidebar.session.action': { kind: 'hoc', scope: 'root' },",
  "  },",
  "}, Sidebar)",
].join('');

describe('左栏契约', () => {
  it('把上游根座子座、工厂和命名空间读出来', () => {
    const parsed = parseSidebarContract(UPSTREAM);
    expect(parsed).not.toBeNull();
    expect(Object.keys(parsed?.root ?? {}).sort()).toEqual([
      'sidebar.brand.mark',
      'sidebar.session.action',
      'sidebar.workspaces',
    ]);
    expect(parsed?.root['sidebar.session.action']?.kind).toBe('hoc');
    expect(Object.keys(parsed?.factories ?? {})).toEqual(['sidebar.panel.icon']);
    expect(parsed?.locales).toEqual(['sidebar']);
  });

  it('读不出来时返回空而不是抛错', () => {
    expect(parseSidebarContract('const a = 1;')).toBeNull();
  });

  it('按 owner 读嵌套注册的子座（工作区浏览区）', () => {
    const workspace = [
      "ctx.slots.register({",
      "  name: 'sidebar.workspaces',",
      "  children: {",
      "    'sidebar.workspaces.directoryFlow': { kind: 'single', scope: 'root' },",
      "    'sidebar.session.row.leading': { kind: 'list', scope: 'root', inline: true },",
      "    'sidebar.session.row.trailing': { kind: 'list', scope: 'root', inline: true },",
      "  },",
      "}, WorkspaceBrowser)",
    ].join('');
    const parsed = parseSidebarContract(workspace, 'sidebar.workspaces');
    expect(parsed?.root['sidebar.session.row.trailing']).toEqual({ kind: 'list', scope: 'root', inline: true });
    expect(parsed?.factories).toEqual({});
  });

  it('缺座与多出来的座分开放', () => {
    const drift = diffSidebarContract(parseSidebarContract(UPSTREAM)!, parseSidebarContract(OURS)!);
    expect(drift.missing).toEqual(['sidebar.brand.mark', 'sidebar.workspaces']);
    expect(drift.shape).toEqual([]);
    expect(drift.factories).toEqual([]);
    expect(drift.extra).toEqual([]);
  });

  it('豁免项不算缺，形状变了要指名', () => {
    const upstream = parseSidebarContract(UPSTREAM)!;
    const ours = parseSidebarContract(OURS.replace("kind: 'hoc'", "kind: 'single'"))!;
    const drift = diffSidebarContract(upstream, ours, ['sidebar.brand.mark', 'sidebar.workspaces']);
    expect(drift.missing).toEqual([]);
    expect(drift.shape).toHaveLength(1);
    expect(drift.shape[0]).toContain('sidebar.session.action');
  });
});
