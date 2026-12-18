import { importHitsOf, ruleOf } from '../../../../scripts/arch/rules/kit.mjs';

const KERNEL_SIDE = /^src\/kernel\/(host|client)\//;

const kernelSidesAreIsolated = ruleOf('structure', 'L2', 'S71', '内核两侧（host / client）不互相 import', 'kernel/host 与 kernel/client 同层，但它们是两个运行时。' + '共享的形状放 kernel/contract 或 shared 契约；不要从一侧 import 另一侧。', (ctx) =>
  importHitsOf(ctx, 'S71', (record) => KERNEL_SIDE.test(record.rel), (record, fact) => {
    const side = KERNEL_SIDE.exec(record.rel)?.[1];
    const target = /^@\/kernel\/(host|client)\//.exec(fact.spec)?.[1] ?? /^\.\.\/(host|client)\//.exec(fact.spec)?.[1];
    if (side === undefined || target === undefined || target === side) return undefined;
    return [`内核 ${side} 侧 import 了 ${target} 侧：${fact.spec}`, '把共享的形状抬到 kernel/contract 或 shared 契约；两侧只依赖它，不互相依赖'];
  }),
);

export const kernelRules = [kernelSidesAreIsolated];
