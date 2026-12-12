import type { SceneExpectation } from '../lib/types.js';
import { addCheck } from '../lib/verify.js';

export const ADD_EXPECTATIONS: Readonly<Record<string, SceneExpectation>> = {
  'add-installing': {
    run: (page) =>
      addCheck(page, {
        check: '版本 0.1.2',
        install: true,
        installText: '模块安装中…',
        cancel: true,
        cancelText: '正在取消…',
        done: '正在取消…',
      }),
  },
  'add-needs-approval': {
    run: (page) =>
      addCheck(page, {
        check: '版本 0.1.2',
        install: true,
        installText: '安装脚本需要批准',
        done: '允许并安装',
      }),
  },
  'add-failed-registry': {
    allowConsole: [/Failed to load resource: the server responded with a status of 500/u],
    run: (page) =>
      addCheck(page, {
        check: '版本 0.1.2',
        install: true,
        installText: '模块安装失败',
        done: '来源里没有这个包',
      }),
  },
  'add-failed-pnpm': {
    allowConsole: [/Failed to load resource: the server responded with a status of 500/u],
    run: (page) =>
      addCheck(page, {
        check: '版本 0.1.2',
        install: true,
        installText: '模块安装失败',
        done: '命令执行出错',
      }),
  },
  'add-failed-host': {
    allowConsole: [/Failed to load resource: the server responded with a status of 500/u],
    run: (page) =>
      addCheck(page, {
        check: '版本 0.1.2',
        install: true,
        installText: '模块安装失败',
        done: '夹具失败',
      }),
  },
  'add-done-applied': {
    run: (page) =>
      addCheck(page, {
        check: '版本 0.1.2',
        install: true,
        installText: '已生效。',
        done: '模块已安装',
      }),
  },
  'add-done-plugin': {
    run: (page) =>
      addCheck(page, {
        spec: 'acme-plugin-inventory',
        check: '插件名：inventory',
        install: true,
        installText: '这不是工作台模块',
        done: '模块已安装',
      }),
  },
  'add-done-restart': {
    run: (page) =>
      addCheck(page, {
        check: '版本 0.1.2',
        install: true,
        installText: '安装完成，重启后生效。',
        done: '模块已安装',
      }),
  },
  'add-not-a-module': {
    run: (page) =>
      addCheck(page, {
        check: '版本 0.1.2',
        install: true,
        installText: '这不是工作台模块',
        remove: true,
        done: '模块已移除',
      }),
  },
  'add-cancelled': {
    run: (page) =>
      addCheck(page, {
        check: '版本 0.1.2',
        install: true,
        installText: '已取消',
        done: '已取消',
      }),
  },
  'add-removed': {
    run: (page) =>
      addCheck(page, {
        check: '版本 0.1.2',
        install: true,
        installText: '这不是工作台模块',
        remove: true,
        done: '模块已移除',
      }),
  },
};
