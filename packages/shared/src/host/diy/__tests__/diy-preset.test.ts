import { describe, expect, it } from 'vitest';
import type { DshAgentPresetDocument } from '../../../api/dsh.js';
import { DIY_PRESET_ID } from '../../../contract/protocol/diy.js';
import {
  DIY_PRESET_DESCRIPTION,
  DiyPresetSourceError,
  diyPresetDescriptionOf,
  diyPresetFallbackDescriptionOf,
  diyPresetFrom,
  diyPresetSourcesOf,
  presetSourceNameOf,
  presetPluginsOf,
} from '../diy-preset.js';

const SKILLS = '/opt/workbench/skills';

function standard(overrides: { id?: string; plugins?: unknown[] } = {}) {
  return {
    id: overrides.id ?? 'standard',
    order: 1,
    plugins: overrides.plugins ?? [
      { id: 'persona', name: '@deepseek-ai/dsh-persona', config: { prefix: 'x' } },
      { id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs', config: { applyPatch: false } },
      { id: 'skill-filesystem', name: '@deepseek-ai/dsh-skill-filesystem' },
      { id: 'tool-skill', name: '@deepseek-ai/dsh-tool-skill' },
      {
        id: 'tool-plugin-manager',
        name: '@deepseek-ai/dsh-plugin-manager/tools',
        disabled: { __jsExpr: "!ctx.get('profileContext')" },
      },
    ],
  };
}

const idsOf = (value: { plugins: readonly unknown[] }) =>
  value.plugins.map((row) => (row as { id?: string }).id);

const documentOf = (content: string): DshAgentPresetDocument => ({ agentPreset: 'standard', content });

describe('presetPluginsOf（把注册进名册的那份声明读成插件行）', () => {
  it('★ 认 entry-list YAML：!!js 表达式按 dsh 的形状还原，嵌套 group 照旧', () => {
    const rows = presetPluginsOf(
      documentOf(
        [
          "- id: persona",
          "  name: '@deepseek-ai/dsh-persona'",
          '  config:',
          '    prefix: x',
          '- id: tool-plugin-manager',
          "  name: '@deepseek-ai/dsh-plugin-manager/tools'",
          "  disabled: !!js '!ctx.get(''profileContext'')'",
          '- id: tools',
          '  name: group',
          '  group: true',
          '  config:',
          '    - id: inner',
          "      name: '@deepseek-ai/dsh-persona'",
        ].join('\n'),
      ),
    );
    expect(rows.map((row) => (row as { id?: string }).id)).toEqual(['persona', 'tool-plugin-manager', 'tools']);
    expect((rows[1] as { disabled?: unknown }).disabled).toEqual({ __jsExpr: "!ctx.get('profileContext')" });
    expect((rows[0] as { config?: { prefix?: string } }).config?.prefix).toBe('x');
    expect((rows[2] as { config?: { id?: string }[] }).config?.[0]?.id).toBe('inner');
  });

  it('整份声明被禁用（`disabled: true`）时照样读得出插件行', () => {
    const rows = presetPluginsOf(
      documentOf(["- id: a", "  name: '@deepseek-ai/dsh-persona'", '  disabled: true'].join('\n')),
    );
    expect((rows[0] as { disabled?: unknown }).disabled).toBe(true);
  });

  it('YAML 读不出来 / 不是插件行列表：当场报错并点名哪个模式', () => {
    expect(() => presetPluginsOf(documentOf('a: [b'))).toThrow(DiyPresetSourceError);
    expect(() => presetPluginsOf(documentOf('a: [b'))).toThrow(/standard/);
    expect(() => presetPluginsOf(documentOf('id: standard'))).toThrow(/插件行列表/);
  });
});

describe('diyPresetFrom（从用户选中的模式现场派生）', () => {
  it('★ 三处差分都在：skill 两行搬到末尾、tool-cordis 补上、plugin-manager 打开', () => {
    const derived = diyPresetFrom(standard(), SKILLS, 'standard');
    expect(idsOf(derived)).toEqual([
      'persona',
      'tool-fs',
      'tool-plugin-manager',
      'tool-cordis',
      'skill-filesystem',
      'tool-skill',
    ]);
    const manager = derived.plugins.find((row) => (row as { id?: string }).id === 'tool-plugin-manager') as {
      disabled?: unknown;
    };
    expect(manager.disabled).toBe(false);
    const skills = derived.plugins.find((row) => (row as { id?: string }).id === 'skill-filesystem') as {
      config?: { customSkillDirs?: string[] };
    };
    expect(skills.config?.customSkillDirs).toEqual([SKILLS]);
  });

  it('★ 兄弟行原样跟着走：来源模式加工具 / 改 config 不需要重新生成任何文件', () => {
    const source = standard();
    const derived = diyPresetFrom(source, SKILLS, 'standard');
    const fs = derived.plugins.find((row) => (row as { id?: string }).id === 'tool-fs') as {
      config?: { applyPatch?: boolean };
    };
    expect(fs.config?.applyPatch).toBe(false);
    expect(derived.id).toBe(DIY_PRESET_ID);
    expect(derived.name).toBe('工作台 DIY 模式');
    expect(derived.order).toBe(9);
  });

  it('★ 从名册里的真声明派生：来源里已经删掉的工具不会回来（第三方插件过滤过的模式照样能用）', () => {
    const document = documentOf(
      [
        "- id: persona",
        "  name: '@deepseek-ai/dsh-persona'",
        '- id: skill-filesystem',
        "  name: '@deepseek-ai/dsh-skill-filesystem'",
        '- id: tool-skill',
        "  name: '@deepseek-ai/dsh-tool-skill'",
      ].join('\n'),
    );
    const derived = diyPresetFrom(
      { id: 'standard', name: '标准模式', plugins: presetPluginsOf(document) },
      SKILLS,
      'standard',
      '标准模式',
    );
    expect(idsOf(derived)).toEqual(['persona', 'tool-cordis', 'skill-filesystem', 'tool-skill']);
    expect(derived.description).toContain('基于「标准模式」');
  });

  it('★ 输入的一份都不改（克隆后再动；否则会把 dsh 自己的模式也搬走两行）', () => {
    const source = standard();
    const manager = source.plugins.find((row) => (row as { id?: string }).id === 'tool-plugin-manager') as {
      disabled?: unknown;
    };
    const skills = source.plugins.find((row) => (row as { id?: string }).id === 'skill-filesystem') as {
      config?: unknown;
    };
    diyPresetFrom(source, SKILLS, 'standard');
    expect(idsOf(source)).toEqual([
      'persona',
      'tool-fs',
      'skill-filesystem',
      'tool-skill',
      'tool-plugin-manager',
    ]);
    expect(manager.disabled).toEqual({ __jsExpr: "!ctx.get('profileContext')" });
    expect(skills.config).toBeUndefined();
  });

  it('来源里已经把 tool-cordis 列进去了：不再补第二行', () => {
    const derived = diyPresetFrom(
      standard({
        plugins: [
          { id: 'skill-filesystem', name: '@deepseek-ai/dsh-skill-filesystem' },
          { id: 'tool-skill', name: '@deepseek-ai/dsh-tool-skill' },
          { id: 'tool-cordis', name: '@deepseek-ai/dsh-tool-cordis' },
        ],
      }),
      SKILLS,
      'standard',
    );
    expect(idsOf(derived).filter((id) => id === 'tool-cordis')).toHaveLength(1);
  });

  it('★ 锚点变了就当场报错并点名来源（静默少一行 = DIY 会话少一把工具，且不报错）', () => {
    expect(() =>
      diyPresetFrom(
        standard({ plugins: [{ id: 'tool-skill', name: '@deepseek-ai/dsh-tool-skill' }] }),
        SKILLS,
        'my-mode',
      ),
    ).toThrow(/my-mode.*skill-filesystem/);
    expect(() =>
      diyPresetFrom(
        standard({ plugins: [{ id: 'skill-filesystem', name: '@deepseek-ai/dsh-skill-filesystem' }] }),
        SKILLS,
        'my-mode',
      ),
    ).toThrow(/my-mode.*tool-skill/);
    expect(() => diyPresetFrom({ id: 'standard' }, SKILLS, 'my-mode')).toThrow(DiyPresetSourceError);
  });

  it('★ 来源里出现重复 id 就不派生（别把一份带重复行的 preset 交给 dsh）', () => {
    expect(() =>
      diyPresetFrom(
        standard({
          plugins: [
            { id: 'skill-filesystem', name: '@deepseek-ai/dsh-skill-filesystem' },
            { id: 'tool-skill', name: '@deepseek-ai/dsh-tool-skill' },
            { id: 'persona', name: '@deepseek-ai/dsh-persona' },
            { id: 'persona', name: '@deepseek-ai/dsh-persona' },
          ],
        }),
        SKILLS,
        'standard',
      ),
    ).toThrow(/persona/);
  });
});

describe('diyPresetSourcesOf（可选的来源模式）', () => {
  it('★ 按 order 排，显示名与说明跟着声明走；DIY 自己不在候选里', () => {
    const rows = diyPresetSourcesOf([
      { ...standard(), id: 'late', order: 5, name: '后来的模式', description: '说明' },
      { ...standard(), id: 'early', order: 2 },
      { ...standard(), id: 'cordis', order: 3 },
      { ...standard(), id: DIY_PRESET_ID, order: 1 },
    ]);
    expect(rows.map((row) => row.id)).toEqual(['early', 'cordis', 'late']);
    expect(rows[2]).toEqual({
      id: 'late',
      name: '后来的模式',
      description: '说明',
      order: 5,
      usable: true,
    });
  });

  it('★ 自定义 cordis 不再被特殊屏蔽：带齐两行锚点就能选，缺锚点仍不可用', () => {
    const rows = diyPresetSourcesOf([
      { ...standard(), id: 'cordis', order: 5 },
      { id: 'no-anchor', order: 6, plugins: [{ id: 'persona', name: '@deepseek-ai/dsh-persona' }] },
    ]);
    expect(rows.map((row) => [row.id, row.usable])).toEqual([
      ['cordis', true],
      ['no-anchor', false],
    ]);
  });

  it('★ 缺 skill 两行 / 行不合法 / 重复 id 都标成不可用（界面据此禁选）', () => {
    const rows = diyPresetSourcesOf([
      { id: 'no-anchor', plugins: [{ id: 'persona', name: '@deepseek-ai/dsh-persona' }] },
      {
        id: 'dup',
        plugins: [
          { id: 'skill-filesystem', name: '@deepseek-ai/dsh-skill-filesystem' },
          { id: 'tool-skill', name: '@deepseek-ai/dsh-tool-skill' },
          { id: 'persona', name: '@deepseek-ai/dsh-persona' },
          { id: 'persona', name: '@deepseek-ai/dsh-persona' },
        ],
      },
      { id: 'no-name', plugins: [{ id: 'skill-filesystem' }, { id: 'tool-skill' }] },
    ]);
    expect(rows.map((row) => [row.id, row.usable])).toEqual([
      ['dup', false],
      ['no-anchor', false],
      ['no-name', false],
    ]);
  });

  it('同名 id 只留一条；声明读不出来（没有 plugins）也列出来但不可用', () => {
    const rows = diyPresetSourcesOf([standard(), standard(), { id: 'broken', order: 9 }]);
    expect(rows.map((row) => [row.id, row.usable])).toEqual([
      ['standard', true],
      ['broken', false],
    ]);
  });
});

describe('presetSourceNameOf（说明里怎么称呼来源模式）', () => {
  it('★ 自定义模式用名册里的名字；出厂模式没有名字，按 id 取', () => {
    expect(presetSourceNameOf('mine', '我的模式')).toBe('我的模式');
    expect(presetSourceNameOf('ptc')).toBe('智能体模式');
    expect(presetSourceNameOf('standard')).toBe('传统模式');
    expect(presetSourceNameOf('cordis')).toBe('cordis');
    expect(presetSourceNameOf('unknown-mode')).toBe('unknown-mode');
  });

  it('说明后缀与回退描述由 preset module 拼，core 不再切字符串', () => {
    expect(diyPresetDescriptionOf('智能体模式')).toBe(`${DIY_PRESET_DESCRIPTION}（基于「智能体模式」）`);
    expect(diyPresetFallbackDescriptionOf(diyPresetDescriptionOf('智能体模式'), 'ptc', '原来源不可用')).toBe(
      `${DIY_PRESET_DESCRIPTION}（基于智能体模式；原来源不可用）`,
    );
    expect(diyPresetFallbackDescriptionOf('自定义说明', 'ptc', '原来源不可用')).toBe(
      '自定义说明（原来源不可用）',
    );
  });
});
