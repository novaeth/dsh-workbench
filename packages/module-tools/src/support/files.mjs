import { basename, join, relative, sep } from 'node:path';
import { walkFiles } from '@dsh-workbench/shared/host-internal/runtime';

const DEFAULT_SKIP_DIRS = ['node_modules', 'dist'];
const DEFAULT_EXTENSIONS = /\.tsx?$/;
const TEST_FILE = /\.test\.[cm]?[jt]sx?$/;

export function isTestSource(file) {
  return /(^|[\\/])__tests__[\\/]/.test(file) || /\.test\.[cm]?tsx?$/.test(file);
}

export function posixRelativeOf(from, to) {
  return relative(from, to).split(sep).join('/');
}

export function moduleSourceFilesOf(pkgDir) {
  return sourceFilesOf(join(pkgDir, 'src'), { skipDirs: ['__tests__', 'node_modules'], skipTests: true });
}

export function sourceFilesOf(dir, options = {}) {
  const skipDirs = options.skipDirs ?? DEFAULT_SKIP_DIRS;
  const extensions = options.extensions === undefined ? DEFAULT_EXTENSIONS : options.extensions;
  const pattern = extensions instanceof RegExp ? extensions : null;
  const suffixes = extensions === null || pattern !== null ? null : [...extensions];
  const files = walkFiles(dir, {
    skipDirs: [...skipDirs],
    ...(suffixes === null ? {} : { extensions: suffixes }),
  });
  const kept = [];
  for (const file of files) {
    const name = basename(file);
    if (options.skipTests === true && TEST_FILE.test(name)) continue;
    if (pattern !== null && !pattern.test(name)) continue;
    kept.push(file);
  }
  return kept;
}
