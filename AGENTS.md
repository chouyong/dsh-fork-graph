# AGENTS.md · dsh-fork-graph 工程指南

本文件面向在本仓库工作的 AI 助手与人类开发者。所有结论都经过实测验证（构建产物、类型检查、单元测试），不是推测。**改动本仓库前请先读完"不可违反的约束"一节。**

## 这是什么

`dsh-fork-graph` 是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）的 Web 插件：把当前对话的 **fork 血缘**画成 Git 图风格的轨道图（彩色轨道 + 贝塞尔分支曲线 + 节点圆点），内联在会话标题栏，点开即可在分支间跳转。

纯派生组件：不写 session 事件、不发 RPC、不落盘、不注入任何 prompt 内容。移除插件只会让按钮消失，别无副作用。

## 目录结构

```
src/index.ts              host 半边：空 apply（存在的唯一目的是成为 Loader 行，让客户端模块扫描发现本包）
src/client/index.ts       浏览器半边入口：注册 slot、装样式
src/client/contract.ts    本地声明的 DSH 类型契约（见下文"npm 依赖现实"）
src/client/topology.ts    核心纯函数：会话列表 → Git 图布局（行/轨道/边）
src/client/geometry.ts    纯函数：网格 → SVG 坐标与路径
src/client/ForkGraph.tsx  组件：轨道 SVG + 每会话一行
src/client/locales.ts     自包含 zh/en 词典
src/client/styles.ts      样式注入 + 精确逆操作
cordis.patch.yml          profile 列出本 bundle 时应用的配置层
tests/                    63 个测试：拓扑、几何、插件行为、构建产物契约
```

## 命令

```sh
npm install --ignore-scripts --legacy-peer-deps   # 必须带这两个 flag，见下文
npm run build        # tsc 出 d.ts + tsdown 出两个 bundle
npm test             # vitest，63 个测试
npm run typecheck    # tsc --noEmit
```

`--legacy-peer-deps` 是必需的：DSH 的若干 npm 包声明了未发布的 peer 依赖，严格解析会直接失败。

## 关键架构事实（逐条实测过，别凭直觉改）

### 1. 挂载点必须是 `conversation.session.header.actions`

npm 发布版 `@deepseek-ai/dsh-client-ui-conversation@0.0.1-rc.1` **只声明了 `.actions`，没有 `.utilities`**。`.utilities` 只存在于仓库主干（0.1.0-rc.5）。照主干写 `.utilities` 会让用户安装后直接报 `slot ... is not declared`。

改挂载点前，先解包用户实际会装的那个版本核对 `SlotMap`，不要读 monorepo 源码就下结论。

### 2. 数据源字段名是 `id` / `parentId`

`SessionListState.byId` 的值类型是 `SessionSummary`，字段为 **`id`、`parentId`、`displayTitle`**。

DSH 内部同时存在另一套命名 —— 侧边栏血缘拍平用的 `SessionListEntry` 用 `sessionId` / `parentSessionId`。**读错这一套不会报错，只会让每个 `parentId` 都是 `undefined`，图上一条边都没有**，表现为"插件装了但什么都不显示"。

### 3. 客户端 bundle 是闭包工厂，不是普通 ESM

产物必须形如：

```js
window.__ModuleLoader__.load({ id: "dsh-fork-graph", factory: (require) => {
  var module = { exports: {} }; var exports = module.exports;
  ...
  return module.exports; } });
```

外部依赖通过注入的 `require` 从宿主**冻结模块表**解析。模块表内容见 `tsdown.config.ts` 的 `CLIENT_EXTERNALS`（镜像 DSH `packages/client/web/src/platform.ts` 的 `PLATFORM_MODULES`）。

**把 `react` 打进 bundle 会产生第二个 React 实例，所有 hooks 立刻抛错。** 这类回归不看产物是发现不了的（构建成功、单元测试全绿、一加载就崩），所以 `tests/bundle.spec.ts` 直接断言产物：banner 存在、所有 `require()` 参数都在模块表内、React 指纹不出现。**改 external 或构建配置后必须跑它。**

### 4. 只能对模块表内的包做值导入

`ui-conversation`、`locale` 等**不在**模块表里，对它们只能 `import type`（类型导入会被擦除，不进产物）。跨插件协作走 cordis 服务（`ctx.get('sessions')`），不走值导入。DSH 主干有构建期"纯度门禁"强制这条；仓库外没有门禁，靠 `bundle.spec.ts` 兜。

### 5. npm 依赖现实：三个包装不上

- `@deepseek-ai/dsh-client-runtime@0.0.1-rc.1` 的**硬依赖**里有 `@deepseek-ai/dsh-compact@^0.0.1-rc.1`，而该包在 npm 上 **404 未发布** → runtime 无法安装
- `@deepseek-ai/dsh-client-locale` → 依赖 `dsh-settings` → 同样牵到 `dsh-compact` → 装不上
- `@deepseek-ai/dsh-client-ui-conversation` → 经 `dsh-token-meter` 牵到 `dsh-compact` → 装不上

因此本仓库：

- **类型契约本地声明**（`src/client/contract.ts`），逐字镜像已发布的 `0.0.1-rc.1` d.ts，并注明来源文件
- **i18n 自包含**（`src/client/locales.ts`），不用 `ctx.locale`
- 只依赖能真正装上的：`@deepseek-ai/dsh-client-ui-slots`、`@deepseek-ai/dsh-brand`、`@deepseek-ai/cordis`、`react`

`SessionId` 必须用 `@deepseek-ai/dsh-brand` 的 `Branded`：它基于 `unique symbol`，是 nominal 类型，**自己复刻一份得不到同一个类型**。

### 6. 零全局声明合并（一个例外）

组件读到的每个值都来自本插件自己的 inject 通道（`hooks: { sessionList }` → 框架绑成 `useSessionList`），所以不去合并官方的 `SessionStandardProps` / `GlobalStandardProps`。服务用 `ctx.get()` 取，不去 `declare module '@deepseek-ai/cordis'` 增补 `Context` —— 官方 runtime 已经声明了那些成员，第二份更窄的声明会让同时编译两者的人撞上合并冲突。

唯一的全局合并是 `SlotMap` 里那一个 slot 键，且声明与官方逐字一致。

## 不可违反的约束

1. **轨道（lane）不复用。** 每条分支独占一条轨道，保证"同一轨道上相邻的两个节点必定是父子"，渲染才能放心把竖直段画成连续线条。曾经实现过复用：因为前序遍历让子树连续，下一条分支的起始行总是紧接上一条的末尾，**结果轨道永远能复用、`laneCount` 恒为 2**，分支平行的视觉被完全压扁，而且同轨相邻的无关兄弟看起来像有连线。`tests/topology.spec.ts` 有对应不变量断言。
2. **跨轨道的边必须"先横后竖"** —— 离开父节点后立刻进入子节点的轨道再下降。先在父轨道下降会**穿过父节点前面那些子节点**（它们正占着该轨道的中间那些行）。
3. **保持调用方给的顺序**，不要按 `updatedAt` 重排。DSH 里 host list 顺序才是权威，按可变时间戳排序会让图在会话运行时乱跳。
4. **每个 effect 必须有精确逆操作。** 样式标签在卸载时移除；引用计数存在 DOM 节点自身的 data 属性上，不放模块变量 —— 模块级计数会比元素活得更久（任何清空 `<head>` 的操作都会让计数虚高），之后最后一个真实 disposer 会拒绝移除重装的标签，样式就永久泄漏。
5. **保持纯派生**：不写 session 事件、不发 RPC、不改任何持久状态。
6. **不要用 `assert` 表达红线**（`python -O` 类剥离语义的等价问题：生产构建可能剥离），也不要把"记录了"当成"拦住了"。
7. **空白会话（blank）只隐藏叶子**。有子节点的 blank 会话必须保留，否则会把真实分支变成孤儿；当前会话永不隐藏，否则图里没有用户自己。隐藏数量要如实报给 UI（`hiddenBlankCount`），不做静默截断。

## 生态现状（2026-08-16 核实）

同方向已有两个仓库，都比本仓库早两天创建，都挂 `conversation.view`（独立标签页），**都不画 SVG 轨道**（`<svg`/`lane`/`<circle` 命中数为 0）：

- `ZhengQingJing/dsh-session-tree`（⭐3）：CSS 缩进 + ASCII `●└├`
- `Nirvana-Jie/dsh-session-tree`（⭐1）：ARIA `treeitem` + 缩进树，功能相当完整（键盘导航、fork 操作、Demo 视频、CI）

本仓库差异：**Git 图轨道渲染** + 挂 `header.actions`（标题栏内联，不占标签页）。挂载点不同，可与它们共存。

写文案时不要宣称"第一个会话树插件"（不成立）。可以说的事实：DSH 内置侧边栏用缩进表达血缘，本插件用 Git 图轨道表达分支拓扑。
