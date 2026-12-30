import { join } from 'node:path';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import { quoteShellArg } from '@dsh-workbench/shared/host-internal/platform';
import { noWrite, seamOf } from '@dsh-workbench/shared/host-internal/seam';
import { moduleFactOf } from '@/shared/api/host/publish/publish-readiness';
import { toolchainArgvOf } from '@/shared/api/host/diy/diy-toolchain';
import { GATE_COMMANDS, type GatePassStore } from '../diy/diy-gate';
import { gatePassKeyOf, gatePassProblemOf, commandsDigestOf } from '@/shared/api/host/diy/diy-gate-pass';
import { gateCredentialSwitch, type GateCredentialSwitch } from '@/shared/api/host/workbench/gate-switch';
import {
  publishAuthorOf,
  publishRequestOf,
  releaseArgvOf,
  type PublishAuthorHint,
  type PublishPreviewOf,
} from './publish-request';
import { DIY_PUBLISH_TOOL } from '../../unit';
import { releaseCliResultOf, releaseCliTailOf, type ReleaseCliNeeds } from './release-cli-result';
import { toolchainIn } from '@/shared/api/host/diy/diy-toolchain';

export const PREFLIGHT_TIMEOUT_MS = 5 * 60 * 1000;

const PROBE_TIMEOUT_MS = 20 * 1000;

const supported = new Map<string, true>();

function supportedKeyOf(bin: string, stampOf: (bin: string) => string): string {
  return [bin, process.env['PATH'] ?? '', process.env['DSH_WB_TOOLCHAIN'] ?? '', stampOf(bin)].join('\u0000');
}

export function resetSupportedCache(): void {
  supported.clear();
}

export interface PublishPreflightDeps {
  readonly gates: GatePassStore;
  readonly root: (workspace: string | undefined, session?: string | undefined) => string | null;
  readonly previewOf: PublishPreviewOf;
  readonly inferredAuthorOf: PublishAuthorHint;
  readonly gateSwitch?: () => GateCredentialSwitch;
  readonly toolchainStampOf?: ((bin: string) => string) | undefined;
}

export interface PublishPreflightAsk {
  readonly workspace?: string | undefined;
  readonly session?: string | undefined;
  readonly unit: string;
  readonly arguments?: unknown;
}

export type PublishPreflight = (ask: PublishPreflightAsk) => Promise<string | undefined>;


function reasonOf(why: string, unit: string, extra: readonly string[] = []): string {
  return [
    `发布前检查未通过，这次发布没有发起审批：${why.trim()}`,
    ...extra,
    `处理后重新调用 ${DIY_PUBLISH_TOOL}（unit=${unit}）。`,
  ].join('\n');
}

function needsExtraOf(needs: ReleaseCliNeeds): readonly string[] {
  if (needs.step === 'changelog') return ['这次调用带上 changelogNote（一行一条）。'];
  if (needs.step === 'license') return ['这次调用带上 license（例如 MIT）。'];
  if (needs.command === '' || needs.text.includes(needs.command)) return [];
  return [`命令：${needs.command}`];
}

async function preflightSupported(
  seam: Seam,
  bin: string,
  root: string,
  stampOf: (bin: string) => string,
): Promise<boolean> {
  const key = supportedKeyOf(bin, stampOf);
  if (supported.has(key)) return true;
  const probe = await seam.run({
    command: [...toolchainArgvOf(bin), 'release', '--help'].map(quoteShellArg).join(' '),
    intent: noWrite(),
    workdir: root,
    timeoutMs: PROBE_TIMEOUT_MS,
  });
  const found = `${probe.stdout}\n${probe.stderr}`.includes('--preflight');
  if (found) supported.set(key, true);
  return found;
}


async function preflight(
  ctx: DshHostContext,
  deps: PublishPreflightDeps,
  ask: PublishPreflightAsk,
): Promise<string | undefined> {
  const root = deps.root(ask.workspace, ask.session);
  if (root === null) return reasonOf('读不到这条会话的登记工作区。先在左栏选中这个项目。', ask.unit);
  const fact = moduleFactOf(root, ask.unit);
  if (fact === null) {
    return reasonOf(
      `当前工作区里没有模块「${ask.unit}」。先用 workbench_diy_status 确认工作区与模块标识。`,
      ask.unit,
    );
  }
  const seam = seamOf(ctx);
  if (seam === undefined) return reasonOf('本机没有 shell 服务，无法发布。', ask.unit);
  const located = toolchainIn(root, [fact.dir]);
  if (located === null) {
    return reasonOf(
      `当前工作区没有 dsh-wb-module（${join(root, 'node_modules')} 下不存在）。先执行 pnpm install。`,
      ask.unit,
    );
  }
  const bin = located.bin;
  const requestResult = publishRequestOf(ask.arguments);
  if (!requestResult.ok) return reasonOf(requestResult.problem, ask.unit);
  const request = requestResult.request;
  if (request.verify || request.refresh) return undefined;
  if (request.target === '') {
    return reasonOf(
      '先确定 target（team / tarball / git / market / local），带上它重试；status 的「坐标」给的就是这一行。',
      ask.unit,
    );
  }
  if (request.target === 'market' && request.source === '') {
    return reasonOf(
      '先确定 market 的 source（模块来源 id）：status 的「坐标 / 可发布的来源」给出了它；不猜来源。',
      ask.unit,
    );
  }
  const scope = { workspace: root, unit: ask.unit, name: fact.name };
  if ((deps.gateSwitch ?? gateCredentialSwitch)().enabled) {
    const passProblem = gatePassProblemOf(
      deps.gates.get(gatePassKeyOf(scope)),
      { ...scope, root: fact.dir, commands: commandsDigestOf(GATE_COMMANDS) },
      Date.now(),
    );
    if (passProblem !== undefined) return reasonOf(passProblem, ask.unit);
  }
  if (!(await preflightSupported(seam, bin, root, deps.toolchainStampOf ?? (() => '')))) return undefined;
  const author = await publishAuthorOf(request, deps.previewOf, deps.inferredAuthorOf, root, ask.unit);
  const argv = releaseArgvOf(bin, fact.dir, request, author, 'preflight');
  const result = await seam.run({
    command: argv.map(quoteShellArg).join(' '),
    intent: noWrite(),
    workdir: root,
    timeoutMs: PREFLIGHT_TIMEOUT_MS,
    env: { GIT_OPTIONAL_LOCKS: '0' },
  });
  const parsed = releaseCliResultOf(result);
  if (parsed.kind === 'done') return undefined;
  if (parsed.kind === 'needs-user' && parsed.needs.text !== '') {
    return reasonOf(parsed.needs.text, ask.unit, needsExtraOf(parsed.needs));
  }
  const tail = releaseCliTailOf(parsed, 3);
  return reasonOf(
    `命令退出码 ${String(parsed.exitCode)}${tail === '' ? '' : `：${tail}`}`,
    ask.unit,
  );
}

export function createPublishPreflight(ctx: DshHostContext, deps: PublishPreflightDeps): PublishPreflight {
  return (ask) => preflight(ctx, deps, ask);
}
