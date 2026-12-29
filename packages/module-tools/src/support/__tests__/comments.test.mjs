import { describe, expect, it } from 'vitest';
import { commentViolationsOf } from '../comments.mjs';

describe('commentViolationsOf：注释策略只有一份', () => {
  const cases = [
    ['行注释', '// x\nexport const a = 1;\n', {}, 1],
    ['块注释', '/* x */\nexport const a = 1;\n', {}, 1],
    ['非 JSDoc 块', '/* x */\nexport const a = 1;\n', { allowJsDoc: true }, 1],
    ['JSDoc 贴导出', '/** x */\nexport const a = 1;\n', { allowJsDoc: true }, 0],
    ['JSDoc 没贴导出', '/** x */\n\nconst a = 1;\n', { allowJsDoc: true }, 1],
    ['JSDoc 在函数体内', 'export function f() {\n  /** x */\n  const a = 1;\n}\n', { allowJsDoc: true }, 1],
    ['interface 成员未枚举', 'export interface I {\n  /** x */\n  a: string;\n}\n', { allowJsDoc: true }, 1],
    ['interface 成员已枚举', 'export interface I {\n  /** x */\n  a: string;\n}\n', { allowJsDoc: true, memberJsDoc: ['I'] }, 0],
    ['多行公开面 JSDoc', '/** a\n * b\n */\nexport interface I {}\n', { allowJsDoc: true }, 0],
    ['行尾注释', 'foo(); // x\nexport const a = 1;\n', {}, 1],
    ['字符串里的斜杠', 'const s = "// x";\nexport const a = 1;\n', {}, 0],
    ['eslint 指令', '// eslint-disable-next-line\nexport const a = 1;\n', {}, 0],
    ['PURE 指令', '/* @__PURE__ */\nexport const a = 1;\n', {}, 0],
    ['三斜线指令', '/// <reference types="node" />\nexport const a = 1;\n', {}, 0],
    ['glob 字面量不算注释', "const s = 'src/**/*.ts';\nexport const a = 1;\n", {}, 0],
    ['CSS 一格都不许', '/* x */\nbody { color: red; }\n', { css: true }, 1],
  ];

  it('正负例矩阵与两个 gate 一致', () => {
    const wrong = cases
      .map(([why, text, options, want]) => ({ why, got: commentViolationsOf(text, options).length, want }))
      .filter((one) => one.got !== one.want);

    expect(wrong).toEqual([]);
  });
});
