# @dsh-workbench/module-fixture

私有包，不发布、不进模块市场：只给真实宿主的一致性捕获当一个真模块样本。

## 它是什么

一个真实的模块包：两个面各注册一次，卡片挂长任务区，没有工具、没有数据源、不声明写入域。
`packages/testkit` 起一份真工作台，装入它与 `module-hello`，把宿主列出的模块与版本记下来当基准。

## 装

不对外安装。开发时由一致性捕获按 `link:<repo>/packages/module-fixture` 挂进测试用的工作台配置。

## agent 能做什么

没有给 agent 开放工具，也没有写入通道。

## 相关文档

| 想了解 | 读 |
|---|---|
| 文件怎么分层、怎么改 | [DEVELOPING.md](DEVELOPING.md) |
| 最小可安装模块样本 | [module-hello](../module-hello/README.md) |
