import { tailLines } from '@dsh-workbench/shared/host-internal/platform';
import { opencliResultOf } from '@dsh-workbench/adapter-runtime';

export type PreflightBridgeIssue =
  | 'daemon'
  | 'daemon-stale'
  | 'extension'
  | 'extension-incompatible'
  | 'profile'
  | 'profile-stale'
  | 'unknown';

const EXTENSION_INCOMPATIBLE = /CLI version incompatible with extension|does not report command journal support/iu;

function extensionVersionOf(text: string): string | undefined {
  const line = /^\[OK\] Extension:[^\n]*$/mu.exec(text)?.[0] ?? '';
  return /(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/.exec(line)?.[1];
}

function textFactsOf(text: string): BridgeFacts {
  const extension = extensionVersionOf(text);
  const daemonLine = /^\[[A-Z]+\] Daemon:[^\n]*$/mu.exec(text)?.[0] ?? '';
  return {
    ...(extension === undefined ? {} : { extension }),
    ...(/^\[OK\] Extension:/m.test(text) ? { connected: true } : {}),
    ...(/stale|!=/iu.test(daemonLine) ? { stale: true } : {}),
  };
}

export const BRIDGE_ISSUE_ORDER: readonly PreflightBridgeIssue[] = [
  'profile',
  'profile-stale',
  'daemon-stale',
  'daemon',
  'extension',
  'extension-incompatible',
  'unknown',
];

function jsonReportOf(text: string): BridgeReport | undefined {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{')) return undefined;
  const data = opencliResultOf(trimmed);
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return { ok: false, issues: ['unknown'], detail: tailLines(text, 3) };
  }
  const fields = data as Record<string, unknown>;
  if (fields['daemonRunning'] === undefined && fields['extensionConnected'] === undefined) {
    return { ok: false, issues: ['unknown'], detail: tailLines(text, 3) };
  }
  const found = new Set<PreflightBridgeIssue>();
  const listed = Array.isArray(fields['issues'])
    ? fields['issues'].filter((one): one is string => typeof one === 'string')
    : [];
  if (fields['daemonRunning'] !== true) found.add('daemon');
  if (fields['daemonStale'] === true) found.add('daemon-stale');
  if (fields['extensionConnected'] !== true) found.add('extension');
  const profiles = Array.isArray(fields['profiles']) ? fields['profiles'] : [];
  if (profiles.length > 1) found.add('profile');
  if (listed.some((one) => /CLI version incompatible with extension/iu.test(one))) {
    found.add('extension-incompatible');
  }
  if (
    listed.some((one) => /Default browser profile is stale|Selected browser profile is not connected/iu.test(one))
  ) {
    found.add('profile-stale');
  }
  if (found.has('profile') || found.has('profile-stale')) found.delete('extension');
  if (found.size === 0) {
    const extension = typeof fields['extensionVersion'] === 'string' ? fields['extensionVersion'] : '';
    const version = typeof fields['cliVersion'] === 'string' ? fields['cliVersion'] : '';
    return {
      ok: true,
      issues: [],
      detail: [version, extension === '' ? '' : `扩展 ${extension}`].filter((one) => one !== '').join(' · '),
      facts: factsOf(fields),
    };
  }
  return {
    ok: false,
    issues: BRIDGE_ISSUE_ORDER.filter((issue) => found.has(issue)),
    detail: listed.join('\n').trim(),
    facts: factsOf(fields),
  };
}

export interface BridgeReport {
  readonly ok: boolean;
  readonly issues: readonly PreflightBridgeIssue[];
  readonly detail: string;
  readonly facts?: BridgeFacts;
}

export interface BridgeFacts {
  readonly extension?: string;
  readonly connectivityMs?: number;
  readonly stale?: boolean;
  readonly connected?: boolean;
}

function factsOf(fields: Readonly<Record<string, unknown>>): BridgeFacts {
  const connectivity = fields['connectivity'];
  const ms =
    typeof connectivity === 'object' && connectivity !== null
      ? (connectivity as Record<string, unknown>)['durationMs']
      : undefined;
  const extension = fields['extensionVersion'];
  return {
    ...(typeof extension === 'string' && extension.trim() !== '' ? { extension: extension.trim() } : {}),
    ...(typeof ms === 'number' && Number.isFinite(ms) ? { connectivityMs: ms } : {}),
    ...(fields['daemonStale'] === true ? { stale: true } : {}),
    ...(typeof fields['extensionConnected'] === 'boolean'
      ? { connected: fields['extensionConnected'] }
      : {}),
  };
}

export function readBridgeReport(stdout: string): BridgeReport {
  const text = String(stdout ?? '');
  const fromJson = jsonReportOf(text);
  if (fromJson !== undefined) return fromJson;
  const incompatible = EXTENSION_INCOMPATIBLE.test(text);
  const found = new Set<PreflightBridgeIssue>();
  if (!/^\[OK\] Daemon:/m.test(text)) found.add('daemon');
  const daemonLine = /^\[[A-Z]+\] Daemon:[^\n]*$/mu.exec(text)?.[0] ?? '';
  if (/stale|!=/iu.test(daemonLine)) found.add('daemon-stale');
  if (!/^\[OK\] Extension:/m.test(text)) found.add('extension');
  if (incompatible) found.add('extension-incompatible');
  if (/Multiple Chrome profiles are connected/i.test(text)) found.add('profile');
  if (/Default browser profile is stale|Selected browser profile is not connected/i.test(text)) {
    found.add('profile-stale');
  }
  if (found.has('profile') || found.has('profile-stale')) found.delete('extension');
  if (found.size === 0) {
    const good = text.split('\n').find((line) => line.trim() === 'Everything looks good!');
    return { ok: true, issues: [], detail: good?.trim() ?? tailLines(text, 1), facts: textFactsOf(text) };
  }

  return {
    ok: false,
    issues: BRIDGE_ISSUE_ORDER.filter((issue) => found.has(issue)),
    detail: issuesSection(text),
    facts: textFactsOf(text),
  };
}

function issuesSection(text: string): string {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => /^Issues:/.test(line.trim()));
  if (start < 0) return tailLines(text, 6);
  return lines.slice(start).join('\n').trim();
}
