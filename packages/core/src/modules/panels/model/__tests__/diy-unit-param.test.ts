import { describe, expect, it } from 'vitest';
import { DIY_BUILD_TOOL, DIY_GATE_TOOL, DIY_INSTALL_TOOL, DIY_PUBLISH_TOOL, DIY_SHOW_TOOL } from '../../unit';
import { buildToolDescriptors } from '../diy/diy-build';
import { gateToolDescriptors } from '../diy/diy-gate';
import { publishToolDescriptors } from '../diy/diy-publish';
import { diyToolDescriptors } from '../diy/diy-tools';
import { UNIT_PARAMETER, UNIT_PARAMETERS, unitParseOf } from '../diy/diy-unit-param';

interface UnitToolLike {
  readonly name: string;
  readonly parameters: unknown;
  readonly parse?: ((raw: unknown) => unknown) | undefined;
}

const descriptors: readonly UnitToolLike[] = [
  ...diyToolDescriptors,
  ...buildToolDescriptors,
  ...gateToolDescriptors,
  ...publishToolDescriptors,
];

const NAMES = [DIY_SHOW_TOOL, DIY_INSTALL_TOOL, DIY_BUILD_TOOL, DIY_GATE_TOOL, DIY_PUBLISH_TOOL];

describe('DIY 工具的 unit 参数只有一份定义', () => {
  it('owner 自己的 schema 与解析提示逐字如下', () => {
    expect(UNIT_PARAMETER).toEqual({ type: 'string', description: '模块标识（见 workbench_diy_status）。' });
    expect(UNIT_PARAMETERS.properties.unit).toBe(UNIT_PARAMETER);
    expect(UNIT_PARAMETERS.required).toEqual(['unit']);
    expect(unitParseOf('workbench_diy_x')({})).toMatchObject({
      kind: 'refuse',
      reason: 'workbench_diy_x 缺少 unit（模块标识；已安装与可用见 workbench_diy_status）。',
    });
  });

  it('★ 五个带 unit 参数的 DIY 工具：schema 描述与 required 逐字一致', () => {
    for (const name of NAMES) {
      const descriptor = descriptors.find((one) => one.name === name);
      expect(descriptor, name).toBeDefined();
      const parameters = descriptor?.parameters as {
        properties: Record<string, unknown>;
        required: readonly string[];
      };
      expect(parameters.properties['unit'], name).toEqual({
        type: 'string',
        description: '模块标识（见 workbench_diy_status）。',
      });
      expect(parameters.required, name).toEqual(['unit']);
    }
  });

  it('五个工具的解析提示逐字一致：缺 unit 都拒并指向 status', () => {
    for (const name of NAMES) {
      const descriptor = descriptors.find((one) => one.name === name);
      expect(descriptor?.parse, name).toBeTypeOf('function');
      expect(descriptor?.parse?.({}), name).toMatchObject({
        kind: 'refuse',
        reason: expect.stringContaining(`${name} 缺少 unit（模块标识；已安装与可用见 workbench_diy_status）`),
      });
    }
  });
});
