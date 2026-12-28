import { join } from 'node:path';
import { ensureDir, writeTextFile } from '../runtime/fs/fs-write.js';

interface WorkshopSkeletonPaths {
  readonly diy: string;
  readonly manifest: string;
  readonly packages: string;
}

interface WorkshopSkeletonSpecs {
  readonly core: string;
  readonly moduleTools: string;
  readonly shared: string;
}

interface WorkshopSkeletonTarget {
  readonly specs: WorkshopSkeletonSpecs;
  readonly primitives: string;
  readonly pnpmPin: string;
}

export function writeWorkshopSkeleton(paths: WorkshopSkeletonPaths, target: WorkshopSkeletonTarget): void {
  ensureDir(paths.packages);
  const primitiveLine =
    target.primitives === ''
      ? ''
      : `    "@deepseek-ai/dsh-client-ui-primitives": ${JSON.stringify(target.primitives)},`;
  const manifest = `{
  "name": "dsh-workbench-diy",
  "version": "0.0.0",
  "private": true,
  "description": "DIY 工坊：在这里创建工作台模块。这个目录由 dsh-workbench 的 setup 生成，手动修改会被覆盖。",
  "packageManager": ${JSON.stringify(target.pnpmPin)},
  "devDependencies": {
    "@dsh-workbench/core": ${JSON.stringify(target.specs.core)},
    "@dsh-workbench/module-tools": ${JSON.stringify(target.specs.moduleTools)},
    "@dsh-workbench/shared": ${JSON.stringify(target.specs.shared)},
${primitiveLine}
    "@types/node": "^24.19.0",
    "@types/react": "^19.3.0",
    "esbuild": "^0.28.2",
    "react": "^19.3.0",
    "typescript": "5.9",
    "vitest": "^5.0.2"
  }
}
`;
  writeTextFile(paths.manifest, manifest);
  writeTextFile(
    join(paths.diy, 'pnpm-workspace.yaml'),
    `packages:
  - "packages/*"

# esbuild 的构建脚本要放行：pnpm 默认不运行依赖的 postinstall，而模块的构建就是 esbuild。
# 不放行的话每次 install 都会输出一行
# \`[ERR_PNPM_IGNORED_BUILDS] Ignored build scripts: esbuild@0.28.2\` —— 看起来像失败，
# 其实退出码是 0。
# 钉在 10.32.1 之后这个键名是对的（同一代 pnpm 也从 package.json 的 \`pnpm\` 段读它，
# 仓库根也是这样配置的）；换 pnpm 11 会变成 \`allowBuilds\`，所以上面那句「钉住 pnpm」是前提。
onlyBuiltDependencies:
  - esbuild
`,
  );
  const diy = paths.diy.replaceAll('\\', '/');
  writeTextFile(
    join(paths.diy, '.npmrc'),
    `# 工坊自己的 store 与 cache。
#
# 为什么必须指进来：agent 的 shell 运行在**会话沙箱**里，可写根就是会话 cwd（= 这个目录）。
# 而 pnpm 默认的 store（例如 ~/Library/pnpm/store/v10）与 npm 默认的 cache（~/.npm）
# 都在可写根**之外** —— 不指进来的话，agent 在会话里运行一次 pnpm install 会被沙箱拒（EPERM），
# 而"给模块添加一个依赖"只有这一种方式。setup 时的安装由人运行，不受沙箱限制，但用的也是这份配置，
# 因此安装一次之后 agent 那边也能继续安装。
store-dir=${diy}/.pnpm-store
cache-dir=${diy}/.npm-cache
`,
  );
  writeTextFile(
    join(paths.diy, 'README.md'),
    `# DIY 工坊

工作台模块在这里创建。**一个模块一个目录**，都位于 \`packages/\` 下。

- 这个目录是「DIY 会话」的工作目录 —— 在对话里让 agent 创建模块，它就会写在这里。
- 依赖已经安装完成（\`@dsh-workbench/core\` / \`module-tools\` / \`shared\` / react / typescript / vitest）。
- 创建一个新模块：\`dsh-wb-module init <名字> --dir packages/module-<名字>\`
  （\`dsh-wb-module\` 挂在 PATH 上、与 cwd 无关；写成 \`pnpm exec dsh-wb-module …\` 也对）
- 每个模块自己的四件事：\`pnpm build\` / \`pnpm typecheck\` / \`pnpm test\` / \`pnpm selfcheck\`，
  外加 \`dsh-wb-module check\` 的十七条判据。

不要手动修改这个目录下的 \`package.json\` / \`pnpm-workspace.yaml\` / \`.npmrc\`：
它们由 \`dsh-workbench setup\` 生成，模块需要添加依赖时，将依赖写入**模块自己**的 \`package.json\`。
`,
  );
  writeTextFile(
    join(paths.diy, 'AGENTS.md'),
    `# DIY 工坊 · agent 说明

模块位于 \`packages/\`，一个模块一个目录。创建模块：

    dsh-wb-module init <名字> --dir packages/module-<名字>

## 依赖

依赖安装在这个工坊根（\`packages/\` 的上一层），已经安装完成；模块包里不要再次运行 \`pnpm install\`：

- 缺依赖 / 工具链换代：在**宿主终端**的工坊根运行 \`pnpm install\`；\`dsh-workbench setup\` 也做这件事。
- 会话沙箱里直接运行 \`pnpm install\` 会 EPERM：link 目标在可写根之外。
- 模块需要添加依赖时，将依赖写入**模块自己**的 \`package.json\`，再在工坊根安装一次。

## 每个模块

\`pnpm build\` / \`pnpm typecheck\` / \`pnpm test\` / \`pnpm selfcheck\`，外加 \`dsh-wb-module check\`
（十七条判据）；单独运行一条：\`dsh-wb-module check --only <判据>\`。

这个目录的 \`package.json\` / \`pnpm-workspace.yaml\` / \`.npmrc\` 由 setup 生成，手动修改会被覆盖。
`,
  );
}
