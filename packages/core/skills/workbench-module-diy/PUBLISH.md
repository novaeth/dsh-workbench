# 发布

默认 `private: true`，不发布到任何来源。用户说「帮我发布」或更新已发布信息时走 `workbench_diy_publish`（`unit=…`），不手动改 `package.json`，也不让用户直接操作 npm。

发布只认 `files`（唯一入口）：各出口与预检、核对共用 `npm pack` 清单，缺声明项先报错；模块必需 `dist/host.js`、`client.js`、`package.json`、`CHANGELOG.md`，禁 `src/`、`template*`、`.npmrc`、`.env`。

1. 先跑 `workbench_diy_gate`（`unit=…`）：六项自动检查，结果 15 分钟内有效；源码、产物、工具链变动或工作台重启后重新运行。`workbench_diy_status` 的「发布前置」写明自动检查、验收、更新日志与分类齐不齐。
   - 真卡片逐条验过后 `design accept`；缺更新日志时写 `changelogNote`（一行一条，`changelogType` 缺省 `changed`），发布时写入 `CHANGELOG.md`（不存在先建）；审批屏展示将写入的段落，批准后才写。
   - `target` / `source` 照 status 的「坐标」；`version` 自己定：`patch` / `minor` / `major` 让工具链按 SemVer 算，或写一个高于 status 标出的已发布最高版本、且不低于模块当前版本的绝对版本（可以直接写 `x.y.z-alpha.n` 这类预发布）；省略 `version` 会被审批拒；用户点名别的出口才改 `target`。
   - 来源 id 见 status 的「可发布的来源」（● 本次使用；○ 其余，设置里选中的标「设置默认」）；发到别的源时带 `source=<id>` 重看坐标，不在 DIY 会话猜来源。
   - 署名：用户要求换署名（或审批屏说作者不对）时传 `author="姓名 <邮箱>"`（可只给姓名），不手改 `package.json`、不编造；无写作者时审批屏显示推断署名，拒绝后问清要换成谁再用 `author` 重发。市场一个包名归首次发布者（`market/<包名>/` 条目的 `owner`）：换署名发同名会被拒，也过不了审批；确实接手就让用户找来源维护者改 `owner`，不改名绕过。一个模块标识（`dsh.workbench.unit`）在同一市场只有一个条目：换包名连 unit 一起换，不改条目，也不借别人 id。
   - 分类 `category`（一个短词，如「任务与协作」）发布到市场时必填：条目没有分类时必须给，已有则不必；要查来源已有分类，去普通会话发布（DIY 会话不提供来源与分类查询工具）。
   - 标签 `labels` 可选（最多两个短词，如「发布编排」「构建状态」）：传入会替换原标签；没有则不填。分类出现在发现页 chip 行；新分类会让页面多一个。
2. 工具回 `needsUser` 时按 `text` 转述，不在对话里索要 token / OTP；`otp` 交接后 `verify=true` 只核不发。审批前先做发布前检查：坐标、自动检查、验收、更新日志、分类、登录、许可证、模块来源缺一项直接拒绝，不显示审批；理由写明缺什么，补完再调。
3. 只改市场元数据（标题 / 作者 / 说明 / 标签）不升版本：`refresh=true`（换作者同时传 `author`，仍过 `owner` 检查）。发新版本不改元数据（沿用远端当前值），不要指望顺带改标题；标签例外，每次发布按模块标签覆盖。

自动检查（门禁）见 [REVIEW.md](REVIEW.md)；DIY 工具选择见 [FAMILY.md](FAMILY.md)。
