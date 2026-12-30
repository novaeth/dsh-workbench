import { declarationProblemsOf } from '@dsh-workbench/shared/host-internal/base';

export function moduleDeclarationProblemsOf(subject, raw) {
  return declarationProblemsOf(subject, raw);
}
