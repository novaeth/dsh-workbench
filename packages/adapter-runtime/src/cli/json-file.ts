import { readJsonObject } from '@dsh-workbench/shared/host-internal/runtime';

export function jsonAt(file: string): Readonly<Record<string, unknown>> | undefined {
  return readJsonObject(file);
}
