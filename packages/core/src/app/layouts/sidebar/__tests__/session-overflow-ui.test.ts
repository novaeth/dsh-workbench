import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

const VIEW = read('session/SessionList.tsx');
const OVERFLOW = read('session/SessionOverflow.tsx');
const WATERMARK = read('session/use-session-watermark.ts');
const EMPTY = read('session/SessionEmpty.tsx');
const EMPTY_CSS = read('session/SessionEmpty.module.css');
const OVERFLOW_CSS = read('session/SessionOverflow.module.css');
const ROW_CSS = read('session/SessionRow.module.css');

function rule(selector: string): string {
  const start = ROW_CSS.indexOf(`${selector} {`);
  return ROW_CSS.slice(start, ROW_CSS.indexOf('}', start));
}

describe('会话列表的「加载更多」', () => {
  it('★ 快照没到时先不摆「先添加一个项目」和「还没有会话」的空态，等快照就绪再说', () => {
    expect(VIEW).toContain('const loading = pending || list.phase === \'pending\';');
    expect(VIEW).toContain("if (workspace === null) return loading ? null : <SessionEmpty label={t('session.noProject')} />;");
    expect(VIEW).toContain("return loading ? null : <SessionEmpty label={t('session.empty')} />;");
  });

  it('★ 空态是图标 + 文案（对齐官方 EmptySessions）', () => {
    expect(EMPTY).toContain("import { IconQueueOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';");
    expect(EMPTY).toContain('<IconQueueOutlineRegular size={24} />');
    expect(EMPTY).toContain('<div>{label}</div>');
    expect(EMPTY_CSS).toContain('align-items: center');
    expect(EMPTY_CSS).toContain('margin-top: var(--wb-len-72)');
    expect(EMPTY_CSS).toContain('color: var(--dsw-alias-label-caption)');
  });

  it('★ 默认露出 10 条，每点一次再多 10 条，最后一步直接全开', () => {
    expect(WATERMARK).toContain('const VISIBLE_SESSIONS = 10;');
    expect(WATERMARK).toContain('watermark + VISIBLE_SESSIONS');
    expect(WATERMARK).toContain('visible.hiddenCount <= VISIBLE_SESSIONS ? ALL_SESSIONS');
  });

  it('★ 当前会话与要关注的行自动露出，自动展开最多到第 50 条', () => {
    expect(WATERMARK).toContain('requiredSessionWatermark');
    expect(WATERMARK).toContain('sessionNeedsAttention');
    expect(WATERMARK).toContain('const AUTO_VISIBLE_MAX = 50;');
  });

  it('★ 展开行是独立组件：按钮语义、开合态与两句文案都走词表', () => {
    expect(VIEW).toContain('<SessionOverflow');
    expect(VIEW).toContain('hiddenCount={watermark.visible.hiddenCount}');
    expect(OVERFLOW).toContain('<button');
    expect(OVERFLOW).toContain('type="button"');
    expect(OVERFLOW).toContain('aria-expanded={expanded}');
    expect(OVERFLOW).toContain("t('session.expand', { n: hiddenCount })");
    expect(OVERFLOW).toContain("t('recent.loadMore')");
    expect(OVERFLOW).toContain("t('session.collapse')");
  });

  it('★ 展开行的文字压在会话标题那条左边线上：行内边距 8 + 前导槽 16 + 标题外边距 4', () => {
    expect(rule('.row')).toMatch(/padding:\s*0 var\(--wb-len-8\)/);
    expect(rule('.leading')).toMatch(/width:\s*var\(--wb-len-16\)/);
    expect(rule('.title')).toMatch(/margin:\s*0 var\(--wb-len-6\) 0 var\(--wb-len-4\)/);
    expect(OVERFLOW_CSS).toContain(
      'calc(var(--wb-len-8) + var(--wb-len-16) + var(--wb-len-4))',
    );
    expect(OVERFLOW_CSS).not.toContain('var(--wb-len-12) + var(--wb-len-16)');
  });
});
