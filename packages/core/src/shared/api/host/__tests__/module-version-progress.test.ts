import { describe, expect, it } from 'vitest';
import { probeableModuleOf } from '@/shared/api/host/module/module-version-progress';

describe('可探源模块判定', () => {
  it('本地与不走 registry 的模块不算可探测', () => {
    const seam = {} as never;
    expect(probeableModuleOf({ local: true }, seam, 'https://r.example')).toBe(false);
    expect(probeableModuleOf({ fromRegistry: false }, seam, 'https://r.example')).toBe(false);
    expect(probeableModuleOf({}, undefined, 'https://r.example')).toBe(false);
    expect(probeableModuleOf({}, seam, 'https://r.example')).toBe(true);
  });
});
