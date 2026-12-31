import { commentViolationsOf } from '../../../src/support/comments.mjs';

const TITLE = '模块源码零注释判据自己有正负例';

const VIOLATING = [
  ['行注释', '// x\nexport const a = 1;\n'],
  ['块注释', '/* x */\nexport const a = 1;\n'],
  ['JSDoc', '/** x */\nexport const a = 1;\n'],
  ['行尾注释', 'foo(); // x\nexport const a = 1;\n'],
  ['CSS 注释', '/* x */\nbody { color: red; }\n', { css: true }],
];

const CLEAN = [
  ['字符串里的斜杠', 'const s = "// x";\nexport const a = 1;\n'],
  ['正则里的斜杠', 'const r = /\\/\\//;\nexport const a = 1;\n'],
  ['eslint 指令', '// eslint-disable-next-line\nexport const a = 1;\n'],
  ['ts 指令', '// @ts-expect-error\nexport const a = 1;\n'],
  ['PURE 指令', '/* @__PURE__ */\nexport const a = 1;\n'],
];

const TOTAL = VIOLATING.length + CLEAN.length;

export const checks = [
  {
    title: TITLE,
    run(_ctx, report) {
      const wrong = [
        ...VIOLATING.map(([why, text, options = {}]) => ({
          why,
          got: commentViolationsOf(text, options).length,
          want: 1,
        })),
        ...CLEAN.map(([why, text]) => ({
          why,
          got: commentViolationsOf(text, {}).length,
          want: 0,
        })),
      ].filter((one) => one.got !== one.want);
      report(
        TITLE,
        wrong.length === 0,
        wrong.length === 0
          ? `${String(TOTAL)} 条正负例都对`
          : wrong.map((one) => `${one.why}：期望 ${String(one.want)} 处、判成 ${String(one.got)} 处`).join('；'),
      );
    },
  },
];
