import { epochOf } from '@dsh-workbench/shared/lib/time';
import type { UnitApplyRecord } from '@/kernel/host/unit-registry';
import { moduleBuildFacts } from '@/shared/api/host/diy/diy-facts';
import {
  shapeOf,
  type DiyModule,
  type WorkspaceShape,
  syncStateOf,
  toolchainOf,
} from '@/shared/api/host/diy/diy-modules';
import { runningVersionOf } from '@dsh-workbench/shared/host-internal/runtime';
import { clockStampOf } from '@dsh-workbench/shared/host-internal/runtime';
import { healthText, type SuiteHealth } from './diy-report-suite-health';
import { syncNotice } from './diy-report-sync-notice';

export interface ModuleStatus {
  readonly unit: string;
  readonly name: string;
  readonly dir: string;
  readonly installed: boolean;
  readonly known: boolean;
  readonly open: boolean;
  readonly artifacts: readonly { readonly path: string; readonly at: string | null }[];
  readonly stale: boolean;
  readonly outside: boolean;
  readonly health: SuiteHealth;
  readonly applied?: UnitApplyRecord | undefined;
  readonly next: string;
}

function applyReasonText(reason: string): string {
  if (reason === 'host-module') return '它由 dsh 本身加载，不是可替换的插件';
  if (reason === 'unmanaged-plugin') return '它由不在加载清单里的插件提供';
  if (reason === 'module-comparison') return '已安装的版本与正在运行的相同';
  return reason;
}

function applyText(applied: UnitApplyRecord | undefined): string | undefined {
  if (applied === undefined) return undefined;
  if (applied.state === 'applied') return `已生效（${clockStampOf(applied.at)}）`;
  if (applied.state === 'pending') return `未生效（${applyReasonText(applied.reason ?? '原因不明')}，${clockStampOf(applied.at)}）`;
  return `无法热换（${applied.reason ?? '原因不明'}）`;
}

export function statusOf(options: {
  readonly dir: string;
  readonly unit: string;
  readonly name: string;
  readonly installed: boolean;
  readonly known: boolean;
  readonly open: boolean;
  readonly health: SuiteHealth;
  readonly mountedAt?: number | undefined;
  readonly applied?: UnitApplyRecord | undefined;
  readonly gateAt?: number | undefined;
  readonly releaseAt?: number | undefined;
}): ModuleStatus {
  const { dir, unit, name, installed, known, open, health, applied } = options;
  const facts = moduleBuildFacts(dir);
  const mountedAt = options.mountedAt;
  const applyAt = applied?.at;
  const liveAt =
    mountedAt === undefined
      ? undefined
      : applyAt === undefined
        ? mountedAt
        : Math.max(mountedAt, applyAt);
  const newerThanRun =
    liveAt !== undefined &&
    facts.artifacts.some((one) => {
      const at = one.at === null ? Number.NaN : epochOf(one.at);
      return Number.isFinite(at) && at > liveAt;
    });
  const newestArtifactAt = facts.artifacts.reduce((newest, one) => {
    const at = one.at === null ? Number.NaN : epochOf(one.at);
    return Number.isFinite(at) && at > newest ? at : newest;
  }, Number.NEGATIVE_INFINITY);
  const rebuiltByGate =
    options.gateAt !== undefined && Number.isFinite(newestArtifactAt) && options.gateAt >= newestArtifactAt;
  const rebuiltByRelease =
    options.releaseAt !== undefined && Number.isFinite(newestArtifactAt) && options.releaseAt >= newestArtifactAt;

  const next =
    health.state === 'failed'
      ? `它启动失败：${health.reason ?? '（未提供原因）'}。先修复该问题（修改模块源码后调用 workbench_diy_build；` +
      '若修改了 package.json / cordis.patch.yml，需要重启工作台）。不要重新安装'
      : !installed
        ? '安装：workbench_diy_install（首次）'
        : !known
          ? '面板尚未识别该模块。重启一次工作台（新安装的模块需要重启后才注册到面板），然后再调用 workbench_diy_show'
          : !open
            ? '显示到看板：workbench_diy_show（仅显示，不重新安装）'
            : facts.outside
              ? '这个模块不在当前工作区，无法比较源码与产物；在它自己的仓库中执行 build，构建完成后会自动生效'
              : !facts.builtAll
              ? '尚未构建：workbench_diy_build'
              : facts.stale
                ? '源码比产物新：workbench_diy_build（宿主侧秒级热换；修改 client.js 后刷新页面）'
                : applied?.state === 'pending'
                  ? `这次构建没有生效：${applyReasonText(applied.reason ?? '原因不明')}。需要重启工作台；构建成功不等于已经生效`
                  : applied?.state === 'unavailable'
                    ? `这台 dsh 无法热换模块（${applied.reason ?? '原因不明'}）：修改后需要重启工作台`
                    : newerThanRun
                      ? rebuiltByRelease
                        ? '产物是发布时重新构建的（那一趟只发布、不热换）：界面刷新后即为新产物；要把宿主侧也换成新产物，用 workbench_diy_build'
                        : rebuiltByGate
                        ? '产物是自动检查时重新构建的（那一趟不推送）：界面刷新后即为新产物；要把宿主侧也换成新产物，用 workbench_diy_build'
                        : '产物比正在运行的模块新，但工作台没收到这次构建的推送：构建输出最后一行应有推送记录；没有就再调一次 workbench_diy_build'
                      : '均已生效：修改源码后调用 workbench_diy_build（宿主侧秒级热换；修改 client.js 后刷新页面），无需再次安装';

  return {
    unit,
    name,
    dir,
    installed,
    known,
    open,
    artifacts: facts.artifacts,
    stale: facts.stale,
    outside: facts.outside,
    ...(mountedAt === undefined ? {} : { mountedAt }),
    ...(applied === undefined ? {} : { applied }),
    health,
    next,
  };
}

export function renderList(root: string, modules: readonly DiyModule[], shape: WorkspaceShape = 'bare'): string {
  if (modules.length === 0) {
    const what =
      shape === 'workspace'
        ? '它声明了 workspace，但里面的包没有一个报 dsh.workbench.unit'
        : shape === 'package'
          ? '它是一个包（有 package.json），但没声明 dsh.workbench.unit，也没声明 workspace'
          : '它没有 package.json（空项目或散落的文件都属于这一类）';
    return [
      `这个工作区中没有模块源码（${root}）。${what}；当前会话也尚未安装任何模块。`,
      '只看面板或调试模块界面时不需要模块（workbench_diy_panel 可直接查看）。',
      '要在这里创建模块：先调用 workbench_diy_plan（destination=board / headless）。流程走到「创建模块」后执行：',
      'pnpm exec dsh-wb-module init <名字> --dir <包目录>/module-<名字> --template diy。',
      '目录按该仓库的实际情况确定，不要为了创建模块而强行修改其结构。',
    ].join('\n');
  }
  const lines = modules.map(
    (one) =>
      `${one.unit} · ${one.installed ? '已安装' : '未安装'} · ${one.name}` +
      (one.description === '' ? '' : `\n${' '.repeat(one.unit.length)}      ${one.description}`),
  );
  const pending = modules.filter((one) => !one.installed);
  const footer =
    pending.length === 0
      ? '均已安装过：修改源码后调用 workbench_diy_build（宿主侧秒级热换；修改 client.js 后刷新页面）。'
      : '安装：workbench_diy_install（unit=<上述 unit>）';
  return `工作区：${root}\n${lines.join('\n')}\n\n${footer}`;
}


export function renderStatus(
  root: string,
  lines: readonly ModuleStatus[],
  options: { readonly shellVersion?: string } = {},
): string {
  const sync = syncStateOf(root);
  const notice =
    sync === undefined
      ? undefined
      : syncNotice({
          sync,
          shellVersion: options.shellVersion ?? runningVersionOf(import.meta.url),
          toolchain: toolchainOf(root),
        });
  if (lines.length === 0) {
    const list = renderList(root, [], shapeOf(root));
    return notice === undefined ? list : `${notice}\n${list}`;
  }
  const block = lines.map((one) => {
    const head = `—— ${one.unit}（${one.name}）`;
    const facts =
      `   安装：${one.installed ? '已安装' : '未安装'} · 面板已识别：${one.known ? '是' : '否'}` +
      ` · 面板已启用：${one.open ? '是' : '否'}`;
    const appliedText = applyText(one.applied);
    const artifacts =
      one.outside
        ? `   产物：不在本工作区，无法判定` + (appliedText === undefined ? '' : ` · 最近一次推送：${appliedText}`)
        : one.artifacts.length === 0
        ? '   产物：无'
        : `   产物：${one.artifacts
            .map((item) => `${item.path}${item.at === null ? '（缺）' : ` ${item.at.slice(11, 19)}Z`}`)
            .join(' · ')}` + ` · 源码比产物新：${one.stale ? '是' : '否'}` +
      (appliedText === undefined ? '' : ` · 最近一次推送：${appliedText}`);
    return [head, facts, `   启动：${healthText(one.health)}`, artifacts, `   下一步：${one.next}`].join('\n');
  });
  const head = notice === undefined ? `工作区：${root}` : `工作区：${root}\n${notice}`;
  return `${head}\n${block.join('\n')}`;
}

