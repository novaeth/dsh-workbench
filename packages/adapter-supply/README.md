# @dsh-workbench/adapter-supply

工作台的供应适配器。

## 职责

- 已安装模块发现与声明校验
- bundle / package / plugin 路由与安装计划
- registry 声明、插件目录与登录提示
- 插件来源解析（plugin-source）
- `SupplyPort` 默认实现与 `createSupplyPort(overrides)`：默认固定拒绝 / no-op，适配器集合只覆写差异

## 入口

```ts
import { createSupplyPort, packageRouteOf, registryDeclarationOf } from '@dsh-workbench/adapter-supply';
import { profileDirOf, rosterOf } from '@dsh-workbench/shared/host-internal/supply';
```

## 边界

依赖 `@dsh-workbench/shared` 的宿主契约与纯工具，以及 `@dsh-workbench/adapter-runtime`（复用 DataReader 与路径）；不读取 core 内部文件，不拥有 profile 的 self-update。

## 验证

```bash
pnpm --filter @dsh-workbench/adapter-supply run build
pnpm --filter @dsh-workbench/adapter-supply run test
```
