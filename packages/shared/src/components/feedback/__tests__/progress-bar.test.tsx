import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LONG_TASK_SEGMENT_MAX, type LongTaskSegment } from '../../../contract/long-task/tree';
import { ProgressBar } from '../ProgressBar';

const HERE = new URL('../', import.meta.url);
const CSS = readFileSync(new URL('ProgressBar.css', HERE), 'utf8');

interface Rendered {
  readonly props: {
    readonly className: string;
    readonly children: { readonly props: { readonly style: { readonly width: string } } };
  };
}

function draw(props: Parameters<typeof ProgressBar>[0]): Rendered {
  return ProgressBar(props) as unknown as Rendered;
}

describe('进度条：填充按百分比，方向可指定', () => {
  it('★★ 默认从左往右长：3/7 就是 42.86%，填充排在轨道里第一个', () => {
    const bar = draw({ progress: { done: 3, total: 7 }, size: 4 });

    expect(bar.props.className).toBe('wb-progress wb-progress-4');
    expect(bar.props.children.props.style.width).toBe('42.857142857142854%');
  });

  it('★★ align=end 贴右边（指标条画的是「还剩多少」，从旧版 metricFill 的 margin-left: auto 回来）', () => {
    const bar = draw({ progress: { done: 34, total: 100 }, size: 6, align: 'end' });

    expect(bar.props.className).toContain('wb-progressEnd');
    expect(CSS).toMatch(/\.wb-progressEnd \.wb-progressFill \{[^}]*margin-left: auto/);
  });

  it('★ 进度不合法时一根都不画', () => {
    expect(ProgressBar({ progress: { done: 3, total: 0 } })).toBeNull();
  });
});

interface SegmentRendered {
  readonly props: {
    readonly className: string;
    readonly 'aria-valuenow': number;
    readonly 'aria-valuetext': string;
    readonly children: readonly {
      readonly props: { readonly 'data-state': string; readonly title: string };
    }[];
  };
}

const segment = (id: string, state: LongTaskSegment['state']): LongTaskSegment => ({
  id,
  title: `第 ${id} 步`,
  state,
});

describe('分段进度：一段一个叶子阶段', () => {
  it('★★ 段数等于总数时按段画，每段带自己的状态与标题', () => {
    const bar = ProgressBar({
      progress: { done: 3, total: 5 },
      segments: [
        segment('1', 'done'),
        segment('2', 'running'),
        segment('3', 'waiting'),
        segment('4', 'failed'),
        segment('5', 'pending'),
      ],
    }) as unknown as SegmentRendered;

    expect(bar.props.className).toBe('wb-progress wb-progressSegmented wb-progress-4');
    expect(bar.props['aria-valuenow']).toBe(3);
    expect(bar.props['aria-valuetext']).toBe('3/5');
    expect(bar.props.children).toHaveLength(5);
    expect(bar.props.children.map((one) => one.props['data-state'])).toEqual([
      'done',
      'running',
      'waiting',
      'failed',
      'pending',
    ]);
    expect(bar.props.children[1].props.title).toBe('第 2 步');
    expect(CSS).toContain('.wb-progressSegmented {');
    expect(CSS).toMatch(/\.wb-progressSegmented \{[^}]*gap: var\(--wb-len-2\)/);
    expect(CSS).toMatch(/\.wb-progressSegmented \{[^}]*background: transparent/);
    expect(CSS).toMatch(/\.wb-progressSegment \{[^}]*border-radius: var\(--wb-len-1\)/);
    expect(CSS).toContain(".wb-progressSegment[data-state='pending'] {");
    expect(CSS).toContain(".wb-progressSegment[data-state='running'] {");
    expect(CSS).toContain('animation: wb-progressRunningShine var(--wb-dur-2-4) linear infinite');
    expect(CSS).toContain('@keyframes wb-progressRunningShine');
    expect(CSS).toContain('linear-gradient(');
    expect(CSS).toContain('color-mix(in srgb, var(--dsw-static-neutral-bluish-00) 72%, transparent) 50%');
    expect(CSS).toContain('filter: blur(var(--wb-len-1));');
    expect(CSS).toContain('color-mix(in srgb, var(--dsw-static-neutral-bluish-00) 16%, transparent) 32%');
    expect(CSS).toContain('color-mix(in srgb, var(--dsw-static-neutral-bluish-00) 16%, transparent) 68%');
    expect(CSS).toContain('transform: translateX(-100%);');
    expect(CSS).toContain('transform: translateX(100%);');
    expect(CSS).not.toContain('var(--dsw-alias-label-primary-foreground)');
    expect(CSS).toContain('@media (prefers-reduced-motion: reduce)');
    expect(CSS).toContain(".wb-progressSegment[data-state='running']::after {\n    animation: none;");
    expect(CSS).toContain('.wb-progress-3 {');
  });

  it('★ 段数对不上总数时退回连续条，不画错的分段', () => {
    const bar = draw({
      progress: { done: 3, total: 5 },
      segments: [segment('1', 'done'), segment('2', 'running'), segment('3', 'pending'), segment('4', 'pending')],
    });

    expect(bar.props.className).toBe('wb-progress wb-progress-4');
    expect(bar.props.children.props.style.width).toBe('60%');
  });

  it('★ 超过段数上限也退回连续条，避免挤成发丝', () => {
    const total = LONG_TASK_SEGMENT_MAX + 1;
    const segments = Array.from({ length: total }, (_, index) =>
      segment(String(index), 'pending'),
    );
    const bar = draw({ progress: { done: 0, total }, segments });

    expect(bar.props.className).toBe('wb-progress wb-progress-4');
  });
});
