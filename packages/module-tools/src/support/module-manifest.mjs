import { declarationProblemsOf } from '@dsh-workbench/shared/host-internal';

export function moduleDeclarationProblemsOf(subject, raw) {
  return declarationProblemsOf(subject, raw);
}
