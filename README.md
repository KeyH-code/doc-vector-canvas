# 文档矢量画布

在空白画布或 PDF、PPTX 原页上绘图、批注和制作示意图。底稿锁定，新增的形状、文字和连线可以继续编辑。文档在浏览器本地处理。

## 可用功能

| 能力 | 操作 |
| --- | --- |
| **空白画布** | 绘制形状、直线、折线、曲线、箭头和笔迹，插入文字及本地 PNG/JPG。支持对象定位、变换、复制粘贴和撤销重做。 |
| **显式连接** | 开启端点吸附后，可把连线绑定到图形、文字、图片边框或另一条线。移动宿主时端点随动。 |
| **文档画布** | 导入 PDF/PPTX，保留原页顺序和尺寸。左栏可进入各页和定位图元，右键页面行可切换底稿显隐。 |
| **保存与导出** | 保存为可编辑 JSON 项目，应用加载后可断网重开。选中图元可导出 SVG，文档项目可导出整份、当前页或指定页码。 |
| **画布 Agent** | 引用文档文字、回到原文位置、复用已发送图元、在指定区域生成可编辑流程图、修改选中图元样式。生成和改图都先预览，保留后可撤销。 |

PDF 导出保留原有文本层，新增编辑层作为透明图像叠加。PPTX 底稿为静态图像，符合条件的新增文字、基本形状和直线在 PowerPoint 中可继续编辑。跨边或复杂图元可能转为局部图片。请保留 JSON 项目以便继续编辑。

## 运行

需要 Node.js 22.12 起的 22.x、24.x，或 26 及以上版本。

~~~bash
npm ci
npm run dev
~~~

打开终端显示的地址，通常是 http://127.0.0.1:5173/。使用「打开项目」导入 PDF、PPTX 或 JSON。Windows PowerShell 可用 `npm.cmd` 执行同一组命令。执行 `npm run build` 生成 `dist/`，使用 `npx vite preview --host 127.0.0.1` 可在本机预览构建结果。

## 使用 Agent

1. 打开 Agent，在 PDF 上点「框选 PDF 原文」，拖动框住完整文字项。PPTX 选「引用本页文字」。已发送消息中的原文标记可跳回来源。扫描页和无法定位的文本暂不能用 PDF 圈选读取。
2. 要画流程图，引用文字后输入「生成流程图」等指令，应用会在当前页给出画布预览。需要精确摆放时，可以先点「框选流程图放置区域」。本地可从一个编号列表、项目符号列表或箭头分隔的 2–8 个步骤生成，也可把明确步骤填在指令框。先看结果，再点「保留」。节点、文字和绑定箭头是画布图元。
3. 要改样式，在画布选中形状、线或箭头，在 Agent 输入颜色、线宽、线型或填充要求后发送。应用会自动使用当前选区。填充适用于形状。样式未确认时可以继续保存或导出已有内容。
4. 旧对话中已经作为右键交互标记发送的图元，可从「本次对话的图元」勾选、定位和只读查询。发送时读取当前样式，可回看来源轮次。询问「这条箭头从哪里指向哪里？」可查看实际端点绑定和方向。对话在当前会话中保存。

### 在线 API 配置

在 Agent 顶部点「API 配置」，填写 Base URL、API Key 和 Model，点「保存并启用在线模式」。应用调用兼容 Chat Completions 的流式接口。以 DeepSeek 为例，Base URL 填 `https://api.deepseek.com`，Model 可填 `deepseek-flash`。填服务商提供的基础地址即可，应用会拼接 `/chat/completions`。本机免鉴权服务可留空 API Key。

本地运行 `npm run dev` 或 `npx vite preview --host 127.0.0.1` 时均可使用页面配置。远程服务使用 HTTPS，本机服务也可使用 HTTP。API 地址、模型及密钥保存在同一浏览器的当前站点，下次打开时自动沿用并默认在线。未配置 API 时可先用本地模式。API 配置中可切回本地或清除配置。

按 Enter 或点击「发送」会调用已配置的在线服务，Shift+Enter 可换行。请求包含本轮指令、选中文字或必要图元样式。图元请求还会带上选区直接关联的显式端点绑定、端点位置，以及相关图元的临时别名和短标签。直接绑定到文字时可带上该文字的短摘录。项目 ID、截图、历史问答和其它页面留在本机。API Key 通过鉴权头发送到所选服务，模型建议仍须点「保留」。

已有 `DEEPSEEK_API_KEY` 的终端也可以运行 `npm run dev:deepseek`。在页面采用 DeepSeek 默认地址时，Key 留空可沿用终端配置。

## 技术栈与第三方资源

客户端使用 TypeScript、React、Fabric.js 和 Vite，测试使用 Vitest 与 Playwright。依赖版本由锁文件固定。

| 资源 | 用途与许可 |
| --- | --- |
| [React](https://github.com/react/react) · [Fabric.js](https://github.com/fabricjs/fabric.js) | 界面和画布，MIT |
| [PDF.js](https://github.com/mozilla/pdf.js) · [pdf-lib](https://github.com/Hopding/pdf-lib) | 读写 PDF，分别为 Apache-2.0、MIT |
| [web-ppt](https://github.com/unStone/web-ppt) · [PptxGenJS](https://github.com/gitbrent/PptxGenJS) | 渲染和生成 PPTX，MIT |
| [fflate](https://github.com/101arrowz/fflate) · [JSZip](https://github.com/Stuk/jszip) | 文档包读写，分别为 MIT、MIT 或 GPL-3.0-or-later |

文档资源随构建输出许可文件至 `dist/licenses/`，含 PDF.js 附带字库、字符映射和解码组件的许可。在线模式调用 [DeepSeek API](https://api-docs.deepseek.com/)，需要用户自己的凭据。

## AI 使用与分工

本次 Agent 扩展使用 Codex 整理方案、实现、排查问题和编写测试。参赛者确定交付目标与功能范围，授权分阶段提交，并将在试用后诊断和迭代。应用内的 DeepSeek 是可选的产品功能。

验证记录见 [Agent Mode](doc/plans/agent-mode/results.md) 和 [Personal Mode](doc/plans/personal-mode/validation.md)。项目面向原创赛道第 2 题，见[比赛规则](competition_rules.md)。
