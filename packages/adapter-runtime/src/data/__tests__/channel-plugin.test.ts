import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { planLineOf, planStepText } from '@dsh-workbench/shared/host-internal/platform';
import { CHANNEL_PLUGIN_SITE, channelPluginPlan } from '../channel-plugin.js';

const DSH_HOME = '/tmp/dshhome-channel-plan';
const ROOT = path.join(DSH_HOME, 'workbench', 'opencli');
const DEST = path.join(ROOT, 'home', '.opencli', 'clis', CHANNEL_PLUGIN_SITE);
const POSIX_ONLY = ['rm -rf', 'mkdir -p', 'ln -s', 'cp -R', '|| true', 'NPM_CONFIG_REGISTRY='];

let channelDir = '';

function plan() {
  const resolved = channelPluginPlan({ channelDir });
  if (resolved === undefined) throw new Error('清单在，计划该产得出来');
  return resolved;
}

beforeEach(() => {
  vi.stubEnv('DSH_HOME', DSH_HOME);
  channelDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-channel-src-'));
  fs.writeFileSync(
    path.join(channelDir, 'opencli-plugin.json'),
    JSON.stringify({ name: CHANNEL_PLUGIN_SITE, version: '0.1.0' }),
    'utf8',
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(channelDir, { recursive: true, force: true });
});

describe('channelPluginPlan：有序步骤，不是一条 shell 行', () => {
  it('★ 步骤种类与顺序：copy → remove', () => {
    const built = plan();

    expect(built.steps.map((step) => step.kind)).toEqual(['copy', 'remove']);
    expect(built.steps[0]).toEqual({ kind: 'copy', from: channelDir, to: DEST });
    expect(built.steps[1]).toEqual({ kind: 'remove', path: path.join(DEST, '__tests__') });
    expect(built.dest).toBe(DEST);
    expect(built.version).toBe('0.1.0');
    expect(built.line).not.toContain('plugin ');
  });

  it('★ win32 下每一步都渲染得出来，且没有 POSIX-only 编排', () => {
    const built = plan();

    for (const step of built.steps) {
      const text = planStepText(step, 'win32');
      for (const token of POSIX_ONLY) expect(text, `${step.kind}: ${text}`).not.toContain(token);
    }
    const line = planLineOf(built.steps, 'win32');
    for (const token of POSIX_ONLY) expect(line).not.toContain(token);
  });

  it('★ 给人看的那一行按顺序连起来，计划里没有 shell 命令', () => {
    const built = plan();

    expect(built.line).toBe(planLineOf(built.steps));
    expect(built.steps.some((step) => step.kind === 'run')).toBe(false);
    expect(built.line).not.toContain('|| true');
  });

  it('渠道目录里没有清单 → 判不了，不猜', () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-channel-empty-'));

    try {
      expect(channelPluginPlan({ channelDir: empty })).toBeUndefined();
    } finally {
      fs.rmSync(empty, { recursive: true, force: true });
    }
  });
});