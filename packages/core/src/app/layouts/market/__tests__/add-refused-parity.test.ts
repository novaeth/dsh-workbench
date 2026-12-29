import { describe, expect, it } from 'vitest';
import { zh } from '@dsh-workbench/shared';
import type { BundleInspectProblem } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { problemKey } from '../add/add-module-failure';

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

});
