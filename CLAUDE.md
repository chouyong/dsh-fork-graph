# CLAUDE.md · dsh-fork-graph

完整工程指南见 [AGENTS.md](./AGENTS.md)。本文件只放最容易踩、且踩了不会立刻报错的几条。

## 项目一句话

DSH（DeepSeek Harness）Web 插件：把当前对话的 fork 血缘画成 Git 图风格轨道图，内联在会话标题栏。纯派生 —— 不写 session 事件、不发 RPC、不落盘。

## 动手前先记住这五条

1. **挂载点是 `conversation.session.header.actions`。** npm 发布版（0.0.1-rc.1）没有 `.utilities`，那个只在仓库主干有。照主干写会让用户安装后直接报 slot 未声明。

2. **数据源字段是 `id` / `parentId`**（`SessionSummary`），**不是** `sessionId` / `parentSessionId`（那是侧边栏 `SessionListEntry` 的命名）。读错这套**不报错**，只是每个父级都成 `undefined`、图上零条边 —— 表现为"插件装了但什么都不显示"。

3. **改了 external 或构建配置，必须跑 `npm test`。** 客户端产物是 `window.__ModuleLoader__.load` 闭包工厂，外部依赖靠宿主注入的 `require` 解析。把 `react` 打进 bundle 会造成第二个 React 实例、所有 hooks 抛错，而这个回归**构建成功、单元测试全绿、一加载就崩**。`tests/bundle.spec.ts` 直接断言产物，是唯一能提前发现它的地方。

4. **轨道不复用、跨轨道边先横后竖。** 两条都是修过的真实 bug，不是风格偏好：复用会让 `laneCount` 恒为 2 并把无关兄弟画成有连线；先竖后横会让连线穿过父节点前面的那些子节点。`tests/topology.spec.ts` 有不变量断言兜着。

5. **`ui-conversation` / `locale` / `runtime` 三个包在 npm 上装不上**（传递依赖 `@deepseek-ai/dsh-compact` 未发布，404）。所以类型契约本地声明在 `src/client/contract.ts`、i18n 自包含在 `locales.ts`。**不要"顺手把依赖改成正规 import"** —— 那会让整个仓库装不上。装依赖一律 `npm install --ignore-scripts --legacy-peer-deps`。

## 常用命令

```sh
npm run build      # d.ts + 两个 bundle
npm test           # 63 个测试
npm run typecheck
```

## 文案纪律

不要宣称"DSH 第一个会话树插件"—— 同方向已有两个更早的仓库（见 AGENTS.md「生态现状」）。可写的事实：它们用缩进树，本插件用 Git 图轨道，且挂在不同 slot、可共存。
