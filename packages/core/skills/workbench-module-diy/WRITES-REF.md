# 写通道参考：草稿、边界与 writes[] 字段

[WRITES.md](WRITES.md) 的延伸；写大文件内容、落 `design.json` 的写字段或排查取不到 body 时读。

## 大文件：先落草稿，再提交

正文大时不要用 `content` 传全文。`deps.drafts` 是工作台给的会话草稿库：

- `drafts.put({ session, content, label })` → `{ id, path, bytes, sha256 }`；文件落在系统临时目录，按会话隔离。模块不自己建临时目录，也不给 agent 一个自己拼的路径。
- 读工具把摘要与 `draftId` / `draftPath` 给 agent；agent 用 dsh 的 `read` / `grep` / `edit` / `write` 改 `draftPath`。
- 写工具只收 `draftId`：用 `drafts.pathOf({ id, session })` 拿真实路径交命令，用 `drafts.content({ id, session })` 拿正文做预览。不收路径，也不接受任意绝对路径。
- `drafts` 缺失（旧工作台）时，大文件退回内联并说明；显式要草稿就报「工作台没有提供草稿库」。

## 边界

- `browser network --detail` 在本会话取不到 body（缓存落在可写根之外）。录制族不依赖它；手工取 body 用 `workbench_diy_eval` 的 `fetch`，或把 `OPENCLI_CACHE_DIR` 指到可写处。
- opencli 可能有三份（PATH、`~/.opencli`、隔离运行时）；以隔离运行时 `$DSH_HOME/workbench/opencli/` 为准。枚举值只在 help 文本里。

## design.json：`writes[]`

字段七个必填、三个可空（`probeCommand` / `key + recipe` / `custom`）：

| 字段 | 行名 |
|---|---|
| `command` | 哪条写（命令 / URL + 方法） |
| `params` | 参数（必填 / 枚举 / 上限）；写"必填"需带来源 |
| `credentials` | 凭据来源 |
| `preview` | 有无预览档（无则"没有，一次就是真的"） |
| `readback` | 回读方式（哪条读 / 哪个字段） |
| `undo` | 撤销 / 删除；无则"没有配对，一次就是真的" |
| `failure` | 失败形态（含"可能已经写了"） |
| `probeCommand`（可空） | 探明 / 预览调用原文 |
| `key` + `recipe`（可空，成对） | 调用形状（配方）：写走 `data.submit` 时填，`sync` 把它和读一起生成进 `src/datasource.ts`（`DATASOURCE.<key>`）。`key` 不许和读撞，撞了 `design check` 红 |
| `custom`（可空） | 只记 `why`：配方盖不住的写（签名 / 多步 / 一次性 token），脚本留代码里；与 `recipe` 二选一，`design check` 记红 |

写了 `key + recipe` 的写，预览用 `describeRecipe(DATASOURCE.<key>)`，执行用 `data.submit(DATASOURCE.<key>, overrides)`；不再把 origin / path 写进代码。`design render` 写入 DEVELOPING.md 的 `### 写通道探明记录`（位于「数据源探明记录」与「验收」之间）；`design check` 点名空格；无写通道的模块不写。

`params` 来源：依据 `workbench_diy_record_read` 截图（必填红星）或契约（`--help -f json` 的 `required`）。出现"必填"时须带来源关键词之一：`已证` / `声明` / `人证` / `契约` / `未定`，否则报 `write.params.source`。`非必填` / `不必填` 不要求来源；判据只查是否写下来源。
