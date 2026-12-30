import { stringify } from 'yaml';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  DshAgentPresetDefinition,
  DshAgentPresetDocument,
  DshAgentPresetRegistry,
  DshAgentPresetUnregister,
  DshHostContext,
} from '@dsh-workbench/shared/host-internal/base';
import { registerDiyPreset } from '../diy-preset/diy-preset';

const STANDARD_PLUGINS = [
  { id: 'persona', name: '@deepseek-ai/dsh-persona', config: { prefix: 'standard' } },
  { id: 'skill-filesystem', name: '@deepseek-ai/dsh-skill-filesystem' },
  { id: 'tool-skill', name: '@deepseek-ai/dsh-tool-skill' },
  {
    id: 'tool-plugin-manager',
    name: '@deepseek-ai/dsh-plugin-manager/tools',
    disabled: true,
  },
];

const CUSTOM_PLUGINS = [
  { id: 'persona', name: '@deepseek-ai/dsh-persona', config: { prefix: 'custom' } },
  { id: 'tool-mine', name: '@dsh-workbench/module-mine' },
  { id: 'skill-filesystem', name: '@deepseek-ai/dsh-skill-filesystem' },
  { id: 'tool-skill', name: '@deepseek-ai/dsh-tool-skill' },
];

type RegisterFn = (definition: DshAgentPresetDefinition) => Promise<DshAgentPresetUnregister>;

interface Harness {
  readonly ctx: DshHostContext;
  readonly warn: ReturnType<typeof vi.fn>;
  readonly info: ReturnType<typeof vi.fn>;
  readonly cleanups: (() => void)[];
}

const noopRegister: RegisterFn = async () => async () => undefined;

function documentOf(agentPreset: string, plugins: unknown[], name?: string): DshAgentPresetDocument {
  return {
    agentPreset,
    content: stringify(plugins),
    ...(name === undefined ? {} : { name }),
  };
}

function registryOf(
  documents: Record<string, DshAgentPresetDocument>,
  register: RegisterFn = noopRegister,
  extra: Partial<DshAgentPresetRegistry> = {},
): DshAgentPresetRegistry {
  const rows = () => Object.keys(documents).map((id) => ({ id }));
  return {
    list: async () => rows(),
    readDocument: async (id: string) => {
      const document = documents[id];
      if (document === undefined) throw new Error(`Unknown agent preset: ${id}`);
      return document;
    },
    remoteExportList: async () => ({
      presets: rows().map((row) => ({ ...row, isDefault: false })),
    }),
    register,
    ...extra,
  };
}

function harness(registry: DshAgentPresetRegistry | undefined): Harness {
  const warn = vi.fn();
  const info = vi.fn();
  const cleanups: (() => void)[] = [];
  const ctx = {
    get: (name: string) => (name === 'agentPresets' ? registry : undefined),
    effect: (effect: () => void | (() => void)) => {
      const off = effect();
      if (typeof off === 'function') cleanups.push(off);
      return () => undefined;
    },
    logger: { warn, info },
    provide: () => () => undefined,
    inject: () => () => undefined,
    webServer: { register: () => () => undefined },
  } as unknown as DshHostContext;
  return { ctx, warn, info, cleanups };
}

interface Port {
  readonly current: () => string;
  readonly watch: (listener: () => void) => () => void;
  readonly notify: () => void;
  setSource: (source: string) => void;
}

function portOf(source = 'ptc'): Port {
  let value = source;
  let listener: (() => void) | undefined;
  return {
    current: () => value,
    watch: (next) => {
      listener = next;
      return () => {
        listener = undefined;
      };
    },
    notify: () => listener?.(),
    setSource: (next) => {
      value = next;
    },
  };
}

const flush = async () => {
  for (let index = 0; index < 12; index += 1) await Promise.resolve();
};

const idsOf = (definition: DshAgentPresetDefinition): readonly unknown[] =>
  definition.plugins.map((row) => (row as { id?: string }).id);

afterEach(() => {
  vi.useRealTimers();
});

describe('registerDiyPreset（启动时现场注册）', () => {
  it('★ 从用户选中的模式派生并注册：skill 目录指向本包，tool-cordis 补上', async () => {
    const off = vi.fn(async () => undefined);
    const register = vi.fn<RegisterFn>(async () => off);
    const { ctx, info } = harness(
      registryOf({ ptc: documentOf('ptc', STANDARD_PLUGINS, '智能体模式') }, register),
    );
    registerDiyPreset(ctx, portOf());
    await flush();
    expect(register).toHaveBeenCalledTimes(1);
    const definition = register.mock.calls[0]?.[0] as DshAgentPresetDefinition;
    expect(definition.id).toBe('workbench-diy');
    const skills = definition.plugins.find((row) => (row as { id?: string }).id === 'skill-filesystem') as {
      config?: { customSkillDirs?: string[] };
    };
    expect(skills.config?.customSkillDirs?.[0]).toMatch(/[\\/]skills$/);
    expect(definition.plugins.some((row) => (row as { id?: string }).id === 'tool-cordis')).toBe(true);
    expect(definition.description).toContain('基于「智能体模式」');
    expect(info).toHaveBeenCalled();
  });

  it('★ 来源换成别的模式：派生结果带上那个模式的独有行', async () => {
    const register = vi.fn<RegisterFn>(async () => async () => undefined);
    const { ctx } = harness(
      registryOf({
        ptc: documentOf('ptc', STANDARD_PLUGINS, '智能体模式'),
        'my-mode': documentOf('my-mode', CUSTOM_PLUGINS),
      }, register),
    );
    registerDiyPreset(ctx, portOf('my-mode'));
    await flush();
    const definition = register.mock.calls[0]?.[0] as DshAgentPresetDefinition;
    expect(idsOf(definition)).toContain('tool-mine');
    const persona = definition.plugins.find((row) => (row as { id?: string }).id === 'persona') as {
      config?: { prefix?: string };
    };
    expect(persona.config?.prefix).toBe('custom');
  });

  it('★ 设置变了就换一份：先撤旧的再注册新的，来源没变不折腾', async () => {
    const order: string[] = [];
    const off = vi.fn(async () => {
      order.push('off');
    });
    const register = vi.fn<RegisterFn>(async (definition) => {
      order.push(`register:${String(definition.plugins.some((row) => (row as { id?: string }).id === 'tool-mine'))}`);
      return off;
    });
    const port = portOf();
    const { ctx } = harness(
      registryOf({
        ptc: documentOf('ptc', STANDARD_PLUGINS, '智能体模式'),
        'my-mode': documentOf('my-mode', CUSTOM_PLUGINS),
      }, register),
    );
    registerDiyPreset(ctx, port);
    await flush();
    port.notify();
    await flush();
    expect(register).toHaveBeenCalledTimes(1);
    port.setSource('my-mode');
    port.notify();
    await flush();
    expect(register).toHaveBeenCalledTimes(2);
    expect(order).toEqual(['register:false', 'off', 'register:true']);
  });

  it('★ 选中的模式不在名册里：改用 ptc 派生并说清楚', async () => {
    const register = vi.fn<RegisterFn>(async () => async () => undefined);
    const { ctx, warn } = harness(
      registryOf({ ptc: documentOf('ptc', STANDARD_PLUGINS, '智能体模式') }, register),
    );
    registerDiyPreset(ctx, portOf('gone'));
    await flush();
    const definition = register.mock.calls[0]?.[0] as DshAgentPresetDefinition;
    expect(idsOf(definition)).not.toContain('tool-mine');
    expect(definition.description).toContain('原来源不可用');
    expect(definition.description).toContain('基于智能体模式');
    expect(definition.description).not.toContain('（基于「智能体模式」）');
    expect(String(warn.mock.calls[0]?.[0] ?? '')).toContain('gone');
  });

  it('★ 选中的模式派生不了（缺锚点）：也退回 ptc，不把半份预设交出去', async () => {
    const register = vi.fn<RegisterFn>(async () => async () => undefined);
    const { ctx, warn } = harness(
      registryOf({
        ptc: documentOf('ptc', STANDARD_PLUGINS, '智能体模式'),
        broken: documentOf('broken', [{ id: 'persona', name: '@deepseek-ai/dsh-persona' }]),
      }, register),
    );
    registerDiyPreset(ctx, portOf('broken'));
    await flush();
    expect(register).toHaveBeenCalledTimes(1);
    const definition = register.mock.calls[0]?.[0] as DshAgentPresetDefinition;
    expect(definition.description).toContain('原来源无法派生');
    expect(String(warn.mock.calls[0]?.[0] ?? '')).toContain('broken');
  });

  it('★ 默认 ptc 不在名册里（例如 dev 补丁关掉 ptc）：从名册里另一个可用模式派生', async () => {
    const register = vi.fn<RegisterFn>(async () => async () => undefined);
    const { ctx, warn } = harness(
      registryOf({ standard: documentOf('standard', STANDARD_PLUGINS) }, register),
    );
    registerDiyPreset(ctx, portOf());
    await flush();
    expect(register).toHaveBeenCalledTimes(1);
    const definition = register.mock.calls[0]?.[0] as DshAgentPresetDefinition;
    expect(definition.description).toContain('基于传统模式');
    expect(definition.description).toContain('原来源不可用');
    const logs = warn.mock.calls.map((call) => String(call[0])).join('\n');
    expect(logs).toContain('ptc');
    expect(logs).toContain('standard');
  });

  it('官方开关关掉的模式（不在可派名册里）不算兜底：传统模式被禁用时不拿它凑数', async () => {
    vi.useFakeTimers();
    const register = vi.fn<RegisterFn>(async () => async () => undefined);
    const { ctx, cleanups } = harness(
      registryOf({ standard: documentOf('standard', STANDARD_PLUGINS) }, register, {
        remoteExportList: async () => ({ presets: [], legacyIds: ['standard'], legacyEnabled: false }),
      }),
    );
    registerDiyPreset(ctx, portOf());
    await flush();
    expect(register).not.toHaveBeenCalled();
    cleanups[0]?.();
  });

  it('备用来源也要带齐锚点：只有缺锚点的模式时不硬注册，继续等', async () => {
    vi.useFakeTimers();
    const register = vi.fn<RegisterFn>(async () => async () => undefined);
    const { ctx, cleanups } = harness(
      registryOf(
        { chat: documentOf('chat', [{ id: 'persona', name: '@deepseek-ai/dsh-persona' }]) },
        register,
      ),
    );
    registerDiyPreset(ctx, portOf());
    await flush();
    expect(register).not.toHaveBeenCalled();
    cleanups[0]?.();
  });

  it('★ 旧 cordis 被 dsh 规范化为 standard：说明按实际声明的名字走，不写旧创造模式', async () => {
    const register = vi.fn<RegisterFn>(async () => async () => undefined);
    const { ctx } = harness(
      registryOf({ cordis: documentOf('standard', STANDARD_PLUGINS) }, register),
    );
    registerDiyPreset(ctx, portOf('cordis'));
    await flush();
    const definition = register.mock.calls[0]?.[0] as DshAgentPresetDefinition;
    expect(definition.description).toContain('基于「传统模式」');
    expect(definition.description).not.toContain('创造模式');
  });

  it('★ 卸载时把注册撤掉（不把 preset 留在名册里）', async () => {
    const off = vi.fn(async () => undefined);
    const register = vi.fn<RegisterFn>(async () => off);
    const { ctx, cleanups } = harness(
      registryOf({ ptc: documentOf('ptc', STANDARD_PLUGINS, '智能体模式') }, register),
    );
    registerDiyPreset(ctx, portOf());
    await flush();
    expect(cleanups).toHaveLength(1);
    cleanups[0]?.();
    await flush();
    expect(off).toHaveBeenCalledTimes(1);
  });

  it('ptc 还没出现就先等（250ms 一轮），不急着注册', async () => {
    vi.useFakeTimers();
    const register = vi.fn<RegisterFn>(async () => async () => undefined);
    const { ctx, cleanups } = harness(registryOf({}, register));
    registerDiyPreset(ctx, portOf());
    await flush();
    expect(register).not.toHaveBeenCalled();
    expect(cleanups).toHaveLength(1);
    cleanups[0]?.();
  });

  it('★ 锚点变了又退不回去：warn 并放弃注册', async () => {
    const register = vi.fn<RegisterFn>(async () => async () => undefined);
    const { ctx, warn } = harness(
      registryOf({ ptc: documentOf('ptc', [{ id: 'tool-skill', name: '@deepseek-ai/dsh-tool-skill' }]) }, register),
    );
    registerDiyPreset(ctx, portOf());
    await flush();
    expect(register).not.toHaveBeenCalled();
    expect(String(warn.mock.calls[0]?.[0] ?? '')).toContain('派生');
  });

  it('注册被拒（例如已经有同名 preset）只 warn，不抛到宿主', async () => {
    const register = vi.fn<RegisterFn>(async () => {
      throw new Error('Duplicate agent preset: workbench-diy');
    });
    const { ctx, warn } = harness(
      registryOf({ ptc: documentOf('ptc', STANDARD_PLUGINS, '智能体模式') }, register),
    );
    registerDiyPreset(ctx, portOf());
    await flush();
    expect(String(warn.mock.calls[0]?.[0] ?? '')).toContain('注册');
  });

  it('名册一直读不出来：等够 15s 就 warn 一次并放弃', async () => {
    vi.useFakeTimers();
    const register = vi.fn<RegisterFn>(async () => async () => undefined);
    const { ctx, warn } = harness(registryOf({}, register));
    registerDiyPreset(ctx, portOf());
    await flush();
    await vi.advanceTimersByTimeAsync(16_000);
    await flush();
    expect(register).not.toHaveBeenCalled();
    expect(warn.mock.calls.map((call) => String(call[0])).join('\n')).toContain('15000ms');
  });

  it('没有 agentPresets 服务 / 老版本没有 readDocument：先等，卸载时收干净', async () => {
    vi.useFakeTimers();
    const register = vi.fn<RegisterFn>(async () => async () => undefined);
    const oldRegistry = registryOf({ ptc: documentOf('ptc', STANDARD_PLUGINS) }, register);
    delete (oldRegistry as { readDocument?: unknown }).readDocument;
    const { ctx, cleanups } = harness(oldRegistry);
    expect(() => registerDiyPreset(ctx, portOf())).not.toThrow();
    await flush();
    expect(register).not.toHaveBeenCalled();
    cleanups[0]?.();
    const missing = harness(undefined);
    expect(() => registerDiyPreset(missing.ctx, portOf())).not.toThrow();
    await flush();
    expect(register).not.toHaveBeenCalled();
    missing.cleanups[0]?.();
  });
});
