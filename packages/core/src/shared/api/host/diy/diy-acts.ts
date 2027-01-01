import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import { DIY_DEBUG_SERVICE, DIY_RECORD_SERVICE } from '@dsh-workbench/shared/host-internal/base';
import { registerDiyDebugAct, registerDiyRecordAct } from '@dsh-workbench/shared/host-internal/runtime';
import type { DebugStore, RecordStore } from '@dsh-workbench/shared/host-internal/diy';
import type { DiagRecorder } from '@dsh-workbench/shared/host-internal/runtime';
import { portOf } from '@/kernel/host/host-ports';
import { debugActResource } from './diy-debug-act';
import type { AgentsLookup } from '../unit/notice';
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
  const debugStore = (): DebugStore | undefined => portOf(ctx, DIY_DEBUG_SERVICE);
  const recordStore = (): RecordStore | undefined => portOf(ctx, DIY_RECORD_SERVICE);
  const offs = [
    registerDiyDebugAct(ctx, debugActResource({ store: debugStore, agents, held }), log, diag),
    registerDiyRecordAct(ctx, recordActResource({ store: recordStore, agents, held }), log, diag),
  ];
  return () => offs.forEach((off) => off());
}
