# 文档矢量画布

> 在 PDF 或 PPTX 上批注，把原文整理成可继续编辑的流程图。

面向协同码力实践挑战原创赛道第 2 题「轻量级矢量绘图 / 示意图工具」。可以从空白画布手工绘图，也可以导入文档，在保留原页的同时添加文字、形状和绑定箭头。[赛事通知](https://shikong.sdu.edu.cn/info/1100/6755.htm)

[下载演示视频（ZIP）](demo.zip?raw=true) · [快速启动](#快速启动) · [演示操作](#演示操作) · [开发文档](doc/development.md) · [验证记录](doc/plans/agent-mode/results.md) · [AI 使用声明](#ai-使用声明)

## 主要功能

| 能力 | 可以做到 |
| --- | --- |
| 基础绘图与编辑 | 画矩形、椭圆、直线、折线、曲线、箭头和自由笔迹，插入文字及 PNG/JPG。支持字体、字号、颜色和线型设置，以及选择、缩放、旋转、复制粘贴和撤销重做。 |
| 端点吸附 | 将箭头或连线的端点绑定到形状、文字、图片外框或另一条线。拖动被绑定的对象，端点会随之移动。 |
| PDF/PPTX 文档画布 | 保留原页次序与尺寸，在锁定底稿上分层编辑。支持页缩略图、对象定位、底稿显隐和逐页编辑。 |
| 画布 Agent | 引用原文并回看来源，读取已选图元的显式连接，生成可编辑流程图，按指令修改选中图元的样式。生成和改图先预览，保留后可整批撤销。 |
| 保存与导出 | 保存和重开可编辑 JSON 项目，导出选中图元为 SVG。文档项目可按原格式导出整份、当前页或指定页码。 |

## 快速启动

需要 Node.js 22.12 起的 22.x、24.x 或 26 及以上版本。在仓库根目录运行：

~~~bash
npm ci
npm run dev
~~~

浏览器打开终端显示的地址，默认是 [http://127.0.0.1:5173/](http://127.0.0.1:5173/)。Windows PowerShell 下可使用 `npm.cmd`。基础绘图、文档导入和本地 Agent 均可直接使用，无需 API Key。

## 演示操作

### 从空白画布绘图

1. 画一个矩形和一个椭圆，添加中文标签，调整字号或颜色。
2. 开启端点吸附，用箭头连接两个形状。拖动一个形状，观察箭头随动，再撤销一次。
3. 点「保存项目」下载 JSON，使用「打开项目」重开。选择几个图元，点「导出选中 SVG」。

### 从原文生成可编辑流程图

1. 点「打开项目」导入 PDF 或 PPTX。可以下载仓库的 [PPTX 测试文档](tests/fixtures/documents/standard.pptx?raw=true)复验导入，也可以使用自己的文档。
2. 打开 Agent。PPTX 点「引用本页文字」，PDF 点「框选 PDF 原文」并框住完整文字。发送「生成流程图」后，画布会在当前页显示预览。要指定位置，可以先点「框选流程图放置区域」。
3. 在本地模式下，可以在指令框明确填写步骤，例如第二行输入「读取文档 → 绘制图元 → 导出文件」。在线模式也可以根据所选原文提取流程。点击「保留」后，矩形、文字和绑定箭头都能单独编辑。
4. 选中一条箭头，问「这条箭头从哪里指向哪里？」，或输入「把这条箭头改成橙色虚线，线宽 4」。保留建议后，保存项目并导出当前页 PDF 或 PPTX。

已发送消息中的引用可跳回来源。「本次对话的图元」可重新引用会话中已作为交互标记发送的对象，按它们当前的样式与连接回答。

### 在线 API

在 Agent 顶部点「API 配置」，填写 Base URL、API Key 和 Model，再保存并启用。服务须支持 Chat Completions 流式接口。以 DeepSeek 为例，Base URL 可填 `https://api.deepseek.com`，Model 可填 `deepseek-flash`。应用会补上 `/chat/completions`，本机免鉴权服务可留空 Key。[DeepSeek API 文档](https://api-docs.deepseek.com/)

配置保存在同一浏览器站点，重新打开后默认在线。可以从配置弹窗切回本地或清除配置。按 Enter 或点击「发送」会调用配置的服务，Shift+Enter 换行。在线模式只提交本轮所选上下文，修改仍由用户检查画布预览后保留。[数据范围与配置细节](doc/development.md#本地与在线模式)

## 技术栈与验证

前端采用 TypeScript、React、Fabric.js 和 Vite，使用 Vitest 和 Playwright 验证。开发文档说明了底稿与图元的分层、端点绑定、Agent 提案校验、构建方式和测试命令。[开发文档](doc/development.md) · [仓库结构](STRUCTURE.md)

最新流程图改动通过类型检查、生产构建、193 项单测和 11 项相关浏览器用例。在线链路测试使用本机模拟供应商，核对请求内容、结构化回复、画布预览和保留动作。[验证记录](doc/plans/agent-mode/results.md#流程图指令直接预览)

### 第三方资源

| 资源 | 用途与许可 |
| --- | --- |
| [React](https://github.com/react/react) · [Fabric.js](https://github.com/fabricjs/fabric.js) | 界面与画布，MIT |
| [PDF.js](https://github.com/mozilla/pdf.js) · [pdf-lib](https://github.com/Hopding/pdf-lib) | PDF 读取与写出，分别为 Apache-2.0、MIT |
| [web-ppt](https://github.com/unStone/web-ppt) · [PptxGenJS](https://github.com/gitbrent/PptxGenJS) | PPTX 渲染与生成，MIT |
| [fflate](https://github.com/101arrowz/fflate) · [JSZip](https://github.com/Stuk/jszip) | 文档包读写，分别为 MIT、MIT 或 GPL-3.0-or-later |

依赖版本由 [锁文件](package-lock.json)固定。文档组件的许可随构建输出至 `dist/licenses/`，含 PDF.js 字库、字符映射和解码组件的许可。[仓库测试材料来源](tests/fixtures/documents/README.md)

## AI 使用声明

参赛者确定选题、功能范围和交互方式，并亲自试用在线 Agent。Codex 辅助整理开发计划、实现画布交互和 Agent 接入、排查问题、编写测试及整理文档。一次具体迭代中，参赛者在 PPTX 上试用时发现「进行流程图编写」只返回文字和 JSON。Codex 协助修复生成入口和回复解析，再通过浏览器回归确认流程图进入实际画布。[需求与开发计划](doc/plans/agent-mode/plan.md) · [对应验证记录](doc/plans/agent-mode/results.md#流程图指令直接预览)
