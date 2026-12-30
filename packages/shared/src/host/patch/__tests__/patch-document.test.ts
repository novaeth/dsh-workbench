import { describe, expect, it } from 'vitest';
import { readPatchDocument } from '../patch-document.js';

const HELLO = { id: 'wb-hello', name: '@dsh-workbench/module-hello' };
const OTHER = `# 用户自己写的层
- id: agent-default-model
  name: '@deepseek-ai/dsh-agent-default-model'
  config:
    provider: xwj
`;

function docOf(text: string) {
  const read = readPatchDocument(text);
  if (!read.ok) throw new Error(read.reason);
  return read.document;
}

describe('patch 文档：YAML 写法', () => {
  it('单引号 id 与带空格的 name 按 YAML 值读，不按行切', () => {
    const document = docOf("- id: 'ui-theme'\n  name: '@a/b c'\n");
    expect(document.blocks().map((block) => block.key)).toEqual(['id:ui-theme']);
    expect(document.blocks()[0]?.names).toEqual(['@a/b c']);
  });

  it('flow 风格的 insert 是插入块，里面的模块行照读', () => {
    const document = docOf("- insert: [{ id: 'wb-hello', name: '@dsh-workbench/module-hello' }]\n");
    expect(document.blocks().map((block) => block.key)).toEqual(['insert:wb-hello']);
    expect(document.blocks()[0]?.insert).toBe(true);
    expect(document.moduleRows()).toEqual([HELLO]);
  });

  it('锚点与别名写法按解析后的块读，锚点行算在块内', () => {
    const text = [
      '- &row',
      '  id: wb-hello',
      "  name: '@dsh-workbench/module-hello'",
      '- *row',
      '',
    ].join('\n');
    const document = docOf(text);
    expect(document.blocks().map((block) => block.key)).toEqual(['id:wb-hello', 'id:wb-hello']);
    expect(document.blocks().map((block) => block.from)).toEqual([0, 3]);
    expect(document.blocks()[0]?.names).toEqual(['@dsh-workbench/module-hello']);
  });

  it('坏 YAML 给原因，不抛', () => {
    const read = readPatchDocument('- id: [');
    expect(read.ok).toBe(false);
    if (read.ok) return;
    expect(read.reason).toMatch(/^cordis\.patch\.yml 无法解析：/);
  });
});

describe('patch 文档：span 与尾注释', () => {
  it('块 body 不含尾部注释，覆盖最后一块时注释还在', () => {
    const text = '- id: web\n  config:\n    searchProvider: exa\n\n# 尾部注释\n';
    const document = docOf(text);
    expect(document.blocks()[0]?.body).toBe('- id: web\n  config:\n    searchProvider: exa');
    const next = document.mergeBlocks(
      [
        {
          key: 'id:web',
          id: 'web',
          insert: false,
          body: '- id: web\n  config:\n    searchProvider: http',
          names: [],
        },
      ],
      new Set(['id:web']),
    );
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    expect(next.text).toContain('# 尾部注释');
    expect(next.text).toContain('searchProvider: http');
    expect(next.text).not.toContain('searchProvider: exa');
  });

  it('CRLF 的块键、模块行与停用写入都按 CRLF', () => {
    const text = '- insert:\r\n    - id: wb-hello\r\n      name: \'@dsh-workbench/module-hello\'\r\n';
    const document = docOf(text);
    expect(document.blocks().map((block) => block.key)).toEqual(['insert:wb-hello']);
    expect(document.moduleRows()).toEqual([HELLO]);
    expect(document.setModuleRowsDisabled(true)).toContain('disabled: true\r\n');
  });

  it('空 [] 能替换成模块行，注释留着', () => {
    const document = docOf('# 注释\n\n[]\n');
    expect(document.blocks()).toEqual([]);
    const next = document.withModuleRows([HELLO]);
    expect(next).toContain('# 注释');
    expect(next).not.toContain('[]');
    expect(docOf(next).moduleRows()).toEqual([HELLO]);
  });
});

describe('patch 文档：两种写法与字节', () => {
  it('模块行仍写 - insert: + 4 空格 + 单引号 name', () => {
    expect(docOf('').withModuleRows([HELLO])).toBe(
      "- insert:\n    - id: wb-hello\n      name: '@dsh-workbench/module-hello'\n",
    );
  });

  it('config 新块追加到末尾并留空行，来源正文与引号注释原样', () => {
    const own = '- id: ui-theme\n  name: \'@a/theme\'\n';
    const incoming = [
      {
        key: 'id:web',
        id: 'web',
        insert: false,
        body: "# 来源的注释\n- id: web\n  config:\n    searchProvider: 'exa'",
        names: [],
      },
    ];
    const merged = docOf(own).mergeBlocks(incoming, new Set());
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;
    expect(merged.written).toEqual(['web']);
    expect(merged.text).toBe(`${own}\n${incoming[0]?.body}\n`);
  });

  it('覆盖同名块原地替换，按 key 保留其它块', () => {
    const own = "- id: ui-theme\n  name: '@a/theme'\n\n- id: web\n  config:\n    searchProvider: exa\n";
    const incoming = [
      {
        key: 'id:web',
        id: 'web',
        insert: false,
        body: '- id: web\n  config:\n    searchProvider: http',
        names: [],
      },
    ];
    const merged = docOf(own).mergeBlocks(incoming, new Set(['id:web']));
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;
    expect(merged.text).toContain("name: '@a/theme'");
    expect(merged.text).toContain('searchProvider: http');
    expect(merged.text).not.toContain('searchProvider: exa');
  });

  it('节点清单与模块行按清单顺序写，其它自有块删掉', () => {
    const argocd = { id: 'wb-argocd', name: '@acme/module-argocd' };
    const start = `${OTHER}\n- insert:\n    - id: wb-hello\n      name: '@dsh-workbench/module-hello'\n`;
    const next = docOf(start).withModuleRows([HELLO, argocd]);
    expect(docOf(next).moduleRows()).toEqual([HELLO, argocd]);
    expect(next.match(/- insert:/g)).toHaveLength(1);
    expect(next.startsWith(OTHER)).toBe(true);
  });

  it('单引号 id 的插入块不会被当成别人的块而重复追加', () => {
    const text = "- insert:\n    - id: 'wb-hello'\n      name: '@dsh-workbench/module-hello'\n";
    const next = docOf(text).withModuleRows([HELLO]);
    expect(next.match(/- insert:/g)).toHaveLength(1);
    expect(docOf(next).moduleRows()).toEqual([HELLO]);
  });

  it('flow insert 停用能生效，恢复后仍只有一行', () => {
    const text = "- insert: [{ id: wb-hello, name: '@dsh-workbench/module-hello' }]\n";
    const stopped = docOf(text).setModuleRowsDisabled(true);
    expect(stopped).toContain('disabled: true');
    expect(docOf(stopped).moduleRows()).toEqual([HELLO]);
    const restored = docOf(stopped).setModuleRowsDisabled(false);
    expect(restored).not.toContain('disabled: true');
    expect(restored).toContain('workbenchSeam');
    expect(docOf(restored).moduleRows()).toEqual([HELLO]);
  });
});

describe('patch 文档：按 id 取块与设 disabled', () => {
  const text = "- id: ui-theme\n  config:\n    preference: dark\n\n- id: ui-sidebar\n  disabled: true # 临时关掉\n";

  it('blockById 只认顶层非 insert 块；blockDisabled 认尾注释、不认 false', () => {
    const document = docOf(text);
    expect(document.blockById('ui-sidebar')?.key).toBe('id:ui-sidebar');
    expect(document.blockById('missing')).toBeUndefined();
    expect(document.blockDisabled('ui-sidebar')).toBe(true);
    expect(document.blockDisabled('missing')).toBe(false);
    expect(document.blockDisabled('ui-theme')).toBe(false);
    const insertOnly = docOf('- insert:\n    - id: ui-sidebar\n      disabled: true\n');
    expect(insertOnly.blockById('ui-sidebar')).toBeUndefined();
    expect(insertOnly.blockDisabled('ui-sidebar')).toBe(false);
  });

  it('withBlockDisabled：无块时追加；已有 disabled 行就改写成 true；关掉时只删 disabled，空块整块移除', () => {
    const appended = docOf("- id: ui-theme\n  config:\n    preference: dark\n").withBlockDisabled('ui-sidebar', true);
    expect(appended.endsWith('- id: ui-sidebar\n  disabled: true\n')).toBe(true);
    expect(appended).toContain('ui-theme');
    expect(docOf(appended).blockDisabled('ui-sidebar')).toBe(true);

    const toggled = docOf('- id: ui-sidebar\n  disabled: false\n').withBlockDisabled('ui-sidebar', true);
    expect(toggled).toBe('- id: ui-sidebar\n  disabled: true\n');

    const kept = docOf("- id: ui-sidebar\n  name: '@deepseek-ai/dsh-client-ui-sidebar'\n  disabled: true\n").withBlockDisabled(
      'ui-sidebar',
      false,
    );
    expect(kept).toContain("name: '@deepseek-ai/dsh-client-ui-sidebar'");
    expect(kept).not.toContain('disabled:');

    const removed = docOf("- id: ui-theme\n\n- id: ui-sidebar\n  disabled: true\n").withBlockDisabled('ui-sidebar', false);
    expect(removed).toBe('- id: ui-theme\n');
    expect(docOf('- id: ui-sidebar\n  disabled: true\n').withBlockDisabled('missing', false)).toBe(
      '- id: ui-sidebar\n  disabled: true\n',
    );
  });
});

describe('patch 文档：withoutBlocks 按块键删行', () => {
  const text = [
    '# 顶部注释',
    '- id: session-persistence-jsonl',
    '  config:',
    "    root: !!js dshHomePath('workbench') + '/sessions'",
    '',
    '- id: llm-deepseek',
    '  config:',
    '    model: x',
    '',
    '# 尾部注释',
    '',
  ].join('\n');

  it('删掉命中的块连同后随空行，别的块与注释都留下', () => {
    const document = docOf(text);
    const next = document.withoutBlocks(new Set(['id:session-persistence-jsonl']));
    expect(next).not.toContain('session-persistence-jsonl');
    expect(next).toContain('id: llm-deepseek');
    expect(next).toContain('# 顶部注释');
    expect(next).toContain('# 尾部注释');
    expect(next.endsWith('\n')).toBe(true);
    expect(next).not.toContain('\n\n\n');
  });

  it('没有命中的键时原文一字不动', () => {
    expect(docOf(text).withoutBlocks(new Set(['id:missing']))).toBe(text);
  });

  it('插块按插入键删，命中块全删完只留注释', () => {
    const blocks = docOf(text).blocks().map((block) => block.key);
    const next = docOf(text).withoutBlocks(new Set(blocks));
    expect(next).toBe('# 顶部注释\n# 尾部注释\n');
  });
});
