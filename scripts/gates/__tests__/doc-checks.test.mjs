import { describe, expect, it } from 'vitest';
import { inProbe } from '../rules/common.mjs';
import {
  chainTargetPolicy,
  checksMetadataFindings,
  defaultCheckHasTarget,
  docGates,
  docLinksOf,
  headingSlugsOf,
  linksOf,
  missingDocLinksOf,
  missingIndexEntries,
  missingLinksOf,
  packageHasScript,
  proseLinesOf,
  referenceFindingsOf,
  walkMarkdown,
} from '../rules/doc-checks.mjs';

describe('walkMarkdown', () => {
  it('只收 .md 文件、递归子目录，缺目录回空', () => {
    const found = inProbe(
      { 'a.md': '# a\n', 'b.txt': 'x', 'sub/c.md': '# c\n' },
      ({ tmp }) => walkMarkdown(tmp).map((file) => file.slice(tmp.length + 1).replaceAll('\\', '/')).sort(),
    );
    expect(found).toEqual(['a.md', 'sub/c.md']);
    expect(walkMarkdown('/definitely/missing-dir')).toEqual([]);
  });
});

describe('linksOf', () => {
  it('抽出 markdown 链接，跳过带空白的残片', () => {
    expect(linksOf('[a](x.md) [b](y.md#z) [c](with space)')).toEqual(['x.md', 'y.md#z']);
    expect(linksOf('没有链接')).toEqual([]);
  });
});

describe('proseLinesOf', () => {
  it('跳过围栏代码块，剥掉行内代码，保留行号', () => {
    const text = ['# T', '', '`a.md` 与 [x](a.md)', '```', 'not prose [y](b.md)', '```', '正文 [z](c.md)'].join('\n');
    expect(proseLinesOf(text)).toEqual([
      { line: 1, text: '# T' },
      { line: 2, text: '' },
      { line: 3, text: ' 与 [x](a.md)' },
      { line: 7, text: '正文 [z](c.md)' },
    ]);
  });
});

describe('headingSlugsOf / docLinksOf', () => {
  it('标题 slug 与 <a id> 锚点都收', () => {
    const slugs = headingSlugsOf('# Title\n\n## 1. 包\n\n<div>\n<a id="custom"></a>\n</div>\n');
    expect(slugs.has('title')).toBe(true);
    expect(slugs.has('1-包')).toBe(true);
    expect(slugs.has('custom')).toBe(true);
  });

  it('docLinksOf 只看正文里的链接', () => {
    const text = '正文 [a](a.md) 和 [b](#x)\n```\n[c](c.md)\n```\n';
    expect(docLinksOf(text)).toEqual([
      { link: 'a.md', line: 1 },
      { link: '#x', line: 1 },
    ]);
  });
});

describe('missingDocLinksOf', () => {
  it('死链与不存在的锚点每条各报一条', () => {
    const texts = inProbe(
      {
        'ARCHITECTURE.md': '# A\n\n## 1. 包\n',
        'a.md': '[x](missing.md)\n[y](#nope)\n[z](ARCHITECTURE.md#1-包)\n[q](ARCHITECTURE.md#nope)\n',
      },
      ({ tmp, at }) => {
        const files = [at('a.md'), at('ARCHITECTURE.md')];
        return missingDocLinksOf(files, tmp).map((one) => one.text);
      },
    );
    expect(texts).toEqual(['死链 missing.md', '锚点不存在 #nope', '锚点不存在 ARCHITECTURE.md#nope']);
  });

  it('外链与行内代码不误报', () => {
    const found = inProbe(
      { 'a.md': '[x](https://example.com) `[y](missing.md)`\n' },
      ({ tmp, at }) => missingDocLinksOf([at('a.md')], tmp),
    );
    expect(found).toEqual([]);
  });
});

describe('referenceFindingsOf', () => {
  it('§N 对得上不报，对不上报一条', () => {
    const found = inProbe(
      { 'REF.md': '# 参考\n\n## 1. 引言\n', 'note.md': '见 [REF](REF.md) §2 与 [REF](REF.md) §1\n' },
      ({ at }) => referenceFindingsOf([at('note.md')]),
    );
    expect(found).toHaveLength(1);
    expect(found[0].text).toContain('§2');
    expect(found[0].text).toContain('没有对应章节');
  });
});

describe('missingLinksOf', () => {
  it('死链报出，存在的文件与纯锚点不报', () => {
    const found = inProbe(
      { 'a.md': '[x](missing.md)\n[y](b.md)\n[z](#anchor)\n', 'b.md': '# B\n' },
      ({ tmp, at }) => missingLinksOf([at('a.md')], tmp),
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ file: 'a.md', line: 1, text: '死链 missing.md' });
  });
});

describe('missingIndexEntries', () => {
  it('索引没指向的 md 报出，SKILL.md 与已指向的跳过', () => {
    const found = inProbe(
      { 'a.md': '# a\n', 'b.md': '# b\n', 'sub/c.md': '# c\n' },
      ({ tmp, at }) =>
        missingIndexEntries('a.md c.md\n', [at('a.md'), at('b.md'), at('sub/c.md'), at('SKILL.md')], tmp),
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ file: 'b.md', text: '索引没有指向' });
  });
});

describe('checksMetadataFindings', () => {
  it('缺 summary / layer / --list 各一条，齐全为空', () => {
    expect(checksMetadataFindings('')).toHaveLength(3);
    expect(checksMetadataFindings('summary: x\nlayer: y\n--list\n')).toEqual([]);
  });
});

describe('packageHasScript / chainTargetPolicy / defaultCheckHasTarget', () => {
  it('packageHasScript 认字符串脚本', () => {
    expect(packageHasScript({ scripts: { 'check:gates:target': 'x' } }, 'check:gates:target')).toBe(true);
    expect(packageHasScript({ scripts: {} }, 'check:gates:target')).toBe(false);
    expect(packageHasScript({ scripts: { a: 1 } }, 'a')).toBe(false);
  });

  it('chainTargetPolicy：全绿才必须并入，没全绿必须不在默认 check 里', () => {
    expect(chainTargetPolicy(true, true)).toBe(true);
    expect(chainTargetPolicy(true, false)).toBe(false);
    expect(chainTargetPolicy(false, true)).toBe(false);
    expect(chainTargetPolicy(false, false)).toBe(true);
  });

  it('默认 check 里已有目标门禁入口', () => {
    expect(defaultCheckHasTarget()).toBe(true);
  });
});

describe('docGates', () => {
  it('6 条 gate 都带 run 与 selfTest，可调的自测过', () => {
    expect(Object.keys(docGates)).toHaveLength(6);
    for (const one of Object.values(docGates)) {
      expect(typeof one.run).toBe('function');
      expect(typeof one.selfTest).toBe('function');
    }
    expect(docGates['SK-2'].selfTest()).toBe(true);
    expect(docGates['SK-3'].selfTest()).toBe(true);
    expect(docGates['DOC-1'].selfTest()).toBe(true);
    expect(docGates['DOC-2'].selfTest()).toBe(true);
    expect(docGates['DOC-3'].selfTest()).toBe(true);
    expect(docGates['CHAIN-1'].selfTest()).toBe(true);
  });
});
