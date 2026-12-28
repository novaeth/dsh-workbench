#!/usr/bin/env node
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runWorkshopSeedCli, workshopPackageRootOfScript } from '../scripts/seed-workshop-runner.mjs';

const packageRoot =
  workshopPackageRootOfScript(process.argv[3]) ?? dirname(dirname(fileURLToPath(import.meta.url)));
await runWorkshopSeedCli({ mode: process.argv[2] ?? 'entry', packageRoot });
