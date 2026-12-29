import type { DshHostContext } from '@dsh-workbench/shared/host-internal';
import { DIY_DEBUG_SERVICE, DIY_RECORD_SERVICE, registerDiyDebugAct, registerDiyRecordAct } from '@dsh-workbench/shared/host-internal';
import type { DebugStore, DiagRecorder, RecordStore } from '@dsh-workbench/shared/host-internal';
import { debugActResource, type AgentsLookup } from './diy-debug-act';
import { recordActResource } from '../diy-recon/diy-record-act';
import type { HeldNotices } from './held-notices';

export function registerDiyActs(
  ctx: DshHostContext,
  facts: { bump(names: readonly string[]): unknown },
  diag?: DiagRecorder | undefined,
  held?: HeldNotices | undefined,
): () => void {
  const log = { bump: (names: readonly string[]) => facts.bump(names) };
  const agents = (): AgentsLookup | undefined => ctx.get('agents') as AgentsLookup | undefined;
  const debugStore = (): DebugStore | undefined => ctx.get(DIY_DEBUG_SERVICE) as DebugStore | undefined;
  const recordStore = (): RecordStore | undefined => ctx.get(DIY_RECORD_SERVICE) as RecordStore | undefined;
  const offs = [
    registerDiyDebugAct(ctx, debugActResource({ store: debugStore, agents, held }), log, diag),
    registerDiyRecordAct(ctx, recordActResource({ store: recordStore, agents, held }), log, diag),
  ];
  return () => offs.forEach((off) => off());
}
