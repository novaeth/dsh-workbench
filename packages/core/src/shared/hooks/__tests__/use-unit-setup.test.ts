import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { SetupStep } from '@dsh-workbench/shared';
import { useUnitSetup, type UseUnitSetupOptions } from '../unit/use-unit-setup';

function step(id: string): SetupStep {
  return { id, title: id, render: () => null };
}

function Probe({ options }: { readonly options: UseUnitSetupOptions }) {
  const setup = useUnitSetup(options);
  const parts = [
    setup.phase,
    setup.step?.id ?? '',
    String(setup.values['name'] ?? ''),
    String(setup.busy),
    String(setup.canLeave),
    String(setup.canBack),
  ];
  return h('span', null, parts.join('|'));
}

describe('单元设置 hook 接线', () => {
  it('把状态机的相位、步骤、值、busy、canLeave 与 canBack 交给界面', () => {
    const options: UseUnitSetupOptions = {
      steps: [step('identity'), step('envs')],
      initialValues: { name: '工作台' },
    };
    const html = renderToStaticMarkup(h(Probe, { options }));
    expect(html).toBe('<span>needs-setup|identity|工作台|false|true|false</span>');
  });
});
