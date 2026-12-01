import { describe, expect, it } from 'vitest';
import { createFlowTask, startFlow } from '../flow/task';

describe('flow task 导出', () => {
  it('交出建树与起流程两个入口', () => {
    expect(typeof createFlowTask).toBe('function');
    expect(typeof startFlow).toBe('function');
  });
});
