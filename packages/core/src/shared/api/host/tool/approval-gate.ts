import type { DshHostContext } from '@dsh-workbench/shared/host-internal';
import {
  approvalFor,
  parseDenyOf,
  type ApprovalCall,
  type ToolUnit,
  type UnitMountResult,
} from '@dsh-workbench/shared/host-internal';
import { approvalCallOf } from './approval-call';
import { flowChildDenial } from '../flow/agent';
import { fullPermissionOf } from '../prompt/permission-mode';

export interface ApprovalGateExec {
  readonly name?: string;
  readonly arguments?: unknown;
  readonly agent?: { readonly session?: unknown } | undefined;
}

export type ApprovalGateDecision =
  | { readonly kind: 'allow' }
  | { readonly kind: 'cancel' }
  | Exclude<Awaited<ReturnType<typeof approvalFor>>, undefined>;

export interface ApprovalGateDeps {
  readonly ctx: DshHostContext;
  readonly toolOf: (name: string) => ToolUnit | undefined;
  readonly faceOf: (unit: string) => UnitMountResult | undefined;
  readonly declaredNotes: () => ReadonlySet<string>;
  readonly deniedReasonOf?: ((name: string, agent: unknown) => string | undefined) | undefined;
  readonly isFlowChild?: ((sessionId: string) => boolean) | undefined;
}

function sessionIdOf(agent: unknown): string | undefined {
  if (typeof agent !== 'object' || agent === null) return undefined;
  const session = (agent as { readonly session?: unknown }).session;
  if (typeof session !== 'object' || session === null) return undefined;
  const id = (session as { readonly id?: unknown }).id;
  return typeof id === 'string' && id !== '' ? id : undefined;
}

export function createApprovalGate(
  deps: ApprovalGateDeps,
): (exec: ApprovalGateExec, next: () => Promise<ApprovalGateDecision>) => Promise<ApprovalGateDecision> {
  return async (exec, next) => {
    const name = exec.name === undefined ? undefined : String(exec.name);
    const closed = name === undefined ? undefined : deps.deniedReasonOf?.(name, exec.agent);
    if (closed !== undefined) return { kind: 'deny', reason: closed };
    const tool = name === undefined ? undefined : deps.toolOf(name);
    const session = sessionIdOf(exec.agent);
    if (session !== undefined && deps.isFlowChild?.(session) === true && name !== undefined) {
      const denied = flowChildDenial(name);
      if (denied !== undefined) return { kind: 'deny', reason: denied };
      if (tool?.writes === true) {
        return {
          kind: 'deny',
          reason: `流程里的 agent 节点不能调写工具 ${name}：把写平台那一步做成动作步骤。`,
        };
      }
    }
    const decision = await next();
    if (decision.kind !== 'allow') return decision;
    const owner = tool === undefined ? undefined : deps.faceOf(tool.unit);
    const detailOf = owner === undefined ? undefined : (call: ApprovalCall) => owner.approvalDetail?.(call);
    const call = approvalCallOf(exec, name);
    const parses = owner?.parses;
    if (parses !== undefined && tool?.writes === true && name !== undefined && !parses.has(name)) {
      return {
        kind: 'deny',
        reason: `写工具 ${name} 在审批解析表里没有条目：先补上参数解析再调用（没有第二个能拒绝的地方）。`,
      };
    }
    const deniedByParse = parses === undefined ? undefined : parseDenyOf(parses, call);
    if (deniedByParse !== undefined) return { kind: 'deny', reason: deniedByParse };
    const policy = owner?.needsApproval;
    const declaredNote = name !== undefined && deps.declaredNotes().has(name);
    const writes = tool?.writes ?? false;
    const skipAsk = writes && fullPermissionOf(deps.ctx, exec.agent);
    return (await approvalFor(call, { detailOf, policy, writes, declaredNote, skipAsk })) ?? decision;
  };
}
