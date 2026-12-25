import { readFileSync } from 'node:fs';
import {
  manifestCommandsOf,
  type ReconCommand,
} from './diy-recon';

export function reconCatalogOf(path: string): readonly ReconCommand[] | undefined {
  try {
    return manifestCommandsOf(readFileSync(path, 'utf8'));
  } catch {
    return undefined;
  }
}
