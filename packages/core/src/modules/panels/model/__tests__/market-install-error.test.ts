import { describe, expect, it } from 'vitest';
import type { InstallFailure } from '@dsh-workbench/shared';
import { installError } from '../market-transaction/market-install-error';

function failure(over: Partial<InstallFailure> = {}): InstallFailure {
  return {
    kind: 'permission',
    command: 'npm i --prefix /x/libs opencli-workflow@1.1.24 --cache /x/npm-cache',
    exitCode: 255,
    output: 'npm error code EACCES\nnpm error path /x/libs',
    path: '/x',
    mode: '755',
    owner: { uid: 0, gid: 0 },
    current: { uid: 502, gid: 20 },
    fix: { kind: 'chown', path: '/x', uid: 502, gid: 20 },
    ...over,
  };
}

describe('installError（失败往上抛时带什么）', () => {
  it('人话 + 退出码 + 下一步；原文进 detail，不混进界面句', () => {
    const error = installError(failure());

    expect(error.message).toContain('没有写入权限');
    expect(error.message).toContain('退出码 255');
    expect(error.message).not.toContain('EACCES');
    expect(error.message).toContain('重试安装');
    expect(error.detail).toContain('npm error path');
    expect(error.failure).toMatchObject({ kind: 'permission', path: '/x' });
  });

  it('装之前就拦下的（没有退出码）→ 不印一个假退出码', () => {
    const error = installError(failure({ exitCode: null, output: '' }));

    expect(error.message).not.toContain('退出码');
    expect(error.message.startsWith('没有写入权限')).toBe(true);
  });

  it('★ 源要求登录时把源的名字报出来，而不是只说「没有凭据」', () => {
    const error = installError(
      failure({
        kind: 'auth',
        exitCode: 1,
        registry: 'https://npm.example.com/team/opencli-workflow',
        output: 'ERR_PNPM_FETCH_401 GET https://npm.example.com/team/opencli-workflow: Unauthorized - 401',
      }),
    );

    expect(error.message).toContain('https://npm.example.com');
    expect(error.message).toContain('要求登录');
    expect(error.message).not.toContain('opencli-workflow');
    expect(error.message).toContain('重试安装');
  });

  it('盘满说有盘满，不说没权限', () => {
    const error = installError(failure({ kind: 'disk-full', fix: { kind: 'space', path: '/x' } }));

    expect(error.message).toContain('磁盘空间不足');
  });

  it('★ 有输出才让用户去看输出；没输出时不提「下面的输出」', () => {
    const withOutput = installError(failure({ kind: 'unknown', exitCode: 1, output: 'ERR_PNPM_UNEXPECTED_STORE' }));
    expect(withOutput.message).toContain('查看下面的安装输出');

    const withoutOutput = installError(failure({ kind: 'unknown', exitCode: 1, output: '' }));
    expect(withoutOutput.message).not.toContain('输出');
    expect(withoutOutput.message).toContain('重试一次');
  });
});
