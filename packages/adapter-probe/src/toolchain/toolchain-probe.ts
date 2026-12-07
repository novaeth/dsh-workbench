import { productWrite, quoteShellArg, type Seam, workbenchRoot } from '@dsh-workbench/shared/host';
import { existsSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { homedir } from 'node:os';
import {
  desktopBundledBins,
  desktopNodeExecutable,
  desktopPnpmPath,
  desktopPnpmVersion,
  desktopResourcesDir,
  desktopRuntimeEnv,
} from '../runtime/desktop-runtime.js';
import { hostSurface } from '../runtime/platform.js';
import { localPnpmCommand } from './toolchain.js';

const LOCAL_PROBE_TIMEOUT_MS = 10_000;

const VERSION_FLAGS = '--config.manage-package-manager-versions=false';

interface ProbeLine {
  readonly label: string;
  readonly line: string;
}

function pnpmCandidates(input: {
  readonly node: string;
  readonly bundled: string | undefined;
  readonly override: string | undefined;
  readonly local: string | undefined;
}): readonly ProbeLine[] {
  const out: ProbeLine[] = [];
  const add = (label: string, line: string): void => {
    if (out.some((one) => one.line === line)) return;
    out.push({ label, line });
  };
  if (input.bundled !== undefined) {
    add('Desktop 自带', `${input.node} ${quoteShellArg(input.bundled)} ${VERSION_FLAGS} --version`);
  }
  const override = input.override?.trim() ?? '';
  if (override !== '') add('本地', `${override} ${VERSION_FLAGS} --version`);
  if (input.local !== undefined) add('本地', `${quoteShellArg(input.local)} ${VERSION_FLAGS} --version`);
  add('', `pnpm ${VERSION_FLAGS} --version`);
  return out;
}

function majorOf(text: string): number {
  return Number(/^v?(\d+)/.exec(text)?.[1] ?? '0');
}

export function skippableNpmProbe(input: {
  readonly desktop: boolean;
  readonly bundledNode: string | undefined;
  readonly exists?: ((path: string) => boolean) | undefined;
}): boolean {
  if (!input.desktop || input.bundledNode === undefined) return false;
  const exists = input.exists ?? existsSync;
  return !['npm.cmd', 'npm.exe', 'npm']
    .map((name) => join(dirname(input.bundledNode as string), name))
    .some((path) => exists(path));
}

export interface ToolchainReport {
  readonly ok: boolean;
  readonly detail: string;
  readonly nodeMissing: boolean;
  readonly npmMissing: boolean;
  readonly pnpmProblem: boolean;
  readonly stalled?: boolean | undefined;
  readonly diagnostics?: readonly string[] | undefined;
  readonly hostBroken?: boolean | undefined;
  readonly pnpmUnchecked?: boolean | undefined;
}

async function toolVersion(
  seam: Seam,
  line: string,
  extra?: { readonly workdir?: string | undefined } | undefined,
): Promise<{
  ok: boolean;
  text: string;
  stalled: boolean;
  code: number | null;
  raw: string;
  sandbox: string;
}> {
  try {
    const result = await seam.run({
      command: line,
      intent: productWrite(),
      retry: 'safe',
      timeoutMs: LOCAL_PROBE_TIMEOUT_MS,
      ...(extra?.workdir === undefined ? {} : { workdir: extra.workdir }),
    });
    const text = (result.stdout || result.stderr).trim().split('\n')[0] ?? '';
    const fact = seam.facts().filter((entry) => entry.command === line).at(-1);
    const sandbox =
      fact === undefined
        ? '（无）'
        : `mode=${fact.mode} root=${fact.workspaceRoot}${fact.denial === undefined ? '' : ` denial=${fact.denial.scope}`}`;
    return {
      ok: result.exitCode === 0 && !result.timedOut,
      text,
      stalled: result.stalled,
      code: result.exitCode,
      raw: `${result.stdout ?? ''}${result.stderr ?? ''}`.trim().split('\n').slice(0, 2).join(' / '),
      sandbox,
    };
  } catch (error) {
    return { ok: false, text: '', stalled: false, code: null, raw: String(error), sandbox: '（抛错）' };
  }
}

export async function probeDesktopToolchain(seam: Seam): Promise<ToolchainReport> {
  const bundledNode = desktopNodeExecutable();
  const bundledPnpm = desktopPnpmPath();
  const bundledMajor = desktopPnpmVersion()?.split('.')[0];
  const preferBundled = bundledPnpm !== undefined && Number(bundledMajor ?? '0') >= 10;
  const nodeCommand = bundledNode === undefined ? 'node' : quoteShellArg(bundledNode);
  const localPnpm = localPnpmCommand(workbenchRoot());
  const candidates = pnpmCandidates({
    node: nodeCommand,
    bundled: preferBundled ? bundledPnpm : undefined,
    override: process.env.DSH_WB_PNPM,
    local: existsSync(localPnpm) ? localPnpm : undefined,
  });
  const path = desktopRuntimeEnv().PATH;
  const desktop = hostSurface({ proc: process }).deployment === 'desktop';
  const skipNpmProbe = skippableNpmProbe({ desktop, bundledNode });
  const empty = {
    ok: false,
    text: '',
    stalled: false,
    code: null as number | null,
    raw: '（没有可探测的 pnpm）',
    sandbox: '（跳过探测）',
  };
  const [node, npm, firstPnpm] = await Promise.all([
    toolVersion(seam, `${nodeCommand} --version`),
    skipNpmProbe
      ? Promise.resolve({ ok: false, text: '', stalled: false, code: 127, raw: 'Desktop 自带的 node 不带 npm', sandbox: '（跳过探测）' })
      : toolVersion(seam, 'npm --version'),
    candidates[0] === undefined ? Promise.resolve(empty) : toolVersion(seam, candidates[0].line),
  ]);
  const attempts: string[] = [];
  let pnpm = firstPnpm;
  let pnpmLabel = '';
  let pnpmLine = candidates[0]?.line ?? `pnpm ${VERSION_FLAGS} --version`;
  let firstOk: typeof pnpm | undefined;
  let firstOkLabel = '';
  let firstOkLine = pnpmLine;
  let silent = false;
  for (const [index, candidate] of candidates.entries()) {
    const result = index === 0 ? firstPnpm : await toolVersion(seam, candidate.line);
    attempts.push(
      `${candidate.label === '' ? 'PATH' : candidate.label}: exit=${String(result.code)} out=${result.raw.slice(0, 120) || '（空）'}`,
    );
    pnpm = result;
    pnpmLabel = candidate.label;
    pnpmLine = candidate.line;
    if (result.stalled) break;
    if (!result.ok) {
      if (result.code !== null && result.raw.trim() === '') silent = true;
      continue;
    }
    if (firstOk === undefined) {
      firstOk = result;
      firstOkLabel = candidate.label;
      firstOkLine = candidate.line;
    }
    if (majorOf(result.text) >= 10) {
      firstOk = result;
      firstOkLabel = candidate.label;
      firstOkLine = candidate.line;
      break;
    }
  }
  if (firstOk !== undefined) {
    pnpm = firstOk;
    pnpmLabel = firstOkLabel;
    pnpmLine = firstOkLine;
  }
  if (node.stalled || npm.stalled || pnpm.stalled) {
    return {
      ok: false,
      detail: '版本探测没有返回：node / npm / pnpm 的命令都没把结果交回来（不是没装）',
      nodeMissing: false,
      npmMissing: false,
      pnpmProblem: false,
      stalled: true,
    };
  }
  const nodeMissing = !node.ok;
  const npmMissing = !npm.ok;
  const pnpmMajor = majorOf(pnpm.text);
  const pnpmProblem = !pnpm.ok || pnpmMajor < 10;
  const pnpmUnchecked = pnpmProblem && firstOk === undefined && silent;
  const parts = [
    nodeMissing
      ? `node 跑不起来（exit=${node.code === null ? '没返回' : String(node.code)}${node.raw === '' ? '' : `：${node.raw}`}）`
      : desktop
        ? `node ${node.text}（Desktop 自带）`
        : `node ${node.text}`,
    npmMissing ? 'npm 缺（已改用 pnpm）' : `npm ${npm.text}`,
    pnpmProblem
      ? pnpm.ok
        ? `pnpm ${pnpm.text}（工坊按 10 方言）`
        : pnpmUnchecked
          ? 'pnpm 没有返回任何输出（命令已执行，判断不出能不能用）'
          : 'pnpm 缺（装不了 opencli/插件/模块库）'
      : pnpmLabel === ''
        ? `pnpm ${pnpm.text}`
        : `pnpm ${pnpm.text}（${pnpmLabel}）`,
  ];
  const control: string[] = [];
  if (nodeMissing) {
    for (const [label, file] of [
      ['direct bundled node', desktopNodeExecutable()],
      ['direct host node', process.execPath],
    ] as const) {
      if (file === undefined) {
        control.push(`control ${label}: （没有可执行文件）`);
        continue;
      }
      try {
        const out = await seam.run({
          argv: [file, '--version'],
          intent: { kind: 'host' },
          timeoutMs: 10_000,
        });
        control.push(`control ${label}: exit=${String(out.exitCode)} out=${(out.stdout || out.stderr).slice(0, 80)}`);
      } catch (error) {
        control.push(`control ${label}: 无法启动 ${String(error).slice(0, 120)}`);
      }
    }
    for (const [label, workdir] of [
      ['default', undefined],
      ['home', homedir()],
      ['cwd', process.cwd()],
    ] as const) {
      const probe = await toolVersion(seam, 'echo workbench-probe', { workdir });
      control.push(`control ${label}: exit=${String(probe.code)} out=${probe.raw.slice(0, 80) || '（空）'}`);
    }
  }
  const hostBroken = control.some((line) => line.includes('exit=3221225794'));
  const diagnostics = [
    `deployment=${desktop ? 'desktop' : 'host'} · resources=${desktopResourcesDir() ?? '（无）'} · execPath=${process.execPath}`,
    `bundled node=${bundledNode ?? '（找不到）'} · bundled pnpm=${bundledPnpm ?? '（找不到）'} · bins=${desktopBundledBins().join('|') || '（无）'}`,
    `PATH 前两段=${(path ?? '').split(delimiter).slice(0, 2).join('|') || '（空）'}`,
    `node: exit=${String(node.code)} sandbox=${node.sandbox} out=${node.raw.slice(0, 160) || '（空）'} cmd=${nodeCommand}`,
    `pnpm: exit=${String(pnpm.code)} sandbox=${pnpm.sandbox} out=${pnpm.raw.slice(0, 160) || '（空）'} cmd=${pnpmLine}`,
    ...attempts.map((line) => `pnpm 候选 ${line}`),
    `npm: exit=${String(npm.code)} sandbox=${npm.sandbox} out=${npm.raw.slice(0, 120) || '（空）'}`,
    ...control,
  ];
  const base = parts.join(' · ');
  const detail = hostBroken
    ? `宿主执行通道起不了子进程（0xC0000142 · DLL 初始化失败）——不是没装 node：${base}`
    : base;
  return { ok: !nodeMissing, detail, nodeMissing, npmMissing, pnpmProblem, diagnostics, hostBroken, pnpmUnchecked };
}
