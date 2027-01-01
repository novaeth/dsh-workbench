import { declarationProblemsOf } from '@dsh-workbench/shared/host-internal/unit';

export function moduleDeclarationProblemsOf(subject, raw) {
  return declarationProblemsOf(subject, raw);
}
