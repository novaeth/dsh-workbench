import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { dictionaries } from '@dsh-workbench/shared';

import { StaleMark } from '../StaleMark';

vi.mock('@deepseek-ai/dsh-client-ui-primitives', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@deepseek-ai/dsh-client-ui-primitives')>();
  const react = await import('react');
  return {
    ...actual,
    Button: ((props: { readonly children?: unknown; readonly disabled?: boolean }) =>
      react.createElement('button', { type: 'button', disabled: props.disabled }, props.children as never)) as never,
  };
});

const zh = dictionaries.zh as Record<string, string>;

function renderOf(disabled: boolean): string {
  return renderToStaticMarkup(
    h(StaleMark, {
      label: zh['panels.refreshFailed'] as string,
      disabled,
      onRetry: () => undefined,
    }),
  );
}

describe('读取失败标记', () => {
  it('★ 只有一句短文案，不解释「下面是旧数据」', () => {
    const html = renderOf(false);

    expect(html).toContain('刷新失败');
    expect(html).not.toContain('上次成功的数据');
  });

  it('★ 是 live 区域：出现时读屏报一次', () => {
    expect(renderOf(false)).toContain('role="status"');
  });

  it('刷新中跟着禁用，避免连点', () => {
    expect(renderOf(true)).toContain('disabled');
  });
});
