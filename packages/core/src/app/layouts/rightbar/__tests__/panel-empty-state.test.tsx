import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { PanelEmpty } from '../ModulesPage';

const t = ((key: string) => key) as never;

describe('面板配置 · 空态', () => {
  it('★ 只给一句空态文案，不画插图，也不再解释原因', () => {
    const html = renderToStaticMarkup(h(PanelEmpty, { t, onOpenMarket: () => undefined }));

    expect(html).toContain('panels.empty');
    expect(html).not.toContain('<svg');
    expect(html).not.toContain('noneInstalled');
    expect(html).not.toContain('panels.emptyHint');
  });
});
