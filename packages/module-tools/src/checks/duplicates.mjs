import { execaSync } from 'execa';
import { modulePackagesOf, skipReport } from '../support/scope.mjs';

const SCRIPT = 'check:duplication';

export const title = '模块重复代码';

function tailOf(output) {
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !/^>/.test(line))
    .slice(-4)
    .join(' | ')
    .slice(0, 400);
}

export async function run(options = {}) {
  const modules = modulePackagesOf(options);
  if (modules.length === 0) return skipReport('没有模块包（没有声明 dsh.workbench 的包）—— 没有源码需要查重复');
  const problems = [];
  const skipped = [];
  let checked = 0;
  for (const pkg of modules) {
    const name = pkg.manifest.name;
    if (typeof pkg.manifest.scripts?.[SCRIPT] !== 'string') {
      skipped.push(name);
      continue;
    }
    checked += 1;
    try {
      execaSync('pnpm', ['run', SCRIPT], { cwd: pkg.dir, stdio: 'pipe' });
    } catch (error) {
      const output = `${error.stdout ?? ''}${error.stderr ?? ''}`;
      problems.push(`${name}: ${SCRIPT} 未通过 —— ${tailOf(output)}`);
    }
  }
  if (problems.length > 0) {
    return {
      status: 'fail',
      notes: ['克隆块按模块自己的 jscpd 配置判定；报告用 pnpm run duplication:report 生成'],
      problems,
    };
  }
  if (checked === 0) {
    return {
      status: 'skip',
      notes: [`没有模块声明 ${SCRIPT} 脚本（模板默认带；手写模块可自行补）`],
      problems: [],
    };
  }
  const notes = [`${checked} 个模块的 ${SCRIPT} 通过`];
  if (skipped.length > 0) notes.push(`没有声明该脚本的模块：${skipped.join(' / ')}`);
  return { status: 'pass', notes, problems: [] };
}
