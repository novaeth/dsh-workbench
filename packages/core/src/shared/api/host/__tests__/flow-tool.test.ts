import { describe, expect, it } from 'vitest';
import { flowTool } from '../flow/tool';

describe('flow tool 导出', () => {
  it('交出 flow 工具工厂', () => {
    expect(typeof flowTool).toBe('function');
  });
});
