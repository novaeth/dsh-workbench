import { describe, expect, it } from 'vitest';
import { marketWriteIntentOf } from '../market-write/intent';

describe('市场写入意图', () => {
  it('按动作给出默认 verb / kind / landing', () => {
    expect(marketWriteIntentOf({ action: 'install', target: 'unit:a' })).toMatchObject({
      action: 'install', target: 'unit:a', verb: 'install', kind: 'installing', landing: 'roster',
    });
    expect(marketWriteIntentOf({ action: 'install', target: 'unit:a', verb: 'install-deps' })).toMatchObject({
      verb: 'install-deps', kind: 'installing-deps', landing: 'roster',
    });
    expect(marketWriteIntentOf({ action: 'uninstall', target: 'unit:a' })).toMatchObject({
      verb: 'remove', kind: 'removing', landing: 'removal',
    });
    expect(marketWriteIntentOf({ action: 'update', target: 'unit:a' })).toMatchObject({
      verb: 'update-deps', kind: 'updating-deps', landing: 'capability',
    });
    expect(marketWriteIntentOf({ action: 'install-bundle', target: 'spec:@a/b' })).toMatchObject({
      verb: 'install', kind: 'installing', landing: 'roster',
    });
    expect(marketWriteIntentOf({ action: 'install-version', target: 'spec:@a/b@1' })).toMatchObject({
      verb: 'update-version', kind: 'updating', landing: 'version',
    });
    expect(marketWriteIntentOf({ action: 'update-bundle', target: 'unit:a' })).toMatchObject({
      verb: 'update', kind: 'updating', landing: 'roster',
    });
    expect(marketWriteIntentOf({ action: 'remove-bundle', target: 'spec:@a/b' })).toMatchObject({
      verb: 'remove', kind: 'removing', landing: 'removal',
    });
    expect(marketWriteIntentOf({ action: 'update-dependency', target: 'shared:lib:x' })).toMatchObject({
      verb: 'update-deps', kind: 'updating-deps', landing: 'shared',
    });
    expect(marketWriteIntentOf({ action: 'update-plugin', target: 'plugin:p' })).toMatchObject({
      verb: 'update', kind: 'updating', landing: 'plugin',
    });
    expect(marketWriteIntentOf({ action: 'uninstall-plugin', target: 'plugin:p' })).toMatchObject({
      verb: 'remove', kind: 'removing', landing: 'removal',
    });
    expect(marketWriteIntentOf({ action: 'update-workbench', target: 'workbench:self' })).toMatchObject({
      verb: 'update-workbench', kind: 'updating', landing: 'workbench',
    });
    expect(marketWriteIntentOf({ action: 'migrate-workbench', target: 'workbench:self' })).toMatchObject({
      verb: 'migrate-workbench', kind: 'migrating', landing: 'migration',
    });
    expect(marketWriteIntentOf({ action: 'dismiss-followup', target: 'followup:x' })).toMatchObject({
      verb: 'dismiss-followup', kind: 'dismissing', landing: 'none',
    });
  });

  it('保留调用方给的 requestId / pkg / version / label / origin', () => {
    expect(
      marketWriteIntentOf({
        action: 'install-bundle',
        target: 'unit:a',
        requestId: 'req-1',
        pkg: '@a/b',
        version: '1.0.0',
        label: 'A',
        origin: 'card',
      }),
    ).toEqual({
      action: 'install-bundle',
      target: 'unit:a',
      verb: 'install',
      kind: 'installing',
      landing: 'roster',
      requestId: 'req-1',
      pkg: '@a/b',
      version: '1.0.0',
      label: 'A',
      origin: 'card',
    });
  });
});
