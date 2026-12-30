import { describe, expect, it } from 'vitest';
import {
  changelogBodyOf,
  changelogDateOf,
  changelogHasContent,
  changelogHasEntry,
  changelogHeadingVersion,
  changelogLines,
  changelogSectionBody,
  changelogSectionRange,
  changelogSectionRows,
  changelogSections,
  changelogVersion,
  isChangelogHeading,
  normalizeChangelogText,
} from '../version/changelog-parse.mjs';
import { changelogHasEntry as typedHasEntry, parseChangelog, planChangelog } from '../version/changelog.js';

describe('标题语法矩阵', () => {
  it.each([
    ['## v1.2.3', '1.2.3'],
    ['## [1.2.3]', '1.2.3'],
    ['## 1.2.3', '1.2.3'],
    ['## v1.2.3 - 2026-10-26', '1.2.3'],
    ['## [1.2.3-beta.1] - 2026-10-26', '1.2.3-beta.1'],
    ['## 1.2.3+build.5', '1.2.3+build.5'],
  ])('版本标题 %s 解析为 %s', (row, version) => {
    expect(changelogHeadingVersion(row)).toBe(version);
  });

  it.each(['## 未发布', '## 1.2', '### v1.2.3', '# v1.2.3', '## v1.2.3x', ''])(
    '非版本标题 %s 解析为空',
    (row) => {
      expect(changelogHeadingVersion(row)).toBe('');
    },
  );

  it('方括号标题产出的版本不带括号', () => {
    expect(changelogHeadingVersion('## [1.2.3]')).toBe('1.2.3');
  });

  it('任何二级标题都是节边界，版本标题单独判定', () => {
    expect(isChangelogHeading('## 未发布')).toBe(true);
    expect(isChangelogHeading('### 分类')).toBe(false);
    expect(changelogVersion(' v1.2.3 ')).toBe('1.2.3');
  });
});

describe('changelogDateOf', () => {
  it('按本地日历输出 YYYY-MM-DD', () => {
    expect(changelogDateOf(new Date(2026, 0, 2, 12, 0, 0))).toBe('2026-01-02');
  });
});

describe('changelogSections', () => {
  const SAMPLE = [
    '# 更新日志',
    '',
    '## [1.2.0] - 2026-10-26',
    '',
    '`2026-10-26`',
    '',
    '- 一条',
    '',
    '## v1.1.0',
    '',
    '### ✨ 新增',
    '',
    '## 未发布',
    '',
    '草稿',
  ].join('\n');

  it('按二级标题切节，行号从 1 起，rows 不含标题行', () => {
    const sections = changelogSections(SAMPLE);
    expect(sections.map((one) => one.version)).toEqual(['1.2.0', '1.1.0']);
    expect(sections[0]?.line).toBe(3);
    expect(sections[0]?.rows[0]).toBe('');
    expect(sections[1]?.line).toBe(9);
    expect(sections[1]?.rows).toContain('### ✨ 新增');
    expect(sections[1]?.rows).not.toContain('草稿');
  });

  it('Windows 换行与 CRLF 归一后切节一致', () => {
    const crlf = SAMPLE.replace(/\n/g, '\r\n');
    expect(normalizeChangelogText(crlf)).toBe(SAMPLE);
    expect(changelogLines(crlf)).toEqual(SAMPLE.split('\n'));
    expect(changelogSections(crlf)).toEqual(changelogSections(SAMPLE));
  });

  it('空节 rows 保留空行，changelogBodyOf 去两端空白', () => {
    const empty = '## v1.0.0\n\n\n## v0.9.0\n\n- 有\n';
    const sections = changelogSections(empty);
    expect(sections[0]?.rows).toEqual(['', '']);
    expect(changelogBodyOf(sections[0]?.rows ?? [])).toBe('');
    expect(changelogBodyOf(['', '- 有', ''])).toBe('- 有');
  });
});

describe('节查询', () => {
  const TEXT = [
    '## v1.2.0',
    '',
    '`2026-10-26`',
    '',
    '- 一条',
    '',
    '## [1.1.0]',
    '',
    '`2026-10-01`',
    '',
    '### ✨ 新增',
    '',
    '## 未发布',
    '',
    '草稿',
  ].join('\n');

  it('缺版返回 undefined，空节返回空正文', () => {
    expect(changelogSectionRows(TEXT, '9.9.9')).toBeUndefined();
    expect(changelogSectionBody(TEXT, '9.9.9')).toBeUndefined();
    expect(changelogSectionBody(TEXT, '1.2.0')).toBe('`2026-10-26`\n\n- 一条');
    expect(changelogSectionBody(TEXT, '1.1.0')).toBe('`2026-10-01`\n\n### ✨ 新增');
  });

  it('版本查询接受 v 前缀，方括号标题的节按版本号取到', () => {
    expect(changelogSectionBody(TEXT, 'v1.2.0')).toBe(changelogSectionBody(TEXT, '1.2.0'));
    expect(changelogSectionRows(TEXT, '1.1.0')).toEqual(['', '`2026-10-01`', '', '### ✨ 新增', '']);
  });

  it('只有标题、日期、注释或空行不算有内容', () => {
    expect(changelogHasContent(['', '`2026-10-26`', '### ✨ 新增', '<!-- 备注 -->'])).toBe(false);
    expect(changelogHasContent(['', '- 一条'])).toBe(true);
    expect(changelogHasEntry(TEXT, '1.2.0')).toBe(true);
    expect(changelogHasEntry(TEXT, '1.1.0')).toBe(false);
    expect(changelogHasEntry(TEXT, '9.9.9')).toBe(false);
  });

  it('方括号版本的节也算有记录（旧 presence 正则曾判缺）', () => {
    const bracket = '# 更新日志\n\n## [1.2.3]\n\n`2026-10-26`\n\n- 一条\n';
    expect(changelogHasEntry(bracket, '1.2.3')).toBe(true);
    expect(typedHasEntry(bracket, '1.2.3')).toBe(true);
    expect(parseChangelog(bracket).map((one) => one.version)).toEqual(['1.2.3']);
  });

  it('changelogSectionRange 给出节在行数组里的起止下标，到下一个二级标题为止', () => {
    const rows = changelogLines(TEXT);
    expect(changelogSectionRange(rows, '1.2.0')).toEqual({ start: 0, end: 6 });
    expect(changelogSectionRange(rows, '1.1.0')).toEqual({ start: 6, end: 12 });
    expect(changelogSectionRange(rows, '9.9.9')).toBeUndefined();
  });

  it('节切分与 planChangelog 对已存在版本保持 kept，方括号版本同样识别', () => {
    const bracket = '## [1.2.3]\n\n- 一条\n';
    expect(planChangelog(bracket, { version: '1.2.3', note: '补一条' })?.action).toBe('kept');
  });
});
