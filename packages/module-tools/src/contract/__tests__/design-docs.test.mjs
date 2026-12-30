import { describe, expect, it } from 'vitest';

import {
  STATE_KEYS,
  designWarningsOf,
  emptyCells,
  renderDesign,
  renderUserReadme,
  skeleton,
  userCopyProblemsOf,
  userSourceSkeleton,
} from '../design-docs.mjs';

const MANIFEST = {
  name: '@t/module-demo',
  dsh: { workbench: { unit: 'demo', title: { zh: '演示' }, tools: [] } },
};

const WRITE_MANIFEST = {
  name: '@t/module-demo',
  description: '演示模块',
  dsh: { workbench: { unit: 'demo', title: { zh: '演示' }, tools: [{ name: 'demo_write', writes: true }] } },
};

const FILLED_READ = {
  read: 'GET https://oa.example.com/api/todos',
  params: '无',
  credentials: 'cookie',
  notLoggedIn: '显示登录提示',
  timeout: '显示重试',
  probeCommand: 'curl https://oa.example.com/api/todos',
};

const FILLED_WRITE = {
  command: 'POST https://oa.example.com/api/todos',
  params: '非必填：标题',
  credentials: 'cookie',
  preview: '没有，一次就是真的',
  readback: '再读一次列表',
  undo: '没有配对，一次就是真的',
  failure: '提示可能已写入',
  probeCommand: 'curl -X POST https://oa.example.com/api/todos',
};

function filledDesign() {
  return {
    ...skeleton(MANIFEST),
    oneLine: '一句话说明',
    panel: [{ cell: '卡片', conclusion: '能看结论', link: '无' }],
    states: STATE_KEYS.map((key) => ({ key, sees: '看到什么', canDo: '能点什么', agentCan: 'agent 继续做什么' })),
    linkage: [{ who: 'agent', when: '写完后', whatChanges: '面板格', userSees: '新条目' }],
    datasource: { ...FILLED_READ },
    acceptance: [{ step: '打开卡片看到内容', checked: true }],
  };
}

function validSource(overrides = {}) {
  return {
    title: '演示',
    summary: '一句话说明',
    shotsTitle: '',
    shots: [{ kind: 'card', caption: '卡片', ascii: '┌─┐\n│ │\n└─┘' }],
    see: ['你能看到内容'],
    do: ['你能点击按钮'],
    agent: ['agent 能替你做一件事'],
    data: ['读哪一个接口'],
    install: '',
    trouble: ['出问题时先看这里'],
    faq: [],
    ...overrides,
  };
}

describe('skeleton', () => {
  it('从清单取 unit / name / oneLine，并给出五态与可填的初始结构', () => {
    const design = skeleton(MANIFEST);
    expect(design.unit).toBe('demo');
    expect(design.name).toBe('@t/module-demo');
    expect(design.oneLine).toBe('');
    expect(design.states.map((one) => one.key)).toEqual([...STATE_KEYS]);
    expect(design.panel).toEqual([{ cell: '', conclusion: '', link: '' }]);
    expect(design.acceptance).toEqual([{ step: '' }]);
  });
});

describe('emptyCells', () => {
  it('骨架的每一格都点名，能力为空时不要求 agentCan', () => {
    const cells = emptyCells(skeleton(MANIFEST), undefined);
    expect(cells).not.toContain('unit');
    expect(cells).not.toContain('name');
    expect(cells).toContain('oneLine');
    expect(cells).toContain('panel[0].cell');
    expect(cells).toContain('panel[0].conclusion');
    expect(cells).toContain('linkage[0].userSees');
    expect(cells).toContain('states.ready.canDo');
    expect(cells).toContain('datasource.read');
    expect(cells).toContain('datasource.timeout');
    expect(cells).toContain('acceptance[0].step');
    expect(cells).not.toContain('states.idle.agentCan');
  });

  it('填满之后没有空格', () => {
    expect(emptyCells(filledDesign(), undefined)).toEqual([]);
  });

  it('能力非空时状态矩阵要求 agentCan；na 态整行豁免', () => {
    const design = filledDesign();
    design.capabilities = [{ name: 'run', oneLine: '运行', shape: '无入参', approval: '不批准', approvalText: '' }];
    design.states = design.states.map((one) => (one.key === 'idle' ? { ...one, agentCan: '' } : one));
    expect(emptyCells(design, undefined)).toEqual(['states.idle.agentCan']);
    design.states = design.states.map((one) => (one.key === 'idle' ? { ...one, agentCan: '', na: '这份模块没有待机态' } : one));
    expect(emptyCells(design, undefined)).toEqual([]);
  });

  it('缺一态与枚举外的值都点名', () => {
    const missing = filledDesign();
    missing.states = missing.states.filter((one) => one.key !== 'loading');
    expect(emptyCells(missing, undefined)).toContain('states[1]（缺 loading 这一态）');

    const badChoice = filledDesign();
    badChoice.config = [
      {
        persistence: 'memory',
        key: 'filter',
        watches: '列表',
        default: '全部',
        valuesFrom: '固定',
        wrongChoice: '无',
      },
    ];
    expect(emptyCells(badChoice, undefined)).toEqual([
      'config[0].persistence（仅接受 prefs / view，收到「memory」）',
    ]);
  });

  it('（待填）按未填算', () => {
    const design = filledDesign();
    design.oneLine = '（待填）';
    expect(emptyCells(design, undefined)).toEqual(['oneLine']);
  });

  it('读：recipe 与 custom 互斥、custom 要写 why、key 必须小驼峰', () => {
    const design = filledDesign();
    design.datasource = { ...FILLED_READ, recipe: {}, custom: { why: '' } };
    const cells = emptyCells(design, undefined);
    expect(cells).toContain('datasource.recipe（recipe 与 custom 只能选择其中一个）');
    expect(cells).toContain('datasource.custom.why');

    const badKey = filledDesign();
    badKey.reads = [{ ...FILLED_READ, key: 'Todos' }];
    badKey.writes = [{ ...FILLED_WRITE, key: 'Write_1' }];
    const keys = emptyCells(badKey, undefined);
    expect(keys).toContain('datasource.key（lowerCamelCase）');
    expect(keys).toContain('write.key（lowerCamelCase）');
  });

  it('读与写的 key 撞车时点名哪两条', () => {
    const design = filledDesign();
    design.reads = [{ ...FILLED_READ, key: 'todos' }];
    design.writes = [{ ...FILLED_WRITE, key: 'todos' }];
    expect(emptyCells(design, undefined)).toEqual(['数据源 key 重复：todos（读 1 与 写 1）']);
  });

  it('写：params 写「必填」必须带来源标签，非必填不算', () => {
    const bare = filledDesign();
    bare.writes = [{ ...FILLED_WRITE, params: '必填：标题' }];
    expect(emptyCells(bare, undefined)).toEqual(['write.params.source']);

    const tagged = filledDesign();
    tagged.writes = [{ ...FILLED_WRITE, params: '必填：标题（已证）' }];
    expect(emptyCells(tagged, undefined)).toEqual([]);
  });
});

describe('designWarningsOf', () => {
  it('custom 读 / 写各给一条提示，没写 why 也点出来', () => {
    const design = filledDesign();
    design.reads = [{ ...FILLED_READ, custom: { why: '接口没有配方' } }];
    design.writes = [{ ...FILLED_WRITE, custom: {} }];
    expect(designWarningsOf(design)).toEqual([
      'datasource.custom（接口没有配方）—— 配方无法覆盖的读，理由需要保留在设计记录中',
      'write.custom（未写 why）—— 配方无法覆盖的写，理由需要保留在设计记录中',
    ]);
  });

  it('没有 custom 就没有警告', () => {
    expect(designWarningsOf(filledDesign())).toEqual([]);
  });
});

describe('renderDesign', () => {
  it('骨架渲染出三张表、空态与落款', () => {
    const markdown = renderDesign(skeleton(MANIFEST), undefined);
    expect(markdown).toContain('### 表 1 面板');
    expect(markdown).toContain('（没有可配项）');
    expect(markdown).toContain('### 表 2 agent');
    expect(markdown).toContain('（这份模块故意没有能力）');
    expect(markdown).toContain('### 表 3 联动');
    expect(markdown).toContain('### 数据源探明记录');
    expect(markdown).toContain('- [ ] （待填）');
    expect(markdown).toContain('> 这一段由 `design.json` 生成（`dsh-wb-module design render`），不要手动修改。');
  });

  it('枚举值翻译成用户话、na 态注明不适用、多条读写分节', () => {
    const design = filledDesign();
    design.config = [
      { persistence: 'prefs', key: 'filter', watches: '列表', default: '全部', valuesFrom: '固定', wrongChoice: '无' },
    ];
    design.capabilities = [{ name: 'run', oneLine: '运行', shape: '无入参', approval: '需要批准', approvalText: '会写入一条' }];
    design.states = design.states.map((one) => (one.key === 'empty' ? { ...one, na: '这份模块没有空态' } : one));
    design.reads = [{ ...FILLED_READ }, { ...FILLED_READ, read: 'GET /api/projects' }];
    design.writes = [{ ...FILLED_WRITE }];
    design.acceptance = [
      { step: '打开卡片', checked: true },
      { step: '关闭卡片', checked: false },
    ];
    const markdown = renderDesign(design, undefined);
    expect(markdown).toContain('存起来（按工作区记，刷新还在）');
    expect(markdown).toContain('会写入一条');
    expect(markdown).toContain('（这份模块不适用）这份模块没有空态');
    expect(markdown).toContain('#### 读 1');
    expect(markdown).toContain('#### 读 2');
    expect(markdown).toContain('### 写通道探明记录');
    expect(markdown).toContain('- [x] 打开卡片');
    expect(markdown).toContain('- [ ] 关闭卡片');
  });
});

describe('renderUserReadme', () => {
  it('基本骨架：标题、各节与默认安装说明；空 shots 不出预览节', () => {
    const markdown = renderUserReadme(validSource({ shots: [], faq: [] }));
    expect(markdown.startsWith('# 演示')).toBe(true);
    for (const heading of ['## 你会看到什么', '## 你能做什么', '## agent 能做什么', '## 数据从哪来', '## 装和卸', '## 出问题先看']) {
      expect(markdown).toContain(heading);
    }
    expect(markdown).toContain('在市场「已安装」里安装或卸载');
    expect(markdown).not.toContain('## 界面预览');
  });

  it('shots 用默认或自定义标题、faq 分节、缺少 title 时叫「模块」', () => {
    const withFaq = renderUserReadme(
      validSource({
        faq: [{ q: '在哪改', a: '在设置里改' }],
      }),
    );
    expect(withFaq).toContain('## 界面预览');
    expect(withFaq).toContain('## 常见问题');
    expect(withFaq).toContain('### 在哪改');
    const customTitle = renderUserReadme(validSource({ shotsTitle: '界面长这样' }));
    expect(customTitle).toContain('## 界面长这样');
    expect(customTitle).not.toContain('## 界面预览');
    expect(renderUserReadme({ ...validSource(), title: '' }).startsWith('# 模块')).toBe(true);
  });
});

describe('userSourceSkeleton', () => {
  it('卡片标题优先 cardTitle，默认只画卡片图，排障绑定必需状态', () => {
    const design = filledDesign();
    const source = userSourceSkeleton(MANIFEST, design, { zh: '卡片标题' });
    expect(source.title).toBe('卡片标题');
    expect(source.summary).toBe('一句话说明');
    expect(source.shots).toHaveLength(1);
    expect(source.shots[0].kind).toBe('card');
    expect(source.see[0]).toContain('（待填');
    expect(source.agent[0]).toContain('（待填');
    expect(source.trouble[0].states).toEqual(['empty', 'unreadable']);
  });

  it('有写工具加审批图，配置 / 能力逐条绑定，没 cardTitle 时回退清单标题', () => {
    const design = filledDesign();
    design.config = [{ persistence: 'prefs', key: 'filter' }];
    design.capabilities = [{ name: 'run' }];
    const source = userSourceSkeleton(WRITE_MANIFEST, design, undefined);
    expect(source.title).toBe('演示');
    expect(source.shots.map((one) => one.kind)).toEqual(['card', 'approval']);
    expect(source.do[0].config).toBe('filter');
    expect(source.agent[0].capabilities).toEqual(['run']);
  });
});

describe('userCopyProblemsOf', () => {
  it('没有 readme.json 直接给出下一步', () => {
    expect(userCopyProblemsOf(undefined, undefined, MANIFEST)).toEqual([
      '没有 readme.json —— 请先运行 dsh-wb-module design init 或 design migrate',
    ]);
  });

  it('完整的用户文案没有问题', () => {
    expect(userCopyProblemsOf(validSource(), undefined, MANIFEST)).toEqual([]);
  });

  it('标题与面板不一致、空字段、（待填）、超长条目、非数组', () => {
    expect(userCopyProblemsOf(validSource(), undefined, MANIFEST, { expectedTitle: '真名' })).toContain(
      'title 是「演示」—— 用户在面板与市场中看到的模块名是「真名」；两处应使用同一个名称',
    );
    expect(userCopyProblemsOf(validSource({ summary: '' }), undefined, MANIFEST)).toContain(
      'summary 为空 —— README 的「summary」还没有用户文案',
    );
    expect(userCopyProblemsOf(validSource({ see: ['（待填：写点什么）'] }), undefined, MANIFEST)).toContain(
      'see 仍保留「（待填）」',
    );
    const long = '长'.repeat(71);
    expect(userCopyProblemsOf(validSource({ see: [long] }), undefined, MANIFEST)).toContain(
      'see 有一条 71 字 —— 超过 70 字应拆成两条，或将细节放入图中',
    );
    expect(userCopyProblemsOf(validSource({ see: '文字' }), undefined, MANIFEST)).toContain('see 必须是条目数组');
    expect(userCopyProblemsOf(validSource({ do: [''] }), undefined, MANIFEST)).toContain('do[0] 为空');
    expect(userCopyProblemsOf(validSource({ do: [{ config: 'x', text: '' }] }), undefined, MANIFEST)).toContain(
      'do[0] 为空',
    );
  });

  it('shots 为空或留着待填、禁用词逐字段点名，faq 空项也查', () => {
    expect(userCopyProblemsOf(validSource({ shots: [] }), undefined, MANIFEST)).toContain(
      'shots 为空 —— 至少绘制一张卡片布局图',
    );
    expect(
      userCopyProblemsOf(validSource({ shots: [{ kind: 'card', caption: '卡片', ascii: '（待填：画）' }] }), undefined, MANIFEST),
    ).toContain('shots[0] 仍保留「（待填）」');

    const forbidden = userCopyProblemsOf(
      validSource({
        summary: '见 src/foo.ts',
        see: ['用 `命令`'],
        faq: [{ q: '看 src/bar', a: '' }, { q: '', a: '（待填）' }],
      }),
      undefined,
      MANIFEST,
    );
    expect(forbidden).toContain('summary 里有源码路径 —— 该段仅面向终端用户');
    expect(forbidden).toContain('see 里有反引号 / 代码片段 —— 该段仅面向终端用户');
    expect(forbidden).toContain('faq[0] 里有源码路径 —— 该段仅面向终端用户');
    expect(forbidden).toContain('faq[0].a 为空');
    expect(forbidden).toContain('faq[1].q 为空');
    expect(forbidden).toContain('faq[1] 仍保留「（待填）」');
  });

  it('与设计记录对账：未绑定的能力 / 设置 / 状态、不存在的绑定、审批图有无', () => {
    const design = filledDesign();
    design.capabilities = [{ name: 'run' }];
    design.config = [{ persistence: 'prefs', key: 'filter' }];
    const unbound = userCopyProblemsOf(validSource(), design, MANIFEST);
    expect(unbound).toContain('能力「run」没有用户文案 —— 请在 readme.json 的 agent[] 中提供一条绑定它的条目');
    expect(unbound).toContain('设置「filter」没有用户文案 —— 请在 readme.json 的 do[] 中提供一条绑定它的条目');
    expect(unbound).toContain('状态「empty」没有排障文案 —— 请在 readme.json 的 trouble[] 中提供一条绑定它的条目');
    expect(unbound).toContain('状态「unreadable」没有排障文案 —— 请在 readme.json 的 trouble[] 中提供一条绑定它的条目');

    const bound = validSource({
      agent: [{ capabilities: ['run'], text: 'agent 能运行任务' }],
      do: [{ config: 'filter', text: '能筛选内容' }],
      trouble: [{ states: ['empty', 'unreadable'], text: '空的时候、读不到的时候看这里' }],
    });
    expect(userCopyProblemsOf(bound, design, MANIFEST)).toEqual([]);
  });

  it('绑定不存在的名字点名对账，shots 的 kind 只收枚举内', () => {
    const design = filledDesign();
    const problems = userCopyProblemsOf(
      validSource({
        agent: [{ capabilities: ['nope'], text: 'agent 做一件事' }],
        shots: [{ kind: 'bogus', caption: '卡片', ascii: '┌─┐\n│ │\n└─┘' }],
      }),
      design,
      MANIFEST,
    );
    expect(problems).toContain('agent[0] 绑定了不存在的能力「nope」—— 对一下 design.json 的 capabilities[].name');
    expect(problems).toContain('shots[0].kind 仅接受 card / approval / state / other，收到「bogus」');
  });

  it('有写工具必须画审批图，没有写工具不许留审批图', () => {
    const design = filledDesign();
    expect(userCopyProblemsOf(validSource(), design, WRITE_MANIFEST)).toContain(
      '有写工具（demo_write）却没有审批图 —— 请在 shots[] 中添加一张 kind: "approval" 的图，按真实审批屏绘制',
    );
    const withApproval = validSource({
      shots: [
        { kind: 'card', caption: '卡片', ascii: '┌─┐\n│ │\n└─┘' },
        { kind: 'approval', caption: '审批', ascii: '┌─┐\n│ │\n└─┘' },
      ],
      trouble: [{ states: ['empty', 'unreadable'], text: '空的时候、读不到的时候看这里' }],
    });
    expect(userCopyProblemsOf(withApproval, design, MANIFEST)).toContain(
      '没有写工具，却有审批图 —— 审批屏不会出现；请删除它，或改成其他 kind',
    );
    expect(userCopyProblemsOf(withApproval, design, WRITE_MANIFEST)).toEqual([]);
  });
});
