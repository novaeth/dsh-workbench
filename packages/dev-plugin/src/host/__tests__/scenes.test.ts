import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { panelsOf, validateWorld } from '@dsh-workbench/testkit';
import { SCENES } from '../scenes';

describe('夹具场景', () => {
  it('★ 每个场景都是合法世界（不变量 + provenance）', () => {
    expect(SCENES.length).toBeGreaterThan(0);
    for (const scene of SCENES) {
      expect(validateWorld(scene.world)).toEqual({ ok: true });
      expect(scene.world.provenance.kind).not.toBe('');
    }
  });

  it('★ 面板场景各自落在看板或面板配置，不混成一组', () => {
    const panel = SCENES.filter((scene) => scene.id.startsWith('panel-'));
    expect(panel.length).toBeGreaterThan(0);
    for (const scene of panel) {
      expect(scene.group === '面板' || scene.group === '面板配置' || scene.group === '市场状态矩阵').toBe(true);
    }
    const groupOf = (id: string): string | undefined => SCENES.find((scene) => scene.id === id)?.group;
    expect(groupOf('panel-empty')).toBe('面板');
    expect(groupOf('panel-unread')).toBe('面板');
    expect(groupOf('panel-one')).toBe('面板');
    expect(groupOf('panel-rows')).toBe('面板配置');
    expect(groupOf('panel-no-card')).toBe('面板配置');
    const board = panel
      .filter((scene) => scene.group === '面板' || scene.group === '市场状态矩阵')
      .map((scene) => scene.id);
    expect(board).toEqual(
      expect.arrayContaining([
        'panel-one',
        'panel-empty',
        'panel-all-off',
        'panel-background-only',
        'panel-partial',
        'panel-deps-newer',
        'panel-blocked-missing',
        'panel-blocked-mixed',
        'panel-blocked-unloaded',
        'panel-blocked-refused',
        'panel-unread',
        'panel-manifests-reading',
        'panel-read-failed',
        'panel-manifests-failed',
        'panel-many-cards',
        'panel-card-crash',
        'panel-step',
      ]),
    );

    const CONFIGURED = [
      'panelcfg-ok',
      'panelcfg-new-version',
      'panelcfg-deps-newer',
      'panelcfg-optional-missing',
      'panelcfg-version-blocked',
      'panelcfg-missing-command',
      'panelcfg-missing-command-manual',
      'panelcfg-deps-missing',
      'panelcfg-mount-failed',
      'panelcfg-mount-failed-no-pkg',
      'panelcfg-refused',
      'panelcfg-unsupported',
      'panelcfg-released',
      'panelcfg-absent',
      'panelcfg-probing',
      'panelcfg-restart-pending',
      'panelcfg-migration',
      'panelcfg-disk-older',
      'panelcfg-drift',
    ];
    for (const id of CONFIGURED) expect(groupOf(id), id).toBe('市场状态矩阵');
  });

  it('★ 主矩阵每一行都有三屏：看板 / 面板配置 / 市场', () => {
    const ids = new Set(SCENES.map((scene) => scene.id));
    const rows: readonly (readonly [string, readonly string[]])[] = [
      ['能用', ['panel-ok', 'panelcfg-ok', 'market-ok']],
      ['能用 · 有新版', ['panel-new-version', 'panelcfg-new-version', 'market-new-version']],
      ['能用 · 依赖有新版本', ['panel-deps-newer', 'panelcfg-deps-newer', 'market-deps-newer']],
      ['能用 · 可选依赖未装', ['panel-optional-missing', 'panelcfg-optional-missing', 'market-optional-missing']],
      ['能用 · 新版暂不可装', ['panel-version-blocked', 'panelcfg-version-blocked', 'market-version-blocked']],
      [
        '缺命令（有可执行命令）',
        ['panel-missing-command', 'panelcfg-missing-command', 'market-missing-command'],
      ],
      [
        '缺命令（无可执行命令）',
        ['panel-missing-command-manual', 'panelcfg-missing-command-manual', 'market-missing-command-manual'],
      ],
      ['依赖未装（装过）', ['panel-deps-missing', 'panelcfg-deps-missing', 'market-deps-missing']],
      ['无法启动（有包名）', ['panel-mount-failed', 'panelcfg-mount-failed', 'market-mount-failed']],
      [
        '无法启动（无包名）',
        ['panel-mount-failed-no-pkg', 'panelcfg-mount-failed-no-pkg', 'market-mount-failed-no-pkg'],
      ],
      ['未加载（有包名）', ['panel-refused', 'panelcfg-refused', 'market-refused']],
      ['未加载（无包名）', ['panel-refused-no-pkg', 'panelcfg-refused-no-pkg', 'market-refused-no-pkg']],
      ['运行时对不上', ['panel-unsupported', 'panelcfg-unsupported', 'market-unsupported']],
      ['已卸载', ['panel-released', 'panelcfg-released', 'market-released']],
      ['从未装', ['panel-absent', 'panelcfg-absent', 'market-absent']],
      ['正在检测', ['panel-probing', 'panelcfg-probing', 'market-probing']],
      ['重启后生效', ['panel-restart-pending', 'panelcfg-restart-pending', 'market-restart-pending']],
      ['待迁移', ['panel-migration', 'panelcfg-migration', 'market-migration']],
      ['重启会回退', ['panel-disk-older', 'panelcfg-disk-older', 'market-disk-older']],
      ['版本不一致', ['panel-drift', 'panelcfg-drift', 'market-drift']],
      [
        '清单读不出',
        ['panel-manifests-failed', 'panelcfg-manifests-failed', 'market-unreadable'],
      ],
    ];
    const missing: string[] = [];
    for (const [name, sceneIds] of rows) {
      for (const id of sceneIds) if (!ids.has(id)) missing.push(`${name}: ${id}`);
    }
    expect(rows).toHaveLength(21);
    expect(missing).toEqual([]);
  });

  it('★ 看板的每一档都有场景：三档空态，加被挡住的那几屏（都走空态）', () => {
    const ids = SCENES.filter((scene) => scene.group === '面板' || scene.group === '市场状态矩阵').map(
      (scene) => scene.id,
    );

    expect(ids).toContain('panel-all-off');
    expect(ids).toContain('panel-background-only');
    expect(ids).toContain('panel-partial');
    expect(ids).toContain('panel-deps-newer');
    expect(ids).toContain('panel-blocked-missing');
    expect(ids).toContain('panel-blocked-mixed');
    expect(ids).toContain('panel-blocked-unloaded');
    expect(ids).toContain('panel-blocked-refused');
  });

  it('★ 全收起的场景里一行都没开着（空态那一档，不是空白）', () => {
    const scene = SCENES.find((item) => item.id === 'panel-all-off');
    const units = scene === undefined ? [] : panelsOf(scene.world).units;

    expect(units.length).toBeGreaterThan(0);
    expect(units.every((row) => row.shown === false)).toBe(true);
  });

  it('★ 只有后台模块的场景里一条带卡的都没有', () => {
    const scene = SCENES.find((item) => item.id === 'panel-background-only');
    const units = scene === undefined ? [] : panelsOf(scene.world).units;

    expect(units.length).toBeGreaterThan(0);
    expect(units.every((row) => row.hasCard === false)).toBe(true);
  });

  it('★ 样本 face 的文案键必须带 unit 前缀（否则整份词表被跳过，卡片标题变成裸键）', () => {
    const source = readFileSync(new URL('../../../client.js', import.meta.url), 'utf8');

    expect(source).toContain("[id + '.title', title]");
    expect(source).not.toContain("'dsh-workbench.unit.'");
  });

  it('场景 id 唯一、标签非空', () => {
    const ids = new Set<string>();
    for (const scene of SCENES) {
      expect(ids.has(scene.id)).toBe(false);
      ids.add(scene.id);
      expect(scene.label).not.toBe('');
    }
  });
});
