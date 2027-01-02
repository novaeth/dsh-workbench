import { translateStubOf } from '@dsh-workbench/shared/testing';
import { describe, expect, it } from 'vitest';

import { failureFactOf } from '../failure/market-failure-action';
import { zh } from '@dsh-workbench/shared';

const t = translateStubOf(zh);

describe('failureFactOf：同一句失败前补上是哪个动作、哪个目标', () => {
  it('★ 更新依赖失败 → 正文点名依赖与动作，标题仍由 code 决定', () => {
    const fact = failureFactOf(
      {
        id: 'argocd',
        message: '命令失败（退出码 1）。',
        kind: 'updating-deps',
        target: 'shared:lib:opencli-workflow',
      },
      t,
    );

    expect(fact).toBe('更新依赖 opencli-workflow：命令失败（退出码 1）。');
  });

  it('★ 没有动作信息（旧记录）→ 原样那句，不编造', () => {
    const fact = failureFactOf({ id: 'argocd', message: '命令失败（退出码 1）。' }, t);

    expect(fact).toBe('命令失败（退出码 1）。');
  });

  it('目标名解析统一走 shared 目标拆解：畸形 shared 目标不编造名字', () => {
    const fact = failureFactOf(
      { id: 'argocd', message: '命令失败（退出码 1）。', kind: 'updating-deps', target: 'shared:gitops' },
      t,
    );

    expect(fact).toBe('命令失败（退出码 1）。');
  });

  it('★ 模块自己的动作：带上模块 id', () => {
    const fact = failureFactOf(
      { id: 'gitops', message: '命令失败（退出码 1）。', kind: 'removing', target: 'unit:gitops' },
      t,
    );

    expect(fact).toBe('卸载 gitops：命令失败（退出码 1）。');
  });
});
