import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string =>
  readFileSync(new URL(name, HERE), 'utf8').replaceAll('\r\n', '\n');

const DETAIL = read('LongTaskDetail.tsx');
const CSS = read('LongTaskDetail.module.css');

describe('长任务详情头部：返回带箭头、停止是红描边', () => {
  it('★ 返回钮带左箭头图标，走 dsh 的 icon 位（不手画字符）', () => {
    expect(DETAIL).toContain('IconChevronLeftOutlineRegular');
    expect(DETAIL).toContain('icon: h(IconChevronLeftOutlineRegular, { size: 16 })');
  });

  it('★★ 停止钮：红描边 + 红字 + 停止图标；描边走 dsh outline 的开关，不另画一个按钮', () => {
    expect(DETAIL).toContain('className: styles.stop');
    expect(DETAIL).toContain('icon: h(IconStopFillRegular, { size: 12 })');
    expect(DETAIL).toContain("variant: 'outline'");
    expect(CSS).toContain('.headTop .stop {');
    expect(CSS).toContain('--dsh-button-outline-color');
    expect(CSS).toContain('height: var(--wb-len-24);');
    expect(CSS).toContain('var(--dsw-alias-state-error-primary)');
  });

  it('★★ 头部是吸顶的状态条：状态词 · 总执行时长，3/7 跟在条后', () => {
    expect(DETAIL).toContain('h(ProgressBar, {');
    expect(DETAIL).toContain('longTaskSegmentsOf(row.snapshot)');
    expect(DETAIL).toContain('segments,');
    expect(DETAIL).toContain('size: 4,');
    expect(DETAIL).toContain("duration === null ? null : h('span', { className: styles.statusTime }, duration)");
    expect(DETAIL).not.toContain('longTask.detail.elapsed');
    expect(DETAIL).toContain("h('span', { className: styles.statusCount }, progress)");
    expect(DETAIL.indexOf('styles.statusCount')).toBeGreaterThan(DETAIL.indexOf('size: 4,'));
    expect(CSS).toContain('position: sticky;');
    expect(CSS).toContain('background: var(--dsw-alias-bg-base);');
  });

  it('★★ 冗余的不画：百分比（条和 3/7 都在说同一件事）、开始时间（时长已经说了）、右侧对齐的那一列', () => {
    expect(DETAIL).not.toContain('longTask.progress.percent');
    expect(DETAIL).not.toContain('longTask.detail.started');
    expect(DETAIL).not.toContain('longTask.detail.waited');
    expect(CSS).not.toContain('.statusMeter');
    expect(CSS).not.toContain('.statusPercent');
    expect(CSS).toContain('.statusTime::before');
  });

  it('★ 标题单独一行：动作行只放返回与停止', () => {
    expect(DETAIL).toContain(
      "h('div', { className: styles.titleRow }, h('h1', { className: styles.title }, headline))",
    );
    expect(CSS).toContain('.titleRow {');
  });

  it('★ 详情根与吸顶头都打上标记，树按它定位', () => {
    expect(DETAIL).toContain("'data-long-task-head': ''");
    expect(DETAIL).toContain("'data-long-task-detail': ''");
  });

  it('★ 「打开登录页」交给动作层开窗：树只交地址', () => {
    expect(DETAIL).toContain('onOpenUrl: (url) => actions.open(url)');
  });

  it('★ 运行中前面挂一枚转圈（只在 running 时），转圈走共享的 Spinner，不自画动画', () => {
    expect(DETAIL).toContain("row.status === 'running'");
    expect(DETAIL).toContain('h(Spinner, { size: 10 })');
    expect(DETAIL).toContain('Spinner,');
  });

  it('★★ 状态词自己带色（不再靠圆点），时长与 3/7 退一档', () => {
    expect(DETAIL).not.toContain('StateDot');
    expect(DETAIL).toContain("'data-status': row.status");
    expect(CSS).toContain(".status[data-status='running']");
    expect(CSS).toContain(".status[data-status='failed']");
    expect(CSS).toContain('.statusCount {');
  });

  it('★ 样式卫生：零注释、颜色不写字面值', () => {
    expect(CSS).not.toContain('/*');
    expect(CSS).not.toContain('#');
  });
});
