# @dsh-workbench/core

工作台是 **DeepSeek Harness 的一个插件**：用一句话把你在多个平台上的日常流程，定制成自己的 AI 工作流。
左栏项目与会话，中间常驻对话，右侧一列自定义看板；dsh 本体不做修改。

工作台本身不带业务模块。看板的内容来自已安装的模块；模块安装在本机，所有项目共用。
缺少的视角可以让 agent 创建。

## 安装

工作台安装在 **Desktop（DeepSeek Harness.app）** 中，和其它插件一样：

1. 打开 Desktop 侧栏 **Plugins → Add plugin**
2. 填 `@dsh-workbench/core`，**Install → Enable now**
3. 重新打开窗口 / 刷新

安装后，模块市场、看板与设置都会出现；会话、项目与附件沿用 Desktop 现有的配置，不需要迁移。
在 Desktop 中，页面调试不可用；站点探索（带地址的 `read=`）、录制与看板照常。不带站点地址的查看与操作会被拒绝，并说明下一步。

先决条件：

| 要有 | 为什么 |
|---|---|
| Desktop（DeepSeek Harness.app） | 工作台作为插件安装在里面 |
| Chrome / Edge / Brave / Chromium / Vivaldi | 看板要借助浏览器里的登录状态读取数据；第一次打开时安装一次 OpenCLI 浏览器扩展 |

### 安装一次 OpenCLI 浏览器扩展

工作台会自动安装 opencli 的隔离运行时，但扩展必须在浏览器里安装一次：看板读取的是浏览器里的登录状态。
Chrome / Edge / Brave / Chromium / Vivaldi 都支持。请从
[Chrome 应用商店](https://chromewebstore.google.com/detail/opencli/ildkmabpimmkaediidaifkhjpohdnifk)
安装并启用，安装后保持浏览器打开。

没有外网时，可以加载工作台自带的扩展副本：打开 `chrome://extensions`，开启「开发者模式」，
点击「加载已解压的扩展程序」，目录选择「准备工作台」页面上显示的路径（默认
`~/.dsh/workbench/opencli/extension`；`DSH_WORKBENCH_HOME` 指到别处时随之改变）。
这个路径固定不变：更新工作台不需要重新选择目录；只有扩展自身升级时，才需要在 `chrome://extensions`
里点击一次「重新加载」。

不安装也能进入工作台，只是依赖登录状态的看板取不到数据。

## 第一次打开

第一次打开会先出现「准备工作台」页面，依次执行启动检查：

- **准备运行环境**：安装 opencli 的隔离运行时，放在 `~/.dsh/workbench/opencli/`。它通过修改 `HOME` 和插件目录，
  与本机环境隔离，**完全不影响**本机已有的 `~/.opencli`。
- **连接浏览器**：即上面的扩展安装。「连接浏览器」显示已连接，说明配置成功。「准备工作台」还提供
  「打开浏览器」：点击后打开上次承载扩展的浏览器（未记录时使用 Chrome），打开后自动复检；冷启动需要切到前台，
  无法在后台完成。
- **登录平台**：按模块提示登录，每个平台登录一次；完成后回到工作台选择「重试」。工作台不做自动重试，
  因为无法确定登录何时完成。
- 安装失败（没有网络，或安装源无法访问）时，失败提示里会有一条可以直接复制到终端执行的命令。
  这条命令需要在终端里运行，因为工作台发起的命令受文件访问限制。
- 没有登录或安装失败都会显示**明确的失败状态**，不会出现白屏。也可以选择「先进入工作台」，
  等连接正常后再选择「重试」。

启动检查提示连接了多个浏览器账号时，会要求先选择一个默认账号：页面上给出可以直接复制的命令，按提示操作。
每个浏览器账号各有一个扩展实例，工作台不会自行猜测。

## 数据落在哪

| 内容 | 位置 |
|---|---|
| dsh 的设置与插件（模型、主题、已启用插件） | `~/.dsh/profiles/<名字>`；Desktop 下就是 Desktop 那份 |
| 工作台自己的开关（MCP 按需加载、预发布通道、模块模型、DIY 模式继承自） | `~/.dsh/workbench/settings.json` |
| 左栏档位偏好（官方 / 自定义） | `~/.dsh/profiles/<名字>/.dsh-workbench-sidebar-edition.json`；随工作台配置保存 |
| 会话、项目列表、附件 | `~/.dsh/{sessions,storages,attachments}`；与 Desktop **共用一份** |
| 工作台自己的运行数据（opencli 隔离运行时、工坊、模块市场、自更新日志） | `~/.dsh/workbench/**` |
| 工作区配置（看板中启用哪些模块） | `~/.dsh/workbench/workspaces/**` |
| API 凭据 | `~/.dsh/.credentials.yaml`；与 Desktop **有意共用**，一台机器只使用一份 API 凭据 |
| DIY 工坊依赖安装日志 | `~/.dsh/workbench/seed.log` |
| 安装 / 卸载命令的输出 | `~/.dsh/workbench/diagnostics/runs/**`；保留 20 份 / 7 天，头部带 `profile`，agent 用工具包 `diagnose` 里的 `workbench_logs` 读 |

模型、主题、插件沿用 Desktop 的那份配置，在 Settings 中改；工作台自己的开关另存在
`~/.dsh/workbench/settings.json`，只影响这份工作台。

## 日常

| 想做什么 | 怎么做 |
|---|---|
| 更新工作台 | 在模块市场找到「工作台」一行，选择「更新」，完成后退出并重新打开 |
| 升级 dsh | 先更新工作台，再升级 Desktop；启动失败就重新安装一次工作台并重启 |
| 换左栏 | 设置 → 工作台设置 → 会话列表：默认官方；切换后会自动刷新页面生效（从旧版本更新上来的，第一次需要重启）。禁用工作台时左栏交还官方；重新启用后按上次选的那一档恢复 |
| 安装模块 | 打开模块市场，或让 agent 安装 |
| 用某个模块做件事 | 在 `/` 菜单里选 `/workbench-` 加模块的标识（例如 `/workbench-gitops`），可以带任务；agent 会自己打开这个模块的工具包 |
| 用工作台自己的工具 | 在 `/` 菜单里选 `/workbench`，可以带任务；agent 会自己打开 `manage`（DIY 会话是 `diy-flow` 及其子包） |
| 不再使用 | 在插件页移除工作台；浏览器里的 OpenCLI 扩展不会随之移除，到扩展页移除 |

**更新怎么生效**：新版本先装进 `~/.dsh/workbench/versions/`，再切换工作台配置里记录的安装位置；
**不会改动正在运行的工作台**，所以安装完成后会提示「新版本已就绪，重启 dsh 后生效」。第一次更新前，工作台仍从旧的安装目录运行，
这一次需要先退出 dsh（Desktop 里是退出应用；界面会提前说明）；之后再更新就不需要了。dsh 自带插件页里的插件更新走另一条路径
（仍然就地覆盖）；更新工作台请在模块市场操作。

**降级**：降级到 1.6.4 及更早需要加参数。旧版本认不出新的安装位置，模块市场不再出现「更新」入口。
确需降级时用 `dsh-workbench setup --allow-downgrade`，降级后再更新一次，
「更新」入口才会重新出现。同一台机器上还有旧版工作台配置时，请先把它也更新到当前版本：
旧版的清理不认识新的安装位置，会误删新版本正在使用的版本目录。

「工作台 DIY 模式」不需要单独安装：在「工作台设置 → DIY 模式继承自」中选一个模式（默认智能体模式 `ptc`），
之后新建的会话按它生效。

安装模块并在当前项目中启用之后，`/workbench-` 加模块的标识才会出现在 `/` 菜单中。它就是「用这个模块的工具做件事」的入口：
选中后交给 agent 的只有「用这个模块的工具包」这一意图，打开哪个工具包由 agent 决定，不点名具体工具。
不带任务时，agent 会先查看这个模块能读什么。工作台自己的工具包有一条固定的 `/workbench` 入口
（看板、安装、模块市场与 DIY 都通过它），同样只表达意图。

⚠️ **在 Settings → 插件中关闭 `@dsh-workbench/core` 会让工作台对界面的修改整体失效**：
右侧看板消失，左栏交还给 dsh 的官方列表；工作台的模块也会一起停用（它们依赖工作台运行），
数据不会丢失。重新启用后按上次选的左栏档位恢复（自定义档会自己重新接管左栏，通常不需要手动刷新），
模块也会自动恢复。如果进不去设置页，按 `Meta+,`。

## 常见问题

| 症状 | 原因 / 怎么办 |
|---|---|
| 页面白屏、只显示 `Failed to load plugins` | 有插件启用失败。打开控制台，搜索 `[dsh-workbench] 客户端入口失败`，那里写明是哪个位置、哪一版、什么原因。 |
| 工作台一直打不开 | 如果工作台一直打不开，可以把它从这份工作台配置里去掉，再重启 dsh。从这份工作台配置的 `package.json` 里删除 `dsh.profile.bundles` 下的 `@dsh-workbench/core`。 |
| 左栏恢复为默认样式、右侧没有看板 | 工作台插件在 Settings 中被关闭了（见上一节 ⚠️）。重新启用后恢复 |
| 右侧一条空轨、没有看板 | 工作台那一列正开着时被禁用或卸载，旧版本没有把右栏轨道收起来。刷新页面即回官方布局；新版本卸载时会自动收起，重新启用工作台也能恢复 |
| 左栏空白、只剩一条拖拽柄 | 自定义档把 `ui-sidebar` 写进工作台配置后，工作台又被禁用或卸载，而这一行没有被恢复原样（旧版本卸载时不会恢复，新版本会）。删除 `~/.dsh/profiles/<名字>/cordis.patch.yml` 中 `- id: ui-sidebar` 与 `disabled: true` 两行（保留同块其它字段），dsh 会重新加载配置，刷新页面即回到官方布局；也可以重新启用工作台，在工作台设置里切到官方后再禁用 |
| 看板一直空白 | 通常是尚未登录平台（见上）；也可能是这个工作区的 git `origin` 不指向它要读取的平台 |
| 打开看板或刷新需要等待 5–8 秒 | 正常：opencli 每次调用约有 5 秒固定开销（启动浏览器会话），没有缓存，数据一律实时读取 |
| 启动检查提示「连接浏览器 · 未连接」/ 看板取不到数据 | 先打开 `chrome://extensions` 确认有没有 OpenCLI、开关是否打开：已安装的话回到「准备工作台」选择「重试」；未安装的话，从 [Chrome 应用商店](https://chromewebstore.google.com/detail/opencli/ildkmabpimmkaediidaifkhjpohdnifk) 安装 OpenCLI，或加载工作台自带的副本。安装完成后确认已启用、保持浏览器打开，再选择「重试」。有多个浏览器账号时，会要求先选择默认账号，按页面给出的命令操作 |
| 启动检查提示「连接浏览器 · 未连接」，但看板可以使用 | 本机安装的 opencli 与工作台使用的版本不一致，后台服务被替换成了另一方的版本；下一条浏览器命令会自动重启它，复检后恢复为「已连接」 |
| Desktop 中启动检查一直「未连接」 | 浏览器没有打开。在「准备工作台」选择「打开浏览器」，才会打开上次承载扩展的浏览器（未记录时使用 Chrome），打开后自动复检；点击会把 Chrome 切到前台（冷启动无法在后台完成）。仍然连不上，通常是扩展未安装或被禁用 |
| 「准备工作台」没有进展，提示「命令行没有返回」 | 命令已发出，但结果没有返回（常见于 Windows 沙箱残留的锁文件）。请完全退出工作台（托盘图标也要退出），删除系统临时目录里以 `dsh-` 开头的残留文件，再重新打开。如果反复出现，请升级 Desktop。 |
| 启动被拒，提示 dsh 太旧 | 升级 Desktop，安装完成后重启；仍被拒时先升级工作台 |
| 升级 dsh 之后启动失败，日志只有 `N required plugins did not activate` | dsh 的兼容性预检把旧版工作台安装的插件逐个停用了。重新安装一次工作台（插件页或模块市场），再重启 Desktop |
| 左栏没有「工作台 DIY」，模式下拉里也没有「工作台 DIY 模式」 | DIY 模式在启动时按「工作台设置 → DIY 模式继承自」选中的模式创建（默认智能体模式 `ptc`）。如果 dsh 版本太旧、选中的模式不存在，或该模式缺少 `skill-filesystem` / `tool-skill` 这两行，就无法创建；选中的模式不可用时退回智能体模式（`ptc`）；智能体模式也不可用时，从官方当前可派且带齐两行的模式里另选一个。这种情况入口会消失，也不会报错。启动检查会指出这一点并说明怎么升级，按提示升级后重启即可；也可以在 dsh 的「设置 → Agent presets」里查看对应行的红标与原因。 |
| 在自己的项目里启用 DIY 模式后，看板提示没有找到模块 | 模块跟随**这条会话的工作区**，不跟随工坊：① 该工作区的某个 `package.json` 要声明 `dsh.workbench`；② 从工坊带过去的模块，需要把模块目录移动或复制到那个仓库；③ 旧截图不会迁移（新的放在 `~/.dsh/workbench/artifacts/<工作区>/`）。细节见[工作台模块指引](https://github.com/novaeth/dsh-workbench/blob/main/packages/core/skills/workbench-module-diy/SKILL.md) |

## 更多文档

| 想了解 | 读 |
|---|---|
| 界面、适用场景与完整介绍 | [仓库 README](https://github.com/novaeth/dsh-workbench/blob/main/README.md) |
| 更新日志 | [CHANGELOG](https://github.com/novaeth/dsh-workbench/blob/main/packages/core/CHANGELOG.md) |
| 写一个模块 | [模块 DIY 指引](https://github.com/novaeth/dsh-workbench/blob/main/packages/core/skills/workbench-module-diy/SKILL.md) |
| 架构与模块协议 | [ARCHITECTURE](https://github.com/novaeth/dsh-workbench/blob/main/ARCHITECTURE.md) |
| 从源码构建、自动检查（门禁）、提交约定 | [CONTRIBUTING](https://github.com/novaeth/dsh-workbench/blob/main/CONTRIBUTING.md) |
| 遇到问题 | [Issues](https://github.com/novaeth/dsh-workbench/issues) |

## License

[MIT](https://github.com/novaeth/dsh-workbench/blob/main/LICENSE)
