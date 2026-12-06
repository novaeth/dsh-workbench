import { prepareRuntime } from './lib/targets.js';

export default async function globalSetup(): Promise<void> {
  await prepareRuntime();
}
