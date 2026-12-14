import { readRuntime } from './runtime.js';

export function hostLabel(): string {
  return readRuntime().target === 'desktop' ? 'DeepSeek Harness' : 'dsh';
}
