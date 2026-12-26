import { panelsToolDefinitionOf, toolRegistryOf } from '../tools/tool-registry-guard';
import { RECORD_READ_PARAMS, RECORD_STOP_PARAMS } from './diy-record-params';
import type { DshHostContext, DshToolRunContext } from '@dsh-workbench/shared/host';
import type { RecordStore } from '@dsh-workbench/shared/host';
import { sessionIdOf } from '@dsh-workbench/shared/host';
import { BROWSER_RECORD_SESSION } from '@dsh-workbench/shared/host';
import { asRecord, asText, OUTPUT, plainJson } from '../diy/diy-context';
import { holdNotice, noticeMessage } from '@/shared/api/host/diy/diy-debug-act';
import type { HeldNotices } from '@/shared/api/host/diy/held-notices';
import { actBrowser } from '../diy-browser/diy-browser-act';
import { doorOf, stopPageOf } from './diy-record-door';
import { recordDetailToolDescriptor } from './diy-record-detail-tool';
import { createLiveCaptures, type LiveCaptures } from '@/shared/api/host/diy/diy-capture-live';
import { armRecordPage } from './diy-record';
import { browserRowsOf } from '@/shared/api/host/workbench/runtime-surface';
import { RECORD_READ_SCRIPT } from './diy-record-read-scripts';
import {
  bodyMissingOf,
  filterTextOf,
  probeCommandOf,
  recordPageOf,
  type RecordPageRead,
  recordReadNextTextOf,
  renderRecordRead,
} from './diy-record-text';
import { materialsOf, materialsTextOf } from './diy-record-materials';
import { createRecordSession, recordEval, saveSnapFile, snapViewOf, type RecordSession } from './diy-record-tab';
import { readFormSnap } from '@/shared/api/host/diy/diy-form-file';
import { RECORD_FLOW_ID, type RecordFlowPort } from './record-flow-port';
import {
  DIY_RECORD_DETAIL_TOOL,
  DIY_RECORD_PREPARE_TOOL,
  DIY_RECORD_READ_TOOL,
  DIY_RECORD_STOP_TOOL,
  DIY_STEP_TOOL,
} from '../../unit';
import {
  POLL_MS,
  WAIT_CAP_MS,
  bundleOf,
  captureReadOf,
  keepCaptureOf,
  lastCaptureFileOf,
  pauseFor,
  releaseQuietly,
  waitOf,
} from './diy-record';
import type { PanelsToolDescriptor } from '../tools/tool-descriptor';
import { recordPrepareToolDescriptor, writeFlowOf, type RecordToolRuntime } from './diy-record-prepare-tool';

export type { RecordToolRuntime } from './diy-record-prepare-tool';

function snapOfPage(page: ReturnType<typeof recordPageOf>, captureFile: string): RecordPageRead['snap'] {
  return page.snap ?? snapViewOf(readFormSnap(captureFile));
}

export const recordToolDescriptors: readonly PanelsToolDescriptor<RecordToolRuntime>[] = [
  recordPrepareToolDescriptor,
  {
    name: DIY_RECORD_READ_TOOL,
    writes: false,
    description:
      '读取本段录制到的请求（用户按「结束录制」后使用）。尚未开始或钩子未装时说明原因，不误报没有请求。',
    parameters: RECORD_READ_PARAMS,
    output: OUTPUT,
    async execute(raw: unknown, exec: DshToolRunContext, runtime: RecordToolRuntime) {
      const { ctx, store, record, flow, notices, segments } = runtime;
      const { seam, wire, sessionId, held, command } = doorOf(
        ctx,
        store,
        exec,
        '本机没有 shell 服务，无法读取录制',
      );
      const budget = waitOf(asRecord(raw)['waitMs']);
      const opened = budget === 0 ? 0 : Date.now();
      const deadline = opened + budget;
      const sync = (page: ReturnType<typeof recordPageOf>) => {
        if (page.ok && page.phase === 'recording' && page.t0 !== null) {
          if (store.live(Date.now())?.phase === 'armed') store.started(sessionId, page.t0, Date.now());
        }
        if (page.ok && page.phase === 'finished' && page.t1 !== null) {
          if (store.live(Date.now())?.phase === 'armed' && page.t0 !== null) {
            store.started(sessionId, page.t0, Date.now());
          }
          if (store.live(Date.now())?.phase === 'recording') store.finished(sessionId, page.t1, Date.now());
        }
      };
      const over = held.phase === 'finished';
      if (!over) await armRecordPage(seam, command, BROWSER_RECORD_SESSION, wire, {}, record);
      let step = await actBrowser(
        seam,
        command,
        BROWSER_RECORD_SESSION,
        recordEval(RECORD_READ_SCRIPT, record),
        undefined,
        wire,
      );
      let page = recordPageOf(step.payload);
      const stepOk = step.ok;
      sync(page);
      while (budget > 0 && page.phase !== 'finished' && Date.now() < deadline) {
        await pauseFor(Math.min(POLL_MS, Math.max(0, deadline - Date.now())));
        step = await actBrowser(
          seam,
          command,
          BROWSER_RECORD_SESSION,
          recordEval(RECORD_READ_SCRIPT, record),
          undefined,
          wire,
        );
        const next = recordPageOf(step.payload);
        if (next.ok) page = next;
        sync(page);
      }
      const timedOut = !over && budget > 0 && page.phase !== 'finished';
      const waitedMs = opened === 0 ? 0 : Date.now() - opened;
      if (timedOut) {
        const waited = String(Math.round(budget / 1000));
        holdNotice(
          sessionId,
          noticeMessage(
            `这一段录制尚未结束（已等待约 ${waited} 秒）。用户按「结束录制」后再调用 read。`,
            `工作台 DIY：录制尚未结束（已等待约 ${waited} 秒）`,
          ),
          notices,
        );
      }
      const state = store.live(Date.now()) ?? held;
      const capture = captureReadOf(state.captureFile);
      const bundle = bundleOf(capture, page, state, browserRowsOf(ctx));
      const hookCaught = page.calls.length;
      const nav = page.href !== '' && page.here !== '' && page.href !== page.here;
      const noBody = bodyMissingOf(bundle.merged);
      const materials = materialsOf(bundle.merged, snapOfPage(page, held.captureFile), state.expect);
      const readText = renderRecordRead({
        phase: stepOk ? (page.ok ? page.phase : state.phase) : state.phase,
        armed: over ? true : stepOk ? page.ok : true,
        hookCaught,
        rows: bundle.rows,
        merged: bundle.merged.length,
        capturedLines: bundle.entries.length,
        capturedInSegment: bundle.inside.length,
        capturedOutside: bundle.outside,
        capturedTotalLines: capture.totalLines,
        capturedTruncated: capture.truncated,
        capturedTailLimit: capture.tailLimit,
        dropped: page.dropped,
        nav,
        filter: filterTextOf(state.expect),
        captureRound: bundle.capture.round,
        shots: state.shotsSeen,
      });
      const note = over
        ? ['用户按「结束录制」后已停止采集，录制窗口暂时保留（结束时关闭）。下面是捕获文件中该段的清单。']
        : [];
      let atStep = writeFlowOf(flow, sessionId);
      if (flow !== undefined && over && atStep !== null) {
        if (atStep.id === 'record' || atStep.id === 'supplement') {
          await flow.advance(sessionId, { rows: bundle.rows }).catch(() => undefined);
          atStep = writeFlowOf(flow, sessionId);
        }
      }
      const nextStep = recordReadNextTextOf(atStep, over, materials.missing);
      const said = stepOk
        ? [readText, ...materialsTextOf(materials), nextStep, timedOut ? `仍在录制。等用户按「结束录制」；需要等待时传入 waitMs，上限 ${String(WAIT_CAP_MS / 60000)} 分钟。` : '']
        : ['该页面已无法读取（录制窗口可能已关闭）。状态记录与捕获文件中的该段清单仍然保留：', readText];
      const text = [...note, ...said].filter((one) => one !== '').join('\n');
      return plainJson({
        ok: stepOk && page.ok,
        phase: state.phase,
        t0: state.t0,
        t1: state.t1,
        rows: bundle.rows,
        gaps: materials.missing,
        segment: segments.get(sessionId) ?? 0,
        dropped: page.dropped,
        captureLines: bundle.entries.length,
        capturedInSegment: bundle.inside.length,
        capturedOutside: bundle.outside,
        capturedTotalLines: capture.totalLines,
        capturedTruncated: capture.truncated,
        hookCaught,
        noBody,
        nav,
        waitedMs,
        timedOut,
        text,
      });
    },
  },
  recordDetailToolDescriptor,
  {
    name: DIY_RECORD_STOP_TOOL,
    writes: false,
    description:
      '结束整场：移除录制条、停止捕获、关闭标签页、清除状态。只在「完成」步可用。' +
      '材料不全不会结束，返回列出缺口；补不齐才传 force 与 forceWhy。',
    parameters: RECORD_STOP_PARAMS,
    output: OUTPUT,
    async execute(raw: unknown, exec: DshToolRunContext, runtime: RecordToolRuntime) {
      const { ctx, store, live, record, flow, segments } = runtime;
      const session = sessionIdOf(exec) ?? '';
      const atStep = writeFlowOf(flow, session);
      if (atStep !== null && atStep.id !== 'finish') {
        const title = atStep.title ?? atStep.id;
        const hint =
          atStep.id === 'scan'
            ? `先用 ${DIY_STEP_TOOL} 提交录制结果检查（needsSupplement / gaps）并推进流程，再到「完成」结束整场。`
            : atStep.id === 'supplement'
              ? `要补录就等上一段结束后调用 ${DIY_RECORD_PREPARE_TOOL} 开始下一段，用户操作后再调 ${DIY_RECORD_READ_TOOL} 读取并推进。`
              : `让用户完成操作后调用 ${DIY_RECORD_READ_TOOL} 读取清单并推进流程；要补录或重录再调 ${DIY_RECORD_PREPARE_TOOL}。`;
        return plainJson({
          ok: false,
          code: 'flow-step',
          text: `尚未到结束整场的步骤（当前停在「${title}」）。${hint}`,
        });
      }
      const openGaps = flow === undefined ? [] : flow.gaps(session);
      if (openGaps.length > 0 && asRecord(raw)['force'] !== true) {
        return plainJson({
          ok: false,
          code: 'gaps-open',
          text:
            `本场还有未补齐的缺口：${openGaps.join(' / ')}。当前已到「完成」步，不能再补录；` +
            '确实无法补齐时传 force: true 与 forceWhy，并把缺口如实写入交代。',
        });
      }
      const { seam, wire, sessionId, held, command } = doorOf(ctx, store, exec, '本机没有 shell 服务，无法结束录制');
      const force = asRecord(raw)['force'] === true;
      const forceWhy = asText(asRecord(raw)['forceWhy']).trim();
      const page = held.phase === 'finished' ? recordPageOf(undefined) : await stopPageOf(seam, command, wire, record);
      const capture = captureReadOf(held.captureFile);
      const bundle = bundleOf(capture, page, held, browserRowsOf(ctx));
      const hookCaught = page.calls.length;
      const hookText = page.ok ? `页面钩子 ${String(hookCaught)} 条` : '页面钩子已随窗口关闭，无法读取条数';
      const noBody = bodyMissingOf(bundle.merged);
      const materials = materialsOf(bundle.merged, snapOfPage(page, held.captureFile), held.expect);
      if (materials.missing.length > 0 && !force) {
        return plainJson({
          ok: false,
          code: 'materials-missing',
          missing: materials.missing,
          text: [
            `暂不结束：本段还缺 ${materials.missing.join(' / ')}。`,
            ...materialsTextOf(materials),
            '已到「完成」步，无法再补录；确实无法补齐时才传 force: true 与 forceWhy（写清原因，会留痕），并把缺口如实写入交代。',
          ].join('\n'),
        });
      }
      if (force && forceWhy === '') {
        return plainJson({
          ok: false,
          code: 'force-without-why',
          text: '使用 force 结束必须提供 forceWhy，说明这些材料为何无法补齐。',
        });
      }
      const snapFile = page.snap === null ? '' : await saveSnapFile(seam, command, held.captureFile, record, wire);
      const kept = keepCaptureOf(held.captureFile);
      const cleaned = await releaseQuietly({
        record,
        live,
        seam,
        command,
        session: BROWSER_RECORD_SESSION,
        url: held.url,
        captureFile: held.captureFile,
        wire,
        tab: record.tab(),
      });
      const back = false;
      store.stop(sessionId, Date.now());
      if (flow !== undefined && flow.flowOf(sessionId)?.id === RECORD_FLOW_ID) await flow.finish(sessionId);
      segments.delete(sessionId);
      const probeCommand = probeCommandOf(bundle.merged);
      const lastFile = lastCaptureFileOf(held.captureFile);
      return plainJson({
        ok: true,
        phase: 'idle',
        rows: bundle.rows,
        lastFile: kept ? lastFile : '',
        dropped: page.dropped,
        captureLines: bundle.entries.length,
        capturedInSegment: bundle.inside.length,
        capturedOutside: bundle.outside,
        hookCaught,
        noBody,
        probeCommand,
        materials: {
          writes: materials.writes.length,
          hasRequest: materials.hasRequest,
          hasResponse: materials.hasResponse,
          required: materials.snap === null ? [] : materials.snap.required,
          missing: materials.missing,
        },
        cleaned: { ...cleaned, hook: page.ok && page.unhooked },
        snapFile,
        text: [
          `录制已结束：${held.unit} 的「${held.action}」本段共 ${String(bundle.merged.length)} 条请求（${hookText}；会话捕获该段 ${String(bundle.inside.length)} 条）。`,
          ...materialsTextOf(materials),
          force ? `强制结束（${forceWhy}）。` : '',
          snapFile === '' ? '' : `表单原始 HTML 已保存到 ${snapFile}。`,
          kept
            ? `原文保留在 ${lastFile}（下一次 prepare 会清除）。要查看某一条，调用 ${DIY_RECORD_DETAIL_TOOL}：提供 unit 与 key；同一 key 跨轮会重名，同时带上清单中该行的 at 才能准确定位。`
            : '未保留原文（本场捕获文件为空，或捕获未启动）。需要某一条时，让用户从 DevTools 复制 curl。',
          bundle.capture.round === 'fail'
            ? '（会话捕获最近一轮未成功，本场可能只有页面钩子。）'
            : '',
          cleaned.tab ? '录制窗口的标签页已关闭。' : '该标签页未关闭，让用户手动关闭。',
          back ? '已把工作台切回前台。' : '未能自动切回工作台，让用户手动切换。',
          cleaned.capture ? '' : '捕获进程未完全停止（最多 15 分钟自动结束）。',
          probeCommand !== ''
            ? '本段原文可以直接写入 design.json 的 writes[].probeCommand。'
            : noBody
              ? '只有方法 / URL，无法获取请求体。先补全请求体，再写入 writes[].probeCommand。需要请求体时，让用户从 DevTools 复制 curl，或在用户页面上用 _eval 中的 fetch 发送一条同构请求（先征得用户同意）。'
              : '本段原文为空，不要写入 design.json。',
          '不要重放这段请求：没有预览模式时，写入一次即为真实写入。',
        ]
          .filter((one) => one !== '')
          .join('\n'),
      });
    },
  },
];

export function registerRecordTools(
  ctx: DshHostContext,
  store: RecordStore,
  live: LiveCaptures = createLiveCaptures(),
  record: RecordSession = createRecordSession(),
  flow?: RecordFlowPort,
  deployment: 'web' | 'desktop' = 'desktop',
  notices?: HeldNotices | undefined,
): readonly (() => void)[] {
  const tools = toolRegistryOf(ctx, '跳过录制交接工具注册');
  if (tools === undefined) return [];
  const runtime: RecordToolRuntime = {
    ctx,
    store,
    live,
    record,
    flow,
    deployment,
    notices,
    segments: new Map<string, number>(),
  };
  return recordToolDescriptors.map((descriptor) =>
    tools.register(panelsToolDefinitionOf(descriptor, runtime)),
  );
}