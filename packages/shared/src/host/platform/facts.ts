import type { HostOs } from '../../contract/protocol/platform.js';

export function platformOf(): NodeJS.Platform {
  return process.platform;
}

export function hostOsOf(platform: NodeJS.Platform | HostOs = platformOf()): HostOs {
  if (platform === 'darwin' || platform === 'win32' || platform === 'linux') return platform;
  return 'other';
}
