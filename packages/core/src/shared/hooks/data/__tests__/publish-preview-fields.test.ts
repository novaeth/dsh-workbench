import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  PUBLISH_PREVIEW_FIELDS,
  publishPreviewArgOf,
  publishPreviewInputOf,
  publishPreviewKeyOf,
  publishPreviewQueryOf,
} from '../publish-preview-fields';

const HERE = new URL('../', import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, HERE), 'utf8');

function hostParamsOf(source: string): readonly string[] {
  return [...source.matchAll(/param\(search, '([^']+)'\)/g)].map((match) => match[1] ?? '');
}

function hostRequestFieldsOf(source: string): readonly string[] {
  const body = /const TEXT_FIELDS = \[([\s\S]*?)\] as const;/.exec(source)?.[1] ?? '';
  return [...body.matchAll(/'([^']+)'/g)].map((match) => match[1] ?? '');
}

describe('发布预览字段声明', () => {
  it('★ 查询编码：九个参数按声明顺序，unit 必带，空值不带，changelog 只按空白判空且原样发出', () => {
    const query = publishPreviewQueryOf({
      unit: 'probe',
      version: '1.0.0',
      author: 'Ada',
      changelog: ' 一条 ',
      changelogType: 'patch',
      workspace: '/w/main',
      session: 's1',
      target: 'market',
      source: 'team',
    });
    expect(query).toEqual({
      unit: 'probe',
      version: '1.0.0',
      author: 'Ada',
      changelog: ' 一条 ',
      changelogType: 'patch',
      workspace: '/w/main',
      session: 's1',
      target: 'market',
      source: 'team',
    });
    expect(Object.keys(query)).toEqual([
      'unit',
      'version',
      'author',
      'changelog',
      'changelogType',
      'workspace',
      'session',
      'target',
      'source',
    ]);
    expect(
      publishPreviewQueryOf({
        unit: 'probe',
        version: '',
        author: '',
        changelog: '   ',
        changelogType: '',
        workspace: '',
        session: '',
        target: '',
        source: '',
      }),
    ).toEqual({ unit: 'probe' });
    expect(publishPreviewQueryOf({})).toEqual({ unit: '' });
  });

  it('★ 审批参数进入请求对象：七参数加工作区与会话；changelogNote 只认字符串、不折叠空白', () => {
    const input = publishPreviewInputOf(
      {
        unit: '  probe  ',
        version: '1.2.3',
        author: ' Ada ',
        changelogNote: ' 第一行\n  第二行 ',
        changelogType: 'patch',
        target: 'market',
        source: 'team',
        labels: ['甲'],
        category: '工具',
      },
      { workspace: '/w/repo', session: 's1' },
    );
    expect(input).toEqual({
      unit: 'probe',
      version: '1.2.3',
      author: 'Ada',
      changelog: ' 第一行\n  第二行 ',
      changelogType: 'patch',
      workspace: '/w/repo',
      session: 's1',
      target: 'market',
      source: 'team',
    });
    expect(publishPreviewInputOf({ unit: 'probe', changelogNote: 7 }, {}).changelog).toBe('');
    expect(publishPreviewInputOf({}, {})).toEqual({
      unit: '',
      version: '',
      author: '',
      changelog: '',
      changelogType: '',
      target: '',
      source: '',
    });
  });

  it('★ 加载 key：九个字段任一变化都换 key，其余参数不参与', () => {
    const args = {
      unit: 'probe',
      version: '1.2.3',
      author: 'Ada',
      changelogNote: '这次修了几处',
      changelogType: 'patch',
      target: 'market',
      source: 'team',
      labels: ['甲'],
      category: '工具',
      refresh: false,
    };
    const deps = { workspace: '/w/repo', session: 's1' };
    const base = publishPreviewKeyOf(args, deps);
    expect(base).toBe(['probe', '1.2.3', 'Ada', '这次修了几处', 'patch', '/w/repo', 's1', 'market', 'team'].join('\u0000'));
    expect(publishPreviewKeyOf({ ...args, labels: ['乙'], category: '别的', refresh: true }, deps)).toBe(base);
    for (const key of ['unit', 'version', 'author', 'changelogNote', 'changelogType', 'target', 'source']) {
      expect(publishPreviewKeyOf({ ...args, [key]: 'changed' }, deps), key).not.toBe(base);
    }
    expect(publishPreviewKeyOf(args, { ...deps, workspace: '/other' })).not.toBe(base);
    expect(publishPreviewKeyOf(args, { ...deps, session: 's2' })).not.toBe(base);
    expect(publishPreviewKeyOf(args, { ...deps, workspace: undefined })).not.toBe(base);
    expect(publishPreviewKeyOf({ ...args, changelogNote: 7 }, deps)).not.toBe(base);
  });

  it('★ 审批参数读取：按声明把参数名映射到字段值', () => {
    expect(publishPreviewArgOf({ unit: ' probe ', target: 'market' }, 'unit')).toBe('probe');
    expect(publishPreviewArgOf({ unit: 'probe' }, 'version')).toBe('');
    expect(publishPreviewArgOf({}, 'changelog')).toBe('');
    const changelog = PUBLISH_PREVIEW_FIELDS.find((field) => field.key === 'changelog');
    expect(changelog).toMatchObject({ arg: 'changelogNote', param: 'changelog' });
    expect(PUBLISH_PREVIEW_FIELDS.every((field) => field.inKey)).toBe(true);
  });
});

describe('发布预览字段与宿主发布请求对齐', () => {
  const HOST_ROUTE = read('../../../modules/panels/model/publish/publish-preview-routes.ts');
  const HOST_REQUEST = read('../../../modules/panels/model/publish/publish-request.ts');

  it('★ 宿主预览路由读的请求参数与字段声明逐项一致', () => {
    const consumed = [...new Set(hostParamsOf(HOST_ROUTE))].sort();
    const declared = PUBLISH_PREVIEW_FIELDS.map((field) => field.param).sort();
    expect(consumed).toEqual(declared);
  });

  it('★ 浏览器审批参数名与宿主发布请求字段一致：unit 是模块选择，不在请求字段里', () => {
    const hostFields = hostRequestFieldsOf(HOST_REQUEST);
    expect(hostFields).toContain('changelogNote');
    for (const field of PUBLISH_PREVIEW_FIELDS) {
      if (field.arg === undefined || field.arg === 'unit') continue;
      expect(hostFields, field.arg).toContain(field.arg);
    }
  });

  it('★ 浏览器侧不 import 宿主实现', () => {
    const source = read('publish-preview-fields.ts');
    expect(source).not.toContain('shared/api/host');
    expect(source).not.toContain('modules/panels');
  });
});
