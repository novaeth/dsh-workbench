import { RELEASE_PACKAGES } from '../release-packages.generated.js';

const WORKSHOP_TOOLCHAIN = '@dsh-workbench/module-tools';

export const SELF_UPDATE_PACKAGES = RELEASE_PACKAGES.filter((name) => name !== WORKSHOP_TOOLCHAIN);

export const CORE_ARTIFACTS = ['client.js', 'dist/client/index.js', 'dist/host/index.js'] as const;
