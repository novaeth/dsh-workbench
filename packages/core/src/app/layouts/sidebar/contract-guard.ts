import { SIDEBAR_CHILD_SLOTS, SIDEBAR_FACTORY_CHILD_SLOTS } from '@dsh-workbench/shared';

export type DeclarationProbe = (key: string) => unknown;

export const SIDEBAR_OWNED_SLOTS: readonly string[] = [
  'sidebar',
  ...Object.keys(SIDEBAR_CHILD_SLOTS),
  ...Object.values(SIDEBAR_FACTORY_CHILD_SLOTS).flatMap((children) => Object.keys(children)),
];

export function missingDeclarations(
  probe: DeclarationProbe | undefined,
  keys: readonly string[] = SIDEBAR_OWNED_SLOTS,
): readonly string[] {
  if (probe === undefined) return [];
  return keys.filter((key) => probe(key) === undefined);
}
