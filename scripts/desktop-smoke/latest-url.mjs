import { latestDesktopOf } from './remote.mjs';

const arg = process.argv[process.argv.indexOf('--platform') + 1];
const latest = await latestDesktopOf(arg === 'win' ? 'win' : 'mac');
process.stdout.write(latest.url);
