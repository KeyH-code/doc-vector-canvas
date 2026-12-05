# 项目结构

| 位置 | 用途与允许内容 | 命名示例 |
| --- | --- | --- |
| 根目录 | 应用入口、依赖锁文件、启动测试配置、使用说明、赛事要求和参赛演示视频包。 | `index.html`、`README.md`、`playwright.config.ts`、`演示视频.zip` |
| `src/` | 应用入口和通用样式。入口沿用框架约定。 | `App.tsx`、`styles.css` |
| `src/core/`、`src/project/` | 图元、命令、撤销和项目文件核心。模块按所处理的对象或流程命名。 | `commands.ts`、`projectFile.ts` |
| `src/document/`、`src/export/` | 文档读取、底稿渲染和文件导出。模块用格式与职责命名。 | `pdfImport.ts`、`pptxDocument.ts` |
| `src/editor/`、`src/ui/` | 画布视图、事件、React 面板和操作入口。组件用 PascalCase，编辑逻辑用 camelCase。 | `FabricSurface.ts`、`AgentPanel.tsx` |
| `src/agent/`、`server/agent/` | Agent 会话、请求和提案、离线处理、在线 API 本机桥接。模块按行为命名。 | `flowDiagram.ts`、`deepSeekDev.ts` |
| `doc/development.md` | 维护架构、数据边界与构建测试入口，供开发和评审复现。 | `development.md` |
| `doc/research/` | 技术调研、备选方案、结果和待验证问题。文件用主题命名。 | `personal-mode-research.md` |
| `doc/plans/` | 按功能维护需求、计划、验收清单与实际结果。历史计划在需要区分时保留日期。 | `agent-mode/plan.md`、`agent-mode/results.md` |
| `doc/design/` | 独立设计预览与审核记录。预览目录按功能和阶段命名。 | `agent-mode/follow-up-preview/index.html`、`review.md` |
| `spike.html`、`spike/`、`spikes/` | 引擎和文档渲染技术试验及可复查材料。按试验对象命名。 | `spike/fabric-smoke.ts`、`spikes/pptx-renderer/README.md` |
| `tests/unit/`、`tests/e2e/` | 核心和正式浏览器回归。使用 `*.test.ts` 或 `*.spec.ts`。 | `agentFlowDiagram.test.ts`、`agent-workflow.spec.ts` |
| `tests/fixtures/` | 可复用的合法测试样本、构造器和必要说明。按文档、项目等输入类别存放。 | `documents/standard.pptx`、`projects/agentSelectionFixture.ts` |
| `node_modules/`、`dist/`、`test-results/`、`.cache/` | 工具生成的依赖、构建、测试或本机缓存。按工具生成规则命名，不入 Git。 | `dist/index.html`、`test-results/.last-run.json` |
