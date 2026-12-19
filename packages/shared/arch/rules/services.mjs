import { structureLineRule } from '../../../../scripts/arch/rules/kit.mjs';

const TEST = /\.test\.(ts|tsx)$|__tests__\//;

const unitsServiceOnlyInContract = structureLineRule({
  id: 'S80',
  title: '单元服务名只在契约里出现一次',
  hint: '服务名只由 src/contract/protocol/services.ts 的 UNITS_SERVICE 定义；引用方 import 常量，不写字面量。',
  skip: (record) => record.rel === 'src/contract/protocol/services.ts' || TEST.test(record.rel),
  hit: (text) =>
    /['"`][^'"`]*workbenchUnits[^'"`]*['"`]/.test(text)
      ? ['写死了 workbenchUnits 字面量', 'import { UNITS_SERVICE } from @dsh-workbench/shared/contract/protocol/services']
      : undefined,
});

export const serviceRules = [unitsServiceOnlyInContract];