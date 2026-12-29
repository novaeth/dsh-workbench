import { fakeDshPackage, fakeKit, fakeReact, probeClientApply } from '@dsh-workbench/shared/testing';

const WINDOW_LOCATION = { search: '', href: 'http://127.0.0.1:3081/' };

export { fakeDshPackage, fakeKit, fakeReact };

export function probeClientFace(clientFile, options = {}) {
  return probeClientApply(clientFile, { ...options, location: WINDOW_LOCATION });
}

export function loadRegisteredClientFace(clientFile) {
  const probe = probeClientFace(clientFile);
  if (probe.problems.length > 0) {
    const problem = probe.problems[0];
    if (problem.kind === 'load') throw new Error(problem.message);
    if (problem.kind === 'export') throw new Error('client.js 没有导出 apply（工作台无法挂载该模块）');
    if (problem.kind === 'apply') throw new Error(problem.message);
    throw new Error('client.js 的 apply 没有登记单元');
  }
  return probe.registered;
}
