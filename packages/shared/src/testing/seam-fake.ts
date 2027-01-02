import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DshShell } from '../api/dsh.js';
import type { SeamMode } from '../host/seam/intent.js';
import { createSeam, type Seam } from '../host/seam/run.js';
import { createFakeProcesses } from './host-fakes.js';

export const SEAM_TEST_ROOT = join(tmpdir(), 'wb-seam-test');

/**
 * 测试用的执行缝：默认只放开临时工作区，`allowHost` 时带上假进程宿主。
 */
export function fakeSeamOf(
  shell: DshShell,
  options: {
    readonly workspaceRoot?: string | undefined;
    readonly mode?: SeamMode | undefined;
    readonly allowHost?: boolean | undefined;
  } = {},
): Seam {
  const mode = options.mode ?? 'workspace-write';
  const workspaceRoot = options.workspaceRoot ?? SEAM_TEST_ROOT;
  return createSeam({
    shell,
    runtimeRoot: SEAM_TEST_ROOT,
    ceiling: mode,
    grantOf: () => ({ mode, workspaceRoot }),
    ...(options.allowHost === true
      ? { allowHost: true, processes: createFakeProcesses([{}, {}, {}, {}]).host }
      : {}),
  });
}

export function seamForTest(
  shell: Parameters<typeof createSeam>[0]['shell'],
  runtimeRoot = '/tmp/wb-seam-test',
): Seam {
  return createSeam({ shell, runtimeRoot });
}
