import { test } from '../fixtures/index.js';
import { expectConsole, expectNoErrorBoundary } from '../lib/assertions.js';
import { readCatalog } from '../lib/scenes.js';
import { SCENE_EXPECTATIONS } from '../expectations/scenes.js';

const scenes = readCatalog();

test.describe('场景验收', () => {
  test.describe.configure({ mode: 'serial' });

  for (const scene of scenes) {
    test(`${scene.group} / ${scene.id}`, async ({ setScene, appPage, consoleErrors }) => {
      const expectation = SCENE_EXPECTATIONS[scene.id];
      test.skip(expectation?.skip !== undefined, expectation?.skip ?? '');
      if (expectation?.run === undefined) {
        throw new Error(`场景 ${scene.id} 缺少独立验收（verify）`);
      }
      test.setTimeout(expectation.timeout ?? 30_000);
      await setScene(scene);
      await expectNoErrorBoundary(appPage, scene);
      await expectation.run(appPage);
      expectConsole(scene, consoleErrors.messages, expectation.allowConsole);
    });
  }
});
