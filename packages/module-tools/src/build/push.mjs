import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  BUILD_PUSH_DIR,
  buildPushRecordOf,
  buildPushDirOf,
  writeBuildPush,
} from '@dsh-workbench/shared/host-internal/unit';
import { workbenchRootOf } from '../release/release-util.mjs';

export const OUTBOX_DIR = BUILD_PUSH_DIR;

export function outboxDirOf(home) {
  return buildPushDirOf(workbenchRootOf(home));
}

export function pushBuild({ unit, root, files = [], home, now = new Date() }) {
  const workbench = workbenchRootOf(home);
  if (!existsSync(join(workbench, 'diy'))) {
    return { ok: false, skipped: true, reason: '没有工坊目录（工作台可能没有安装）' };
  }
  try {
    const target = writeBuildPush(
      workbench,
      buildPushRecordOf({ unit, dir: root, files, at: now.toISOString(), pid: process.pid }),
    );
    return { ok: true, target };
  } catch (error) {
    return { ok: false, reason: String(error) };
  }
}
