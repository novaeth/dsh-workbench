const HOME_NEEDLE = ['process', 'env', 'HOME'].join('.');
export const SHELL_INVOCATION_PATTERNS = [/-NoProfile/, /-NonInteractive/, /'bash', args: \['-c'/];
export const BARE_SHELL =
  /\b(?:execa|execaSync|execFileSync|execFile|execSync|exec|spawnSync|spawn)\s*\(\s*['"](?:\/usr\/bin\/env\s+|\/bin\/|\/usr\/bin\/)?(?:bash|sh|zsh)['"]/;
export const PLAN_FORBIDDEN = [/rm -rf/, /mkdir -p/, /ln -s/, /cp -R/, /\|\| true/];
export const PLAN_ENV_PREFIX = /[A-Z][A-Z0-9_]*=\$\{/;
export const PLAN_ENV_FIELD = /(?:^|[\s{(,])env\s*:/;
export const ENV_PREFIX_PATTERNS = [/quoteShellArg(?:For)?\(\s*['"]env['"]/, /\benv\s+[A-Z_][A-Z0-9_]*=/, /\$env:[A-Za-z_]/];
export const DIY_FORBIDDEN = [/\bpkill\b/, /\bkill -0\b/, /\bwc -l\b/, /\btail -n\b/, /\bgrep -m\b/, /\btr -d\b/, /\/dev\/null\b/];

function lineAt(source, index) {
  return source.slice(0, index).split('\n').length;
}

function lineProblems(source, isHit) {
  const out = [];
  for (const line of source.split('\n')) {
    if (isHit(line)) out.push(line.trim());
  }
  return out;
}

function findings(entries, skip, problemsOf, format) {
  const hits = [];
  for (const { rel, source } of entries) {
    if (skip.has(rel)) continue;
    for (const problem of problemsOf(rel, source)) hits.push(format(rel, problem));
  }
  return hits;
}

export function argsOf(source, open) {
  let depth = 1;
  let index = open + 1;
  let quote = '';
  let segment = '';
  const args = [];
  while (index < source.length && depth > 0) {
    const char = source[index];
    if (quote !== '') {
      if (char === '\\') {
        segment += char + (source[index + 1] ?? '');
        index += 2;
        continue;
      }
      if (char === quote) quote = '';
      segment += char;
    } else if (char === '"' || char === "'" || char === '`') {
      quote = char;
      segment += char;
    } else if (char === '(' || char === '[' || char === '{') {
      depth += 1;
      segment += char;
    } else if (char === ')' || char === ']' || char === '}') {
      depth -= 1;
      if (depth > 0) segment += char;
    } else if (char === ',' && depth === 1) {
      args.push(segment);
      segment = '';
    } else {
      segment += char;
    }
    index += 1;
  }
  args.push(segment);
  return {
    args: args.map((one) => one.trim()).filter((one) => one !== ''),
    end: index,
  };
}

export function symlinkCalls(source) {
  const marker = /symlinkSync\s*(?:['"]\s*\]\s*)?\??\.?\s*\(|\.symlink\s*\(/gu;
  const out = [];
  let found = marker.exec(source);
  while (found !== null) {
    const at = found.index;
    const parsed = argsOf(source, at + found[0].length - 1);
    out.push({
      line: lineAt(source, at),
      args: parsed.args.length,
      argTexts: parsed.args,
    });
    found = marker.exec(source);
  }
  return out;
}

export function pathRefs(source) {
  const out = [];
  const spans = [];
  for (const match of source.matchAll(/process\.env\s*(?:\.\s*([A-Za-z_$][\w$]*)|\[\s*['"]([^'"]*)['"]\s*\])/gu)) {
    const key = (match[1] ?? match[2] ?? '').toLowerCase();
    if (key !== 'path') continue;
    spans.push([match.index, match.index + match[0].length]);
    out.push({ line: lineAt(source, match.index), end: match.index + match[0].length });
  }
  for (const match of source.matchAll(/\bPATH\b/gu)) {
    if (spans.some(([from, to]) => match.index >= from && match.index < to)) continue;
    out.push({ line: lineAt(source, match.index), end: match.index + match[0].length });
  }
  return out;
}

export function pathSplitProblems(source) {
  const out = [];
  for (const ref of pathRefs(source)) {
    const match = /^[\s\S]{0,120}?\.split\s*\(\s*([^)]*)\)/u.exec(source.slice(ref.end));
    if (match === null) continue;
    const arg = match[1].trim();
    if (/^(?:[\w$]+\.)?delimiter$/u.test(arg)) continue;
    out.push({ line: ref.line, arg });
  }
  return out;
}

export function pathWriteProblems(source) {
  const out = [];
  for (const match of source.matchAll(/(?:\.\s*PATH|\[\s*['"]PATH['"]\s*\])\s*=(?!=)/gu)) {
    out.push({ line: lineAt(source, match.index), text: match[0] });
  }
  return out;
}

export function electronFactProblems(source) {
  return lineProblems(source, (line) => line.includes('versions.electron') || line.includes('dshDesktop'));
}

export function hostOsProblems(source) {
  return lineProblems(source, (line) => line.includes('process.platform') || line.includes('hostOs'));
}

export function readsHomeEnv(source) {
  return source.includes(HOME_NEEDLE);
}

export function envPrefixProblems(source) {
  return source.split('\n').flatMap((line) => {
    const hits = ENV_PREFIX_PATTERNS.filter((pattern) => pattern.test(line));
    return hits.map(() => line.trim());
  });
}

export function shellInvocationProblems(source) {
  return lineProblems(source, (line) => SHELL_INVOCATION_PATTERNS.some((pattern) => pattern.test(line)));
}

export function diyPosixProblems(source) {
  const out = [];
  for (const pattern of DIY_FORBIDDEN) {
    if (pattern.test(source)) out.push(String(pattern));
  }
  return out;
}

export function planPosixProblems(source) {
  const out = [];
  for (const [index, line] of source.split('\n').entries()) {
    for (const pattern of PLAN_FORBIDDEN) {
      if (pattern.test(line)) out.push({ line: index + 1, hit: `命中 ${String(pattern)}` });
    }
    if (PLAN_ENV_FIELD.test(line)) continue;
    if (PLAN_ENV_PREFIX.test(line)) out.push({ line: index + 1, hit: '命中裸环境变量前缀' });
  }
  return out;
}

export function linkTypeProblems(rel, source) {
  const out = [];
  if (/import\s*\{[^}]*\bsymlinkSync\s+as\s+[\w$]/u.test(source)) {
    out.push(`${rel} symlinkSync 被别名导入：判据看不见调用点`);
  }
  if (/const\s*\{[^}]*\bsymlinkSync\s*:\s*[\w$]/u.test(source)) {
    out.push(`${rel} symlinkSync 被解构改名：判据看不见调用点`);
  }
  if (/(?:fs|fsp|fsPromises)\s*\.\s*symlinkSync\b(?!\s*\()/u.test(source)) {
    out.push(`${rel} symlinkSync 被存成变量：判据看不见调用点`);
  }
  if (/(?:exec\w*|spawn\w*|execa)\s*\(\s*['"]ln['"]|\bmklink\s+\/[Jj]/u.test(source)) {
    out.push(`${rel} 改用外部命令建链接（ln / mklink）：判据看不见链接类型，Windows 上也没有 ln`);
  }
  for (const call of symlinkCalls(source)) {
    if (call.args < 3) {
      out.push(`${rel}:${call.line} 建链接少了 type —— 目录链接要 'junction'（或直接走 fs-write 的 linkDir）`);
      continue;
    }
    const third = call.argTexts[2] ?? '';
    if (!/^['"]junction['"]$/u.test(third) && !/^dirLinkTypeOf\s*\(/u.test(third)) {
      out.push(`${rel}:${call.line} 链接类型只许字面量 'junction' 或 dirLinkTypeOf(...) —— 平台分支只许住在 dirLinkTypeOf`);
    }
  }
  return out;
}

export function bareShellProblems(source) {
  const out = [];
  for (const [index, line] of source.split('\n').entries()) {
    if (BARE_SHELL.test(line)) out.push({ line: index + 1, text: line.trim() });
  }
  return out;
}

function lineFindingsOf(problemsOf) {
  return (entries, skip = new Set()) =>
    findings(entries, skip, (_rel, source) => problemsOf(source), (rel, line) => `${rel}: ${line}`);
}

export const electronFactFindings = lineFindingsOf(electronFactProblems);
export const hostOsFindings = lineFindingsOf(hostOsProblems);
export const envPrefixFindings = lineFindingsOf(envPrefixProblems);
export const shellInvocationFindings = lineFindingsOf(shellInvocationProblems);

export function homeReadFindings(entries, skip = new Set()) {
  return entries.filter(({ rel, source }) => !skip.has(rel) && readsHomeEnv(source)).map(({ rel }) => rel);
}

export function diyPosixFindings(entries) {
  return findings(entries, new Set(), (_rel, source) => diyPosixProblems(source), (rel, pattern) => `${rel} 命中 ${pattern}`);
}

export function planPosixFindings(entries, skip = new Map()) {
  const kept = entries.filter(({ rel }) => !skip.has(rel));
  return {
    scanned: kept.length,
    hits: findings(kept, new Set(), (_rel, source) => planPosixProblems(source), (rel, problem) => `${rel}:${problem.line} ${problem.hit}`),
  };
}

export function linkTypeFindings(entries, skip = new Set()) {
  return findings(entries, skip, (rel, source) => linkTypeProblems(rel, source), (_rel, message) => message);
}

export function pathSplitFindings(entries, skip = new Set()) {
  return findings(
    entries,
    skip,
    (_rel, source) => pathSplitProblems(source),
    (rel, problem) => `${rel}:${problem.line} PATH 不是按 node:path 的 delimiter 切（split 的实参是 ${problem.arg}）`,
  );
}

export function pathWriteFindings(entries, skip = new Set()) {
  return findings(
    entries,
    skip,
    (_rel, source) => pathWriteProblems(source),
    (rel, problem) => `${rel}:${problem.line} 直接写 ${problem.text.trim()}（改走 pathKeyOf）`,
  );
}

export function bareShellFindings(entries, skip = new Set()) {
  return findings(entries, skip, (_rel, source) => bareShellProblems(source), (rel, problem) => `${rel}:${problem.line} ${problem.text}`);
}
