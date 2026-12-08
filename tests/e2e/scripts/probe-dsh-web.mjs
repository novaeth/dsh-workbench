import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..', '..');
const coreRoot = path.join(root, 'packages', 'core');
const out = path.join(root, 'tests', 'e2e', 'reports', 'probe-dsh-web');
mkdirSync(out, { recursive: true });

function section(title) {
  console.log(`\n===== ${title} =====`);
}

function invoke(bin, args) {
  if (process.platform === 'win32' && !bin.toLowerCase().endsWith('.exe')) {
    return { file: process.env.ComSpec ?? 'cmd.exe', args: ['/d', '/c', bin, ...args] };
  }
  return { file: bin, args };
}

function run(bin, args, env, timeoutMs) {
  const command = invoke(bin, args);
  return new Promise((resolve) => {
    const child = spawn(command.file, command.args, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '';
    child.stdout.on('data', (chunk) => { text += String(chunk); });
    child.stderr.on('data', (chunk) => { text += String(chunk); });
    const timer = setTimeout(() => {
      if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      else child.kill('SIGKILL');
    }, timeoutMs);
    child.on('error', (error) => { clearTimeout(timer); resolve({ code: -1, text: text + String(error) }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, text }); });
  });
}

function cleanEnv(extra) {
  const env = { ...process.env, ...extra };
  for (const key of ['DSH_PROFILE', 'DSH_PROFILE_DIR', 'DSH_WEB_URL', 'DSH_SESSION_ID', 'DSH_SHELL']) delete env[key];
  return env;
}

function report(title, result) {
  section(title);
  console.log(`exit=${String(result.code)}`);
  console.log(result.text.slice(-4000));
}

const home = mkdtempSync(path.join(tmpdir(), 'dsh-probe-'));
const env = cleanEnv({ DSH_HOME: home, HUSKY: '0' });
section('env');
console.log(`cwd=${root}`);
console.log(`DSH_HOME=${home}`);
console.log(`PATH=${process.env.PATH ?? ''}`);

report('dsh --version', await run('dsh', ['--version'], env, 60_000));
report('dsh web --help', await run('dsh', ['web', '--help'], env, 60_000));
report('dsh e2e --from-default-profile web --dump-config', await run('dsh', ['e2e', '--from-default-profile', 'web', '--dump-config'], env, 180_000));
report('dsh plugin add link', await run('dsh', ['plugin', '--profile', 'e2e', 'add', `link:${coreRoot}`], env, 240_000));

const profileDir = path.join(home, 'profiles', 'e2e');
section('profile dir');
console.log(`exists=${String(existsSync(profileDir))}`);
if (existsSync(profileDir)) console.log(readdirSync(profileDir).join('\n'));

function resolveDshBin() {
  const dirs = (process.env.PATH ?? '').split(path.delimiter);
  for (const dir of dirs) {
    const pkg = path.join(path.dirname(dir), '@deepseek-ai', 'dsh', 'package.json');
    if (!existsSync(pkg)) continue;
    const parsed = JSON.parse(readFileSync(pkg, 'utf8'));
    const bin = typeof parsed.bin === 'string' ? parsed.bin : parsed.bin?.dsh;
    if (typeof bin !== 'string') continue;
    return path.resolve(path.dirname(pkg), bin);
  }
  return '';
}

const port = 42000 + Math.floor(Math.random() * 2000);
const direct = resolveDshBin();
section('dsh 入口');
console.log(`bin=${direct === '' ? '（没找到）' : direct}`);
const launch = direct === ''
  ? invoke('dsh', ['e2e', '--port', String(port), '--no-open'])
  : { file: process.execPath, args: [direct, 'e2e', '--port', String(port), '--no-open'] };
const child = spawn(launch.file, launch.args, {
  cwd: root,
  env: cleanEnv({
    DSH_HOME: home,
    DSH_WORKBENCH_HOME: path.join(home, 'workbench'),
    DSH_WORKBENCH_ROOT: coreRoot,
    DSH_WB_SHELL_ROOT: coreRoot,
    WORKBENCH_PROFILE: 'e2e',
    WB_FIXTURE_TIME_SCALE: '0.2',
  }),
  detached: true,
  stdio: ['ignore', 'pipe', 'pipe'],
});
let live = '';
child.stdout.on('data', (chunk) => { live += String(chunk); });
child.stderr.on('data', (chunk) => { live += String(chunk); });
child.on('error', (error) => { live += `\nspawn error ${String(error)}\n`; });
section('dsh web 启动');
console.log(`pid=${String(child.pid)} port=${String(port)}`);
const deadline = Date.now() + 90_000;
let matched = '';
while (Date.now() < deadline) {
  const match = /dsh web:\s*(http\S+)/u.exec(live);
  if (match?.[1] !== undefined) { matched = match[1]; break; }
  await new Promise((resolve) => setTimeout(resolve, 500));
}
console.log(`loginUrl=${matched === '' ? '（没等到）' : matched}`);
console.log(`exited=${String(child.exitCode)} signaled=${String(child.signalCode)}`);
console.log(live.slice(-6000));
writeFileSync(path.join(out, 'workbench.log'), live);
for (const dir of [path.join(home, 'logs'), path.join(process.env.USERPROFILE ?? '', '.dsh', 'logs')]) {
  section(`日志 ${dir}`);
  if (!existsSync(dir)) {
    console.log('（没有这个目录）');
    continue;
  }
  for (const name of readdirSync(dir).slice(-5)) {
    const file = path.join(dir, name);
    console.log(`--- ${name}`);
    try {
      console.log(readFileSync(file, 'utf8').slice(-3000));
    } catch (error) {
      console.log(String(error));
    }
  }
}
if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
else child.kill('SIGKILL');
