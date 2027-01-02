import { describe, expect, it } from 'vitest';
import { UNIT_PROP } from '../diy/diy-schema';

describe('工坊工具的参数表：unit 说明只住这一份', () => {
  it('★ 说明里写清模块标识（改一处，二十几把工具一起变）', () => {
    expect(UNIT_PROP.description).toContain('模块标识');
  });
});
