import { stopWorkbench } from './lib/profile.js';
import { readRuntime } from './lib/runtime.js';

export default async function globalTeardown(): Promise<void> {
  try {
    const runtime = readRuntime();
    if (runtime.managedPid !== undefined) await stopWorkbench(runtime.managedPid);
  } catch (error) {
    console.warn('[e2e] 收尾失败', error);
  }
}
