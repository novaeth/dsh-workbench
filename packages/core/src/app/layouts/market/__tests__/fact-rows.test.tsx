import { describe, expect, it, vi } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Tag } from '@deepseek-ai/dsh-client-ui-primitives';
import type { Translate } from '@dsh-workbench/shared';
import { FactRow, FactRows } from '../fact-rows';
import styles from '../fact-rows.module.css';

const t = ((key: string) => key) as Translate;

interface TestElement {
  readonly type?: unknown;
  readonly props?: Record<string, unknown>;
}

function elementsOf(node: unknown, type: unknown, out: TestElement[] = []): TestElement[] {
  if (node === null || node === undefined || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) elementsOf(item, type, out);
    return out;
  }
  const element = node as TestElement;
  if (element.type === type) out.push(element);
  for (const value of Object.values(element.props ?? {})) elementsOf(value, type, out);
  return out;
}

describe('FactRow', () => {
  it('★ 行壳包含标签与值；有 action 时值收进行尾组', () => {
    const plain = renderToStaticMarkup(h(FactRow, { label: '来源', children: '值' }));
    expect(plain).toContain('来源');
    expect(plain).toContain('值');
    expect(plain).toContain(`class="${styles.discoverFactRow}"`);
    expect(plain).toContain(`class="${styles.discoverFactKind}"`);
    expect(plain).toContain(`class="${styles.discoverFactValue}"`);
    expect(plain).not.toContain(styles.discoverFactEnd);

    const withAction = renderToStaticMarkup(
      h(FactRow, { label: '来源', action: h('span', null, '动作') }, '值'),
    );
    expect(withAction).toContain(`class="${styles.discoverFactEnd}"`);
    expect(withAction).toContain('动作');
    expect(withAction).toContain('值');
  });
});

describe('FactRows', () => {
  it('★ 可选 author 行在前，文本 / code / link 值按行渲染', () => {
    const html = renderToStaticMarkup(
      h(FactRows, {
        t,
        author: 'ada',
        rows: [
          { labelKey: 'factText', value: 'plain' },
          { labelKey: 'factCode', value: 'code-value', code: true },
          { labelKey: 'factLink', value: 'https://example.com/a', link: true },
        ],
      }),
    );

    expect(html).toContain('panels.discover.factAuthor');
    expect(html).toContain('ada');
    expect(html.indexOf('panels.discover.factAuthor')).toBeLessThan(html.indexOf('factText'));
    expect(html).toContain('plain');
    expect(html).toContain(`<code class="${styles.discoverCode}">code-value</code>`);
    expect(html).toContain(
      `<a class="${styles.discoverLink}" href="https://example.com/a" target="_blank" rel="noopener noreferrer">https://example.com/a</a>`,
    );
  });

  it('★ tags 按顺序渲染，action 用行尾按钮并接上回调', () => {
    const onClick = vi.fn();
    const tree = FactRows({
      t,
      rows: [
        { labelKey: 'factTags', value: 'ignored', tags: ['beta', 'alpha'] },
        {
          labelKey: 'factAction',
          value: 'value',
          action: { labelKey: 'factActionLabel', onClick },
        },
      ],
    });

    const elements = elementsOf(tree, Tag);
    const tags = elements.filter((element) => element.props?.['className'] === undefined);
    expect(tags.map((tag) => tag.props?.['children'])).toEqual(['beta', 'alpha']);

    const buttons = elements.filter((element) => element.props?.['className'] !== undefined);
    expect(buttons).toHaveLength(1);
    expect(buttons[0]?.props?.['children']).toBe('factActionLabel');
    expect(buttons[0]?.props?.['className']).toBe(styles.discoverFactAction);
    const click = buttons[0]?.props?.['onClick'];
    expect(typeof click).toBe('function');
    if (typeof click === 'function') click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('没有 author 与 rows 时不画任何行', () => {
    expect(renderToStaticMarkup(h(FactRows, { t, rows: [] }))).toBe('');
  });
});
