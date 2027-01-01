import type { PublishRequest } from '../publish/publish-request';
import type { DshToolDefinition, DshToolRunContext } from '@dsh-workbench/shared/host-internal/base';
import type { DebugState, RecordState } from '@dsh-workbench/shared/host-internal/diy';
import type {
  ApprovalCall,
  ApprovalPolicy,
  ApprovalVerdict,
  LongTaskTreeRuns,
  ParseTable,
  Parsed,
} from '@dsh-workbench/shared/host-internal/unit';
import type { MarketSourceConfig, PublishPreview } from '@dsh-workbench/shared/contract/protocol/market-index';

export interface PublishPreflightAsk {
  readonly workspace?: string | undefined;
  readonly session?: string | undefined;
  readonly unit: string;
  readonly arguments?: unknown;
  readonly request?: PublishRequest | undefined;
}

export interface PublishPreviewAsk {
  readonly workspace?: string | undefined;
  readonly session?: string | undefined;
  readonly unit: string;
  readonly author?: string | undefined;
  readonly source?: string | undefined;
}

export type PublishApprovalPreview = PublishPreview;

export type PublishPreviewLookup =
  | { readonly ok: true; readonly preview: PublishApprovalPreview }
  | { readonly ok: false; readonly reason: string };

export type PublishPreflightLookup = (ask: PublishPreflightAsk) => Promise<string | undefined>;

export type MarketSourceLookup = (id: string | undefined) => MarketSourceConfig | undefined;

export type LongTaskRunsLookup = () => ReadonlyMap<string, LongTaskTreeRuns>;

export interface PlanFlowStep {
  readonly id: string;
  readonly title?: string | undefined;
}

export type PlanFlowStepOf = (session: string) => PlanFlowStep | null;

export type PlanFlowInputOf = (session: string) => Readonly<Record<string, unknown>>;

export interface PanelApprovalProbes {
  readonly switchDenyOf?: ((id: string) => string | undefined) | undefined;
  readonly moduleDenyOf?: ((unit: string) => string | undefined) | undefined;
  readonly debugOf?: (() => DebugState | null) | undefined;
  readonly debugUnitsOf?: (
    workspace: string | undefined,
    session: string | undefined,
  ) => readonly string[];
  readonly pluginDenyOf?: ((name: string, updating: boolean) => string | undefined) | undefined;
  readonly recordUrlDenyOf?:
    | ((ask: {
        readonly unit: string;
        readonly url: string;
        readonly workspace?: string | undefined;
        readonly session?: string | undefined;
      }) => string | undefined)
    | undefined;
}

export interface PanelsToolApprovalDeps {
  readonly probes?: PanelApprovalProbes | undefined;
  readonly longTaskRuns?: LongTaskRunsLookup | undefined;
  readonly recording?: (() => RecordState | null) | undefined;
  readonly publishPreview?: ((ask: PublishPreviewAsk) => PublishPreviewLookup) | undefined;
  readonly publishPreflight?: PublishPreflightLookup | undefined;
  readonly marketSource?: MarketSourceLookup | undefined;
  readonly planStepOf?: PlanFlowStepOf | undefined;
  readonly planInputOf?: PlanFlowInputOf | undefined;
}


export type PanelsToolDescription<Runtime> = string | ((runtime: Runtime) => string);

export type PanelsToolParameters<Runtime> =
  | DshToolDefinition['parameters']
  | ((runtime: Runtime) => DshToolDefinition['parameters']);

export interface PanelsToolDescriptor<Runtime = unknown> {
  readonly name: string;
  readonly writes: boolean;
  readonly description: PanelsToolDescription<Runtime>;
  readonly parameters: PanelsToolParameters<Runtime>;
  readonly output: DshToolDefinition['output'];
  readonly parse?: ((raw: unknown) => Parsed<unknown>) | undefined;
  readonly precheck?:
    | ((call: ApprovalCall, deps: PanelsToolApprovalDeps) => string | undefined)
    | undefined;
  readonly approval?:
    | ((call: ApprovalCall, deps: PanelsToolApprovalDeps) => ApprovalVerdict | undefined)
    | undefined;
  readonly execute: (raw: unknown, exec: DshToolRunContext, runtime: Runtime) => Promise<unknown> | unknown;
}

export type AnyPanelsToolDescriptor = PanelsToolDescriptor<never>;

export function compilePanelsParseTable(descriptors: readonly AnyPanelsToolDescriptor[]): ParseTable {
  const table = new Map<string, { parse: (raw: unknown) => Parsed<unknown> }>();
  for (const descriptor of descriptors) {
    if (descriptor.parse !== undefined) table.set(descriptor.name, { parse: descriptor.parse });
  }
  return table;
}

export function compilePanelsApprovalPolicy(
  descriptors: readonly AnyPanelsToolDescriptor[],
  deps: PanelsToolApprovalDeps,
): ApprovalPolicy {
  const byName = new Map(descriptors.map((descriptor) => [descriptor.name, descriptor]));
  return (call) => {
    const descriptor = call.name === undefined ? undefined : byName.get(call.name);
    if (descriptor === undefined) return undefined;
    if (descriptor.precheck !== undefined) {
      const reason = descriptor.precheck(call, deps);
      if (reason !== undefined) return { kind: 'deny', reason };
    }
    return descriptor.approval?.(call, deps);
  };
}
