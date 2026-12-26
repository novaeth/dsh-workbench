import { opencliRuntimeOf, opencliHandshakeNoteOf, opencliHandshakeOkOf, opencliHandshakeTextOf } from './opencli-status.js';
import type { HostContextLike, OpencliVersionReport } from './opencli-status.js';

export function opencliVersionReport(ctx?: HostContextLike): OpencliVersionReport {
  return opencliRuntimeOf(ctx).report;
}

export function opencliHandshakeOk(report: OpencliVersionReport): boolean {
  return opencliHandshakeOkOf(report);
}

export function opencliHandshakeNote(report: OpencliVersionReport):
  | { readonly zh: string; readonly en: string }
  | undefined {
  return opencliHandshakeNoteOf(report);
}

export function opencliHandshakeText(report: OpencliVersionReport): string {
  return opencliHandshakeTextOf(report);
}
