import type { Page } from '@playwright/test';
import type { SceneExpectation } from '../lib/types.js';
import { expectBodyNotText, expectBodyText } from '../lib/verify.js';

function boot(...texts: readonly string[]) {
  return async (page: Page): Promise<void> => {
    for (const text of texts) await expectBodyText(page, text, 12_000);
  };
}

export const BOOT_EXPECTATIONS: Readonly<Record<string, SceneExpectation>> = {
  'boot-boot': { run: boot('正在准备运行环境…') },
  'boot-checking': { run: boot('安装后台工具', '连接浏览器') },
  'boot-installing': { run: boot('安装后台工具', '连接浏览器') },
  'boot-toolchain-installing': { run: boot('检查运行环境', '安装后台工具') },
  'boot-ready': { run: boot('工作台模块市场') },
  'boot-warn-extension': {
    run: async (page) => {
      await boot('未连接', '加载已解压的扩展程序', '先进入工作台')(page);
    },
  },
  'boot-warn-extension-offline': {
    run: async (page) => {
      await boot('未连接', '去 Chrome 应用商店安装扩展', '先进入工作台')(page);
      await expectBodyNotText(page, '加载已解压的扩展程序');
    },
  },
  'boot-warn-extension-version': { run: boot('工作台模块市场') },
  'boot-warn-bridge-incompatible': {
    run: boot('扩展版本不兼容', '打开chrome://extensions', '先进入工作台'),
  },
  'boot-warn-bridge-unknown': {
    run: boot('浏览器连接有问题，但工作台没能识别', '复制给 agent'),
  },
  'boot-warn-daemon': {
    run: boot('后台服务未启动', 'opencli daemon restart'),
  },
  'boot-warn-daemon-stale': {
    run: boot('后台服务需重启', 'opencli daemon stop && opencli daemon restart'),
  },
  'boot-warn-profile': {
    run: boot('待选浏览器账号', 'opencli profile list'),
  },
  'boot-warn-profile-stale': {
    run: boot('待选浏览器账号', '默认的浏览器账号已经失效'),
  },
  'boot-warn-host': {
    run: boot('未验证', 'dsh 的版本是', '先进入工作台'),
  },
  'boot-warn-host-older': {
    run: boot('版本过低', 'npm i -g @deepseek-ai/dsh@latest'),
  },
  'boot-warn-diy': {
    run: boot('检查 DIY 模式', '暂时不可用', 'npm i -g @deepseek-ai/dsh@latest'),
  },
  'boot-warn-diy-broken': {
    run: boot('tool-schedule', '复制给 agent'),
  },
  'boot-warn-diy-preset-missing': {
    run: boot('没有在 dsh 的模式列表里找到「工作台 DIY 模式」', '重新安装'),
  },
  'boot-failed-permission': {
    run: boot('权限不足', 'ERR_PNPM_EACCES: permission denied'),
  },
  'boot-failed-network': {
    run: boot('网络不通', 'ERR_PNPM_META_FETCH_FAIL: EAI_AGAIN'),
  },
  'boot-failed-unknown': {
    run: boot('something went wrong'),
  },
  'boot-failed-path': {
    run: boot('已安装但未找到', 'PATH', '重试'),
  },
  'boot-failed-shell': {
    run: boot('无法连接命令行', 'Error: spawn /bin/sh ENOENT'),
  },
  'boot-failed-host': {
    run: boot('命令行没有返回', '版本探测没有返回', '先进入工作台'),
  },
};
