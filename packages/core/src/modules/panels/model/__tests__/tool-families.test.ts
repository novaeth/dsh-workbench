import { describe, expect, it } from 'vitest';
import { LOGS_TOOL, PANELS_LIST_TOOL, TOOLBOX_LIST_TOOL } from '../../unit';
import { logToolDescriptors } from '../tools/log-tool';
import { toolboxToolDescriptors } from '../tools/toolbox-tools';
import { panelToolDescriptors } from '../tools/tools';

describe('工具家族描述符', () => {
  it('面板 / 日志 / 工具包各自交出可注册的描述符', () => {
    expect(panelToolDescriptors.some((one) => one.name === PANELS_LIST_TOOL)).toBe(true);
    expect(logToolDescriptors.some((one) => one.name === LOGS_TOOL)).toBe(true);
    expect(toolboxToolDescriptors.some((one) => one.name === TOOLBOX_LIST_TOOL)).toBe(true);
  });
});
