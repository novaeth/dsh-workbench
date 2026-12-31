import { sameList } from './shared.mjs';

export function installPlanVerdict(facts) {
  const errorText = facts.error === undefined ? '' : `${facts.error.name}: ${facts.error.message}`;
  return [
    { name: '整条计划在当前平台（真 shell）跑完', ok: facts.error === undefined, detail: errorText },
    {
      name: 'run 把 argv 原样交给子进程（假 pnpm）',
      ok: sameList(facts.installArgv, ['install', '--prefix', facts.target]),
      detail: JSON.stringify(facts.installArgv),
    },
    {
      name: '假 pnpm 的 install 真的在 --prefix 落过盘（remove 之前）',
      ok: facts.witnesses[1]?.marker === true,
      detail: JSON.stringify(facts.witnesses[1]),
    },
    {
      name: 'remove 清掉了它、mkdir 又把目录立起来了（copy 之前）',
      ok: facts.witnesses[3]?.marker === false && facts.witnesses[3]?.dir === true,
      detail: JSON.stringify(facts.witnesses[3]),
    },
    {
      name: 'copy 把渠道内容倒进目标',
      ok: facts.copied === facts.channelJs && facts.nested === 'deep\n',
      detail: JSON.stringify(facts.copied),
    },
    {
      name: 'link 能读回目标内容',
      ok: facts.viaLink === facts.channelJs,
      detail: JSON.stringify(facts.viaLink),
    },
    {
      name: 'link 是链接且指向目标（win32 上是 junction）',
      ok: facts.linked === true && facts.points === true,
      detail: `linked=${String(facts.linked)} points=${String(facts.points)}`,
    },
    {
      name: 'optional 的失败 run 真失败了，也没把后面的步骤停下',
      ok: facts.error === undefined && facts.failedFound === true && facts.failedBeforeOpencli === true,
      detail: JSON.stringify(facts.failed),
    },
    {
      name: '带 env 的 run 把 NPM_CONFIG_REGISTRY 交给子进程',
      ok: facts.opencliRegistry === facts.registry,
      detail: JSON.stringify(facts.opencliRegistry),
    },
    {
      name: '带 env 的 run argv 里没有 registry',
      ok: sameList(facts.opencliArgv, ['list', '--catalog', '-f', 'json']),
      detail: JSON.stringify(facts.opencliArgv),
    },
    {
      name: '命令行里搜不到 NPM_CONFIG_REGISTRY=',
      ok: facts.leaked.length === 0,
      detail: facts.leaked.join(' · '),
    },
  ];
}

export function legacyLineVerdict(facts) {
  return [
    {
      name: '旧写法（rm -rf && mkdir -p && ln -s）经 pwsh 必然非零退出',
      ok: facts.exitCode !== null && facts.exitCode !== 0,
      detail: `退出码 ${String(facts.exitCode)}；stderr=${String(facts.stderr).trim().slice(0, 200)}`,
    },
    {
      name: '旧写法一个文件都没装出来（链接没落地）',
      ok: facts.legacyExists === false,
      detail: `legacyTarget=${facts.legacyTarget}`,
    },
  ];
}
