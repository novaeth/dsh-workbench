import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEBUG_FOOTER_ORDER, LONG_TASK_FOOTER_ID, LONG_TASK_FOOTER_ORDER } from '../footer/footer-actions';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string =>
  readFileSync(new URL(name, HERE), 'utf8').replaceAll('\r\n', '\n');

const ACTION = read('footer/LongTaskFooterAction.tsx');
const SHELL = read('Sidebar.tsx');
const REGISTER = read('footer/footer-actions.tsx');
const WORKSPACE = read('workspace-state/long-task-workspace.ts');
const CLIENT = read('../../client.tsx');
const APP_CSS = read('../../../shared/styles/sidebar-app.css');
const CSS = read('footer/LongTaskFooterAction.module.css');
const STORE = read('../../../shared/hooks/data/long-task-action-store.ts');
const HOOK = read('../../../shared/hooks/data/use-long-task-actions.ts');

describe('左栏底部的长任务入口：一条入口 + 一张全局长任务表', () => {
  it('★★ 读的是全局长任务那一份，不另起一条轮询；一条都没有时入口整个不出现', () => {
    expect(ACTION).toContain('useShellLongTasks()');
    expect(ACTION).toContain('if (rows.length === 0) return null;');
  });

  it('★★ 按紧迫度分四组，组内再按时间排；每条都复用外壳的长任务行（读 / 停 / 重查 / 回执全接好）', () => {
    expect(ACTION).toContain('longTaskGroupOf(row.status)');
    expect(ACTION).toContain('LONG_TASK_GROUP_ORDER');
    expect(ACTION).toContain('grouped.needs.sort(byWaiting)');
    expect(ACTION).toContain('grouped.running.sort(byRecent)');
    expect(ACTION).toContain('grouped.settled.sort(byRecent)');
    expect(ACTION).toContain('contextOf(row)');
    expect(ACTION).toContain('dense: true');
    expect(ACTION).toContain('h(SchemaLongTaskView, {');
    expect(ACTION).toContain('useLongTaskActions(t)');
    expect(ACTION).toContain('longTaskActionProps(actions)');
    expect(STORE).toContain('stopRouteOf(unit)');
    expect(STORE).toContain('recheckRouteOf(unit)');
    expect(STORE).toContain('answerRouteOf(unit)');
    expect(STORE).toContain("stop: 'longTask.error.stopNetwork'");
  });

  it('★★ 点一行进详情：先把浮层收掉（详情在右列，浮层不该还压在上面）', () => {
    expect(ACTION).toContain('const openRowDetail = useCallback(');
    expect(ACTION).toContain('openLongTaskDetailOf(row.unit, row.id);');
    expect(ACTION.indexOf('openLongTaskDetailOf(row.unit, row.id);')).toBeLessThan(
      ACTION.indexOf('setOpen(false);', ACTION.indexOf('const openRowDetail = useCallback(')),
    );
    expect(ACTION).toContain('setVisible(new Set());');
  });

  it('★★ 跟调试那条一样挂进 sidebar.footer.action：会话列表档位只切会话，不带走工作台状态行', () => {
    expect(LONG_TASK_FOOTER_ID).toBe('workbench-long-task');
    expect(LONG_TASK_FOOTER_ORDER).toBeLessThan(DEBUG_FOOTER_ORDER);
    expect(REGISTER).toContain("ctx.slots.inject('sidebar.footer.action'");
    expect(REGISTER).toContain('id: LONG_TASK_FOOTER_ID');
    expect(REGISTER).toContain('order: LONG_TASK_FOOTER_ORDER');
    expect(REGISTER).toContain('locale: LOCALE_NS');
    expect(CLIENT).toContain("attemptEntry('footer-actions', () =>");
    expect(CLIENT).toContain('registerFooterActions(ctx, clientSurface().capabilities.debugFooter),');
    expect(SHELL).not.toContain('LongTaskFooterAction');
    expect(APP_CSS).toContain('[class$=_footerActions]');
  });

  it('★★ 等待人工处理时点升级成 warning；其余按六态取档（在跑 > 失败 > 完成 > 空闲）', () => {
    expect(ACTION).toContain("row.status === 'needs-human'");
    expect(ACTION).toContain('const states = rows');
    expect(ACTION).toContain("states.includes('ongoing')");
    expect(ACTION).toContain("states.includes('error')");
    expect(ACTION).toContain("states.includes('done')");
    expect(ACTION).toContain("? 'warning'");
  });

  it('★★ 行在视口里停够 1.5 秒才记「看过」：收尾且没看过的行发一次 seen，去重', () => {
    expect(ACTION).toContain('export function ackableLongTaskRows');
    expect(ACTION).toContain('!longTaskIsLive(row.status) && row.seen !== true');
    expect(ACTION).toContain('new IntersectionObserver(');
    expect(ACTION).toContain("entry.target.getAttribute('data-wb-seat')");
    expect(ACTION).toContain('ACK_DWELL_MS = 1500');
    expect(ACTION).toContain('if (!visible.has(row.id)) continue;');
    expect(ACTION).toContain('seen(row);');
    expect(CSS).toContain('.seat {');
    expect(STORE).toContain('seenRouteOf(row.unit)');
    expect(STORE).toContain('if (acked.has(row.id)) return;');
    expect(STORE).toContain('acked.add(row.id)');
    expect(STORE).toContain('if (!outcome.ok) acked.delete(row.id);');
  });

  it('★ 轮询按「有没有活任务」分档：有活 1.5 秒，全收尾 10 秒', () => {
    const hook = read('../../../shared/hooks/data/use-shell-long-tasks.ts');
    expect(hook).toContain('longTaskPollMs(state.rows.some((row) => longTaskIsLive(row.status)))');
  });

  it('★★ 侧栏的「我已处理」跟行用同一条 intent 判定，payload 带 intent', () => {
    expect(HOOK).toContain("} from './long-task-action-store';");
    expect(STORE).toContain('intent: longTaskRecheckIntentOf(row, stageId)');
    expect(STORE).toContain('longTaskStageById(row.snapshot.stages, stageId)');
    expect(ACTION).not.toContain('stage.wait');
  });


  it('★★ 工作区收进行内上下文：多工作区才显示并点着切过去，跳转由 client 统一接线（两种档位都在）', () => {
    expect(ACTION).toContain('onContextPress: openOf(row.workspace, row.session)');
    expect(ACTION).toContain("t('longTask.list.openWorkspace', {");
    expect(ACTION).toContain('const contextOf = (row: ShellLongTaskRow): string =>');
    expect(ACTION).toContain('pathBase(row.workspace) || row.workspace} · ${row.unit}');
    expect(ACTION).toContain('openLongTaskWorkspace(path, session)');
    expect(CLIENT).toContain('openWorkspace: longTaskWorkspaceOpener(ctx)');
    expect(WORKSPACE).toContain('openWorkspaceByPath(');
    expect(WORKSPACE).toContain('environments: ctx.workspaces.environments.getSnapshot()');
    expect(WORKSPACE).toContain('sessionId: session');
    expect(WORKSPACE).toContain('void ctx.uiWorkspace.openWorkspace(workspaceId as WorkspaceId);');
    const pick = read('session/session-pick.ts');
    expect(pick).toContain('one.sessionIds.includes(');
    expect(pick).toContain('folderContainingPath(foldersOf(one), path)');
  });

  it('★★ 收起态是一枚任务图标，状态点挂在它的右上角；全收尾就不挂点', () => {
    expect(ACTION).toContain('IconChecklistOutlineRegular');
    expect(ACTION).toContain("{ className: styles.icon, 'aria-hidden': true }");
    expect(ACTION).toContain("dotState === 'idle'");
    expect(ACTION).toContain("h(StateDot, { state: dotState, size: 8 })");
    expect(CSS).toMatch(/\.icon\s*\{[^}]*position:\s*relative/);
    expect(CSS).toMatch(/\.badge\s*\{[^}]*position:\s*absolute/);
    expect(CSS).toMatch(/\.entry\s*\{[^}]*width:\s*var\(--wb-len-36\)/);
    expect(CSS).toMatch(/\.badge\s*\{[^}]*transform:\s*translate\(50%,\s*-50%\)/);
    expect(CSS).toMatch(/\.badge\s*\{[^}]*top:\s*var\(--wb-len-3\)/);
    expect(CSS).toMatch(/\.badge\s*\{[^}]*right:\s*var\(--wb-len-2\)/);
    expect(ACTION).toMatch(/wide === true\s*\?\s*dotState === 'idle'\s*\?\s*null/);
  });


  it('★ 运行中用蓝点呼吸，不用小转圈（8px 的 spinner 读不出来）', () => {
    expect(ACTION).toContain("dotState === 'ongoing'");
    expect(ACTION).toContain('styles.badgeBusy');
    expect(CSS).toMatch(/\.badgeBusy\s*\{[^}]*color:\s*var\(--dsw-alias-state-business-primary\)/);
    expect(CSS).toMatch(/\.badgeBusy::after\s*\{[^}]*inset:\s*20%/);
    expect(CSS).toContain('@keyframes wb-long-task-pulse');
    expect(CSS).toMatch(/prefers-reduced-motion: reduce[\s\S]{0,120}\.badgeBusy\s*\{\s*animation:\s*none/);
  });

  it('★★ 顶部是一排筛选 chip：全部 + 三个有内容的组，点一下只看这组', () => {
    expect(ACTION).toContain("t('longTask.list.all')");
    expect(ACTION).toContain('styles.chips');
    expect(ACTION).toContain("'aria-pressed': active");
    expect(ACTION).toContain('setFilter(active ? null : group)');
    expect(ACTION).toContain('const showChips = presentGroups.length > 1;');
    expect(CSS).toContain('.chip {');
    expect(CSS).toContain('.chip[data-active]');
  });

  it('★★ 宽态占满一整格：外壳撑满一行，行高 / 圆角跟底部那几格对齐', () => {
    expect(CSS).toMatch(/\.anchorWide\s*\{[^}]*flex:\s*0 0 100%/);
    expect(CSS).toMatch(/\.entryWide\s*\{[^}]*min-height:\s*var\(--wb-len-36\)/);
    expect(CSS).toMatch(/\.entryWide\s*\{[^}]*border-radius:\s*var\(--dsw-radius-md\)/);
    expect(ACTION).toContain('wide === true ? styles.anchorWide : styles.anchor');
  });

  it('★★ 悬停跟 dsh 左栏一致：用交互底色；组头 sticky 才用菜单底色', () => {
    expect(CSS).toMatch(
      /\.entryWide:hover[\s\S]{0,120}background:\s*var\(--dsw-alias-interactive-bg-hover\)/,
    );
    expect(CSS).toMatch(/\.sectionTitle\s*\{[^}]*display:\s*flex/);
    expect(CSS).not.toMatch(/\.sectionTitle\s*\{[^}]*background:/);
  });

  it('★★ 刚结束不收起来，直接排在最后；一条都没有时整个入口不出现', () => {
    expect(ACTION).not.toContain('settledOpen');
    expect(ACTION).toContain('...groupRows.map((row) => rowOf(row))');
    expect(ACTION).toContain('if (rows.length === 0) return null;');
    expect(CSS).not.toContain('.empty {');
    expect(CSS).toContain('padding: 0 var(--wb-len-12) 0 var(--wb-len-4);');
  });
});
