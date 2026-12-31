import { authorTextOf } from '@dsh-workbench/shared/host-internal/supply';

function configValue(exec, root, key) {
  const result = exec('git', ['-C', root, 'config', key], { capture: true, allowFailure: true });
  return result.status === 0 ? result.stdout.trim() : '';
}

export function authorChangeOf(root, manifest, exec) {
  if (authorTextOf(manifest) !== '') return {};
  const name = configValue(exec, root, 'user.name');
  if (name === '') return {};
  const email = configValue(exec, root, 'user.email');
  return {
    author: email === '' ? name : `${name} <${email}>`,
    change: 'author ← git config',
  };
}
