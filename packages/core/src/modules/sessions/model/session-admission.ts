export interface SessionAdmissionFacts {
  readonly origin?: string | undefined;
  readonly blank: boolean;
  readonly archived?: boolean | undefined;
  readonly current?: boolean | undefined;
  readonly engaged?: boolean | undefined;
}

export function sessionAdmittedOf(facts: SessionAdmissionFacts): boolean {
  if (facts.archived === true) return false;
  if (facts.origin === 'subagent') return false;
  return !facts.blank || facts.current === true || facts.engaged === true;
}
