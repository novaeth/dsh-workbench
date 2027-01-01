import { requireBridge } from '../diy-browser/browser-door';
import type { DshHostContext, DshToolDefinition, DshToolRunContext } from '@dsh-workbench/shared/host-internal/dsh';
import { BROWSER_RECORD_SESSION } from '@dsh-workbench/shared/host-internal/data';
import { recordRefusalOf } from '@dsh-workbench/shared/host-internal/diy';
import { sessionIdOf } from '@dsh-workbench/shared/host-internal/unit';
import type { RecordStore } from '@dsh-workbench/shared/host-internal/diy';
import { artifactsDirOf } from '@/shared/api/host/diy/diy-artifacts';
import { recordOf } from '@dsh-workbench/shared/host-internal/guards';
import { now } from '@dsh-workbench/shared/host-internal/runtime';
import { workspaceOf } from '../diy/diy-units';
import { DIY_OUTPUT as OUTPUT, plainJson } from '../tools/tool-output';
import { text as asText } from '@dsh-workbench/shared/host-internal/guards';
import { actBrowser } from '../diy-browser/diy-browser-act';
import { wireOf } from '../diy-browser/diy-browser';
import { RECORD_READ_SCRIPT } from './diy-record-read-scripts';
import { pickAllOf, pickOf } from './diy-record-capture';
import { recordCaptureOf } from './diy-record-capture-source';
import { recordEval, type RecordSession } from './diy-record-tab';
import { recordPageOf, type RecordPageRead } from './diy-record-page-protocol';
import { moveOrThrow, renderRecordDetail } from './diy-record-text';
import { DIY_RECORD_DETAIL_TOOL, DIY_RECORD_PREPARE_TOOL, DIY_RECORD_READ_TOOL } from '../../unit';
import {
  DETAIL_MAX_BYTES,
  captureFileOf,
  captureLinesWithKeyOf,
  captureReadOf,
  detailOfCall,
  detailOfEntry,
  hookCallOf,
  lastCaptureFileOf,
} from './diy-record';
import type { PanelsToolDescriptor } from '../tools/tool-descriptor';
import { panelsToolDefinitionOf } from '../tools/tool-registry-guard';

export interface RecordDetailToolRuntime {
  readonly ctx: DshHostContext;
  readonly store: RecordStore;
  readonly record: RecordSession;
}

export const recordDetailToolDescriptor: PanelsToolDescriptor<RecordDetailToolRuntime> = {
  name: DIY_RECORD_DETAIL_TOOL,
  writes: false,
  description:
    `读本段录制中某条请求的原文。先用 ${DIY_RECORD_READ_TOOL} 取清单，选一条；清单不删条目。` +
    'key 或 index 至少一个；结束要 unit + key。',
  parameters: {
    type: 'object',
    properties: {
      key: { type: 'string', description: '清单中该条的 key；原样传入，含 #2 后缀。' },
      index: { type: 'integer', description: '清单序号，从 0 开始；仅录制进行时可用。' },
      at: {
        type: 'integer',
        description: '清单中该行的 at（毫秒时间戳）；同 key 跨轮重名时用来定位。',
      },
      unit: { type: 'string', description: '录制已结束、只能读 rec-<unit>.jsonl.last 时提供。' },
      maxBody: {
        type: 'integer',
        description: `入参 / 出参各自最多返回的字符数（默认 ${String(DETAIL_MAX_BYTES)}，0 = 不限）。`,
      },
    },
    additionalProperties: false,
  },
  output: OUTPUT,
  async execute(raw: unknown, exec: DshToolRunContext, runtime: RecordDetailToolRuntime) {
    const { ctx, store, record } = runtime;
    const { root } = await workspaceOf(ctx, exec);
    const artifactsDir = artifactsDirOf(root);
    const wire = wireOf(ctx);
    requireBridge(wire, '读取详情');
    const args = recordOf(raw);
    const unit = asText(args['unit']);
    const askedKey = asText(args['key']).trim();
    const rawIndex = args['index'];
    const index = typeof rawIndex === 'number' && Number.isFinite(rawIndex) ? Math.floor(rawIndex) : null;
    const rawAt = args['at'];
    let at = typeof rawAt === 'number' && Number.isFinite(rawAt) ? Math.floor(rawAt) : null;
    const rawMax = args['maxBody'];
    const maxBytes =
      typeof rawMax === 'number' && Number.isFinite(rawMax) && rawMax >= 0 ? Math.floor(rawMax) : DETAIL_MAX_BYTES;
    const sessionId = sessionIdOf(exec) ?? '';
    const held = store.live(now());
    if (held !== null) {
      const refusal = recordRefusalOf(held, 'read', sessionId);
      if (refusal !== null) moveOrThrow({ ok: false, code: refusal }, held);
    }
    const file =
      held !== null ? held.captureFile : unit === '' ? '' : lastCaptureFileOf(captureFileOf(artifactsDir, unit));
    if (file === '') {
      throw new Error(
        `本次录制已不存在（已结束、已过期，或不属于当前会话）。提供 unit（从取证目录的 artifacts/<工作区>-<hash>/ 读取 rec-<unit>.jsonl.last），或重新调用 ${DIY_RECORD_PREPARE_TOOL} 开始一场。`,
      );
    }
    let key = askedKey;
    let page: RecordPageRead | null = null;
    if (key === '') {
      if (index === null) throw new Error('缺少定位参数：提供 key（清单中该条的 key）或 index（清单中的序号）。');
      if (held === null) {
        throw new Error('录制结束后只能使用 key：index 是该场清单中的序号，本场清单已清除。');
      }
      page = recordPageOf(
        (await actBrowser(wire, BROWSER_RECORD_SESSION, recordEval(RECORD_READ_SCRIPT, record))).payload,
      );
      const bundle = recordCaptureOf(ctx).bundleOf(captureReadOf(file), page, held);
      const row = bundle.rows[index];
      if (row === undefined) {
        throw new Error(
          `本段清单中没有第 ${String(index)} 条（共 ${String(bundle.rows.length)} 条）。先调用 ${DIY_RECORD_READ_TOOL} 获取最新清单。`,
        );
      }
      key = row.key;
      at = at ?? row.at;
      if (key === '') {
        const only = hookCallOf(page, `${row.method} ${row.url}`);
        if (only !== null) return detailOfCall(only, maxBytes);
      }
    }
    const candidates = pickAllOf(recordCaptureOf(ctx).entriesOf(captureLinesWithKeyOf(file, key)), key);
    const fromCapture = pickOf(candidates, key, at);
    if (fromCapture !== null) {
      return detailOfEntry(fromCapture, maxBytes, candidates.length);
    }
    const over = held === null || held.phase === 'finished';
    const livePage =
      page !== null || over
        ? page
        : recordPageOf((await actBrowser(wire, BROWSER_RECORD_SESSION, recordEval(RECORD_READ_SCRIPT, record))).payload);
    const call = livePage === null ? null : hookCallOf(livePage, key);
    if (call !== null) return detailOfCall(call, maxBytes);
    return plainJson({
      ok: true,
      found: false,
      key,
      text: renderRecordDetail({
        found: false,
        where: '',
        method: '',
        url: '',
        status: 0,
        ct: '',
        at: 0,
        request: '',
        response: '',
        headers: '',
        requestFullSize: 0,
        responseFullSize: 0,
        requestSizeExact: false,
        responseSizeExact: false,
        ambiguous: 0,
        source: '',
        maxBytes,
        note: over
          ? `「${key}」不在本场录制的快照原文（${file}）中。本场录制已结束，页面已关闭，无法从页面钩子读取。`
          : `「${key}」既不在本场录制的快照原文（${file}）中，也不在该页面的钩子记录中。`,
      }),
    });
  },
};

export function recordDetailToolOf(
  ctx: DshHostContext,
  store: RecordStore,
  record: RecordSession,
): DshToolDefinition {
  return panelsToolDefinitionOf(recordDetailToolDescriptor, { ctx, store, record });
}
