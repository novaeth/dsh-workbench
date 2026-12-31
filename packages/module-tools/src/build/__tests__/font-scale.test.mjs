import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { auditFontSizes, shellFontScaleIn } from '../font-scale.mjs';

const roots = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function writeFiles(files) {
  const dir = mkdtempSync(join(tmpdir(), 'wb-font-'));
  roots.push(dir);
  for (const [rel, text] of Object.entries(files)) {
    const full = join(dir, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
  }
  return dir;
}

function rootOf(files) {
  return { label: '@demo/probe', dir: writeFiles(files) };
}

describe('shellFontScaleIn：--wb-font-* 的刻度从 CSS 声明读', () => {
  it('px 刻度读得出，注释里的与别的变量不混进来；文件不在就跳过', () => {
    const dir = writeFiles({
      'scale.css': ':root {\n  --wb-font-13: 13px;\n  /* --wb-font-99: 99px; */\n  --wb-font-15: 15px;\n  --wb-len-6: 6px;\n}\n',
    });
    const found = shellFontScaleIn([join(dir, 'scale.css'), join(dir, 'missing.css')]);
    expect([...found].sort((a, b) => a - b)).toEqual([13, 15]);
  });
});

describe('auditFontSizes：CSS 走 postcss AST', () => {
  it('font-size 与 font 简写按声明读；注释里的字面值不算；行号指向声明开头', () => {
    const root = rootOf({
      'src/A.module.css': [
        '.card {',
        '  font-size: 13px;',
        '  /* font-size: 99px; */',
        '  font: 14px/1.4 sans-serif;',
        '}',
      ].join('\n'),
    });
    const report = auditFontSizes({ roots: [root], scale: new Set([13]) });

    expect(report.onScale).toHaveLength(1);
    expect(report.onScale[0]).toMatchObject({ file: 'src/A.module.css', line: 2, px: 13 });
    expect(report.onScale[0].decl).toContain('font-size: 13px');
    expect(report.offScale).toHaveLength(1);
    expect(report.offScale[0]).toMatchObject({ file: 'src/A.module.css', line: 4, px: 14 });
    expect(report.offScale[0].decl).toContain('font: 14px/1.4');
  });

  it('跨行的声明也读得到值；var() 引用进 refs；em / % 进 relative', () => {
    const root = rootOf({
      'src/B.module.css': [
        '.a {',
        '  font-size:',
        '    13px;',
        '}',
        '.b {',
        '  font-size: var(--wb-font-13);',
        '}',
        '.c {',
        '  font-size: 1.2em;',
        '}',
      ].join('\n'),
    });
    const report = auditFontSizes({ roots: [root], scale: new Set([13]) });

    expect(report.onScale.map((hit) => hit.line)).toEqual([2]);
    expect(report.refs).toHaveLength(1);
    expect(report.refFiles.has('@demo/probe:src/B.module.css')).toBe(true);
    expect(report.relative).toHaveLength(1);
    expect(report.relative[0]).toMatchObject({ line: 9, px: '1.2em' });
  });

  it('TSX 的 fontSize 仍按文本扫；测试文件不算', () => {
    const root = rootOf({
      'src/C.tsx': "export const style = { fontSize: '15px' };\n",
      'src/__tests__/C.test.tsx': "export const style = { fontSize: '21px' };\n",
    });
    const report = auditFontSizes({ roots: [root], scale: new Set([13]) });

    expect(report.offScale).toHaveLength(1);
    expect(report.offScale[0]).toMatchObject({ file: 'src/C.tsx', line: 1, px: 15 });
  });
});
