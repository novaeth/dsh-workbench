import type { ActivityKind, LandingKind, MarketActionVerb } from '../../../contract/protocol/market-activity.js';
import type { ProvisionAction } from '../../../contract/workbench-contract.js';
import type { InstallRoute } from '../../../contract/protocol/market-index.js';
function requestFields(fields: Readonly<Record<string, unknown>>): Partial<ProvisionRequest> {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as Partial<ProvisionRequest>;
}

export type { ProvisionAction };

export type ProvisionTarget = 'unit' | 'id' | 'spec' | 'name' | 'requestId';

export interface ProvisionActionMeta {
  readonly verb: MarketActionVerb;
  readonly kind: ActivityKind;
  readonly landing: LandingKind;
}

export type ProvisionJournalTarget =
  | { readonly kind: 'prefixed'; readonly prefix: string; readonly field: 'unit' | 'id' | 'name' }
  | { readonly kind: 'spec' }
  | { readonly kind: 'fixed'; readonly target: string };

export interface ProvisionActionSpec {
  readonly action: ProvisionAction;
  readonly field: ProvisionTarget;
  readonly meta: ProvisionActionMeta;
  readonly kindByVerb?: Readonly<Partial<Record<MarketActionVerb, ActivityKind>>>;
  readonly journalTarget: ProvisionJournalTarget;
}

type ProvisionSpecOf<A extends ProvisionAction> = ProvisionActionSpec & { readonly action: A };

const UNIT_JOURNAL: ProvisionJournalTarget = { kind: 'prefixed', prefix: 'unit', field: 'unit' };
const SPEC_JOURNAL: ProvisionJournalTarget = { kind: 'spec' };
const SHARED_JOURNAL: ProvisionJournalTarget = { kind: 'prefixed', prefix: 'shared', field: 'id' };
const PLUGIN_JOURNAL: ProvisionJournalTarget = { kind: 'prefixed', prefix: 'plugin', field: 'name' };
const WORKBENCH_JOURNAL: ProvisionJournalTarget = { kind: 'fixed', target: 'workbench:self' };
const FOLLOWUP_JOURNAL: ProvisionJournalTarget = { kind: 'prefixed', prefix: 'followup', field: 'id' };

function targetedSpec<const A extends ProvisionAction>(
  action: A,
  field: ProvisionTarget,
  verb: MarketActionVerb,
  kind: ActivityKind,
  landing: LandingKind,
  journalTarget: ProvisionJournalTarget,
  kindByVerb?: Readonly<Partial<Record<MarketActionVerb, ActivityKind>>>,
): ProvisionSpecOf<A> {
  return {
    action,
    field,
    meta: { verb, kind, landing },
    ...(kindByVerb === undefined ? {} : { kindByVerb }),
    journalTarget,
  };
}

function unitSpec<const A extends ProvisionAction>(
  action: A,
  field: ProvisionTarget,
  verb: MarketActionVerb,
  kind: ActivityKind,
  landing: LandingKind,
  kindByVerb?: Readonly<Partial<Record<MarketActionVerb, ActivityKind>>>,
): ProvisionSpecOf<A> {
  return targetedSpec(action, field, verb, kind, landing, UNIT_JOURNAL, kindByVerb);
}

function fixedSpec<const A extends ProvisionAction>(
  action: A,
  field: ProvisionTarget,
  verb: MarketActionVerb,
  kind: ActivityKind,
  landing: LandingKind,
): ProvisionSpecOf<A> {
  return targetedSpec(action, field, verb, kind, landing, WORKBENCH_JOURNAL);
}

const PROVISION_ACTION_SPECS = [
  unitSpec('install', 'unit', 'install', 'installing', 'roster', { 'install-deps': 'installing-deps' }),
  unitSpec('update', 'unit', 'update-deps', 'updating-deps', 'capability'),
  unitSpec('uninstall', 'unit', 'remove', 'removing', 'removal'),
  targetedSpec('install-bundle', 'spec', 'install', 'installing', 'roster', SPEC_JOURNAL),
  targetedSpec('install-version', 'spec', 'update-version', 'updating', 'version', SPEC_JOURNAL),
  unitSpec('update-bundle', 'unit', 'update', 'updating', 'roster'),
  targetedSpec('remove-bundle', 'name', 'remove', 'removing', 'removal', SPEC_JOURNAL),
  unitSpec('cancel-install', 'requestId', 'remove', 'removing', 'none'),
  targetedSpec('update-dependency', 'id', 'update-deps', 'updating-deps', 'shared', SHARED_JOURNAL),
  targetedSpec('update-plugin', 'name', 'update', 'updating', 'plugin', PLUGIN_JOURNAL),
  targetedSpec('uninstall-plugin', 'name', 'remove', 'removing', 'removal', PLUGIN_JOURNAL),
  fixedSpec('update-workbench', 'name', 'update-workbench', 'updating', 'workbench'),
  fixedSpec('migrate-workbench', 'name', 'migrate-workbench', 'migrating', 'migration'),
  targetedSpec('dismiss-followup', 'id', 'dismiss-followup', 'dismissing', 'none', FOLLOWUP_JOURNAL),
] as const satisfies readonly ProvisionActionSpec[];

type MissingAction = Exclude<ProvisionAction, (typeof PROVISION_ACTION_SPECS)[number]['action']>;

const ALL_ACTIONS_COVERED: MissingAction extends never ? true : never = true;
void ALL_ACTIONS_COVERED;

type ActionTuple<T extends readonly ProvisionActionSpec[]> = {
  readonly [K in keyof T]: T[K] extends { readonly action: infer A } ? A : never;
};

export const PROVISION_ACTIONS = PROVISION_ACTION_SPECS.map((spec) => spec.action) as unknown as ActionTuple<
  typeof PROVISION_ACTION_SPECS
>;

export const DEPENDENCY_ACTIONS = ['update-dependency'] as const satisfies readonly ProvisionAction[];

export function isDependencyAction(
  action: ProvisionAction,
): action is (typeof DEPENDENCY_ACTIONS)[number] {
  return (DEPENDENCY_ACTIONS as readonly ProvisionAction[]).includes(action);
}

export type ProvisionInstallRoute = InstallRoute;

export function provisionActionSpecOf(action: ProvisionAction): ProvisionActionSpec | undefined {
  return PROVISION_ACTION_SPECS.find((spec) => spec.action === action);
}

export function provisionTargetOf(action: ProvisionAction): ProvisionTarget {
  return provisionActionSpecOf(action)?.field ?? 'unit';
}

export interface ProvisionJournalIdentifiers {
  readonly unit?: string | undefined;
  readonly id?: string | undefined;
  readonly spec?: string | undefined;
  readonly name?: string | undefined;
}

export function provisionJournalTargetOf(
  action: ProvisionAction,
  input: ProvisionJournalIdentifiers,
): string {
  const rule = provisionActionSpecOf(action)?.journalTarget;
  if (rule === undefined) return `unit:${input.unit ?? ''}`;
  if (rule.kind === 'fixed') return rule.target;
  if (rule.kind === 'spec') {
    if (input.spec !== undefined || input.name !== undefined) return `spec:${input.spec ?? input.name ?? ''}`;
    return input.unit === undefined ? 'spec:' : `unit:${input.unit}`;
  }
  return `${rule.prefix}:${input[rule.field] ?? ''}`;
}

export interface ProvisionRequest {
  readonly action: ProvisionAction;
  readonly unit?: string;
  readonly id?: string;
  readonly spec?: string;
  readonly name?: string;
  readonly requestId?: string;
  readonly verb?: MarketActionVerb;
  readonly version?: string;
  readonly registry?: string;
  readonly route?: ProvisionInstallRoute;
  readonly pkg?: string;
  readonly label?: string;
  readonly origin?: string;
  readonly approvedBuilds?: readonly string[];
}

export interface ProvisionHandler {
  handle(request: ProvisionRequest): Promise<unknown> | unknown;
  affectedUnits?(request: ProvisionRequest): readonly string[];
}

const TARGET_CODE: Readonly<Record<ProvisionTarget, string>> = {
  unit: 'workbench/no-unit',
  id: 'workbench/no-id',
  spec: 'workbench/no-spec',
  name: 'workbench/no-name',
  requestId: 'workbench/no-request-id',
};

function asRecord(value: unknown): Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null ? (value as Readonly<Record<string, unknown>>) : {};
}

function stringsOf(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items = value.filter((item): item is string => typeof item === 'string' && item.trim() !== '');
  return items.length === 0 ? undefined : items;
}

function requestOf(action: ProvisionAction, value: string): ProvisionRequest {
  return { action, [provisionTargetOf(action)]: value } as ProvisionRequest;
}

export interface ProvisionRejected {
  readonly ok: false;
  readonly code: string;
  readonly message: string;
}

export type ProvisionParsed =
  | { readonly ok: true; readonly request: ProvisionRequest }
  | ProvisionRejected;

export function parseProvisionBody(body: unknown): ProvisionParsed {
  const raw = asRecord(body);
  const action = raw.action;
  if (typeof action !== 'string' || !(PROVISION_ACTIONS as readonly string[]).includes(action)) {
    return {
      ok: false,
      code: 'workbench/bad-action',
      message: `不认识的 action：${String(action)}（可用：${PROVISION_ACTIONS.join(' / ')}）`,
    };
  }
  const wanted = action as ProvisionAction;
  const target = provisionTargetOf(wanted);
  const value = raw[target];
  if (typeof value !== 'string' || value.trim() === '') {
    return { ok: false, code: TARGET_CODE[target], message: `缺少 ${target}` };
  }

  const registry = typeof raw.registry === 'string' && raw.registry.trim() !== '' ? raw.registry.trim() : undefined;
  const approvedBuilds = stringsOf(raw.approvedBuilds);
  const requestId = typeof raw.requestId === 'string' && raw.requestId.trim() !== '' ? raw.requestId.trim() : undefined;
  const route = raw.route === 'module' || raw.route === 'bundle' ? raw.route : undefined;
  const pkg = typeof raw.pkg === 'string' && raw.pkg.trim() !== '' ? raw.pkg.trim() : undefined;
  const version = typeof raw.version === 'string' && raw.version.trim() !== '' ? raw.version.trim() : undefined;
  const label = typeof raw.label === 'string' && raw.label.trim() !== '' ? raw.label.trim() : undefined;
  const origin = typeof raw.origin === 'string' && raw.origin.trim() !== '' ? raw.origin.trim() : undefined;
  const verb = isMarketActionVerb(raw.verb) ? raw.verb : undefined;
  return {
    ok: true,
    request: {
      ...requestOf(wanted, value.trim()),
      ...requestFields({ registry, approvedBuilds, requestId, pkg, version, label, origin, verb, route }),
    },
  };
}

const MARKET_ACTION_VERBS = [
  'install',
  'install-deps',
  'update',
  'update-version',
  'update-deps',
  'reinstall',
  'remove',
  'update-workbench',
  'migrate-workbench',
  'dismiss-followup',
] as const;

export function isMarketActionVerb(value: unknown): value is (typeof MARKET_ACTION_VERBS)[number] {
  return typeof value === 'string' && (MARKET_ACTION_VERBS as readonly string[]).includes(value);
}
