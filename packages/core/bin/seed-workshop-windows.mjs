#!/usr/bin/env node
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runWorkshopSeedCli, workshopPackageRootOfScript } from '../scripts/seed-workshop-runner.mjs';

const mode = process.argv[2] === 'full' ? 'full' : process.argv[2] === 'sync' ? 'sync' : 'entry';
const packageRoot =
  workshopPackageRootOfScript(process.argv[3]) ?? dirname(dirname(fileURLToPath(import.meta.url)));
await runWorkshopSeedCli({ mode, packageRoot });
