import type { SceneExpectation } from '../lib/types.js';
import { addCheck } from '../lib/verify.js';

export const ADD_EXPECTATIONS: Readonly<Record<string, SceneExpectation>> = {
  'add-refused-invalid-spec': {
    run: (page) => addCheck(page, { check: '无法识别这个包名或地址', done: '无法识别这个包名或地址' }),
  },
  'add-refused-already-installed': {
    run: (page) => addCheck(page, { check: '这个模块已经安装', done: '这个模块已经安装' }),
  },
  'add-refused-not-found': {
    run: (page) => addCheck(page, { check: '未找到相关模块', done: '未找到相关模块' }),
  },
  'add-refused-not-a-package': {
    run: (page) => addCheck(page, { check: '该路径不存在或不是有效的模块包', done: '该路径不存在或不是有效的模块包' }),
  },
  'add-refused-not-a-bundle': {
    run: (page) => addCheck(page, { check: '这个包无法安装到这里', done: '这个包无法安装到这里' }),
  },
  'add-refused-not-a-module-or-plugin': {
    run: (page) => addCheck(page, { check: '既不是工作台模块，也不是', done: '既不是工作台模块，也不是' }),
  },
  'add-refused-not-a-workbench-module': {
    run: (page) => addCheck(page, { check: '这个包与当前工作台不匹配', done: '这个包与当前工作台不匹配' }),
  },
  'add-refused-module-builtin-missing': {
    run: (page) => addCheck(page, { check: '这个模块声明的依赖有问题', done: '这个模块声明的依赖有问题' }),
  },
  'add-refused-network': {
    run: (page) => addCheck(page, { check: '无法连接模块来源', done: '无法连接模块来源' }),
  },
  'add-refused-unknown': {
    run: (page) => addCheck(page, { check: '无法获取模块信息', done: '无法获取模块信息' }),
  },
  'add-preview': {
    run: (page) => addCheck(page, { check: '版本 0.1.2', done: '最小样本模块' }),
  },
  'add-preview-no-source': {
    run: (page) =>
      addCheck(page, { check: '版本 0.1.2', absent: ['默认安装源'], done: '最小样本模块' }),
  },
  'add-preview-git': {
    run: (page) => addCheck(page, { check: '仓库：', done: '将访问以下站点' }),
  },
  'add-preview-plugin': {
    run: (page) => addCheck(page, { check: '插件名：dashboards', done: '这是一个 opencli 插件' }),
  },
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
