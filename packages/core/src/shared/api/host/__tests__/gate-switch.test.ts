import { afterEach, describe, expect, it, vi } from 'vitest';

import { GATE_CREDENTIAL_SWITCH, gateCredentialSwitch, gateCredentialSwitchOf } from '../workbench/gate-switch';

afterEach(() => {
  delete process.env[GATE_CREDENTIAL_SWITCH];
  vi.resetModules();
});

describe('门禁凭据的回滚开关', () => {
  it('默认开；只有明确写 0 / false / off / no 才算关', () => {
    expect(gateCredentialSwitchOf({})).toEqual({ enabled: true, source: 'default' });
    expect(gateCredentialSwitchOf({ [GATE_CREDENTIAL_SWITCH]: '  ' })).toEqual({ enabled: true, source: 'default' });
    for (const raw of ['0', 'false', 'off', 'no', 'OFF']) {
      expect(gateCredentialSwitchOf({ [GATE_CREDENTIAL_SWITCH]: raw })).toEqual({ enabled: false, source: 'env' });
    }
    for (const raw of ['1', 'true', 'on', 'yes']) {
      expect(gateCredentialSwitchOf({ [GATE_CREDENTIAL_SWITCH]: raw })).toEqual({ enabled: true, source: 'env' });
    }
  });

  it('★ 进程启动时读一次：之后改环境变量不再改变判定', async () => {
    process.env[GATE_CREDENTIAL_SWITCH] = '0';
    vi.resetModules();
    const fresh = await import('../workbench/gate-switch');
    expect(fresh.gateCredentialSwitch()).toEqual({ enabled: false, source: 'env' });
    process.env[GATE_CREDENTIAL_SWITCH] = '1';
    expect(fresh.gateCredentialSwitch().enabled).toBe(false);
  });

  it('当前的快照来自默认值：没有人为关掉它', () => {
    expect(gateCredentialSwitch()).toEqual({ enabled: true, source: 'default' });
  });
});
