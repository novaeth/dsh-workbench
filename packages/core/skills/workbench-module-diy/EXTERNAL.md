# 外部供给：`needs` 与安装

`needs` 声明能力依赖；工作台按 `kind` 探测与安装，状态见 `workbench_modules_list`。

四种 `kind`：`bin`（本机命令）/ `extension`（运行时插件）/ `lib`（共用 npm 依赖）/ `env`（环境变量）。每条必写 `purpose`（给用户看的那半句）；`required: false` 只降级、不挡卡片。

```jsonc
"needs": [
  {
    "kind": "extension",
    "runtime": "opencli",
    "name": "acme-workflow",
    "commands": ["acme-read", "acme-write"],
    "purpose": "读写工单",
    "sources": [
      { "kind": "npm", "package": "opencli-plugin-acme", "registryEnv": "ACME_REGISTRY" },
      { "kind": "git", "url": "git@internal:plugin-acme.git" },
      { "kind": "local", "env": "ACME_PLUGIN_PATH" }
    ]
  },
  {
    "kind": "lib",
    "name": "opencli-workflow",
    "version": "^1.1.25",
    "runs": ["opencli"],
    "purpose": "发布编排"
  },
  {
    "kind": "bin",
    "name": "acme",
    "purpose": "平台命令",
    "install": { "kind": "command", "line": "brew install acme/tap/cli", "platforms": ["darwin"] },
    "docs": "https://internal/acme-cli"
  },
  { "kind": "env", "name": "ACME_TOKEN", "purpose": "访问令牌", "secret": true }
]
```

- `sources` 按顺序尝试（本地 → 私有 → 公共）。没写 `sources` =「我自己安装，你只判断」：工作台只探测，不代为安装。`extension` 的 `sources[].kind` 只有 `npm` / `git` / `local`；`lib` 只认 `npm`。未知 `kind` 或 `source.kind` 会失败；未知字段只警告，`x-` 前缀忽略。
- 想让 `bin` 支持一键安装，写 `install.line`（一条可直接粘贴到终端的命令，可用 `platforms` 限定平台）；不写就只显示「缺这条命令」，不出按钮。`docs` 是给人和 agent 看的补充链接。跨平台要么按 `darwin` / `linux` / `win32` 各写一条 `install.platforms`，要么只写你那一个平台并说明；不要让 Windows 用户看到 `brew install`。`install.kind: "npm"` 时，工作台装进隔离运行时并接入 PATH；它还会摊成一条同名 `lib` 一起比对与计数（依赖页多那一行，卸载按引用计数留着），作用域跟 `bin` 走：默认 `runtime` 时它是**必需**的。钉版本写 `install.version`（版本或范围）；不写表示只保证命令在。
- 命令不是 npm 包时（`gh`、`kubectl` 这类），写 `install.kind: "release"`：`repo`（owner/name）、钉住的 `version`、`assets`（`darwin-arm64` / `linux-x64` / `win32-x64` 各用哪份资产名，`${version}` 会被换掉）、`bin`（归档里哪个文件是命令，运行时用 `bin/gh` 这种相对路径），可选 `sha256`（校验和文件名）。工作台下载、校验、解包到运行时 bin 目录，就是工作台提供的那份。
- 内网镜像写 `base`（如 `https://mirror.example/acme`）：下载与校验和都从 `<base>/releases/download/<tag>/` 取，默认才是 GitHub。资产名逐项写，**模板猜不中**（真实产物如 `gh_2.106.0_macOS_arm64.zip` / `..._linux_amd64.tar.gz`，大小写与 amd64 各异）。
- `bin` 默认只认**工作台运行时里的那一份**（`~/.dsh/workbench` 下的入口、opencli、隔离 libs、工具链，以及 Desktop 自带 runtime）：机器上另装的同名命令不算，这样「安装模块」等于「安装完成」。确实归用户自己负责（`gh`、`kubectl` 这类通用工具）才写 `scope: "machine"`，那时 `command -v` 在整条 PATH 找得到的都算。两者必须自洽：`install.kind: "command"` 只配 `machine`；`install.kind: "npm"` 只配默认 `runtime`，写错声明期就红。
- `lib` 自行启动运行时的命令（如发布编排库调用 `execFile('opencli')`）时写 `runs: ["opencli"]`：工作台把「运行 opencli」的执行器注入进去（库侧约定暴露 `setOpencliRunner`），与面板用同一份 opencli（同一套插件与登录状态）。不写 `runs` 时按库自己的 PATH 查找；库版本太旧、没有 `setOpencliRunner` 时只记一条 warn，仍按 PATH 运行，用 `version` 限定那一版即可。
- 未安装完成的文案由模块写：`deps.libInstallCommand({ need, source })` 拼好源与缓存目录，原样输出，放进失败态。
- `contracts` 判据：`apiVersion` 必须是 3；`needs` 走同一份 `NEED_KINDS` 注册表校验（`purpose` 必填；`bin` / `env` 不许带 `sources`（`bin` 要代为安装就写 `install`）；`lib` 只认 npm 源）；声明了 `lib` 必须用 `deps.libInstallCommand`。`runtime` 不认识的，探针给「这个运行时工作台还不认识」的 `unchecked`，等 provider 补上。
