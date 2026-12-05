# 开发文档

## 架构

~~~mermaid
flowchart LR
    A["空白画布或 PDF/PPTX"] --> B["锁定底稿与可编辑场景"]
    B --> C["选区、原文和端点关系"]
    C --> D["本地 Agent 或在线 API"]
    D --> E["校验提案并在画布预览"]
    E -->|"保留"| F["提交场景命令"]
    B -->|"手工编辑"| F
    F --> G["保存 JSON 或导出 SVG/PDF/PPTX"]
~~~

| 模块 | 关键实现 |
| --- | --- |
| 画布和项目 | React 维护面板与编辑会话，Fabric.js 负责视图和交互。场景、项目文件及撤销历史由 TypeScript 核心保存。项目文件可以离线重开。 |
| 端点吸附 | 按对象 ID 记录端点绑定，包括图元边缘、椭圆角度或线段位置。对象移动后重新计算端点位置。画面相交不会自动成为绑定关系。 |
| 文档底稿 | PDF.js 在浏览器读取 PDF 页面和带坐标的文字项。PPTX 使用隔离的本地渲染，保存静态底图与页级正文。新增内容记录在独立编辑层。 |
| Agent | 每轮按原文、自动选区或显式引用构造请求。相关端点连接带入当前轮，邻接图元的别名供只读查询。流程图的节点、文字和箭头由应用排版成编辑对象。 |
| 写入与导出 | Agent 返回的结构化提案通过字段、目标和范围校验后进入预览。点击保留才提交为一批命令，可一次撤销。JSON 保存和文档导出使用已提交场景。 |

源码目录说明见 [项目结构](../STRUCTURE.md)。Agent 的主要入口是 [上下文构造](../src/agent/selectionContext.ts)、[连接投影](../src/agent/connectionContext.ts)和[流程图排版](../src/agent/flowDiagram.ts)，受限命令走[本地写入接口](../src/core/localSceneAccess.ts)。

## 本地与在线模式

- 默认可以本地绘图和处理文档。Agent 本地模式支持文字摘录、连接与样式查询、从编号列表或箭头分隔的 2–8 个明确步骤生成流程图，以及常用样式修改。
- 在线模式通过运行在本机回环地址的 Node 接口调用所配置的服务。每轮传送用户指令以及本轮选中的文字或图元上下文。图元上下文可包含临时别名、类型、样式、端点位置、显式绑定及直接关联图元的短标签。文档、截图、项目 ID 与旧问答留在本机。
- 浏览器保存当前站点的 API 配置。用户可以在弹窗切回本地模式或清除配置。API Key 通过鉴权头发送给所选服务，不出现在模型消息或项目文件中。
- 推荐使用 README 的页面配置方式。已有 `DEEPSEEK_API_KEY` 时也能运行 `npm run dev:deepseek`，选用 DeepSeek 默认地址并留空页面中的 Key。

## 文档与导出边界

PDF 引用选区要求原文有可定位文字层。扫描件仍可作为底稿绘图。PDF 导出保留原有文本层，新增内容以透明图像层叠加。

PPTX 底稿作为静态图像。符合条件的新增文字、基本形状和直线仍可在 PowerPoint 编辑，跨边或复杂对象可能导出为局部图片。保留 JSON 项目可在画布中继续编辑。

## 构建与测试

在仓库根目录运行以下命令。浏览器回归使用本机安装的 Chrome。Windows PowerShell 下可将 `npm` 换成 `npm.cmd`。

~~~bash
npm ci
npm run typecheck
npm run test:unit
npm run test:e2e
npm run build
~~~

如已经在 5173 端口运行开发服务，可先停止它，或用 `PLAYWRIGHT_PORT` 给浏览器测试分配其它端口。验证主要流程可运行 `npm run test:e2e -- agent-workflow.spec.ts`。构建生成 `dist/`，使用 `npx vite preview --host 127.0.0.1`可预览生产构建。

| 证据 | 覆盖范围 |
| --- | --- |
| [个人模式验收](plans/personal-mode/validation.md) | 绘图、对象编辑、本地存档和选区 SVG |
| [PDF/PPTX 验证](plans/personal-mode/document-canvas/results.md) | 多页导入、离线重开、导出和文档保真边界 |
| [Agent 验证](plans/agent-mode/results.md) | 引用原文、端点拓扑、流程图生成、范围校验、保存重开和实际导出 |
| [浏览器回归源码](../tests/e2e/agent-workflow.spec.ts) | 本地绘图流程、在线请求模拟和 PDF/PPTX 出件检查 |
