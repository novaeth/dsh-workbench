import { describe, expectTypeOf, it } from 'vitest';
import type { LocalizedPair } from '@dsh-workbench/shared/contract/localized';
import { copiesOf } from '../approval/approval-questions';
import { workbenchModule } from '../approval/approval';
import type { PackLabel } from '../tools/toolbox';

describe('双语别名与 owner 等价', () => {
  it('PackLabel、审批文案与审批对子都指向 LocalizedPair', () => {
    expectTypeOf<PackLabel>().toEqualTypeOf<LocalizedPair>();
    expectTypeOf<ReturnType<typeof copiesOf>[string]>().toEqualTypeOf<LocalizedPair>();
    expectTypeOf<ReturnType<typeof workbenchModule>>().toEqualTypeOf<LocalizedPair>();
  });
});
