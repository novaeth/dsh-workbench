import { describe, expect, it } from 'vitest';
import { zh } from '@dsh-workbench/shared';
import type { BundleInspectProblem } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { previewOf, previewSourceOf, problemKey } from '../add/add-module-text';

const PROBLEM_TEXT: Readonly<Record<BundleInspectProblem, string>> = {
  'invalid-spec': '无法识别这个包名或地址',
  'already-installed': '这个模块已经安装',
  'not-found': '未找到相关模块',
  'not-a-package': '该路径不存在或不是有效的模块包',
  'not-a-bundle': '这个包无法安装到这里',
  'not-a-module-or-plugin': '既不是工作台模块，也不是',
  'not-a-workbench-module': '这个包与当前工作台不匹配',
  'module-builtin-missing': '这个模块有一个依赖不可用',
  network: '无法连接模块来源',
  unknown: '无法获取模块信息',
};

describe('添加模块的拒绝态迁到单测', () => {
  it('★ 十种拒绝原因都能落到用户看得到的那句话（原 add-refused-*）', () => {
    for (const [problem, text] of Object.entries(PROBLEM_TEXT) as [BundleInspectProblem, string][]) {
      const key = problemKey(problem);
      expect((zh as Record<string, string>)[key], key).toContain(text);
    }
  });

  it('★ 预览：版本、描述、来源都从检查结果来（原 add-preview*）', () => {
    const preview = previewOf(
      {
        status: 'accepted',
        kind: 'registry',
        name: '@acme/module-hello',
        version: '0.1.2',
        description: '最小样本模块',
        bundle: true,
        registry: 'https://registry.npmmirror.com/',
      },
      '@acme/module-hello',
    );

    expect(preview).toMatchObject({ kind: 'module', version: '0.1.2', description: '最小样本模块' });
    expect(preview.source).toMatchObject({ kind: 'registry' });
  });

  it('★ git 来源：仓库地址与引用不丢（原 add-preview-git）', () => {
    const source = previewSourceOf('git+https://github.com/acme/module-hello.git#main', 'git');

    expect(source).toMatchObject({ kind: 'git', repo: 'github.com/acme/module-hello', ref: 'main' });
  });

  it('★ 插件预览：插件名与来源（原 add-preview-plugin）', () => {
    const preview = previewOf(
      {
        status: 'plugin',
        pkg: 'acme-plugin-dashboards',
        pluginName: 'dashboards',
        version: '1.0.0',
        registry: 'https://registry.npmmirror.com/',
      },
      'acme-plugin-dashboards',
    );

    expect(preview).toMatchObject({ kind: 'plugin', pluginName: 'dashboards', version: '1.0.0' });
  });
});
