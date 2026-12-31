import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { posixRelativeOf, sourceFilesOf } from '../support/files.mjs';
import { sourceFactsOf } from '../support/source-facts.mjs';
import { scopedModulePackages } from '../support/scope.mjs';
import { resultOf } from '../support/result.mjs';
import { moduleSpecifierOf } from '../support/module-specifier.mjs';

export const title = '模块不指向工作台';

export async function run(options = {}) {
  const modules = scopedModulePackages(options);
  const problems = [];
  for (const pkg of modules) {
    const unit = pkg.manifest.dsh?.workbench?.unit;
    const src = join(pkg.dir, 'src');
    const viaPlatform = /(^|\/)platform-/.test(
      Object.keys({ ...(pkg.manifest.dependencies ?? {}), ...(pkg.manifest.devDependencies ?? {}) }).join(' '),
    );
    if (unit === undefined) continue;
    for (const file of sourceFilesOf(src)) {
      const text = readFileSync(file, 'utf8');
      for (const one of sourceFactsOf(text, file).imports) {
        if (!one.specifier.startsWith('@/')) continue;
        const specifier = one.specifier;
        const classification = moduleSpecifierOf(specifier, { unit });
        const own = classification.kind === 'own';
        const selfPlatform = classification.kind === 'platform' && !viaPlatform;
        if (own || selfPlatform) continue;
        problems.push(
          `${pkg.manifest.name}: ${posixRelativeOf(pkg.dir, file)}:${one.line} 用了 ${specifier} —— ` +
            `模块只允许引用自己的 @/modules/${unit}/*；共享代码通过包名引用，平台知识通过包名或本包的 @/platforms/* 引入（使用平台包后不得再使用）`,
        );
      }
    }
  }

  return resultOf(problems, modules.length === 0, {
    skip: '没有模块包（没有声明 dsh.workbench 的包）—— 没有源码需要检查 @/',
    pass: `${modules.length} 个模块的 src 里没有指向工作台的 @/`,
  });
}
