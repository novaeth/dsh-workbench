import { describe, expect, it } from 'vitest';
import { commentViolationsOf } from '../../../module-tools/src/support/comments.mjs';
import {
  animationNamesOf,
  globalClassNamesOf,
  injectedBracesOf,
  injectedModuleCssOf,
  injectedUndefinedVarsOf,
  moduleClassNamesOf,
  sessionRowPinnedOf,
  shellClassOwnersOf,
  sourcePickerLayoutOf,
  styleSheetCeilingsOf,
  tokenLedgerDeadOf,
  tokenLedgerUnresolvedOf,
} from '../selfcheck/css-hygiene-rules.mjs';

describe('injectedBracesOf', () => {
  it('顶层节点数写进 detail', () => {
    expect(injectedBracesOf('.a { color: red; }\n.b { color: blue; }')).toEqual({
      passed: true,
      detail: '2 条顶层节点解析通过',
    });
  });
});

describe('injectedUndefinedVarsOf', () => {
  it('用到已定义的 --wb-* 通过', () => {
    expect(injectedUndefinedVarsOf(':root { --wb-a: red; }\n.x { color: var(--wb-a); }')).toEqual({
      passed: true,
      detail: '',
    });
  });

  it('用到没定义的 --wb-* 报出变量名', () => {
    expect(injectedUndefinedVarsOf('.x { color: var(--wb-missing); }')).toEqual({
      passed: false,
      detail: '--wb-missing',
    });
  });

  it('非 --wb-* 变量不算', () => {
    expect(injectedUndefinedVarsOf('.x { color: var(--other); }')).toEqual({ passed: true, detail: '' });
  });
});

describe('shellClassOwnersOf', () => {
  it('全局表里的类都有组件渲染就通过', () => {
    const sheets = [{ name: 'board.css', text: '.wb-card { color: red; }' }];
    const sources = [{ name: 'Board.tsx', text: '<div className="wb-card" />' }];
    expect(shellClassOwnersOf({ sheets, sources })).toEqual({ passed: true, detail: '1 个类都有组件在渲染' });
  });

  it('没人拥有的类按 样式表:类名 报出', () => {
    const sheets = [{ name: 'board.css', text: '.wb-card { color: red; }\n.wb-ghost { color: blue; }' }];
    const sources = [{ name: 'Board.tsx', text: '<div className="wb-card" />' }];
    expect(shellClassOwnersOf({ sheets, sources })).toEqual({ passed: false, detail: '没人拥有：board.css:wb-ghost' });
  });

  it('类名前缀不算另一个类被渲染', () => {
    const sheets = [{ name: 'board.css', text: '.wb-card { color: red; }\n.wb-cardBody { color: blue; }' }];
    const sources = [{ name: 'Board.tsx', text: '<div className="wb-cardBody" />' }];
    expect(shellClassOwnersOf({ sheets, sources })).toEqual({ passed: false, detail: '没人拥有：board.css:wb-card' });
  });
});

describe('styleSheetCeilingsOf', () => {
  const blocks = (count) => Array.from({ length: count }, () => '.a { color: red; }').join('\n');

  it('都没超上限时列出 名字 块数/上限', () => {
    const texts = {
      'rightbar.css': blocks(1),
      'sidebar.css': blocks(48),
      'sidebar-app.css': blocks(43),
    };
    expect(styleSheetCeilingsOf(texts)).toEqual({
      passed: true,
      detail: 'rightbar.css 1/10 · sidebar.css 48/48 · sidebar-app.css 43/43',
    });
  });

  it('缺的文件按 0 块算', () => {
    const texts = { 'rightbar.css': blocks(1), 'sidebar.css': blocks(1) };
    expect(styleSheetCeilingsOf(texts)).toEqual({
      passed: true,
      detail: 'rightbar.css 1/10 · sidebar.css 1/48 · sidebar-app.css 0/43',
    });
  });

  it('超上限时报 涨到 n（上限 m）', () => {
    const texts = {
      'rightbar.css': blocks(11),
      'sidebar.css': blocks(1),
      'sidebar-app.css': blocks(1),
    };
    expect(styleSheetCeilingsOf(texts)).toEqual({
      passed: false,
      detail: 'rightbar.css 涨到 11（上限 10）',
    });
  });
});

describe('injectedModuleCssOf', () => {
  it('有哈希类名就通过', () => {
    expect(injectedModuleCssOf({ injectedCss: '.a_b_1 { color: red; }', moduleCssCount: 3 })).toEqual({
      passed: true,
      detail: '3 份组件样式',
    });
  });

  it('有组件样式但没有哈希类名就失败', () => {
    expect(injectedModuleCssOf({ injectedCss: '.plain { color: red; }', moduleCssCount: 1 })).toEqual({
      passed: false,
      detail: '1 份组件样式',
    });
  });

  it('没有组件样式时直接通过', () => {
    expect(injectedModuleCssOf({ injectedCss: '.plain { color: red; }', moduleCssCount: 0 })).toEqual({
      passed: true,
      detail: '0 份组件样式',
    });
  });
});

describe('moduleClassNamesOf', () => {
  it('styles.X 都有定义就通过', () => {
    const entries = [{ file: 'A.tsx', defined: new Set(['x', 'y']), used: ['x', 'y'] }];
    expect(moduleClassNamesOf(entries)).toEqual({ passed: true, detail: '' });
  });

  it('缺的按 文件:类名 报出', () => {
    const entries = [
      { file: 'A.tsx', defined: new Set(['x']), used: ['x', 'z'] },
      { file: 'B.tsx', defined: new Set(), used: ['q'] },
    ];
    expect(moduleClassNamesOf(entries)).toEqual({ passed: false, detail: 'A.tsx:z、B.tsx:q' });
  });

  it('最多列 6 个', () => {
    const entries = [
      { file: 'A.tsx', defined: new Set(), used: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] },
    ];
    expect(moduleClassNamesOf(entries).detail).toBe(
      'A.tsx:a、A.tsx:b、A.tsx:c、A.tsx:d、A.tsx:e、A.tsx:f',
    );
  });
});

describe('globalClassNamesOf', () => {
  it('className 里的 wb-* 都有定义就通过', () => {
    const defined = new Set(['wb-card', 'wb-tpl']);
    const sources = [{ name: 'A.tsx', text: '<div className="wb-card" />\n<div className={`wb-tpl`} />' }];
    expect(globalClassNamesOf({ defined, sources })).toEqual({ passed: true, detail: '' });
  });

  it('缺的按 文件:类名 报出，非 wb-* 不算', () => {
    const defined = new Set(['wb-card']);
    const sources = [
      { name: 'A.tsx', text: '<div className="wb-card wb-ghost plain" />\n<div className={`wb-tpl`} />' },
    ];
    expect(globalClassNamesOf({ defined, sources })).toEqual({
      passed: false,
      detail: 'A.tsx:wb-ghost、A.tsx:wb-tpl',
    });
  });
});

describe('animationNamesOf', () => {
  it('同文件定义了 @keyframes 就通过', () => {
    const sources = [
      {
        name: 'a.module.css',
        text: '@keyframes spin { from { opacity: 0; } to { opacity: 1; } }\n.x { animation: spin 1s linear infinite; }',
      },
    ];
    expect(animationNamesOf(sources)).toEqual({ passed: true, detail: '' });
  });

  it('动画关键字不算名字', () => {
    const sources = [{ name: 'a.module.css', text: '.x { animation: 1s ease-in infinite; }' }];
    expect(animationNamesOf(sources)).toEqual({ passed: true, detail: '' });
  });

  it('缺的动画名按 文件:名字 去重报出', () => {
    const sources = [
      {
        name: 'a.module.css',
        text: '.x { animation: fade 2s; }\n.y { animation-name: fade; }\n.z { animation: pop 1s; }',
      },
    ];
    expect(animationNamesOf(sources)).toEqual({
      passed: false,
      detail: 'a.module.css:fade、a.module.css:pop',
    });
  });
});

describe('sourcePickerLayoutOf', () => {
  it('三要素都在就通过', () => {
    const css =
      '.registryOption { flex-direction: column; }\nlabel.registryOption { flex-direction: row; }\n.registryPick { color: red; }';
    expect(sourcePickerLayoutOf(css)).toEqual({
      passed: true,
      detail: '基础列 在 / label 横排 在 / pick 行 在',
    });
  });

  it('缺一项就写明丢了哪项', () => {
    const css = '.registryOption { flex-direction: column; }\nlabel.registryOption { flex-direction: row; }';
    expect(sourcePickerLayoutOf(css)).toEqual({
      passed: false,
      detail: '基础列 在 / label 横排 在 / pick 行 丢了',
    });
  });

  it('方向不对也算丢了', () => {
    const css = '.registryOption { flex-direction: row; }\n.registryPick { color: red; }';
    expect(sourcePickerLayoutOf(css)).toEqual({
      passed: false,
      detail: '基础列 丢了 / label 横排 丢了 / pick 行 在',
    });
  });
});

describe('sessionRowPinnedOf', () => {
  it('flex: none 就通过', () => {
    expect(sessionRowPinnedOf('.row { flex: none; }')).toEqual({
      passed: true,
      detail: '已钉住 flex: none',
    });
  });

  it('别的 flex 值失败', () => {
    expect(sessionRowPinnedOf('.row { flex: 1; }')).toEqual({
      passed: false,
      detail: '规则体里没有 flex: none',
    });
  });
});

describe('tokenLedgerUnresolvedOf', () => {
  it('都查得到时报引用总数', () => {
    expect(tokenLedgerUnresolvedOf({ used: new Set(['--wb-a', '--wb-b']), unresolved: [] })).toEqual({
      passed: true,
      detail: '2 个引用都查得到',
    });
  });

  it('未定义的列出前 5 个', () => {
    const unresolved = ['a:--wb-x', 'b:--wb-y', 'c:--wb-z', 'd:--wb-w', 'e:--wb-v', 'f:--wb-u'];
    expect(tokenLedgerUnresolvedOf({ used: new Set(), unresolved })).toEqual({
      passed: false,
      detail: 'a:--wb-x、b:--wb-y、c:--wb-z、d:--wb-w、e:--wb-v',
    });
  });
});

describe('tokenLedgerDeadOf', () => {
  it('模块面令牌没人用也不算死', () => {
    const defined = new Set(['--wb-a', '--wb-len-5']);
    expect(tokenLedgerDeadOf({ defined, used: new Set(['--wb-a']) })).toEqual({
      passed: true,
      detail: '2 个令牌都有人用',
    });
  });

  it('没人用的列出前 6 个', () => {
    const defined = new Set(['--wb-a', '--wb-d1', '--wb-d2', '--wb-d3', '--wb-d4', '--wb-d5', '--wb-d6', '--wb-d7']);
    expect(tokenLedgerDeadOf({ defined, used: new Set(['--wb-a']) })).toEqual({
      passed: false,
      detail: '没人用：--wb-d1、--wb-d2、--wb-d3、--wb-d4、--wb-d5、--wb-d6',
    });
  });
});

describe('commentViolationsOf 负例', () => {
  const cases = [
    ['行注释（非公开面）', '// x\nexport const a = 1;\n', {}, 1],
    ['非 JSDoc 块', '/* x */\nexport const a = 1;\n', {}, 1],
    ['JSDoc（非公开面）', '/** x */\nexport const a = 1;\n', {}, 1],
    ['公开面贴导出的 JSDoc', '/** x */\nexport const a = 1;\n', { allowJsDoc: true }, 0],
    ['公开面 JSDoc 没贴导出', '/** x */\n\nconst a = 1;\n', { allowJsDoc: true }, 1],
    ['公开面 JSDoc 在函数体内', 'export function f() {\n  /** x */\n  const a = 1;\n}\n', { allowJsDoc: true }, 1],
    ['公开面 JSDoc 在 interface 成员上（未枚举）', 'export interface I {\n  /** x */\n  a: string;\n}\n', { allowJsDoc: true }, 1],
    ['非公开面 JSDoc 在 interface 成员上', 'export interface I {\n  /** x */\n  a: string;\n}\n', {}, 1],
    ['枚举内的 interface 成员 JSDoc', 'export interface I {\n  /** x */\n  a: string;\n}\n', { allowJsDoc: true, memberJsDoc: ['I'] }, 0],
    ['枚举外的 interface 成员 JSDoc', 'export interface I {\n  /** x */\n  a: string;\n}\n', { allowJsDoc: true, memberJsDoc: ['Other'] }, 1],
    ['多行公开面 JSDoc', '/** a\n * b\n */\nexport interface I {}\n', { allowJsDoc: true }, 0],
    ['行尾注释', 'foo(); // x\nexport const a = 1;\n', {}, 1],
    ['字符串里的斜杠', 'const s = "// x";\nexport const a = 1;\n', {}, 0],
    ['eslint 指令', '// eslint-disable-next-line\nexport const a = 1;\n', {}, 0],
    ['PURE 指令', '/* @__PURE__ */\nexport const a = 1;\n', {}, 0],
    ['三斜线指令', '/// <reference types="node" />\nexport const a = 1;\n', {}, 0],
    ['glob 字面量不算注释', "const s = 'src/**/*.ts';\nexport const a = 1;\n", {}, 0],
    ['CSS 一格都不许', '/* x */\nbody { color: red; }\n', { css: true }, 1],
  ];

  it('18 条正负例都对', () => {
    const wrong = cases
      .map(([why, text, options, want]) => ({ why, got: commentViolationsOf(text, options).length, want }))
      .filter((one) => one.got !== one.want);
    expect(wrong).toEqual([]);
  });
});
