import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { selectorHookOf } from '../runtime/selector-hook';

function Probe(): ReturnType<typeof h> {
  const useValue = selectorHookOf({ getSnapshot: () => 42, subscribe: () => () => undefined });
  const value = useValue((snapshot) => snapshot + 1);
  return h('span', null, String(value));
}

describe('selectorHookOf', () => {
  it('★ 把 observable 绑成 selector hook：按选择函数取值，服务端渲染也能读快照', () => {
    expect(renderToStaticMarkup(h(Probe))).toContain('>43<');
  });
});
