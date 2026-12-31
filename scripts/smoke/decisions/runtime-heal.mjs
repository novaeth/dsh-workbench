import { sameList } from './shared.mjs';

export function storePinVerdict(facts) {
  return [
    {
      name: '★ 安装命令不再手写 --store-dir（store 归执行缝 env）',
      ok: facts.commandStore === '',
      detail: `--store-dir=${facts.commandStore}`,
    },
    {
      name: '安装命令的 --dir 指向隔离 toolchain（带引号的整体）',
      ok: facts.commandDir === facts.expectedDir,
      detail: `--dir=${facts.commandDir}`,
    },
    {
      name: '★ 既有 node_modules 记着别的 store 也不抄进命令（记录不是配置来源）',
      ok: facts.afterForeignStore === '',
      detail: `--store-dir=${facts.afterForeignStore}`,
    },
  ];
}

export function danglingVerdict(facts) {
  return [
    {
      name: '★ 断链不算「装好了」（体检判据看得见）',
      ok: facts.linkExists === false && facts.linkPkgExists === false,
      detail: `existsSync(link)=${String(facts.linkExists)}`,
    },
    {
      name: '真装上了就算「装好了」',
      ok: facts.realPkgExists === true,
      detail: `existsSync=${String(facts.realPkgExists)}`,
    },
  ];
}

export function reachabilityVerdict(facts) {
  return [
    {
      name: 'pnpm 主版本是 10（跨 store 的语义按 10 断言；漂版本要显式看见）',
      ok: facts.major === 10,
      detail: `实测主版本 ${String(facts.major)}`,
    },
  ];
}

export function packedVerdict(facts) {
  return [
    {
      name: '本地 tarball 打得出来（整条 smoke 不碰网络）',
      ok: facts.exists === true,
      detail: `exit=${String(facts.exitCode)}`,
    },
  ];
}

export function preflightVerdict(facts) {
  return [
    {
      name: 'pnpm 能把本地包安装到新 store（自愈场景的前置条件，最多两次）',
      ok: facts.ok === true,
      detail: facts.note,
    },
  ];
}

export function seededVerdict(facts) {
  return [
    {
      name: '先在同一个 toolchain 里用 store A 装出记录（模拟升级现场）',
      ok: facts.exitCode === 0 && facts.modulesExists === true,
      detail: `exit=${String(facts.exitCode)}`,
    },
  ];
}

export function productHealVerdict(facts) {
  return [
    {
      name: '★ 就地升级不会被旧 store 卡住：装到暂存目录再换进来，真 pnpm 跑通',
      ok:
        facts.ok === true &&
        facts.attempts === 1 &&
        facts.firstDetail !== undefined &&
        !facts.firstDetail.includes('ERR_PNPM_UNEXPECTED_STORE'),
      detail: `ok=${String(facts.ok)} · 尝试=${String(facts.attempts)} · 首遍首行=${facts.firstDetail?.split('\n')[0]?.slice(0, 60)}`,
    },
    {
      name: '★ 旧的 live 树没被就地覆盖：留了一份 prev 在旁边',
      ok: facts.prevCount >= 1,
      detail: `prev 个数=${String(facts.prevCount)}`,
    },
    {
      name: '换进来的是新 store 装的那份：node_modules 记录里 storeDir 已经是 store B',
      ok: facts.storeMatches === true,
      detail: `记录里的 store=${facts.storeAfter} · 期望以它开头=${facts.storeB}`,
    },
    {
      name: '重装后那份 opencli 真的在点名的位置',
      ok: facts.opencliPkgExists === true,
      detail: `toolchainOpencliDir=${facts.toolchainOpencliDir}`,
    },
    {
      name: '★ 第一遍没装上就清一次再装（同一条命令，第二遍真 pnpm 装好）',
      ok: facts.retryOk === true && facts.retryReinstalled === true && facts.retried === 2,
      detail: `ok=${String(facts.retryOk)} · reinstalled=${String(facts.retryReinstalled)} · 尝试=${String(facts.retried)}`,
    },
  ];
}

export function bundleRowVerdict(facts) {
  return [
    {
      name: '★ 清单那一行被摘掉 → 同一步补回（不靠人再手改一遍）',
      ok: facts.firstRepaired === true && facts.firstSelected === true,
    },
    {
      name: '★ 补在末尾：别的组合包顺序一个不动',
      ok: sameList(facts.firstBundles, ['@deepseek-ai/dsh-base', facts.bundle]),
      detail: (facts.firstBundles ?? []).join(' / '),
    },
    {
      name: '★ 补回是幂等的：第二次一个字节都不写',
      ok: facts.secondRepaired === false && facts.afterSame === true,
    },
    {
      name: '★ 依赖没装就不硬塞：说清原因，一个字节都不写（人话交给调用点）',
      ok: facts.refused === 'dependency-missing' && facts.refusedSame === true,
      detail: String(facts.refused),
    },
    {
      name: '★ 清单读不了 → 说清 broken-manifest，同样不写',
      ok: facts.unreadable === 'broken-manifest' && facts.unreadableSame === true,
      detail: String(facts.unreadable),
    },
  ];
}
