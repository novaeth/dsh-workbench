export function frontAppMatched(app, os) {
  if (os === 'darwin') return app === 'com.apple.TextEdit';
  if (os === 'linux' || os === 'win32') return /^\d+$/.test(String(app));
  return false;
}

export function frontAppVerdict(facts) {
  return [
    {
      name: '前台应用读得出来',
      ok: facts.app !== undefined && facts.app !== '',
      detail: `命令退出码 ${String(facts.exitCode)} · 读到 ${String(facts.app)} · 原文 ${JSON.stringify(String(facts.raw).trim().slice(0, 200))}`,
    },
    {
      name: '读到的是刚打开的那个应用',
      ok: frontAppMatched(facts.app, facts.os),
      detail: `期望 ${facts.os === 'darwin' ? 'com.apple.TextEdit' : '数字 pid'}，实际 ${String(facts.app)}`,
    },
    {
      name: '带回前台跑得通',
      ok: facts.backCommand !== undefined && facts.backExitCode === 0,
      detail: `命令 ${String(facts.backCommand)}`,
    },
    {
      name: '找不到的应用不假装成功',
      ok: facts.missingExitCode !== 0,
      detail: `退出码 ${String(facts.missingExitCode)}`,
    },
  ];
}
