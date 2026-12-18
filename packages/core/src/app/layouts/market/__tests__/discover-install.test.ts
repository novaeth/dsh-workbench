import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

describe('发现页点安装：一次点击就开始装（不再要第二次确认）', () => {
  it('★ 行里的安装带上 autoInstall：弹层只负责进度与结果', () => {
    expect(read('discover/use-discover.ts')).toContain('autoInstall: true');
  });

  it('★ 弹层拿到 autoInstall 后，预检一过就直接开装（不再停在预览屏等人点）', () => {
    const hook = read('add/use-add-module.ts');

    expect(hook).toContain('if (preset?.autoInstall === true) {');
    expect(hook).toContain('        install();\n        return;');
  });

  it('★ 手动添加那条路不带 autoInstall：Add module 按钮仍然先给人看预览', () => {
    expect(read('panel.tsx')).toContain("setAdding({ spec: '' })");
  });

  it('★ 安装中入口跟任务状态走：同一模块显示「正在安装…」，不写回「已安装」', () => {
    const rows = read('discover/discover-rows.tsx');

    expect(rows).toContain('useAddTask');
    expect(rows).toContain('installingEntryOf');
    expect(rows).toContain("t('panels.market.installing')");
    expect(rows).toContain('styles.marketProgress');
  });

  it('★ 安装中其它安装入口禁用：列表、版本行、确认弹窗都不再发第二笔', () => {
    expect(read('discover/discover-rows.tsx')).toContain('disabled={installBlockedOf(task)}');
    expect(read('discover/discover-versions.tsx')).toContain('disabled={installBlockedOf(task)}');
    expect(read('discover/discover-confirm.tsx')).toContain('!ready || installBlockedOf(task)');
  });
});
