export const GATE_CREDENTIAL_SWITCH = 'DSH_WB_GATE_CREDENTIAL';

export interface GateCredentialSwitch {
  readonly enabled: boolean;
  readonly source: 'env' | 'default';
}

function offOf(raw: string | undefined): boolean {
  if (raw === undefined) return false;
  const text = raw.trim().toLowerCase();
  return ['0', 'false', 'off', 'no'].includes(text);
}

export function gateCredentialSwitchOf(env: Record<string, string | undefined>): GateCredentialSwitch {
  const raw = env[GATE_CREDENTIAL_SWITCH];
  if (raw === undefined || raw.trim() === '') return { enabled: true, source: 'default' };
  return { enabled: !offOf(raw), source: 'env' };
}

const SNAPSHOT = gateCredentialSwitchOf(process.env);

export function gateCredentialSwitch(): GateCredentialSwitch {
  return SNAPSHOT;
}

export function gateCredentialEnabled(): boolean {
  return SNAPSHOT.enabled;
}
