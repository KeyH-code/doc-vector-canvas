# Agent Mode · 验证记录

## A1.1 · 多标记上下文与流式回复协议

**状态：独立模块已实现并回归，参赛者已批准继续。** 分支 `AgentMode`，基线 `5877f68`。按参赛者在 v2 通过后的补充要求，同一回复支持文字分段显示，结构化建议仅在流正常结束并整批校验成功后交给后续预览逻辑。

| 验证 | 证据 |
| --- | --- |
| RED | 先分别新增 `agentSelectionContext.test.ts`、`agentProposal.test.ts`、`agentStream.test.ts`，目标命令都因相应生产模块尚不存在而失败。开发中追加「文本指两条，但标记里有三条」的测试，实证旧规则会误授权第三条，再限制指数量的示例匹配。 |
| GREEN | 新增 48 项单测：上下文 16 项、建议校验 21 项、流式协议 11 项。只提交必要字段，已发送的提问对象仍不可写；错误字段或越权尾项整批拒绝；逐段收到文字，待决流不返回建议，异常、截断、非法尾部和取消不产生可提交命令。 |
| 全量回归 | Windows / Node `22.19.0` / npm `10.9.3`：`npm.cmd run typecheck` 通过；`npm.cmd run test:unit` **155 项通过**；`npm.cmd run test:e2e -- --reporter=dot` **86 项通过**；`npm.cmd run build` 通过，仍有 Vite 包大小提示。浏览器回归是现有用例，不包含尚未接入的 Agent 正式 UI。 |

## A1.2 · 编辑会话、推演与受限保留

**范围：** 接入 `useEditor`，未加入正式 Agent 组件或画布预览渲染；不改 E8 和项目文件格式。预览只返回改前、改后两份页场景及影响对象，不发布候选历史。用户保留时才把同一批次交给原授权路径，用当前历史校验，成功后发布。

| 验证 | 证据 |
| --- | --- |
| RED | 两套目标用例在 `editProposal`、`interaction` 不存在时分别失败。 |
| GREEN · E8 | 3 项新单测验证推演和放弃不改导出用的项目数据、不消耗重做；确认只写一个历史单元，仍用原有撤销与重做；未授权标记、错页和重开后的旧快照由 E8 拒绝。 |
| GREEN · 会话 | 14 项新单测验证切页或历史变化清草稿、同页改选保留已确认标记、旧建议失效后不可复活、旧按钮不能保留下一条建议；用待决流验证取消信号和晚到文本/完整建议不串到当前请求。 |
| 全量回归 | Windows / Node `22.19.0` / npm `10.9.3`：`npm.cmd run typecheck`、`npm.cmd run test:unit`（**172 项**）、`npm.cmd run test:e2e -- --reporter=dot`（**86 项**现有浏览器测试）与 `npm.cmd run build` 通过。构建仍提示包大小。 |

**仍待验证：** 从正式界面右键输入、点标记回看、同气泡逐段输出、原位预览和实际下载件，以及正式 UI 对手工属性和 IME 输入的焦点保护，均留 A1.3–A1.4。未人工验证真实输入法，未读取密钥或接入真实模型，不新增依赖或素材。

## A1.3 · 正式界面、标记回看和原位预览

**状态：已接入正式页面并回归，待参赛者试用和 A1.4 综合验收。** 按 v2 设计加入右键小框、悬浮入口、多标记对话和同气泡流式回复。预览按原叠放位置替换绘制对象，不替换正式场景、命中索引、吸附数据或导出来源。只有「保留」才发布经 E8 校验的历史。

| 验证 | 证据 |
| --- | --- |
| RED | 首次跑 `npm.cmd run test:e2e -- agent-selection-flow.spec.ts --reporter=dot`，3 项均因右键/键盘的 Agent 对话框尚不存在而失败。另补焦点回归，实测点击标记会让未确认线宽失焦写入，修复后用同用例复验。 |
| GREEN · 正式 UI | 5 项新增 E2E：鼠标右键仅命中已选图元，键盘 `Shift+F10` 和取消可用；已加载后断网，多标记一起发送，首段回复先出现但不能保留，最终只有两条箭头的原位像素改变；确认前项目下载和选中 SVG 未包含建议，保留并跨页一次撤销可恢复；不保留、标记回看、改选失效、亮/暗与窄窗布局、合成输入保护及属性不误提交。 |
| 全量回归 | Windows / Node `22.19.0` / npm `10.9.3`：`npm.cmd run typecheck`、`npm.cmd run test:unit`（**172 项**）、`npm.cmd run test:e2e -- --reporter=dot`（**91 项**）、`npm.cmd run build` 通过；Vite 仍提示生产包大小。 |
| 生产构建抽查 | Chrome `158.0.8127.36`，从 `dist` 加载后断网，仅打开本地 v3 小样，走双标记、原位预览、保留、撤销，观察到 0 个第三方请求及 0 个页面异常。供试用的 `agent-demo.json` 和截图 `desktop-preview.png` 在 `.cache/agent-a1-review/`（不入 Git），小样由新增的 `tests/fixtures/projects/agentSelectionFixture.ts` 和仓库自有 PDF 夹具生成。不新增第三方依赖或素材。 |

**未验证项：** A1.4 单独核对带待决建议的实际 PDF/PPTX 下载件、完整验收项及人工检查。Windows 中文输入法真机候选窗未人工测。本批仅验证本地模拟，D 未纳入。

## A2 · DeepSeek 本机在线试验

**状态：已实测真实 API 和浏览器完整流程，待参赛者试用。** 本次明确授权仅用原创三箭头小样；不代表 A1.4 或对外部署验收。

- **来源与边界：** 调用 DeepSeek 官方 [Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion)，模型 ID `deepseek-flash`，[官方说明](https://api-docs.deepseek.com/)标为 DeepSeek-V4.1-Flash-1017。使用现有 Node 的 `fetch`、浏览器 Fetch 和流接口，不新增 SDK、模型权重或素材；API 按服务方[价格](https://api-docs.deepseek.com/quick_start/pricing/)和服务条款使用。禁用思考模式、不提供工具，每次请求上限 680 输出 tokens；本机仅一条在途请求、40 秒上游时限，不自动重试。
- **发送与写入：** 线上可选项只在 `npm.cmd run dev:deepseek`、`127.0.0.1` 开发模式启用，Node 从 `DEEPSEEK_API_KEY` 读取密钥。显示本轮实际 JSON 供逐次确认，再通过服务器向固定 HTTPS 接收方发送。附带固定服务提示，不自动附带原稿、截图、文件名、历史对话、资源或稳定 ID；没有联网检索或其他工具。流正常结束且整批校验后才预览，须另点「保留」。当前仍用 A1 的明确示例指令限定可写范围。
- **真实直连：** Node 用原创固定本轮载荷收到 HTTP 200 SSE；单次观测 33 段文字，约 454 ms 收到首段，约 992 ms 完成，结构化建议只包含 `o1`、`o2`。这是一次观测，不作延迟承诺。
- **真实页面：** Windows / Chrome `158.0.8127.36`，`$env:AGENT_REAL_DEEPSEEK_TEST='1'` 后执行 `npm.cmd run test:e2e -- agent-deepseek-live.spec.ts --reporter=list`：1 项通过。同气泡观测 17 次文字更新，确认前无请求，取消不外发，发出的 JSON 与审阅一致；最终预览不进存档，保留只改前两条，一次撤销恢复原文件。另断开浏览器端请求确认项目不变；跨来源和附带额外字段的请求在本机入口拒绝，未转给供应商。不把浏览器模拟中断称为供应商超时实测。截图 `.cache/agent-a1-review/deepseek-online.png` 不入 Git。
- **确定性验证：** 首次适配和同意测试因模块或接口缺失失败；随后 `npm.cmd run typecheck`、`npm.cmd run test:unit`（182 项）、`npm.cmd run test:e2e -- --reporter=dot`（默认模式 91 项通过、1 项真实付费用例按设计跳过）和 `npm.cmd run build` 通过。单测覆盖碎片化中文和分隔符、截断、异常尾部、第三条越权、撤掉标记和确认陈旧等情况。扫描生产 JS，不含当前配置的密钥、DeepSeek API 地址或本机在线入口。构建仍有包大小提醒，另有 Vite 对未来 `native` 配置加载器的导入扩展名提醒，不影响当前 Vite 8 默认加载器。

### 参赛者试用反馈 · 保留后的文案

- 参赛者确认单次定位画布元素、Agent 读取对应元素可用。另反馈在线回复的「不会直接改图」在保留后仍显示，与下方的「已保留」容易混淆；不据此宣告其余验收项通过。
- 应用结果移到回复顶部：成功写入显示「已应用到画布」，原话标作「应用前的建议」；不保留显示「未应用，画布未改动」。DeepSeek 提示词只要求它描述建议，不代替应用宣布执行状态。保留、撤销与写入规则不变。
- 先新增保留与不保留文案断言，两条本地浏览器用例按预期失败。改动后实跑 DeepSeek 端到端 1 项通过，核对保留后提示、下载件和一次撤销。该次实测回复使用「建议」表述；截图 `.cache/agent-a1-review/deepseek-applied.png`。另复跑类型检查、182 项单测、91 项默认浏览器测试（1 项在线按设计跳过）和构建，均通过；Vite 提醒不变。

## A1.4 · PDF/PPTX 导出收尾

**状态：导出回归已核验，参赛者从本机服务试用后确认测试通过。** 基线 `ea7f822`，只加测试和记录，未改生产代码，不调用 DeepSeek，不进入 D 或多轮上下文。本批为现有行为补验证，不把通过的导出用例记成生产缺陷的修复。

| 验证 | 证据 |
| --- | --- |
| 正式下载 · PDF | `tests/e2e/agent-document-export.spec.ts` 走正式导出入口，下载四次当前页 PDF。检查 `200×300 pt`、原文仍可读，解析嵌入的编辑层像素。待保留与一次跨页撤销后的编辑层均与原始一致；保留后前两条为蓝色虚线，第三条仍是原来的实线。 |
| 正式下载 · PPTX | 从仓库自有 `standard.pptx` 导入，添加原生矩形与箭头，下载四次当前页 PPTX。检查 `720×540 pt`、静态底稿不变，按关系定位箭头图片并检查像素；另解析 OOXML 确认矩形仍是原生形状，其蓝色虚线只有保留后才写入。未选箭头的图片字节不变，撤销后还原。 |
| 生产构建与独立复核 | Windows / Chrome `158.0.8127.36`，`vite preview` 加载 `dist` 后断网，两个导出用例和五个 Agent 闭环用例共 **7 项通过**；未出现外部 HTTP(S) 或 Agent API 请求。PyMuPDF `1.27.2.3` 重渲染四份 PDF 并核对原文；本机 PowerPoint `16.0` 以只读方式打开四份 PPTX 并导出 PNG。两种独立渲染中，待保留、撤销后的画面均与基线逐像素一致，保留后只有两处目标样式变化。 |
| 全量回归 | Windows / Node `22.19.0` / npm `10.9.3`。`npm.cmd run typecheck`、`npm.cmd run test:unit`（**182 项**）、`npm.cmd run test:e2e -- --reporter=dot`（**93 项通过，1 项在线按设计跳过**）、`npm.cmd run build` 均通过；保留既有 Vite 包大小及未来 `native` 配置加载器提醒。 |

**复现与审阅件：** `npm.cmd run test:e2e -- agent-document-export.spec.ts --reporter=dot`。本机生产构建实际下载件整理在 `.cache/agent-a14-qa/pdf/`、`.cache/agent-a14-qa/pptx/`，文件名为 `before`（原始）、`pending`（待保留）、`kept`（保留）、`undone`（撤销），各附 `original.canvas.json`、`kept.canvas.json`。独立渲染对照位于 `.cache/agent-a14-qa/native/`。材料来自仓库[自有测试夹具](../../../tests/fixtures/documents/README.md)，无业务数据、无外借素材；PyMuPDF、Pillow 和 PowerPoint 只用于本机核对，未加入项目依赖。

**不在这轮结论内：** Windows 中文输入法真实候选窗未人工验证（合成输入回归已通过）。未扩大 Agent 写权限或外发范围。

## FU · 对话图元目录

正式界面已接入 v2.1。跨轮次勾选在发送时重新读取当前图元，历史引用不发放写权限。浏览器断网实测两轮标记、同条消息复用、来源回看及只读回复。类型检查、182 项单测和 6 项 Agent 浏览器测试通过。新增历史引用的真实 DeepSeek 请求未实测。

## A3 · 文档原文引用

PDF 在当前页按需计算文字项边界，选取完整落入框内的文字；PPTX 使用已有页级正文。原文标记可回到原页。浏览器断网验证普通和旋转裁切 PDF 页、空选区、跨页回看，以及 PPTX 页级请求。类型检查、182 项单测、2 项文档引用浏览器测试通过。选中文本的真实在线请求未实测。
