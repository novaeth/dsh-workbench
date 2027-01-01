import type { BrowserCaptureRow } from '@dsh-workbench/shared/host-internal/data';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import type { RecordState } from '@dsh-workbench/shared/host-internal/diy';
import { browserRowsOf } from '@/shared/api/host/workbench/runtime-surface';
import { captureCallsOf, captureEntriesOf, mergeCalls, segmentOf } from './diy-record-capture';
import type { CaptureEntry, CaptureRows } from './diy-record-capture';
import type { RecordCall, RecordPageRead } from './diy-record-page-protocol';
import { listRowsOf } from './diy-record-text';
import type { RecordListRow } from './diy-record-text';

export interface CaptureRead {
  readonly text: string;
  readonly totalLines: number;
  readonly tailLimit: number;
  readonly truncated: boolean;
  readonly round: string;
}

export interface SegmentBundle {
  readonly capture: CaptureRead;
  readonly entries: readonly CaptureEntry[];
  readonly inside: readonly CaptureEntry[];
  readonly outside: number;
  readonly merged: readonly RecordCall[];
  readonly rows: readonly RecordListRow[];
}

export interface CaptureWindow {
  readonly inside: readonly CaptureEntry[];
  readonly outside: number;
}

export interface RecordCaptureSource {
  readonly entriesOf: (text: string) => readonly CaptureEntry[];
  readonly segmentOf: (text: string, t0: number | null, t1: number | null) => CaptureWindow;
  readonly bundleOf: (capture: CaptureRead, page: RecordPageRead, state: RecordState) => SegmentBundle;
}

function missingRowsOf(): readonly BrowserCaptureRow[] {
  throw new Error('当前运行时没有浏览器捕获解析器，读不了会话捕获文件');
}

export function recordCaptureOf(ctx: DshHostContext): RecordCaptureSource {
  return captureSourceOf(browserRowsOf(ctx) ?? missingRowsOf);
}

export function captureSourceOf(rows: CaptureRows): RecordCaptureSource {
  const entriesOf = (text: string): readonly CaptureEntry[] => (text === '' ? [] : captureEntriesOf(text, rows));
  return {
    entriesOf,
    segmentOf: (text, t0, t1) => segmentOf(entriesOf(text), t0, t1),
    bundleOf: (capture, page, state) => {
      const entries = entriesOf(capture.text);
      const section = segmentOf(entries, page.t0 ?? state.t0, page.t1 ?? state.t1);
      const merged = mergeCalls(page.calls, captureCallsOf(section.inside));
      return {
        capture,
        entries,
        inside: section.inside,
        outside: section.outside,
        merged,
        rows: listRowsOf(merged, state.expect),
      };
    },
  };
}
