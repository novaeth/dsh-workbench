import type { ClientContext, UnitClientApi, UnitClientFace } from '@dsh-workbench/core/contract';
import { OverviewCard } from './components/OverviewCard';
import { DECLARED_TOOLS } from './declared-tools';
import { messages } from './messages';

const UNIT_ID = 'project-overview';

const face: UnitClientFace = {
  unit: UNIT_ID,
  messages,
  card: (props) =>
    OverviewCard({
      path: props.world.current.workspace?.path ?? '',
      refreshToken: props.refreshToken,
      onRefresh: props.onRefresh,
      t: props.t,
    }),
  approval: {
    tools: [DECLARED_TOOLS.addNote.name],
    plan: (input, t) => {
      const raw = typeof input.args['text'] === 'string' ? input.args['text'] : '';
      const text = raw.replace(/\s+/g, ' ').trim();
      return {
        object: t('project-overview.approval.object'),
        objectLabel: t('project-overview.approval.objectLabel'),
        change: t('project-overview.approval.change'),
        target: t('project-overview.approval.target'),
        impact: t('project-overview.approval.impact'),
        ...(text === '' ? {} : { extra: [{ label: t('project-overview.approval.extraLabel'), value: text }] }),
      };
    },
  },
};

export const inject = ['workbenchUnits'];

export function apply(ctx: ClientContext): void {
  const units = (ctx.get as (name: string) => UnitClientApi | undefined)('workbenchUnits');
  if (units === undefined) {
    console.warn(`[${UNIT_ID}] 工作台没有提供 workbenchUnits 服务：这张卡片装不进来`);
    return;
  }
  ctx.effect(() => units.registerUnit(face), `@dsh-workbench/module-project-overview: 注册 ${UNIT_ID}`);
}
