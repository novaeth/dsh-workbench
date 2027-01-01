import { describe, expect, it } from 'vitest';
import { DIY_BUILD_TOOL, DIY_GATE_TOOL, DIY_INSTALL_TOOL, DIY_PUBLISH_TOOL, DIY_SHOW_TOOL } from '../../unit';
import { buildToolDescriptors } from '../diy/diy-build';
import { gateToolDescriptors } from '../diy/diy-gate';
import { publishToolDescriptors } from '../diy/diy-publish';
import { diyToolDescriptors } from '../diy/diy-tools';
import {
  UNIT_ID_INVENTORY,
  UNIT_ID_ISSUES,
  UNIT_ID_ISSUES_PARSE_HINT,
  UNIT_LONG_TASK,
  UNIT_OPTIONAL_LIST,
  UNIT_OPTIONAL_PANEL,
  UNIT_OPTIONAL_SOLE,
  UNIT_OPTIONAL_WORKSPACE,
  UNIT_PARAMETERS,
  UNIT_PARSE_HINT,
  UNIT_REQUIRED,
  UNIT_STEP,
  unitParseOf,
} from '../diy/diy-unit-param';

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
    expect(UNIT_REQUIRED).toEqual({ type: 'string', description: '模块标识（见 workbench_diy_status）。' });
    expect(UNIT_PARAMETERS.properties.unit).toBe(UNIT_REQUIRED);
    expect(UNIT_PARAMETERS.required).toEqual(['unit']);
    expect(unitParseOf('workbench_diy_x')({})).toMatchObject({
      kind: 'refuse',
      reason: 'workbench_diy_x 缺少 unit（模块标识；已安装与可用见 workbench_diy_status）。',
    });
  });

  it('命名变体逐字保留现有 unit / id 参数措辞', () => {
    expect({
      required: UNIT_REQUIRED.description,
      list: UNIT_OPTIONAL_LIST.description,
      panel: UNIT_OPTIONAL_PANEL.description,
      workspace: UNIT_OPTIONAL_WORKSPACE.description,
      sole: UNIT_OPTIONAL_SOLE.description,
      step: UNIT_STEP.description,
      longTask: UNIT_LONG_TASK.description,
      inventory: UNIT_ID_INVENTORY.description,
      issues: UNIT_ID_ISSUES.description,
      parseHint: UNIT_PARSE_HINT,
      issuesHint: UNIT_ID_ISSUES_PARSE_HINT,
    }).toEqual({
      required: '模块标识（见 workbench_diy_status）。',
      list: '模块标识；不填列出全部。',
      panel: '模块标识；不填查看全部。',
      workspace: '模块标识；不填 = 当前工作区唯一的模块。',
      sole: '模块标识；不填时仅在只有一个已安装模块时可用。',
      step: '模块标识。',
      longTask: '长任务所属的模块标识（如 inventory）。',
      inventory: '模块标识（如 inventory）。',
      issues: '模块标识（如 issues）。',
      parseHint: '模块标识；已安装与可用见 workbench_diy_status',
      issuesHint: '模块标识，如 issues',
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
