import { createElement as h } from 'react';
import { kit } from '@dsh-workbench/core/client';
import type { ClientContext, UnitClientApi, UnitClientFace } from '@dsh-workbench/core/contract';
import { UNITS_SERVICE } from '@dsh-workbench/shared/contract/protocol/services';
import { helloMessages } from './messages';

const UNIT_ID = 'hello';

const helloClient: UnitClientFace = {
  unit: UNIT_ID,
  messages: helloMessages,
  card: (props) => {
    const { Card, IconBrandMark } = kit.components;
    return h(
      Card,
      {
        t: props.t,
        title: props.t('hello.cardTitle'),
        refreshing: false,
        onRefresh: props.onRefresh,
      },
      h('p', null, h(IconBrandMark, { size: 16 }), ' ', props.t('hello.heading')),
      h('p', null, props.t('hello.body')),
    );
  },
};

export const inject = [UNITS_SERVICE];

export function apply(ctx: ClientContext): void {
  const units = (ctx.get as (name: string) => UnitClientApi | undefined)(UNITS_SERVICE);
  if (units === undefined) {
    console.warn(`[${UNIT_ID}] 工作台没有提供 ${UNITS_SERVICE} 服务：这张卡片装不进来`);
    return;
  }
  ctx.effect(() => units.registerUnit(helloClient), `module-hello: 注册 ${UNIT_ID}`);
}
