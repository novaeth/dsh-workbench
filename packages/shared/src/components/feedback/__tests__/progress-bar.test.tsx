import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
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
