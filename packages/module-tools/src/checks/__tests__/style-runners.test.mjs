import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  borrowOf,
  contractsOf,
  exemptRatchetOf,
  shellFormOf,
  tokensOf,
} from '../style-runners.mjs';

const roots = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function writeModule(name, files) {
  const dir = mkdtempSync(join(tmpdir(), 'wb-style-runners-'));
  roots.push(dir);
  for (const [rel, text] of Object.entries(files)) {
    const full = join(dir, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
  }
  return { dir, manifest: { name } };
}

function noneExempt() {
  return {
    formRow: new Map(),
    actionArea: new Map(),
    form: new Map(),
    anchor: new Map(),
  };
}

describe('contractsOf', () => {
  it('每个模块包一份契约类名集合（从工作台发布的样式表读）', () => {
    const pkg = writeModule('@demo/probe', { 'src/A.tsx': 'export const x = 1;\n' });
    const contracts = contractsOf([pkg]);
    expect(contracts.size).toBe(1);
    expect(contracts.get(pkg.dir)).toBeInstanceOf(Set);
    expect(contracts.get(pkg.dir).has('wb-card')).toBe(true);
  });
});

describe('tokensOf', () => {
  it('没有模块包或没有引用令牌 → 没有 note 也没有 problems', () => {
    expect(tokensOf([])).toEqual({ problems: [], note: null, dshTokens: null });
    const pkg = writeModule('@demo/probe', { 'src/A.tsx': 'export const x = "--wb-len-6";\n' });
    expect(tokensOf([pkg])).toMatchObject({ problems: [], note: null });
  });

  it('测试源码里的引用不算', () => {
    const pkg = writeModule('@demo/probe', {
      'src/__tests__/A.test.tsx': 'export const x = "color: var(--wb-len-6)";\n',
    });
    expect(tokensOf([pkg]).note).toBeNull();
  });

  it('源码引用了令牌 → 给出令牌校验的那条 note', () => {
    const pkg = writeModule('@demo/probe', {
      'src/A.module.css': '.box {\n  gap: var(--wb-len-6);\n}\n',
    });
    const result = tokensOf([pkg]);
    expect(typeof result.note).toBe('string');
    expect(result.note).toContain('令牌名');
  });
});

describe('shellFormOf', () => {
  it('一族规则各归各的数组：wb 规则 / 行距 / 手写行 / 裸标签 / 操作区 / 表单', () => {
    const pkg = writeModule('@demo/probe', {
      'src/Panel.module.css': '.wb-card { color: red; }\n.fields { gap: 8px; }\n',
      'src/Panel.tsx': [
        'export function Panel() {',
        '  return (',
        '    <form>',
        '      <span className="field-label">Env</span>',
        '      <TextField value="" />',
        '      <a href="/x">x</a>',
        '      <button>go</button>',
        '      <div className="wb-formActions">actions</div>',
        '      <div className="wb-formRow">row</div>',
        '    </form>',
        '  );',
        '}',
      ].join('\n'),
      'src/__tests__/Panel.test.tsx': 'export const t = <button>skip</button>;\n',
    });
    const onBroken = [];
    const result = shellFormOf([pkg], { onBroken: (message) => onBroken.push(message) });

    expect(onBroken).toEqual([]);
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]).toContain('定义了工作台类的 CSS 规则');
    expect(result.problems[0]).toContain('Panel.module.css:1');

    expect(result.rows).toHaveLength(2);
    expect(result.rows.join('\n')).toContain('模块自己管了行距（.fields 的 gap: 8px）');
    expect(result.rows.join('\n')).toContain('手写的「标签 + 控件」行（标签在 4 行，控件是 TextField）');

    expect(result.anchors).toHaveLength(1);
    expect(result.anchors[0]).toContain('手写了裸 <a>');
    expect(result.controls).toHaveLength(1);
    expect(result.controls[0]).toContain('手写了裸 <button>');
    expect(result.controls[0]).toContain('Panel.tsx:7');
    expect(result.actionAreas).toHaveLength(1);
    expect(result.actionAreas[0]).toContain('wb-formActions');
    expect(result.forms).toHaveLength(2);
    expect(result.forms.join('\n')).toContain('手写了裸 <form>');
    expect(result.forms.join('\n')).toContain('wb-formRow');

    expect([...result.hits.formRow].sort()).toEqual(['probe:src/Panel.module.css', 'probe:src/Panel.tsx']);
    expect([...result.hits.anchor]).toEqual(['probe:src/Panel.tsx']);
    expect([...result.hits.actionArea]).toEqual(['probe:src/Panel.tsx']);
    expect([...result.hits.form]).toEqual(['probe:src/Panel.tsx']);
  });

  it('豁免掉的命中照样记进 hits（供棘轮判断是否过期），只是不进清单', () => {
    const pkg = writeModule('@demo/probe', {
      'src/Panel.tsx': 'export const x = <a href="/x">x</a>;\n',
    });
    const exemptions = { ...noneExempt(), anchor: new Map([['probe:src/Panel.tsx', '整行链接']]) };
    const result = shellFormOf([pkg], { exemptions });
    expect(result.anchors).toEqual([]);
    expect([...result.hits.anchor]).toEqual(['probe:src/Panel.tsx']);
  });

  it('样式表解析不了 → 交给 onBroken，不静默通过', () => {
    const pkg = writeModule('@demo/probe', { 'src/Broken.module.css': '.field {\n  gap: 8px;\n' });
    const onBroken = [];
    shellFormOf([pkg], { onBroken: (message) => onBroken.push(message) });
    expect(onBroken).toHaveLength(1);
    expect(onBroken[0]).toContain('Broken.module.css');
    expect(onBroken[0]).toContain('样式表解析不了');
  });
});

describe('borrowOf', () => {
  it('借用的 wb-* 类不在契约里 → borrowed；绑定指向 CSS 里不存在的类 → bindings', () => {
    const pkg = writeModule('@demo/probe', {
      'src/App.module.css': '.real { color: red; }\n',
      'src/App.tsx': [
        "import styles from './App.module.css';",
        'export const cls = `${styles.real} ${styles.missing}`;',
        "export const raw = 'wb-ok wb-missing';",
      ].join('\n'),
    });
    const result = borrowOf([pkg], new Map([[pkg.dir, new Set(['wb-ok'])]]));
    expect(result.borrowed).toHaveLength(1);
    expect(result.borrowed[0]).toContain('借用了 wb-missing，契约里没有它');
    expect(result.borrowed[0]).toContain('App.tsx:3');
    expect(result.bindings).toHaveLength(1);
    expect(result.bindings[0]).toContain('用了 styles.missing');
    expect(result.bindings[0]).toContain('App.module.css 中没有这个类');
  });

  it('没有契约的模块不查借用类，但样式绑定照查', () => {
    const pkg = writeModule('@demo/probe', {
      'src/App.module.css': '.real { color: red; }\n',
      'src/App.tsx': "import styles from './App.module.css';\nexport const cls = styles.ghost;\n",
    });
    const result = borrowOf([pkg]);
    expect(result.borrowed).toEqual([]);
    expect(result.bindings).toHaveLength(1);
    expect(result.bindings[0]).toContain('用了 styles.ghost');
  });
});

describe('exemptRatchetOf', () => {
  it('包还在、命中没了 → 过期行；包不在了 → 不算过期', () => {
    const modules = [{ manifest: { name: '@demo/probe' } }];
    const hits = { formRow: new Set(), actionArea: new Set(), form: new Set(), anchor: new Set() };
    const exemptions = {
      formRow: new Map([
        ['probe:src/A.tsx', '原因甲'],
        ['other:src/B.tsx', '别的包'],
      ]),
      actionArea: new Map([['probe:src/C.tsx', '原因乙']]),
      form: new Map([]),
      anchor: new Map([['probe:src/D.tsx', '原因丙']]),
    };
    const stale = exemptRatchetOf(modules, hits, exemptions);
    expect(stale.staleRows).toEqual([
      'probe:src/A.tsx 仍在 FORM_ROW_EXEMPT 中，但已不再命中任何一处 —— 按棘轮删除这一行（原由：原因甲）',
    ]);
    expect(stale.staleActionRows).toEqual([
      'probe:src/C.tsx 仍在 FORM_ACTIONS_EXEMPT 中，但已不再命中任何一处 —— 按棘轮删除这一行（原由：原因乙）',
    ]);
    expect(stale.staleFormRows).toEqual([]);
    expect(stale.staleAnchorRows).toEqual([
      'probe:src/D.tsx 仍在 ANCHOR_EXEMPT 中，但已不再命中任何一处 —— 按棘轮删除这一行（原由：原因丙）',
    ]);

    const hit = exemptRatchetOf(
      modules,
      { ...hits, formRow: new Set(['probe:src/A.tsx']), anchor: new Set(['probe:src/D.tsx']) },
      exemptions,
    );
    expect(hit.staleRows).toEqual([]);
    expect(hit.staleAnchorRows).toEqual([]);
    expect(hit.staleActionRows).toHaveLength(1);
  });
});
