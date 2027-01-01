import { requireBridge } from '../diy-browser/browser-door';
import type { DshHostContext, DshToolRunContext } from '@dsh-workbench/shared/host-internal/dsh';
import type { RecordExpect, RecordStore } from '@dsh-workbench/shared/host-internal/diy';
import type { ApprovalCall, Parsed } from '@dsh-workbench/shared/host-internal/unit';
import { BROWSER_RECORD_SESSION } from '@dsh-workbench/shared/host-internal/data';
import { recordRefusalOf } from '@dsh-workbench/shared/host-internal/diy';
import { ok, refuse, sessionIdOf } from '@dsh-workbench/shared/host-internal/unit';
import { now as clockNow } from '@dsh-workbench/shared/host-internal/runtime';
import type { HeldNotices } from '@/shared/api/host/diy/held-notices';
import { artifactsDirOf } from '@/shared/api/host/diy/diy-artifacts';
import { readDesignOfModule } from '@/shared/api/host/diy/diy-modules';
import type { LiveCaptures } from '@/shared/api/host/diy/diy-capture-live';
import { browserRowsOf } from '@/shared/api/host/workbench/runtime-surface';
import { unitsOf, workspaceOf } from '../diy/diy-units';
import { DIY_OUTPUT as OUTPUT, plainJson } from '../tools/tool-output';
import { text as asText } from '@dsh-workbench/shared/host-internal/guards';
import { wireOf } from '../diy-browser/diy-browser';
import { openRecordWithRetryOf } from './diy-record-open';
import { armRecordPage, bringBackWorkbench, closeLeftoverTabOf, frontAppNow, raiseBrowserNow, rememberWorkbenchApp } from './diy-record';
import { recordPageOf } from './diy-record-page-protocol';
import { armFailureText, moveOrThrow, recordRefusalText, recordSegmentCapTextOf, recordStepRefusalText, recordTalkOf } from './diy-record-text';
import { netFactsOf } from './diy-record-materials';
import type { RecordSession } from './diy-record-tab';
import { watchRecordFinish } from './diy-record-watch';
import { RECORD_FLOW_ID, RECORD_SEGMENT_CAP, type RecordFlowPort } from './record-flow-port';
import { DIY_RECORD_PREPARE_TOOL, DIY_RECORD_READ_TOOL, DIY_RECORD_STOP_TOOL, DIY_STEP_TOOL } from '../../unit';
import { captureFileOf, foreignDomainText, releaseQuietly, startRecordCapture } from './diy-record';
import { RECORD_PREPARE_PARAMS } from './diy-record-params';
import { recordOf } from '@dsh-workbench/shared/host-internal/guards';
import { argumentTextOf } from '../tools/tool-params';
import type { PanelsToolApprovalDeps, PanelsToolDescriptor } from '../tools/tool-descriptor';
import { argsOf, askOf, headlineOf, pair } from '../approval/approval';

function recordPrepareParse(raw: unknown): Parsed<unknown> {
  return argumentTextOf(recordOf(raw), 'url') === ''
    ? refuse(
        '需要该页面的 url（用户访问系统的入口）。先用 workbench_diy_recon 探测，或询问用户通常在哪里查看；不要猜测站点。',
      )
    : ok(raw);
}

export function writeFlowOf(
  flow: RecordFlowPort | undefined,
  session: string,
): { readonly id: string; readonly title?: string | undefined } | null {
  if (flow === undefined || flow.flowOf(session)?.id !== RECORD_FLOW_ID) return null;
  return flow.stepOf(session);
}

function recordPreparePrecheck(call: ApprovalCall, deps: PanelsToolApprovalDeps): string | undefined {
  if (deps.planStepOf !== undefined && call.session !== undefined) {
    const step = deps.planStepOf(call.session);
    if (step !== null) {
      const refusal = recordStepRefusalText(step);
      if (refusal !== null) return refusal;
    }
  }
  if (deps.recording !== undefined) {
    const held = deps.recording();
    const refusal = recordRefusalOf(held, 'start', call.session ?? '');
    if (refusal !== null) return recordRefusalText(refusal, held ?? undefined);
  }
  const probes = deps.probes;
  if (probes?.recordUrlDenyOf === undefined) return undefined;
  const raw = recordOf(call.arguments);
  return probes.recordUrlDenyOf({
    unit: asText(raw['unit']) || 'page',
    url: asText(raw['url']),
    ...(call.workspace === undefined ? {} : { workspace: call.workspace }),
    ...(call.session === undefined ? {} : { session: call.session }),
  });
}

function recordPrepareApproval(call: ApprovalCall) {
  const raw = argsOf(call);
  const asked = typeof raw['url'] === 'string' ? raw['url'].replace(/\s+/g, ' ').trim() : '';
  const act = typeof raw['doing'] === 'string' ? raw['doing'].replace(/\s+/g, ' ').trim() : '';
  const question = pair(
    '工作台要在下列站点录制一次真实写入并保存请求原文，允许吗？',
    'The workbench records one real write on the site below and saves the raw requests. Allow?',
  );
  return askOf(
    `${DIY_RECORD_PREPARE_TOOL} opens a browser window in front of ${asked} to record one real write` +
      (act === '' ? '' : ` (${act})`),
    question,
    question,
    headlineOf('录制一次写入', 'Record one write'),
  );
}


export interface RecordToolRuntime {
  readonly ctx: DshHostContext;
  readonly store: RecordStore;
  readonly live: LiveCaptures;
  readonly record: RecordSession;
  readonly flow: RecordFlowPort | undefined;
  readonly deployment: 'web' | 'desktop';
  readonly notices: HeldNotices;
  readonly segments: Map<string, number>;
}


export const recordPrepareToolDescriptor: PanelsToolDescriptor<RecordToolRuntime> = {
  name: DIY_RECORD_PREPARE_TOOL,
  writes: true,
  description:
    '打开置前的浏览器窗口录制一次真实写入（需批准）；同一时刻只允许一场。' +
    `上一段结束后再次调用开始下一段，不用先调 ${DIY_RECORD_STOP_TOOL}；用 ${DIY_RECORD_READ_TOOL} 读本段，` +
    `整场只在「完成」步调 ${DIY_RECORD_STOP_TOOL}。录制条的「截图」无需批准。`,
  parameters: RECORD_PREPARE_PARAMS,
  output: OUTPUT,
  parse: recordPrepareParse,
  precheck: recordPreparePrecheck,
  approval: recordPrepareApproval,
  async execute(raw: unknown, exec: DshToolRunContext, runtime: RecordToolRuntime) {
    const { ctx, store, live, record, flow, deployment, notices, segments } = runtime;
    const sessionId = sessionIdOf(exec) ?? '';
    const activeFlow = flow?.flowOf(sessionId) ?? null;
    if (activeFlow !== null && activeFlow.id !== RECORD_FLOW_ID) {
      throw new Error(`当前有别的 DIY 流程在运行（${activeFlow.id}）；先调用 ${DIY_STEP_TOOL}（cancel: true，附 reason）终止它，再开始录制。`);
    }
    const atStep = writeFlowOf(flow, sessionId);
    if (atStep !== null) {
      const refusal = recordStepRefusalText(atStep);
      if (refusal !== null) throw new Error(refusal);
    }
    let used = segments.get(sessionId) ?? 0;
    if (atStep !== null && used >= RECORD_SEGMENT_CAP) {
      throw new Error(recordSegmentCapTextOf(atStep, RECORD_SEGMENT_CAP));
    }
    const { root } = await workspaceOf(ctx, exec);
    const artifactsDir = artifactsDirOf(root);
    const args = recordOf(raw);
    const asked = asText(args['unit']);
    const { units } = unitsOf(ctx, root);
    const unit = asked !== '' ? asked : 'page';
    const found = units.find((one) => one.unit === unit);
    const url = asText(args['url']);
    const foreign =
      found === undefined || found.dir === '' ? '' : foreignDomainText(readDesignOfModule(found.dir), url);
    if (foreign !== '') throw new Error(foreign);
    const doing = asText(args['doing']) || '操作';
    const rawExpect = recordOf(args['expect']);
    const method = asText(rawExpect['method']).toUpperCase();
    const urlContains = asText(rawExpect['urlContains']);
    const expect: RecordExpect | null = method === '' && urlContains === '' ? null : { method, urlContains };
    const wire = wireOf(ctx);
    requireBridge(wire, '打开录制窗口');
    let held = store.live(clockNow());
    const captureFile = captureFileOf(artifactsDir, unit);
    if (held !== null && held.phase === 'finished') {
      store.stop(sessionId, clockNow());
      held = null;
    }
    moveOrThrow(
      store.begin({
        sessionId,
        workspace: root,
        unit,
        name: found?.name ?? unit,
        url,
        title: '',
        action: doing,
        expect,
        captureFile,
        now: clockNow(),
      }),
      held,
    );
    if (flow === undefined ? held === null : flow.flowOf(sessionId) === null) {
      segments.delete(sessionId);
      flow?.start(sessionId);
      used = 0;
    }

    rememberWorkbenchApp(record, await frontAppNow(ctx));
    await closeLeftoverTabOf(record, wire, url);
    try {
      const opened = await openRecordWithRetryOf({
        record,
        live,
        session: BROWSER_RECORD_SESSION,
        url,
        captureFile,
        tab: record.tab(),
        wire,
      });
      if (!opened.ok) throw new Error(opened.why);
      if (opened.page !== undefined) record.remember(opened.page, url);
      await raiseBrowserNow(ctx);

      const armed = await armRecordPage(wire, BROWSER_RECORD_SESSION, { reset: true }, record);
      const page = recordPageOf(armed.step.payload);
      const net = netFactsOf(armed.step.payload);
      if (armed.step.ok && page.ok && net !== undefined && !net.ready) {
        throw new Error(
          `录制条已注入，但页面未就绪（第 ${String(armed.part)}/${String(armed.parts)} 段均返回 ok；` +
            `录制条${net.bar ? '在' : '不在'} · href=${net.href || '?'} · title=${net.title || '?'}）。` +
            '通常是注入期间页面再次跳转：重新调用 prepare 一般可恢复；仍然失败就把这段交给维护者。',
        );
      }
      if (!armed.step.ok || !page.ok) {
        throw new Error(
          armFailureText({
            raw: armed.step.stderr || armed.step.stdout,
            code: page.code,
            part: armed.part,
            parts: armed.parts,
          }),
        );
      }
      live.stop(captureFile);
      const capture = await startRecordCapture(
        wire,
        BROWSER_RECORD_SESSION,
        captureFile,
        live,
        browserRowsOf(ctx),
      );
      record.watch(
        watchRecordFinish({ ctx, live, record, sessionId, store, url, captureFile, wire, deployment, held: notices }),
      );
      const talk = recordTalkOf();
      segments.set(sessionId, used + 1);
      return plainJson({
        workspace: root,
        ok: true,
        wrote: false,
        phase: page.phase,
        site: url,
        session: BROWSER_RECORD_SESSION,
        window: opened.reused ? 'reused' : 'opened',
        segment: used + 1,
        capture,
        captureFile,
        size: page.calls.length,
        talk,
        text: capture
          ? `${talk}（上一段已结束，这是新的一段）· 第 ${String(used + 1)} 段`
          : `${talk}（捕获未启动，本次只有页面钩子）`,
      });
    } catch (error) {
      await releaseQuietly({ record, live, session: BROWSER_RECORD_SESSION, url, captureFile, tab: record.tab() });
      await bringBackWorkbench(ctx, record, deployment);
      store.stop(sessionId, clockNow());
      throw error;
    }
  },
};
