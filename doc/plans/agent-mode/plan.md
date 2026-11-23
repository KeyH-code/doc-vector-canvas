# Agent Mode · 实施计划

> **状态：首批规格已通过审核；待制作并审核独立 UI 预览。** 用 `executing-plans` 分批执行；接入正式逻辑时结合 `test-driven-development` 先看失败、再实现、复跑。规格审核通过不等于 UI 预览通过。

**目标：** 第一批交付用户唤起、引用当前选区、在画布原位预览并受限保留的离线闭环。

**架构：** React 面板只收集意图和显示状态；Agent 模块生成有限上下文并将不可信建议转换为受限命令；`useEditor` 持有当前会话并使用 E8 推演与提交。Fabric 只做定位、高亮和预览，正式数据仍是应用场景和命令历史。

**技术栈：** 沿用 TypeScript 5.9、React 19、Fabric 7、Vite 8、Vitest 5 和 Playwright 1.65，精确版本以仓库锁文件为准。A1 不加依赖、不联网。`AgentMode` 从 `95aee7f` 创建；开工前重新核对分支、HEAD 与工作区，不把 D 或其他工作合入本批，不擅自提交、推送或合并。

## A1 · 本地模拟改图

### A1.0 · 独立 UI 预览（必须先完成并通过审核）

**文件：** 新建 `doc/design/agent-mode/a1-preview/index.html` 和同目录 `review.md`，沿用项目独立设计预览的目录约定。HTML 自包含，使用原创画布小样和固定演示状态，不进正式构建，不改 `src/`，不接 E8、Fabric 生产实例、项目文件、模型或网络服务。

1. **先做可点击预览。** 在浏览器里走一遍悬浮入口开合 → 引用当前选区并确认 → 草稿标记与发送 → 点击消息标记回看 → 原位显示「尚未应用」的样式建议 → 保留或不保留。用模拟状态演示空选区和失效提示、文字回复；「保留」只切换预览页内状态，不写项目、不记真实历史。在正式产品风格的背景里核对入口位置、面板遮挡、亮暗主题、桌面及窄窗布局、键盘焦点和关键按钮文案。
2. **给参赛者审阅并停在这里。** 提供预览页面入口和浏览器检查结果，在 `review.md` 记录版本、样式与交互反馈、迭代结果和明确批准。样式与交互形式都通过后，才开始 A1.1–A1.4 的实际逻辑开发与接入；未批准时只能迭代独立预览，不启动正式 UI 或业务逻辑改动。接入后如需实质改变已批准的页面样式或交互流程，先回预览页确认。设计预览不替代 A1 功能验收。

### A1.1 · 选区上下文与不可信回复

**文件：** 新建 `src/agent/selectionContext.ts`、`src/agent/proposal.ts`、`src/agent/localSimulator.ts`；新增 `tests/unit/agentSelectionContext.test.ts`、`tests/unit/agentProposal.test.ts`。复用 `src/core/sceneGraph.ts` 的 `locateScene`，不要把 `readSceneGraph` 的整页输出交给模型。

1. **先写失败测试。** 用同页三条线/箭头、另页同 ID、底稿文字、图片和未选文字构造夹具。断言 `JSON.stringify` 之后的请求结构只等于下面的字段（而不是仅搜索几个关键字）。表驱动覆盖空选区、混合不支持对象、未知答复类型、重复/未知别名、越权字段、错误类型、合法首项加非法尾项和无变化建议。先跑 `npm.cmd run test:unit -- tests/unit/agentSelectionContext.test.ts tests/unit/agentProposal.test.ts`，确认因 Agent 规则尚不存在而失败。
2. **实现最小协议。** 本地引用保存地址、稳定对象 ID 与当时的显示标签；临时别名由应用为本次请求分配，映射不交给模拟器。示例请求和合法响应：

   ```json
   {"instruction":"把这两条改成蓝色虚线","objects":[{"ref":"o1","type":"arrow","style":{"stroke":"#243f70","strokeWidth":3,"strokeStyle":"solid"}},{"ref":"o2","type":"arrow","style":{"stroke":"#243f70","strokeWidth":3,"strokeStyle":"solid"}}]}
   ```

   ```json
   {"kind":"style","updates":[{"ref":"o1","changes":{"stroke":"#0000ff","strokeStyle":"dashed"}},{"ref":"o2","changes":{"stroke":"#0000ff","strokeStyle":"dashed"}}]}
   ```

   文本回复限定 `{ "kind": "text", "text": "…" }`，按纯文本渲染。默认实线规范化为 `solid`，避免伪造差异。建议本批上限为 16 个图元、指令 1,000 字符、文本回复 1,200 字符、修改项不超过获准对象数；超限明确反馈，不静默截断选区。描边只接受六位十六进制色，填充也可 `transparent`，线宽为有限数字 `0–96`（与属性面板一致），线型限 `solid`/`dashed`。严格拒绝未声明字段；过滤无变化字段，但**校验整批之后**才过滤，不能因此吞掉非法尾项。允许显式文本回复或提示模拟器不支持，不做兜底自动修改。
3. **复跑目标单测。** 校验通过时由可信代码填入地址及映射后的对象 ID，且只生成 `update`；响应里出现稳定 ID、创建或权限等额外字段即拒绝。目标单测全部通过后再接历史。

### A1.2 · 推演、失效和确认入口

**文件：** 新建 `src/agent/editProposal.ts`、`src/agent/interaction.ts`；修改 `src/editor/useEditor.ts`；新增 `tests/unit/agentEditProposal.test.ts`、`tests/unit/agentInteraction.test.ts`。复用 `src/core/localSceneAccess.ts` 与 `src/core/history.ts`，默认不改 E8 合同和存档。

1. **先写失败测试。** 断言产生预览后 `SceneHistory` 对象、`past`、`future`、存档内容仍是原值；越权或取消同样不变；保留后只增一步，重做与撤销走原路径。覆盖请求替换、取消、迟到响应、普通编辑、撤销、切页后切回、换选区后选回、重开同 ID 项目。跑 `npm.cmd run test:unit -- tests/unit/agentEditProposal.test.ts tests/unit/agentInteraction.test.ts` 并记录失败原因。
2. **实现推演和保留。** 应用在确认范围后记录项目会话、页、选区集合和历史身份；为原快照签发 E8 授权。用 `submitLocalEdit` 计算候选历史，仅拿候选场景和 `writtenIds` / `derivedConnectorIds` 做差异，不发布候选历史。保留时用最新的编辑器引用同步核对项目会话、页、选区、请求序号、历史与交互状态，复用同一授权、同一规范化批次调用 `submitLocalEdit`，只有成功才 `publish`。不走 `useEditor` 手工编辑的无范围 `commit`；不把授权传给模型；不自动重发、换选区或刷新授权。若确有随显式绑定重新计算的显示变化，预览与直接改写分开标识，不扩大可写集合。
3. **实现失效并复跑。** 用事件推进请求/上下文代次，而不是只在最后对比 ID，从而令「变化后又回到原值」也失效。成功切项目清会话；关闭、取消、本地编辑开始或工具进入未完成手工编辑时拒绝/清理可能冲突的预览，不代替用户完成属性输入或文字编辑。用独立待决 Promise 的单测证明迟到结果被丢弃，不靠浏览器随机延时。目标单测全通过。

### A1.3 · 悬浮入口、标记和原位预览

**前置：** 对照 A1.0 中明确批准的预览版本与 `review.md` 接入，保持已确认的样式、交互和文案。

**文件：** 新建 `src/ui/AgentPanel.tsx`；接入 `src/App.tsx`、`src/styles.css`、`src/editor/useEditor.ts` 与 `src/editor/FabricSurface.ts`；必要时把样式渲染助手放在 `src/editor/fabricObjects.ts`。新增 `tests/e2e/agent-selection-flow.spec.ts`、`tests/fixtures/projects/agentSelectionFixture.ts`，从 `tests/fixtures/documents/pdfFixture.ts` 复用原创多页 PDF 基础样例。不中途引入演示专用路由、浏览器全局写接口或测试服务器写入口。

1. **先写失败浏览器用例。** 从正式页面打开项目、选中两条箭头、打开悬浮入口、确认引用、发送、看预览、保留并撤销；另测拒绝、回看、切页/换选与无选区。项目下载件用 `decodeProject` 核对，视觉预览在稳定画布坐标检查像素或对照截图，不以模型承诺或面板文本代替。跑 `npm.cmd run test:e2e -- agent-selection-flow.spec.ts`，确认因功能缺失而失败。
2. **实现 UI 和定位。** 悬浮入口默认收起，提供可访问的按钮和状态反馈；对话框不抢画布操作，中文输入组合态不发送、不触发画布快捷键。引用确认 → 可移除草稿标记 → 发送后标记留在该消息上。回看时稳定 ID 查页，定位存在对象集合的范围并临时高亮；使用只读定位，不复用会改选或结算属性的 `locateFromNavigator`。不把显示顺序当身份。对话窗状态只存会话内存。
3. **实现原位预览。** `FabricSurface` 只投影候选样式与回看高亮，正式选择、拖拽、吸附、命令数据与导出仍读原场景。不要把候选场景直接交给会覆盖交互索引的 `FabricSurface.render`，也不要调用会在结束时提交的单对象属性预览。用非交互的预览投影或独立样式显示覆盖；清除时按已提交场景重绘。手工编辑一旦开始不得从预览外观组合出新命令。复跑目标 E2E，并人工对照正常画布与预览撤回。

### A1.4 · 回归与停点

依次运行 `npm.cmd run typecheck`、`npm.cmd run test:unit`、`npm.cmd run test:e2e`、`npm.cmd run build`。用生产构建已加载后断网复演，检查无外发、SVG/PDF/PPTX 与项目存档不包含未保留的建议，核对 [`validation.md`](validation.md)。把环境、命令、通过数、失败、人工/未测项、样例来源与许可证记到本目录 `results.md`。交参赛者审核后停；提交需遵循参赛者另行明确的授权，不推送或合并。

## 后续批次（不许借此提前实现）

| 次序 | 独立审批与验收 |
| --- | --- |
| **A2 · 真实模型** | 先批准外发字段、实际样例、用户提示和密钥读取位置，再确认接入方式、模型版本与运行边界。将真实 DeepSeek 的文本理解、成功建议、拒绝/超时和不外发场景分别取证，仍复用 A1 的建议校验与受限提交。 |
| **A3 · 原文引用** | PDF/PPTX 原文区按稳定页和区域定位，区分可定位文字、仅页内缓存和不可读；先做只读解释和回看，不把整页截图兜底当成已授权视觉输入。 |
| **A4+ · 能力扩展** | 分别设计创建图元、显式绑定、删除、跨页读取、视觉、手工动作引用和文件操作权限。凡会产生预览或存档副作用都先订验收标准。 |
