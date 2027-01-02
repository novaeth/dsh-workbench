import { join } from 'node:path';
import type { HostCapabilities, HostSurface } from '@dsh-workbench/shared/contract/protocol/platform';
import { recordOf, text } from '@dsh-workbench/shared/host-internal/guards';
import { dshHome } from '@dsh-workbench/shared/host-internal/data';
import { hostSurface, outputTailOf, quoteShellArg } from '@dsh-workbench/shared/host-internal/platform';
import { noWrite, type Seam } from '@dsh-workbench/shared/host-internal/seam';
import { readTokens } from '@dsh-workbench/shared/host-internal/shell';
import { RELEASE_CONTRACT } from '@dsh-workbench/shared/host-internal/unit';
import {
  DEPS_NAMES,
  depDeclarationFiles,
  isDepName,
  renderDepText,
  renderDepsText,
  surfaceCoreRoot,
} from '../diy/diy-deps';
import { modulesIn } from '../diy/diy-modules';
import { toolchainArgvOf, toolchainIn } from '../diy/diy-toolchain';
import { renderTokensText } from './diy-tokens';
import { renderTypeText, type PublicTypeMemo } from './diy-types';
import {
  TWO_FACE_ALL,
  filesOf,
  findFileOf,
  kitTypeHintOf,
  namesIn,
  refusesEvery,
  renderNameText,
  renderSurfaceText,
  scopeOf,
  wantsKit,
  wantsPrimitives,
  type SurfacePayload,
  type SurfaceQuery,
  type SurfaceScope,
} from './diy-surface-text';
import { looseRecordOrUndefined } from '@dsh-workbench/shared/host-internal/guards';

export type { SurfacePayload, SurfaceScope } from './diy-surface-text';

const SURFACE_TIMEOUT_MS = 30000;

export interface SurfaceCall {
  readonly scope: SurfaceScope;
  readonly names: readonly string[];
  readonly bucket: string;
  readonly all: boolean;
}

export interface SurfaceRequest {
  readonly scope?: string | undefined;
  readonly name?: string | undefined;
  readonly bucket?: string | undefined;
  readonly all?: boolean | undefined;
}

export interface SurfaceRuntime {
  readonly root: string;
  readonly seam: Seam | undefined;
  readonly profileDirOf: () => string | null;
  readonly typeMemo: PublicTypeMemo;
}


export interface SurfaceTokenCount {
  readonly version: string | null;
  readonly file: string;
  readonly count: number;
}

export interface SurfaceTokens {
  readonly dsw: SurfaceTokenCount | null;
  readonly wb: SurfaceTokenCount | null;
}

export interface SurfaceAnswer {
  readonly scope: SurfaceScope;
  readonly name: string;
  readonly bucket: string;
  readonly all: boolean;
  readonly text: string;
  readonly file?: string | null | undefined;
  readonly from?: 'kit' | 'primitives' | 'type' | null | undefined;
  readonly primitives?: SurfacePayload | null | undefined;
  readonly kit?: SurfacePayload | null | undefined;
  readonly deps?: readonly string[] | undefined;
  readonly files?: readonly string[] | undefined;
  readonly tokens?: SurfaceTokens | undefined;
  readonly deployment?: HostSurface['deployment'] | undefined;
  readonly runtime?: HostSurface['runtime'] | undefined;
  readonly capabilities?: HostCapabilities | undefined;
}

export function surfaceCallOf(raw: unknown): SurfaceCall {
  const args = recordOf(raw);
  return {
    scope: scopeOf(text(args['scope'])),
    names: namesIn(text(args['name'])),
    bucket: text(args['bucket']),
    all: args['all'] === true,
  };
}

const CAPABILITY_LABELS: Record<keyof HostCapabilities, string> = {
  pageDebug: 'pageDebug',
  siteExplore: 'siteExplore',
  recording: 'recording',
  browserWake: 'browserWake',
  selfUpdateCli: 'selfUpdateCli',
  safeMode: 'safeMode',
  fileManager: 'fileManager',
  moduleCommandSandbox: 'moduleCommandSandbox',
};

export function platformTextOf(facts: Pick<HostSurface, 'deployment' | 'runtime' | 'profile' | 'capabilities'>): string {
  const { capabilities } = facts;
  const capabilityLines = Object.entries(CAPABILITY_LABELS).map(
    ([key, label]) => `${label}: ${String(capabilities[key as keyof HostCapabilities])}`,
  );
  return [
    `deployment: ${facts.deployment}（${facts.runtime}；profile ${facts.profile}）`,
    '运行平台能力（不返回 OS）：',
    ...capabilityLines,
    ...(capabilities.pageDebug
      ? []
      : ['页面调试 / 日志：不提供 —— Desktop 的页面工具只走带站点地址的 read=；调试与日志两族不存在。']),
  ].join('\n');
}

export async function surfaceAnswerOf(request: SurfaceRequest, runtime: SurfaceRuntime): Promise<SurfaceAnswer> {
  const scope = scopeOf(text(request.scope));
  const names = namesIn(text(request.name));
  const name = names[0] ?? '';
  const bucket = text(request.bucket);
  const all = request.all === true;
  const root = runtime.root;
  if (scope === 'deps') {
    const coreRoot = surfaceCoreRoot();
    const type = name === '' || isDepName(name) ? null : runtime.typeMemo.fact(name, coreRoot, []);
    const body =
      name === ''
        ? renderDepsText(coreRoot)
        : type !== null
          ? renderTypeText(type)
          : renderDepText(name, coreRoot, runtime.typeMemo);
    return {
      scope,
      name,
      bucket,
      all,
      deps: DEPS_NAMES,
      files: depDeclarationFiles(coreRoot),
      text: body,
    };
  }
  if (scope === 'platform') {
    const surface = hostSurface();
    return {
      scope,
      name,
      bucket,
      all,
      deployment: surface.deployment,
      runtime: surface.runtime,
      capabilities: surface.capabilities,
      text: platformTextOf(surface),
    };
  }
  if (scope === 'tokens' || name.startsWith('--')) {
    const profile = runtime.profileDirOf();
    const dirs = [profile ?? '', join(dshHome(), 'profiles'), root, ...moduleDirsOf(root)];
    const tokens = readTokens(dirs);
    return {
      scope: 'tokens',
      name,
      bucket,
      all,
      tokens: {
        dsw: tokens.dsw === null ? null : { version: tokens.dsw.version, file: tokens.dsw.file, count: tokens.dsw.entries.length },
        wb: tokens.wb === null ? null : { version: tokens.wb.version, file: tokens.wb.file, count: tokens.wb.entries.length },
      },
      text: renderTokensText(tokens, { name, bucket, all, searched: dirs }),
    };
  }
  if (name === '' && refusesEvery(scope, all, bucket !== '')) {
    return {
      scope,
      name,
      bucket,
      all,
      file: null,
      from: null,
      primitives: null,
      kit: null,
      text: TWO_FACE_ALL,
    };
  }
  const local = toolchainIn(root, moduleDirsOf(root));
  if (local === null) {
    throw new Error(
      `当前工作区及其模块中都没有 dsh-wb-module（${join(root, 'node_modules')} 下不存在）。` +
        '在该目录执行一次 pnpm install 即可；workbench_diy_status 会说明停在哪一步',
    );
  }
  const bin = local.bin;
  const seam = runtime.seam;
  if (seam === undefined) throw new Error('本机没有 shell 服务，无法读取组件清单');
  const [primitives, kit] = await Promise.all([
    wantsPrimitives(scope) ? runSurfaceQuery(seam, bin, 'primitives', local.dir) : Promise.resolve(undefined),
    wantsKit(scope) ? runSurfaceQuery(seam, bin, 'kit', local.dir) : Promise.resolve(undefined),
  ]);
  const query: SurfaceQuery = {
    ...(primitives === undefined ? {} : { primitives }),
    ...(kit === undefined ? {} : { kit }),
  };
  const found = name === '' ? null : findFileOf(name, query);
  if (scope === 'all' && name !== '' && found === null && isDepName(name)) {
    const coreRoot = surfaceCoreRoot();
    return {
      scope,
      name,
      bucket,
      all,
      file: null,
      from: null,
      primitives: primitives ?? null,
      kit: kit ?? null,
      deps: DEPS_NAMES,
      files: depDeclarationFiles(coreRoot),
      text: renderDepText(name, coreRoot, runtime.typeMemo),
    };
  }
  if ((scope === 'all' || scope === 'kit') && name !== '' && found === null) {
    const fact = runtime.typeMemo.fact(name, surfaceCoreRoot(), Object.values(filesOf(kit ?? {})));
    if (fact !== null) {
      return {
        scope,
        name,
        bucket,
        all,
        file: fact.path,
        from: 'type',
        primitives: primitives ?? null,
        kit: kit ?? null,
        text: renderTypeText(fact),
      };
    }
  }
  const kitFiles = Object.values(filesOf(kit ?? {}));
  const hint =
    found !== null && found.from === 'kit' ? kitTypeHintOf(found.file, name, surfaceCoreRoot(), kitFiles, runtime.typeMemo) : '';
  const body =
    name === '' ? renderSurfaceText(query, { scope, all, bucket }) : renderNameText(name, found, query, hint);
  return {
    scope,
    name,
    bucket,
    all,
    file: found?.file ?? null,
    from: found?.from ?? null,
    primitives: primitives ?? null,
    kit: kit ?? null,
    text: body,
  };
}

function moduleDirsOf(root: string): readonly string[] {
  return modulesIn(root).map((one) => one.dir);
}




function queryCommandOf(bin: string, only: 'kit' | 'primitives'): string {
  const head = toolchainArgvOf(bin).map((one) => quoteShellArg(one)).join(' ');
  return `${head} check --only ${only} --json`;
}

async function runSurfaceQuery(
  seam: Seam,
  bin: string,
  only: 'kit' | 'primitives',
  root: string,
  fallbackBin?: string,
): Promise<SurfacePayload> {
  const result = await seam.run({
    command: queryCommandOf(bin, only),
    intent: noWrite(),
    workdir: root,
    timeoutMs: SURFACE_TIMEOUT_MS,
  });
  const parsed = jsonOf(result.stdout);
  if (parsed !== null) return withoutProblems(parsed);
  const retry = fallbackBin === undefined || fallbackBin === bin ? undefined : fallbackBin;
  if (retry !== undefined) {
    const second = await seam.run({
      command: queryCommandOf(retry, only),
      intent: noWrite(),
      workdir: root,
      timeoutMs: SURFACE_TIMEOUT_MS,
    });
    const secondParsed = jsonOf(second.stdout);
    if (secondParsed !== null) return withoutProblems(secondParsed);
  }
  if (result.exitCode !== 0) {
    const tail = outputTailOf(`${result.stderr}\n${result.stdout}`, { lines: 3, joiner: ' | ', trim: 'text' });
    throw new Error(
      `工具链的 \`check --only ${only} --json\` 未成功（exit ${String(result.exitCode)}）—— ` +
        `这不是工具链坏了，是工作区里有模块过不了判据，所以连清单也没打出来${tail === '' ? '' : `：${tail}`}`,
    );
  }
  throw new Error(
    `工具链的 \`check --only ${only} --json\` 没回 JSON：${outputTailOf(result.stdout, { lines: 2, joiner: ' | ', trim: 'text' })}` +
      (retry === undefined
        ? ` —— 这份工具链可能太旧（没有 --json）：在 ${root} 里把 @dsh-workbench/module-tools 升到 >=${RELEASE_CONTRACT.minimumToolchain}（pnpm install）`
        : ' —— 连跑着的那份工作台自带的工具链也没回 JSON，这条得问人'),
  );
}

function jsonOf(stdout: string): SurfacePayload | null {
  try {
    const parsed: unknown = JSON.parse(stdout);
    return looseRecordOrUndefined(parsed) === undefined ? null : (parsed as SurfacePayload);
  } catch {
    return null;
  }
}

function withoutProblems(payload: SurfacePayload): SurfacePayload {
  const rest: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (key !== 'problems') rest[key] = value;
  }
  return rest;
}
