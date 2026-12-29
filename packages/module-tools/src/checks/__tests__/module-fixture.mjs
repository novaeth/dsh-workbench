import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const DEFAULT_DSH = {
  workbench: { unit: 'probe' },
  workbenchFaces: { client: 'src/client.tsx', host: 'src/host.ts' },
};

export async function withModuleFixture(files, body, manifest = {}) {
  const root = mkdtempSync(join(tmpdir(), 'wb-check-'));
  try {
    writeFileSync(join(root, 'pnpm-workspace.yaml'), ['packages:', '  - "modules/*"'].join('\n') + '\n');
    const dir = join(root, 'modules', 'demo');
    mkdirSync(dir, { recursive: true });
    const pkg = { name: '@demo/probe', dsh: manifest.dsh ?? DEFAULT_DSH, ...manifest };
    writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg));
    for (const [rel, text] of Object.entries(files)) {
      const full = join(dir, rel);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, text);
    }
    return await body({ root, dir });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
