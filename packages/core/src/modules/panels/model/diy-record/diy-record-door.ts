import type { DshHostContext, DshToolRunContext } from '@dsh-workbench/shared/host-internal/dsh';
import type { RecordState, RecordStore } from '@dsh-workbench/shared/host-internal/diy';
import { BROWSER_RECORD_SESSION } from '@dsh-workbench/shared/host-internal/data';
import { recordRefusalOf } from '@dsh-workbench/shared/host-internal/diy';
import { sessionIdOf } from '@dsh-workbench/shared/host-internal/unit';
import { now } from '@dsh-workbench/shared/host-internal/runtime';

import { actBrowser } from '../diy-browser/diy-browser-act';
import { armRecordPage } from './diy-record';
import { recordPageOf, type RecordPageRead } from './diy-record-page-protocol';
import { moveOrThrow, recordMissingText } from './diy-record-text';
import { wireOf, type Wire } from '../diy-browser/diy-browser';
import { requireBridge } from '../diy-browser/browser-door';
import { RECORD_STOP_SCRIPT } from './diy-record-read-scripts';
import { recordEval, type RecordSession } from './diy-record-tab';

export interface RecordDoor {
  readonly wire: Wire;
  readonly sessionId: string;
  readonly held: RecordState;
}

export function doorOf(
  ctx: DshHostContext,
  store: RecordStore,
  exec: DshToolRunContext,
  action: string,
): RecordDoor {
  const wire = wireOf(ctx);
  requireBridge(wire, action);
  const sessionId = sessionIdOf(exec) ?? '';
  return {
    wire,
    sessionId,
    held: heldOf(store, sessionId),
  };
}

export function heldOf(store: RecordStore, sessionId: string): RecordState {
  const held = store.live(now());
  if (held === null) throw new Error(recordMissingText());
  const refusal = recordRefusalOf(held, 'read', sessionId);
  if (refusal !== null) moveOrThrow({ ok: false, code: refusal }, held);
  return held;
}

export async function stopPageOf(wire: Wire, record: RecordSession): Promise<RecordPageRead> {
  await armRecordPage(wire, BROWSER_RECORD_SESSION, {}, record);
  const step = await actBrowser(wire, BROWSER_RECORD_SESSION, recordEval(RECORD_STOP_SCRIPT, record));
  return recordPageOf(step.payload);
}
