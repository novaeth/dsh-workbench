import { describe, expect, it } from 'vitest';
import { checks, messageOfHits } from '../selfcheck/checks/message-of.mjs';

describe('selfcheck 错误文案判据', () => {
  it('脚本与根 scripts 里手写 instanceof Error 取 message 即命中', () => {
    const files = [
      { rel: 'packages/core/scripts/fixture.mjs', text: "const detail = e instanceof Error ? e.message : '';\n" },
      { rel: 'packages/module-tools/bin/fixture.mjs', text: 'const x = 1;\nconst m = error instanceof Error ? error.message : String(error);\n' },
      { rel: 'scripts/fixture.mjs', text: 'const m = error instanceof Error ? error.message : String(error);\n' },
    ];
    expect(messageOfHits(files)).toEqual([
      'packages/core/scripts/fixture.mjs:1',
      'packages/module-tools/bin/fixture.mjs:2',
      'scripts/fixture.mjs:1',
    ]);
  });

  it('走 messageOf 的写法不命中', () => {
    const files = [
      { rel: 'packages/core/scripts/fixture.mjs', text: "const detail = event.error instanceof Error ? messageOf(event.error) : '';\n" },
      { rel: 'scripts/fixture.mjs', text: 'console.error(messageOf(error));\n' },
    ];
    expect(messageOfHits(files)).toEqual([]);
  });

  it('仓内扫描面覆盖 scripts 与 bin 且当前零命中', () => {
    const reports = [];
    checks[0].run({}, (title, ok, message) => reports.push({ title, ok, message }));
    expect(reports[0].ok).toBe(true);
    expect(reports[0].message).toContain('零命中');
  });
});
