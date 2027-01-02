import { describe, expect, it } from 'vitest';
import {
  DEPENDENCY_KINDS,
  parseDependencyId,
  sharedIdOfTarget,
  sharedNameOfTarget,
  sharedPartsOfTarget,
  sharedTargetOf,
  specPackageOfTarget,
  targetNameOf,
} from '../market-shared-target';

describe('shared 依赖 target', () => {
  it('三种依赖前缀原样保留，不再拼成 shared:lib:bin:', () => {
    expect(sharedTargetOf('lib:opencli-workflow')).toBe('shared:lib:opencli-workflow');
    expect(sharedTargetOf('extension:dsh-tools')).toBe('shared:extension:dsh-tools');
    expect(sharedTargetOf('bin:gitops')).toBe('shared:bin:gitops');
  });

  it('没有前缀的裸 id 仍按 lib 处理', () => {
    expect(sharedTargetOf('opencli-workflow')).toBe('shared:lib:opencli-workflow');
  });

  it('从 target 取回 id 与名字', () => {
    expect(sharedIdOfTarget('shared:bin:gitops')).toBe('bin:gitops');
    expect(sharedIdOfTarget('shared:extension:dsh-tools')).toBe('extension:dsh-tools');
    expect(sharedNameOfTarget('shared:bin:gitops')).toBe('gitops');
    expect(sharedNameOfTarget('shared:extension:dsh-tools')).toBe('dsh-tools');
    expect(sharedNameOfTarget('shared:lib:opencli-workflow')).toBe('opencli-workflow');
  });

  it('不是 shared target 就没有 id 与名字', () => {
    expect(sharedIdOfTarget('unit:cmdb')).toBeUndefined();
    expect(sharedNameOfTarget('plugin:@acme/notes')).toBeUndefined();
    expect(sharedNameOfTarget('shared:gitops')).toBeUndefined();
  });

  it('shared 目标拆成依赖 kind / name，只认共用的 extension / lib', () => {
    expect(DEPENDENCY_KINDS).toEqual(['extension', 'lib']);
    expect(sharedPartsOfTarget('shared:lib:opencli-workflow')).toEqual({
      kind: 'lib',
      name: 'opencli-workflow',
    });
    expect(sharedPartsOfTarget('shared:extension:dsh-tools')).toEqual({
      kind: 'extension',
      name: 'dsh-tools',
    });
    expect(parseDependencyId('extension:demo')).toEqual({ kind: 'extension', name: 'demo' });
    expect(sharedPartsOfTarget('shared:bin:gitops')).toBeUndefined();
    expect(sharedPartsOfTarget('shared:gitops')).toBeUndefined();
    expect(sharedPartsOfTarget('unit:cmdb')).toBeUndefined();
    expect(parseDependencyId('extension:')).toBeUndefined();
  });

  it('目标展示名：shared 用依赖名，其余用目标正文', () => {
    expect(targetNameOf('shared:lib:opencli-workflow')).toBe('opencli-workflow');
    expect(targetNameOf('unit:gitops')).toBe('gitops');
    expect(targetNameOf('plugin:@acme/notes')).toBe('@acme/notes');
    expect(targetNameOf('shared:gitops')).toBeUndefined();
    expect(targetNameOf('unit:')).toBeUndefined();
    expect(targetNameOf('unit:   ')).toBeUndefined();
  });
});

describe('spec 目标指向的包名', () => {
  it('spec 正文按安装规格解析：带版本与作用域的包名剥掉版本', () => {
    expect(specPackageOfTarget('spec:@acme/a@1.0.0')).toBe('@acme/a');
    expect(specPackageOfTarget('spec:@acme/ab@1.2.0')).toBe('@acme/ab');
    expect(specPackageOfTarget('spec:foo-bar@2.0.0')).toBe('foo-bar');
  });

  it('不是 spec 目标或 spec 为空就没有包名', () => {
    expect(specPackageOfTarget('unit:a')).toBeUndefined();
    expect(specPackageOfTarget('plugin:@acme/ab')).toBeUndefined();
    expect(specPackageOfTarget('spec:')).toBeUndefined();
    expect(specPackageOfTarget('spec:   ')).toBeUndefined();
  });
});
