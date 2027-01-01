import { describe, expect, it } from 'vitest';
import {
  PREFLIGHT_SNAPSHOT_FILE,
  preflightEvidencePathOf,
  preflightSnapshotPathOf,
} from '../protocol/preflight.js';

describe('preflight 快照路径 owner', () => {
  it('拼出快照文件路径，读写与证据路径共用同一个函数', () => {
    expect(preflightSnapshotPathOf('/tmp/wb')).toBe('/tmp/wb/preflight.json');
    expect(preflightSnapshotPathOf('/tmp/wb/')).toBe('/tmp/wb/preflight.json');
    expect(preflightSnapshotPathOf('/')).toBe('/preflight.json');
    expect(preflightSnapshotPathOf('C:\\wb')).toBe('C:\\wb\\preflight.json');
    expect(preflightSnapshotPathOf('')).toBe(PREFLIGHT_SNAPSHOT_FILE);
    expect(preflightEvidencePathOf('/tmp/wb')).toBe(preflightSnapshotPathOf('/tmp/wb'));
  });
});
