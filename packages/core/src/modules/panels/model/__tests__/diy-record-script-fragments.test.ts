import { describe, expect, it } from 'vitest';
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
  RECORD_BAR_KEY,
  RECORD_BLANK_STATE,
  RECORD_CLEANUP_KEYS,
  RECORD_DOM_IDS,
  RECORD_FRESH_KEY,
  RECORD_KEY,
  RECORD_KEEP_KEY,
  RECORD_OFF_KEY,
  RECORD_WAKE_NAME,
  clearWindowKeysSnippet,
  readRecordStateSnippet,
  recordKeyConst,
  recordKeysConst,
  RECORD_PAGE_FIELDS,
  recordPageOf,
  recordPageSnippet,
  recordStopReceiptSnippet,
  removeRecordBarResizeSnippet,
} from '../diy-record/diy-record-page-protocol';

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
    expect(RECORD_RESET_SCRIPT).toContain(clearWindowKeysSnippet());
    expect(RECORD_STOP_SCRIPT).toContain('sessionStorage.removeItem(KEEP)');
    expect(RECORD_RESET_SCRIPT).toContain('sessionStorage.removeItem(KEEP)');
    for (const name of RECORD_CLEANUP_KEYS) {
      expect(clearWindowKeysSnippet()).toContain(name);
    }
  });

  it('★ 摘掉录制条尺寸监听的片段两处同源', () => {
    expect(RECORD_STOP_SCRIPT).toContain(removeRecordBarResizeSnippet());
    expect(RECORD_ARM_NET_SCRIPT).toContain(removeRecordBarResizeSnippet('    '));
  });

  it('★ DOM id 与唤醒名从协议表取，页面回执与解析同源', () => {
    expect(RECORD_BLANK_STATE).toBe(
      "{ phase: 'recording', t0: Date.now(), t1: null, href: location.href, dropped: 0, calls: [], shots: 0 }",
    );
    expect(RECORD_ARM_BAR_SCRIPT).toContain(`document.getElementById('${RECORD_DOM_IDS.bar}')`);
    expect(RECORD_ARM_BAR_SCRIPT).toContain(`glow.id = '${RECORD_DOM_IDS.glow}'`);
    expect(RECORD_ARM_BAR_ITEMS_SCRIPT).toContain(`document.getElementById('${RECORD_DOM_IDS.barStyle}')`);
    expect(RECORD_STOP_SCRIPT).toContain(`document.getElementById('${RECORD_DOM_IDS.bar}')`);
    expect(RECORD_READ_SCRIPT).toContain(`window.${RECORD_WAKE_NAME}`);
    expect(RECORD_ARM_STATE_SCRIPT).toContain(`window.${RECORD_WAKE_NAME}`);
    expect(RECORD_READ_SCRIPT).toContain(recordPageSnippet());
    expect(RECORD_STOP_SCRIPT).toContain(recordStopReceiptSnippet());
    const receipt = recordStopReceiptSnippet();
    const pageSnippet = recordPageSnippet();
    for (const name of ['phase', 't0', 't1', 'calls', 'dropped'] as const) {
      expect(receipt).toContain(`${name}: ${RECORD_PAGE_FIELDS[name].script('read')},`);
      expect(pageSnippet).toContain(`${name}: ${RECORD_PAGE_FIELDS[name].script('state')},`);
    }
    expect(RECORD_PAGE_FIELDS.phase.script('read')).toBe(RECORD_PAGE_FIELDS.phase.script('state').replaceAll('state', 'read'));
    expect(recordPageOf({ phase: undefined }).phase).toBe('none');
    expect(recordPageOf({ ok: true, phase: 'armed' }).phase).toBe('armed');
    const page = recordPageOf({ ok: true, phase: 'recording', calls: [{ method: 'POST', url: '/x' }] });
    expect(page.phase).toBe('recording');
    expect(page.calls[0]?.method).toBe('POST');
    expect(recordPageOf(undefined).phase).toBe('none');
  });
});
