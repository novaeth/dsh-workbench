import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const COMMIT = 'a'.repeat(40);

export function ok(stdout = '') {
  return { status: 0, stdout, stderr: '' };
}

export function fail(stderr = '') {
  return { status: 1, stdout: '', stderr };
}

export function createFakeCommands({ root, plan = {}, results = {}, defaultFiles = [], remoteUrl = 'https://github.com/demo/probe.git' } = {}) {
  const pushes = [...(plan.pushes ?? results.pushes ?? [])];
  const state = {
    published: new Set(plan.versions ?? []),
    tags: new Set(),
    commits: 0,
    pushes: 0,
    publishCalls: 0,
    staged: [],
    removals: [],
    commitIdentities: [],
    remoteHead: results.remoteHead ?? results.commit ?? COMMIT,
  };
  const calls = [];
  const filesOf = () => (plan.files ?? results.files ?? defaultFiles).map((one) => (typeof one === 'string' ? { path: one } : one));
  const manifestOf = () => JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const fileNameOf = () => {
    const manifest = manifestOf();
    return `${manifest.name.replace(/^@/, '').replace(/[/\\]/g, '-')}-${manifest.version}.tgz`;
  };
  const execNpm = (argv) => {
    const verb = argv[0];
    if (verb === 'whoami') return plan.whoami === undefined ? ok('demo\n') : plan.whoami;
    if (verb === 'run') return plan.gateFail === true ? fail('gate failed') : ok();
    if (verb === 'view') {
      if (argv.includes('dist.tarball')) return ok(`{"version":"${argv[1].split('@').pop()}"}`);
      const version = String(argv[1]).split('@').pop();
      return state.published.has(version) ? ok(`{"version":"${version}"}`) : fail('E404 Not Found');
    }
    if (verb === 'publish') {
      state.publishCalls += 1;
      if (plan.publish !== undefined) return plan.publish;
      state.published.add(manifestOf().version);
      return ok();
    }
    if (verb === 'pack') {
      const files = filesOf();
      if (argv.includes('--dry-run')) return ok(JSON.stringify([{ files }]));
      const at = argv.indexOf('--pack-destination');
      const out = at === -1 ? root : argv[at + 1];
      const filename = fileNameOf();
      if (out !== undefined) writeFileSync(join(out, filename), 'tgz');
      return ok(JSON.stringify([{ filename, files }]));
    }
    return ok();
  };
  const execGit = (argv) => {
    let at = argv[0] === '-C' ? 2 : 0;
    while (argv[at] === '-c') at += 2;
    const verb = argv[at];
    const rest = argv.slice(at + 1);
    if (verb === 'rev-parse' && rest[0] === '--show-toplevel') {
      return plan.gitTop === undefined ? ok(root) : plan.gitTop;
    }
    if (verb === 'rev-parse' && rest[0] === '--abbrev-ref') return ok('main\n');
    if (verb === 'rev-parse' && rest[0] === '-q') {
      return state.tags.has(rest[2].replace('refs/tags/', '')) ? ok('') : fail();
    }
    if (verb === 'rev-parse' && rest[0] === '--verify') {
      return results.hasHead === false ? fail('fatal: Needed a single revision') : ok(`${results.commit ?? COMMIT}\n`);
    }
    if (verb === 'rev-parse' && rest[0]?.endsWith('^{commit}')) return ok(`${COMMIT}\n`);
    if (verb === 'rev-parse' && rest[0] === 'HEAD') return ok(`${results.commit ?? COMMIT}\n`);
    if (verb === 'rev-parse' && rest[0] === 'origin/main') return ok(`${state.remoteHead}\n`);
    if (verb === 'remote' && rest[0] === 'get-url') return ok(`${results.url ?? remoteUrl}\n`);
    if (verb === 'remote') return ok(`${remoteUrl}\n`);
    if (verb === 'config') {
      if (rest[0] === 'user.name') return plan.authorName === undefined ? ok('') : ok(`${plan.authorName}\n`);
      if (rest[0] === 'user.email') return plan.authorEmail === undefined ? ok('') : ok(`${plan.authorEmail}\n`);
      return ok('');
    }
    if (verb === 'status') return results.status ?? ok(plan.dirty ?? '');
    if (verb === 'add') {
      const atRest = rest.indexOf('--');
      state.staged.push(...(atRest === -1 ? rest : rest.slice(atRest + 1)));
      return ok();
    }
    if (verb === 'rm' || verb === 'reset') {
      state.removals.push(verb);
      return ok();
    }
    if (verb === 'commit') {
      state.commits += 1;
      state.commitIdentities.push(argv.join(' '));
      return ok();
    }
    if (verb === 'tag') {
      state.tags.add(rest[0]);
      return ok();
    }
    if (verb === 'push') {
      state.pushes += 1;
      const outcome = pushes.length === 0 ? (plan.push ?? results.push ?? ok()) : pushes.shift();
      if (outcome.status === 0 && results.remoteAfterPush !== undefined) state.remoteHead = results.remoteAfterPush;
      return outcome;
    }
    if (verb === 'ls-remote') return ok(`${state.remoteHead}\trefs/heads/main\n`);
    if (verb === 'ls-tree') {
      const paths = plan.gitFiles ?? filesOf().map((one) => one.path);
      return ok(`${paths.join('\n')}\n`);
    }
    if (verb === 'fetch') return results.fetch ?? ok();
    if (verb === 'checkout') return ok();
    return ok();
  };
  const exec = (command, argv, _options = {}) => {
    calls.push({ command, argv, options: _options });
    if (command.endsWith('node') || command.endsWith('node.exe')) {
      if (plan.gateFail === true && argv.includes('build')) return fail('build failed');
      if (plan.checkFail === true && (argv.includes('check') || argv.includes('design'))) {
        return fail('check failed');
      }
      return ok();
    }
    if (command === 'npm') return execNpm(argv);
    if (command === 'git') return execGit(argv);
    return ok();
  };
  return { exec, state, calls, pushes };
}
