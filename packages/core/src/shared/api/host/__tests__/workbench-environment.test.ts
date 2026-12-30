import { describe, expect, it, vi } from 'vitest';
import type { DshAssemblyContext, DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import { hostSurface } from '@dsh-workbench/shared/host-internal/platform';
import {
  ENVIRONMENT_ORDER,
  ENVIRONMENT_SECTION,
  environmentTextOf,
  registerWorkbenchEnvironment,
  workbenchFocusBackOf,
} from '../workbench/workbench-environment';

interface Section {
  readonly name: string;
  readonly order: number;
  readonly text: (context: DshAssemblyContext) => string;
}

function hostWith(register: ((section: Section) => () => void) | undefined, info = vi.fn()) {
  const ctx = {
    get: (key: string) => (key === 'systemPrompt' && register !== undefined ? { section: register } : undefined),
    logger: { info, warn: vi.fn() },
  } as unknown as DshHostContext;
  return { ctx, info };
}

const sessionOf = (id: string): DshAssemblyContext =>
  ({ agent: { session: { id } } }) as unknown as DshAssemblyContext;

describe('运行环境：部署形态进系统提示词，不靠撞报错才知道', () => {
  it('★ Desktop 说没有页面调试与控制台，页面工具只剩 read=<url>', () => {
    const text = environmentTextOf('desktop');

    expect(text).toContain('DeepSeek Harness Desktop');
    expect(text).toContain('read=<url>');
    expect(text).toContain('Recording');
    expect(text).not.toContain('workbench_diy_debug_start');
  });

  it('★ web 说调试要批一次，批准前页面工具拒绝', () => {
    const text = environmentTextOf('web');

    expect(text).toContain('dsh web');
    expect(text).toContain('workbench_diy_debug_start');
    expect(text).toContain('refuse');
    expect(text).not.toContain('Desktop');
  });

  it('★ 段名与顺序固定，普通会话拿到的就是这台机器的部署形态', () => {
    const seen: Section[] = [];
    const { ctx } = hostWith((section) => {
      seen.push(section);
      return () => {};
    });

    registerWorkbenchEnvironment(ctx, () => false);

    expect(seen).toHaveLength(1);
    expect(seen[0]?.name).toBe(ENVIRONMENT_SECTION);
    expect(seen[0]?.order).toBe(ENVIRONMENT_ORDER);
    expect(seen[0]?.text(sessionOf('s-1'))).toBe(environmentTextOf(hostSurface().deployment));
  });

  it('★ 结束录制后把工作台切回前台只属于 Desktop：web 里工作台可能是别的浏览器', () => {
    expect(workbenchFocusBackOf('desktop')).toBe(true);
    expect(workbenchFocusBackOf('web')).toBe(false);
  });

  it('★ flow 子 agent 与没有 systemPrompt 服务时：不进提示词，只记日志', () => {
    const seen: Section[] = [];
    const { ctx } = hostWith((section) => {
      seen.push(section);
      return () => {};
    });

    registerWorkbenchEnvironment(ctx, (id) => id === 'child-1');
    expect(seen[0]?.text(sessionOf('child-1'))).toBe('');

    const info = vi.fn();
    const quiet = hostWith(undefined, info);
    expect(() => registerWorkbenchEnvironment(quiet.ctx, () => false)).not.toThrow();
    expect(info).toHaveBeenCalled();
  });
});
