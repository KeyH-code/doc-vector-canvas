# Agent Mode · 多轮首批实施计划：复用对话图元

> **顶部列表与勾选定位预览 v2.1 已提供，待设计审核。** 按 `executing-plans` 分批执行；正式逻辑按 `test-driven-development` 先写失败用例。只改 `AgentMode`；未经参赛者授权不提交、不推送、不合并。

**目标：** 交付「打开对话图元目录 → 跨历史轮次勾选 → 一次发送 → 按当前值只读回答/回看」的闭环。

**架构：** 可信编辑会话从显式发送记录建立当前页的本地图元目录；目录、来源和待发选择是本地状态。读取历史图元时仍从当前场景构建最少上下文；不从旧模型回复解析对象地址，不经过 E8 写提案路径。A1 现有单轮路径不变。

**技术栈：** 沿用 Node、React、TypeScript、Vite、Vitest、Playwright；不新增依赖、服务或项目格式。D、导出和底稿读取不在本批。

## FU.0 · 独立交互预览（审核停点）

**文件：** [可点击预览](../../../design/agent-mode/follow-up-preview/index.html)、[审阅记录](../../../design/agent-mode/follow-up-preview/review.md)。

1. 预置两个历史轮次：第 1 轮发过箭头 1、2，第 2 轮发过箭头 3。展示顶部的折叠、单选/多选、来源跳转、待发标记、一次发送与发后目录保留。勾选即在画布上定位并高亮图元，多选保持所有待发高亮，最近勾选更醒目；勾选与手工画布选区分开。
2. 演示删除、切页、与新右键标记冲突、同气泡分段回复和发送前数据核对；独立页不读项目、不发请求。按亮暗、窄窗和键盘走查，交参赛者批准。**确认前不接入正式会话或网络。**

## FU.1 · 本地目录与只读请求

**文件：** 新建 `src/agent/conversationObjects.ts`、`tests/unit/agentConversationObjects.test.ts`；修改 `src/agent/selectionContext.ts`、`src/agent/replyStream.ts`、`src/agent/localSimulator.ts`，扩充 `tests/unit/agentStream.test.ts`。

1. 先写失败用例：两个历史轮都发过同一对象，目录去重但来源可回看；另一页相同 ID 不串；草稿或手工选中不进目录；删对象拒绝，不偷偷漏掉；单个或多个勾选均可构造只读请求。目标命令：`npm.cmd run test:unit -- tests/unit/agentConversationObjects.test.ts tests/unit/agentStream.test.ts`。
2. 用稳定项目/页/对象地址建目录，从会话中已发的**原始右键标记**提取对象及来源消息；重复只读引用不新建来源。按显式勾选取当前对象，分配本轮临时别名，必要样式复用现有投影。最多沿用 16 个对象、附言 1,000 字；没有附言、但有有效勾选可发送。普通单轮结构不增字段。

   ```json
   {"instruction":"哪个更粗？","interactions":[],"objects":[{"ref":"o1","type":"arrow","style":{"stroke":"#243f70","strokeWidth":12,"strokeStyle":"solid"}},{"ref":"o2","type":"arrow","style":{"stroke":"#243f70","strokeWidth":5,"strokeStyle":"solid"}}],"historySelection":{"refs":["o1","o2"]}}
   ```

3. 追用目录对象不签发写授权；如果返回结构化改图内容，在流校验处拒绝，不交给候选预览。模拟器以当前线宽回答，或在无附言时给出只读样式摘要。复跑单测；确认本轮的别名映射与本地来源分开。

## FU.2 · 会话与正式 UI

**文件：** 修改 `src/agent/interaction.ts`、`src/editor/useEditor.ts`、`src/ui/AgentPanel.tsx`、`src/styles.css`；扩充 `tests/unit/agentInteraction.test.ts`；新增 `tests/e2e/agent-conversation-objects.spec.ts`，复用 `tests/fixtures/projects/agentSelectionFixture.ts`。

1. 先写会话及浏览器失败用例：跨历史轮次取箭头 1 与 3，勾选后手工改选也不串；发送只有一条带组标记的消息；改过线宽后读取新值；可只发对象；目录仍可再次使用。覆盖来源回看、发后图元定位、被删对象、换页和重开、两类标记冲突、普通单轮改图不变。目标命令：`npm.cmd run test:unit -- tests/unit/agentInteraction.test.ts`，以及 `npm.cmd run test:e2e -- agent-conversation-objects.spec.ts --reporter=dot`。
2. 按获批预览接线。顶栏提供展开状态与数量，键盘可操作。改变勾选时通过 `src/editor/useEditor.ts` 和 `src/editor/FabricSurface.ts` 的只读视图路径定位：在视口内只高亮，超出视口则让新勾选对象可见；高亮集合不作为手工选区，不随意提交属性字段或抢焦点。先以浏览器验证视口外对象以及取消、发送、切页清理，再接线。清空勾选、取消和阻拦都不丢输入；复用原有流式代次保护。
3. 复跑目标用例后用断网小样人工验收；报告仍未验证项。未获新增历史对象用法的外发批准前，不在真实模型上发送。

## FU.3 · 可选在线实测与回归

**文件：** 另获许可后修改 `server/agent/deepSeek.ts`、`tests/unit/agentDeepSeek.test.ts`；可新增 `tests/e2e/agent-conversation-objects-live.spec.ts`。复用本机在线模式和逐次确认框，不新增公网接入。

1. 核准外发清单：本轮附言、临时别名、类型、当前必要样式和本轮勾选别名；**不发旧问答或来源轮次**。先用固定返回验证 JSON 结构、请求与审阅稿一致、只读拒绝和陈旧稿保护。获明确批准后才连 DeepSeek，以原创样例实测跨历史轮次选择与当前值回答。
2. 运行 `npm.cmd run typecheck`、`npm.cmd run test:unit`、`npm.cmd run test:e2e -- --reporter=dot`、`npm.cmd run build`；真实试验单独运行，未经批准则保持线上关闭并列为未测。在本目录 `results.md` 记录实际结果，请参赛者验收后停，不进入连续改图或文档圈选。
