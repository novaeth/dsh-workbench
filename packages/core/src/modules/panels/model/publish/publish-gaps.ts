import type { PublishPreview } from '@dsh-workbench/shared/contract/protocol/market-index';
import { publishGapsOf, type PublishGap } from '@/shared/api/host/publish/publish-readiness';

export type PublishGapSkip = 'changelog' | 'category' | 'gate' | 'none';

export interface PublishGapFacts {
  readonly target: string;
  readonly gatesOn: boolean;
  readonly skip?: PublishGapSkip | undefined;
}

export function publishGapTextOf(gap: PublishGap): string {
  if (gap.kind === 'gate') return '自动检查（workbench_diy_gate）要跑过且未过期';
  if (gap.kind === 'category') return '分类未设置（category）';
  if (gap.kind === 'changelog') return `更新日志缺 ${gap.version}（changelogNote）`;
  if (gap.state === 'missing') return '还没有 design.json（先建卡验收）';
  if (gap.state === 'empty') return '验收清单为空（design.json）';
  return `验收还差 ${gap.total - gap.checked} 条（design accept）`;
}

export function publishGapsFor(
  preview: PublishPreview | null,
  facts: PublishGapFacts,
): readonly string[] {
  if (preview === null) return [];
  const skip = facts.skip ?? 'none';
  return publishGapsOf({
    target: facts.target,
    gatesOn: facts.gatesOn,
    category: preview.category,
    changelog: preview.changelog,
    acceptance: preview.acceptance,
  })
    .filter(
      (gap) =>
        !(skip === 'changelog' && gap.kind === 'changelog') &&
        !(skip === 'category' && gap.kind === 'category') &&
        !(skip === 'gate' && gap.kind === 'gate'),
    )
    .map(publishGapTextOf);
}
