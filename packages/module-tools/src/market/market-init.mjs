import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { execaSync } from 'execa';
import { dshHomeOf } from '@dsh-workbench/shared/host-internal/data';

import { MarketIndexError, initializeMarketRepo } from './market-index.mjs';
import { OptionError, parseOptions } from '../support/options.mjs';

const MARKET_INIT_OPTIONS = { values: ['--ref', '--path'] };

function exec(command, argv, options = {}) {
  const result = execaSync(command, argv, { cwd: options.cwd, reject: false, stdio: 'pipe' });
  return { status: result.exitCode ?? 0, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

function shortSha(sha) {
  return typeof sha === 'string' && sha.length >= 7 ? sha.slice(0, 7) : sha;
}

export async function marketInit({ args }) {
  let options;
  try {
    options = parseOptions(args, MARKET_INIT_OPTIONS);
  } catch (error) {
    if (error instanceof OptionError) {
      console.error(`✖ ${error.message}`);
      process.exit(2);
    }
    throw error;
  }
  const target = options.positionals[0];
  if (target === undefined) {
    console.error('✖ 用法：dsh-wb-module market-init <git 地址|目录> [--ref <分支>] [--path <索引路径>] [--no-readme] [--json]');
    process.exit(2);
  }
  const json = options.has('--json');
  const ref = options.value('--ref');
  const indexPath = options.value('--path');
  const isDir = existsSync(resolve(target));
  const home = dshHomeOf();
  try {
    const result = await initializeMarketRepo({
      exec,
      home,
      ...(isDir ? { dir: resolve(target) } : { url: target }),
      ...(ref === undefined ? {} : { ref }),
      ...(indexPath === undefined ? {} : { indexPath }),
      readme: !options.has('--no-readme'),
    });
    if (json) {
      console.log(JSON.stringify(result));
      return;
    }
    if (result.changed) {
      console.log(`✔ 市场索引已初始化：${result.url}`);
      console.log(`  分支：${result.branch} · commit：${shortSha(result.commit)}`);
      console.log(`  已写入：${result.created.join('、')}`);
      console.log('  下一步：在工作台「模块市场 → 发现」里添加这个地址');
      if (result.firstBranch) {
        console.log(`  提示：这是空仓库的第一个分支；如果 ${result.branch} 不是仓库默认分支，请在仓库设置中将默认分支改为它`);
      }
      return;
    }
    console.log(`✔ 市场索引已就绪：${result.url}`);
    console.log(`  分支：${result.branch} · HEAD：${shortSha(result.commit)} —— 无改动`);
  } catch (error) {
    if (error instanceof MarketIndexError) {
      console.error(`✖ ${error.message}`);
      if (error.command !== undefined) console.error(`  ${error.command}`);
      process.exit(1);
    }
    throw error;
  }
}
