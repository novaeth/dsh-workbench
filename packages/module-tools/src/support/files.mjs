import { existsSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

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
  const skipDirs = new Set(options.skipDirs ?? DEFAULT_SKIP_DIRS);
  const extensions = options.extensions === undefined ? DEFAULT_EXTENSIONS : options.extensions;
  const skipTests = options.skipTests === true;
  const filesIn = (at) =>
    readdirSync(at, { withFileTypes: true }).flatMap((entry) => {
      if (skipDirs.has(entry.name)) return [];
      const full = join(at, entry.name);
      if (entry.isDirectory()) return filesIn(full);
      if (skipTests && TEST_FILE.test(entry.name)) return [];
      if (extensions === null) return [full];
      if (extensions instanceof RegExp) return extensions.test(entry.name) ? [full] : [];
      return [...extensions].some((extension) => entry.name.endsWith(extension)) ? [full] : [];
    });
  return existsSync(dir) ? filesIn(dir) : [];
}
