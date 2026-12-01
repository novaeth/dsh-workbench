import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../long-task/', import.meta.url);
const read = (name: string): string =>
  readFileSync(new URL(name, HERE), 'utf8').replaceAll('\r\n', '\n');

const VIEW = read('SchemaLongTaskView.tsx');

describe('长任务行：第二行的当前阶段', () => {
  it('★★ 活着、已停止、失败都带上当前阶段；失败行让人一眼看出挂在哪一步', () => {
    expect(VIEW).toContain('const step =');
    expect(VIEW).toContain('live || row.status === \'stopped\' || row.status === \'failed\'');
    expect(VIEW).toContain('? row.current');
  });

  it('★★ 只有动作、没有字段的干预在行里直接给按钮；要填回执的才进详情', () => {
    expect(VIEW).toContain('(intervention.fields ?? []).length > 0');
    expect(VIEW).toContain('{ ...intervention, hint: undefined }');
  });

  it('★ ok 行不编一个「当前步骤」出来', () => {
    expect(VIEW).not.toContain("row.status === 'ok' ? row.current");
  });
});
