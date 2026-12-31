export function pathsVerdict(facts) {
  return [
    { name: '中文/空格路径可写可读', ok: facts.text === '中文 and spaces\n' },
    { name: '父目录建出来', ok: facts.parentIsDir === true },
    { name: '目录链接可读', ok: facts.linkText === 'a' },
    { name: '目录链接是链接', ok: facts.linkIsSymbolic === true },
    { name: '链接指向目标', ok: facts.linkPointsTarget === true },
    { name: 'removePath 只删链接', ok: facts.linkRemoved === true && facts.targetFileExists === true },
  ];
}
