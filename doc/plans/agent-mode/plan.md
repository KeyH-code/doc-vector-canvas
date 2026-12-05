# Agent Mode · 实施计划

> **状态：A1.4 导出收尾已通过参赛者验收。** 后续 FU、A3、A4、A5 已集成，并完成干净副本回归。DeepSeek 新能力以模拟供应商复验。证据及未验证项见[验证记录](results.md)。

**目标：** 第一批交付用户唤起、右键就地输入并累积多个交互标记、原位预览并受限保留的离线闭环。

**架构：** React 面板只收集意图和显示状态；Agent 模块生成有限上下文并将不可信建议转换为受限命令；`useEditor` 持有当前会话并使用 E8 推演与提交。Fabric 只做定位、高亮和预览，正式数据仍是应用场景和命令历史。

**技术栈：** 沿用 TypeScript 5.9、React 19、Fabric 7、Vite 8、Vitest 5 和 Playwright 1.65，精确版本以仓库锁文件为准。A1 不加依赖、不联网。`AgentMode` 从 `95aee7f` 创建；开工前重新核对分支、HEAD 与工作区，不把 D 或其他工作合入本批，不擅自提交、推送或合并。

## A1 · 本地模拟改图

### A1.0 · 独立 UI 预览（v2 已通过）

**文件：** 新建 `doc/design/agent-mode/a1-preview/index.html` 和同目录 `review.md`，沿用项目独立设计预览的目录约定。HTML 自包含，使用原创画布小样和固定演示状态，不进正式构建，不改 `src/`，不接 E8、Fabric 生产实例、项目文件、模型或网络服务。

1. **先做可点击预览。** 支持悬浮入口开合、选中图元后右键就地输入、确认后在大对话累积标记、一起发送并点击标记回看、原位显示「尚未应用」、保留或不保留。演示第二个标记只提问，不扩大改图范围。「保留」只切换预览页内状态。检查面板遮挡、亮暗主题、桌面与窄窗、键盘焦点和文案。
2. **给参赛者审阅并停在这里。** 提供预览页面入口和浏览器检查结果，在 `review.md` 记录版本、样式与交互反馈、迭代结果和明确批准。样式与交互形式都通过后，才开始 A1.1–A1.4 的实际逻辑开发与接入；未批准时只能迭代独立预览，不启动正式 UI 或业务逻辑改动。接入后如需实质改变已批准的页面样式或交互流程，先回预览页确认。设计预览不替代 A1 功能验收。

### A1.1 · 选区上下文与不可信回复

**文件：** 新建 `src/agent/selectionContext.ts`、`src/agent/proposal.ts`、`src/agent/replyStream.ts`、`src/agent/localSimulator.ts`；新增 `tests/unit/agentSelectionContext.test.ts`、`tests/unit/agentProposal.test.ts`、`tests/unit/agentStream.test.ts`。复用 `src/core/sceneGraph.ts` 的 `locateScene`，不要把 `readSceneGraph` 的整页输出交给模型。

1. **先写失败测试。** 用同页三条线/箭头、另页同 ID、底稿文字、图片和未选文字构造夹具。断言 `JSON.stringify` 之后的请求结构只等于下面的字段（而不是仅搜索几个关键字）。表驱动覆盖空选区、混合不支持对象、未知答复类型、重复/未知别名、越权字段、错误类型、合法首项加非法尾项和无变化建议。先跑 `npm.cmd run test:unit -- tests/unit/agentSelectionContext.test.ts tests/unit/agentProposal.test.ts`，确认因 Agent 规则尚不存在而失败。
2. **实现最小协议。** 本地标记保存地址、稳定对象 ID、显示标签与就地输入；每次请求独立分配图元别名，映射不交给模拟器。同一对象出现在多个标记时复用本次别名，但保留每次交互的文字。示例请求和合法响应（第二个标记只提问）：

   ```json
   {"instruction":"","interactions":[{"text":"把这两条改成蓝色虚线","refs":["o1","o2"]},{"text":"第三条表示什么？","refs":["o3"]}],"objects":[{"ref":"o1","type":"arrow","style":{"stroke":"#243f70","strokeWidth":3,"strokeStyle":"solid"}},{"ref":"o2","type":"arrow","style":{"stroke":"#243f70","strokeWidth":3,"strokeStyle":"solid"}},{"ref":"o3","type":"arrow","style":{"stroke":"#243f70","strokeWidth":3,"strokeStyle":"solid"}}]}
   ```

   ```json
   {"kind":"style","updates":[{"ref":"o1","changes":{"stroke":"#0000ff","strokeStyle":"dashed"}},{"ref":"o2","changes":{"stroke":"#0000ff","strokeStyle":"dashed"}}]}
   ```

   文字通过 `{ "kind": "text-delta", "text": "…" }` 分段交付，最后用 `{ "kind": "complete" }` 或带 `proposal` 的 `complete` 结束。画布建议等流正常结束才校验，不解析半截命令。默认实线规范化为 `solid`。本批上限为 16 个图元、每项输入 1,000 字符、回复文字 1,200 字符，超限明确反馈，不静默截断选区。描边只接受六位十六进制色，填充也可 `transparent`，线宽为有限数字 `0–96`，线型限 `solid`/`dashed`。严格拒绝未知字段和非法尾项；即使前面的改动合法，也不返回部分命令。允许仅文字回复，不做兜底自动修改。
3. **复跑目标单测。** 一次最多 4 个同页标记。A1 只用可信、固定的演示指令识别改图目标；主对话另填补充文字时，模拟器只回复文字，避免忽略可能矛盾的指令。测试已发送的问题标记仍不可写，未知/迟到/异常事件不产生建议。校验通过后由可信代码填地址和 ID，只生成 `update`。不把模拟规则当作真实模型理解能力。

### A1.2 · 推演、失效和确认入口

**文件：** 新建 `src/agent/editProposal.ts`、`src/agent/interaction.ts`；接入 `src/editor/useEditor.ts`，由 `src/editor/FabricSurface.ts` 通知手工编辑开始，不做 Agent 样式渲染；新增 `tests/unit/agentEditProposal.test.ts`、`tests/unit/agentInteraction.test.ts`。复用 `src/core/localSceneAccess.ts` 与 `src/core/history.ts`，不改 E8 合同和存档。

1. **先写失败测试。** 断言产生预览后 `SceneHistory` 对象、`past`、`future`、存档内容仍是原值；越权或取消同样不变；保留后只增一步，重做与撤销走原路径。覆盖请求替换、取消、迟到响应、普通编辑、撤销、切页后切回、换选区后选回、重开同 ID 项目。跑 `npm.cmd run test:unit -- tests/unit/agentEditProposal.test.ts tests/unit/agentInteraction.test.ts` 并记录失败原因。
2. **实现推演和保留。** 确认各标记时冻结其对象范围；发送时记录项目会话、页、当前选区代次和历史，为明确的改图目标签发 E8 授权，不依赖发送时碰巧选中的对象。用 `submitLocalEdit` 计算候选历史，只取候选场景及差异，不发布历史。保留时同步复核会话、页、选区代次、请求序号、历史和交互状态，复用同一授权和规范化批次，成功才 `publish`。不走无范围 `commit`，不把授权传给模型；如有显示随动，不扩大可写集合。
3. **实现失效并复跑。** 用请求/上下文代次保护每个文字片段和最终建议，而不只在最后对比 ID；将取消信号给模拟器，旧片段不能更新新会话。成功切项目清会话；关闭、取消、本地编辑开始或工具进入未完成手工编辑时清理可能冲突的预览，不代替用户完成编辑。用独立待决 Promise 验证迟到片段或建议被丢弃，不靠浏览器随机延时。

### A1.3 · 悬浮入口、标记和原位预览

**前置：** 对照 A1.0 中明确批准的预览版本与 `review.md` 接入，保持已确认的样式、交互和文案。

**文件：** 新建 `src/ui/AgentPanel.tsx`；接入 `src/App.tsx`、`src/styles.css`、`src/editor/useEditor.ts`、`src/editor/FabricSurface.ts` 与 `src/ui/ObjectNavigator.tsx`。新增 `tests/e2e/agent-selection-flow.spec.ts`、`tests/fixtures/projects/agentSelectionFixture.ts`，复用原创多页 PDF 基础样例。同步 `README.md` 的实现状态。不引入演示专用路由或全局写接口。

1. **先写失败浏览器用例。** 在正式页面选中两条箭头，右键填写改图指令并确认；再选第三条，右键填写问题并确认。断言两个标记随一条消息发送而只有前两条变化。测试保留、一次撤销、回看、取消弹窗、移除草稿、空选区和切页/改选失效。下载件用 `decodeProject` 核对，另检查原位视觉。跑 `npm.cmd run test:e2e -- agent-selection-flow.spec.ts`，确认因功能缺失而失败。
2. **实现 UI 和定位。** 悬浮入口默认收起；已选图元右键（及 `Shift+F10`）打开就地输入，不替换空白处或未选对象的默认行为。确认后大对话追加可移除草稿，普通改选不清除已确认草稿。切页、历史变化和关闭按 AM-07 清理；中文输入组合态不得自动确认或发送。发送后的各标记按稳定 ID 定位。将文字片段附到同一个回复气泡，流结束前不能显示可保留的建议；异常和取消显示对应状态。对话仅存会话内存。
3. **实现原位预览。** `FabricSurface` 只投影候选样式与回看高亮，正式选择、拖拽、吸附、命令数据与导出仍读原场景。不要把候选场景直接交给会覆盖交互索引的 `FabricSurface.render`，也不要调用会在结束时提交的单对象属性预览。用非交互的预览投影或独立样式显示覆盖；清除时按已提交场景重绘。手工编辑一旦开始不得从预览外观组合出新命令。复跑目标 E2E，并人工对照正常画布与预览撤回。

### A1.4 · 回归与停点

用 `tests/e2e/agent-document-export.spec.ts` 从正式页面下载 PDF、PPTX，逐一检查建议前、待保留、保留后与撤销后的样式、页尺寸及底稿边界。再跑 `npm.cmd run typecheck`、`npm.cmd run test:unit`、`npm.cmd run test:e2e`、`npm.cmd run build`。生产构建加载后断网复演，检查无外发以及 JSON、SVG、PDF、PPTX 不包含未保留建议；记录未测项，交参赛者审核后停。提交需参赛者另行明确授权，不推送或合并。

## 已批准的集成交付 · 2026-12-01

目标是交付一个可连续使用的文档画布 Agent。暂缓原创示例。分批做实际回归并本地提交，最终在正式入口验收完整流程。

| 批次 | 实现与验收 |
| --- | --- |
| FU · 对话图元 | 接入已确认的 v2.1 顶部目录。当前页的历史图元可跨轮次勾选、定位、回看，发送时读取当前样式；保持只读。 |
| A3 · 引用文档 | PDF 使用文本项所在区域，PPTX 提供页级正文。引用可跳回来源；无可读文字明确提示。默认本地展示摘录，在线问答使用本轮引用。 |
| A4 · 生成流程图 | 以选中原文为输入，在当前页内生成少量可编辑节点、标签和绑定箭头，支持手动指定位置。先预览，整图一次保留和撤销。支持本地从明确的步骤文本生成，在线模式可请求推理。 |
| A5 · 局部改图 | 显式选中对象并选择改图入口，支持颜色、线宽、线型和填充。用应用维护的范围校验全部改动，保留前无持久化影响。 |
| 集成验证 | 用仓库现有测试材料覆盖引用、生成、修改、保存重开和导出。补齐 README、结构说明和验收记录；在干净副本验证正式版本。 |

在线服务使用本机 API 桥接。页面可选择 Base URL、API Key 和 Model，支持回车或按钮直接发送，并沿用画布提案校验。上线部署、OCR、跨页推理和删除或重接已有对象属于后续范围。
