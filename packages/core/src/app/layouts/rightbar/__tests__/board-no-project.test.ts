import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

const RIGHTBAR = read('shell/Rightbar.tsx');
const USE_PANELS = read('shell/use-panels.ts');
const BOARD_STATE = read('board/board-state.ts');
const BOARD_EMPTY = read('board/BoardEmpty.tsx');

describe('未分组且没有目录时的看板空态', () => {
  it('★ 空态判定只看当前会话没有目录，不把选中/第一个工作区当兜底', () => {
    expect(USE_PANELS).toContain(
      'noProject: context.sessionId !== null && context.workspace === null && context.root === null',
    );
    expect(BOARD_STATE).toContain("if (input.noProject === true) return { kind: 'empty', variant: 'no-project' };");
  });

  it('★ 空态时不再读面板、不显示模块配置入口、刷新也停掉；正文落到 no-project 空态', () => {
    expect(RIGHTBAR).toContain('const noProject = board.noProject;');
    expect(RIGHTBAR).toContain('const panelRead = useEnabledUnitsState(panelToken, boardWorkspace, !noProject && !pending);');
    expect(RIGHTBAR).toContain('{noProject ? null : (');
    expect(RIGHTBAR).toContain('noProject,');
    expect(RIGHTBAR).toContain("const feedEnabled = !noProject && !pending && (shownModules.length > 0 || view.kind === 'reading-config');");
    expect(BOARD_EMPTY).toContain("'rightbar.noProject'");
    expect(BOARD_EMPTY).toContain("'rightbar.noProjectHint'");
    expect(BOARD_EMPTY).toContain('const actions = noProject');
  });

  it('★ 会话或工作区快照没到时不先显示选中工作区的看板：板面落读取态，也不读面板', () => {
    expect(USE_PANELS).toContain("if (workspaces.phase === 'pending' || sessions.phase === 'pending') {");
    expect(USE_PANELS).toContain('return { workspace: null, path: null, noProject: false, pending: true };');
    expect(RIGHTBAR).toContain('const pending = board.pending;');
    expect(RIGHTBAR).toContain('const panelRead = useEnabledUnitsState(panelToken, boardWorkspace, !noProject && !pending);');
    expect(RIGHTBAR).toContain('noProject,\n    pending,');
    expect(RIGHTBAR).toContain("const feedEnabled = !noProject && !pending && (shownModules.length > 0 || view.kind === 'reading-config');");
  });
});
