import { describe, expect, it } from 'vitest';
import { RECORD_BAR_KEY, RECORD_FRESH_KEY, RECORD_KEY, RECORD_KEEP_KEY, RECORD_OFF_KEY } from '../diy-record/diy-record-keys';
import { RECORD_ARM_BAR_ITEMS_SCRIPT, RECORD_ARM_BAR_SCRIPT, RECORD_ARM_BAR_WIRING_SCRIPT } from '../diy-record/diy-record-bar-scripts';
import { RECORD_READ_SCRIPT, RECORD_SNAP_SCRIPT, RECORD_STOP_SCRIPT } from '../diy-record/diy-record-read-scripts';
import {
  RECORD_ARM_NET_SCRIPT,
  RECORD_ARM_SNAP_SCRIPT,
  RECORD_ARM_STATE_SCRIPT,
  RECORD_READY_SCRIPT,
  RECORD_RESET_SCRIPT,
} from '../diy-record/diy-record-scripts';
import {
  RECORD_CLEANUP_KEYS,
  clearWindowKeysLoopSnippet,
  clearWindowKeysSnippet,
  readRecordStateSnippet,
  recordKeyConst,
  recordKeysConst,
  removeRecordBarResizeSnippet,
} from '../diy-record/diy-record-script-fragments';

const ALL_SCRIPTS = [
  RECORD_ARM_STATE_SCRIPT,
  RECORD_ARM_SNAP_SCRIPT,
  RECORD_ARM_NET_SCRIPT,
  RECORD_RESET_SCRIPT,
  RECORD_READY_SCRIPT,
  RECORD_ARM_BAR_SCRIPT,
  RECORD_ARM_BAR_ITEMS_SCRIPT,
  RECORD_ARM_BAR_WIRING_SCRIPT,
  RECORD_READ_SCRIPT,
  RECORD_STOP_SCRIPT,
  RECORD_SNAP_SCRIPT,
];

describe('diy-record script fragments', () => {
  it('★ 键声明都从同一组常量生成', () => {
    expect(recordKeyConst('KEY')).toBe(`  const KEY = ${JSON.stringify(RECORD_KEY)};`);
    expect(recordKeyConst('KEEP')).toBe(`  const KEEP = ${JSON.stringify(RECORD_KEEP_KEY)};`);
    expect(recordKeyConst('OFF')).toBe(`  const OFF = ${JSON.stringify(RECORD_OFF_KEY)};`);
    expect(recordKeyConst('BAR')).toBe(`  const BAR = ${JSON.stringify(RECORD_BAR_KEY)};`);
    expect(recordKeyConst('FRESH')).toBe(`  const FRESH = ${JSON.stringify(RECORD_FRESH_KEY)};`);
    expect(recordKeysConst(['KEY', 'KEEP'])).toBe(`${recordKeyConst('KEY')}\n${recordKeyConst('KEEP')}`);

    for (const script of ALL_SCRIPTS) {
      for (const name of ['KEY', 'KEEP', 'OFF', 'BAR', 'FRESH'] as const) {
        if (script.includes(`const ${name} = `)) expect(script).toContain(recordKeyConst(name));
      }
    }
  });

  it('★ 读状态的兜底只有一份，三段脚本都嵌同一段', () => {
    const snippet = readRecordStateSnippet();
    expect(RECORD_READ_SCRIPT).toContain(snippet);
    expect(RECORD_STOP_SCRIPT).toContain(snippet);
    expect(RECORD_SNAP_SCRIPT).toContain(snippet);
    expect(snippet).toContain(`sessionStorage.getItem(KEEP)`);
  });

  it('★ 清理窗口键与 sessionStorage 用同一张键表', () => {
    expect(RECORD_CLEANUP_KEYS).toEqual(['KEY', 'OFF', 'BAR', 'FRESH']);
    expect(RECORD_STOP_SCRIPT).toContain(clearWindowKeysSnippet());
    expect(RECORD_RESET_SCRIPT).toContain(clearWindowKeysLoopSnippet());
    expect(RECORD_STOP_SCRIPT).toContain('sessionStorage.removeItem(KEEP)');
    expect(RECORD_RESET_SCRIPT).toContain('sessionStorage.removeItem(KEEP)');
    for (const name of RECORD_CLEANUP_KEYS) {
      expect(clearWindowKeysSnippet()).toContain(`delete window[${name}]`);
      expect(clearWindowKeysLoopSnippet()).toContain(name);
    }
  });

  it('★ 摘掉录制条尺寸监听的片段两处同源', () => {
    expect(RECORD_STOP_SCRIPT).toContain(removeRecordBarResizeSnippet());
    expect(RECORD_ARM_NET_SCRIPT).toContain(removeRecordBarResizeSnippet('    '));
  });
});
