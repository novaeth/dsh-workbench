import { sameList } from './shared.mjs';

export function argvRoundTripVerdict(facts) {
  if (facts.exitCode !== 0) {
    return {
      bad: true,
      ok: false,
      detail: `退出码 ${String(facts.exitCode)}，stderr=${String(facts.stderr).slice(0, 200)}`,
    };
  }
  let got;
  try {
    got = JSON.parse(String(facts.stdout).trim());
  } catch {
    return { bad: true, ok: false, detail: `stdout 不是 JSON：${String(facts.stdout).slice(0, 120)}` };
  }
  const ok = sameList(got, facts.args);
  return { bad: false, ok, detail: ok ? '' : `回来的是 ${JSON.stringify(got)}` };
}

export function pwshArgvRoundTripVerdict(facts) {
  let got;
  try {
    got = JSON.parse(String(facts.stdout).trim());
  } catch {
    return {
      bad: true,
      ok: false,
      detail: `退出码 ${String(facts.exitCode)}；行=${facts.rendered}；stderr=${String(facts.stderr).slice(0, 200)}`,
    };
  }
  const ok = sameList(got, facts.args);
  return { bad: false, ok, detail: ok ? '' : `回来的是 ${JSON.stringify(got)}` };
}

export function callOperatorVerdict(facts) {
  const quoted = "'C:/a b/tool' 'x y'";
  return [
    {
      name: 'pwsh 的行以引号开头时补 &',
      ok: facts.pwshQuoted === `& ${quoted}` && facts.pwshPlain === 'node x',
    },
    { name: 'bash 的行不加 &', ok: facts.bashQuoted === quoted },
    {
      name: 'pwsh 的启动参数由渲染层给',
      ok:
        facts.pwshInvocation.file === 'pwsh' &&
        sameList(facts.pwshInvocation.args.slice(0, 3), ['-NoProfile', '-NonInteractive', '-Command']) &&
        String(facts.pwshInvocation.args[3]).startsWith("& '"),
      detail: JSON.stringify(facts.pwshInvocation.args),
    },
    { name: '渲染出来的行以 pwsh 开头', ok: String(facts.pwshQuotedLine).startsWith(`'pwsh'`) },
    {
      name: 'bash 的启动参数是 -c',
      ok: facts.bashInvocation.file === 'bash' && sameList(facts.bashInvocation.args, ['-c', 'echo hi']),
    },
  ];
}

export function spacedPathVerdict(facts) {
  return {
    name: '带空格的路径当参数',
    ok: facts.exitCode === 0 && sameList(facts.got, ['a b', "c'd"]),
    detail: String(facts.stderr).slice(0, 200),
  };
}

export function timeoutVerdict(facts) {
  return {
    name: '超时会被收掉',
    ok: facts.timedOut === true && facts.spent < 8000,
    detail: `timedOut=${String(facts.timedOut)}，用了 ${String(facts.spent)}ms`,
  };
}

export function appendVerdict(facts) {
  const expected = '{"entries":[{"url":"https://a.test/接口"}]}\n{"entries":[{"url":"https://a.test/b"}]}\n';
  const tail = facts.text.split('\n').filter((one) => one !== '').slice(-1);
  return [
    {
      name: '追加写：两次都在、换行与中文都对',
      ok: facts.text === expected,
      detail: JSON.stringify(facts.text),
    },
    {
      name: '读回最后一行',
      ok: tail.length === 1 && tail[0].includes('/b'),
      detail: JSON.stringify(tail),
    },
  ];
}
