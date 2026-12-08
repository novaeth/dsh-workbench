import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const cli = path.join(root, 'node_modules', '@playwright', 'test', 'cli.js');
const config = path.join(root, 'tests', 'e2e', 'playwright.config.ts');
const args = process.argv.slice(2).filter((arg) => arg !== '--');
const env = { ...process.env };
const forwarded = [];
for (const arg of args) {
  if (arg.startsWith('--target=')) {
    env.WB_E2E_TARGET = arg.slice('--target='.length);
    continue;
  }
  if (arg === '--headed') {
    env.WB_E2E_HEADFUL = '1';
    forwarded.push('--headed');
    continue;
  }
  forwarded.push(arg);
}
const child = spawn(process.execPath, [cli, 'test', '--config', config, ...forwarded], {
  cwd: root,
  env,
  stdio: 'inherit',
});
child.on('exit', (code, signal) => {
  if (signal !== null) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});
