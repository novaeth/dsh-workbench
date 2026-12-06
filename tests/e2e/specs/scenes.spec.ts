import { test } from '../fixtures/index.js';
import { expectConsole, expectGroupMarker, expectNoErrorBoundary } from '../lib/assertions.js';
import { readCatalog } from '../lib/scenes.js';
import { SCENE_EXPECTATIONS } from '../expectations/scenes.js';

const scenes = readCatalog();

test.describe.configure({ timeout: 30_000 });

for (const scene of scenes) {
  test(`${scene.group} / ${scene.id}`, async ({ setScene, appPage, consoleErrors }) => {
    const expectation = SCENE_EXPECTATIONS[scene.id];
    test.skip(expectation?.skip !== undefined, expectation?.skip ?? '');
    await setScene(scene);
    await expectNoErrorBoundary(appPage, scene);
    await expectGroupMarker(appPage, scene);
    expectConsole(scene, consoleErrors.messages);
  });
}
