import { useLayoutEffect, useRef, useState } from 'react'
import { loadAgentApi, saveAgentApi, type AgentApiConfig } from './agent/apiConfig'
import { hasBinding, isConnector } from './core/connections'
import type { SceneAddress } from './core/sceneGraph'
import { connectorTool, curveTool } from './editor/FabricSurface'
import { useEditor } from './editor/useEditor'
import { AgentPanel, AgentQuickInput } from './ui/AgentPanel'
import { AgentRegionPicker } from './ui/AgentRegionPicker'
import { FileMenu } from './ui/FileMenu'
import { DocumentExportDialog } from './ui/DocumentExportDialog'
import { Icon } from './ui/Icon'
import { ObjectNavigator, objectKind, objectKinds } from './ui/ObjectNavigator'
import { PageNavigator } from './ui/PageNavigator'
import { PropertiesPanel } from './ui/PropertiesPanel'
import { Toolbar } from './ui/Toolbar'
import { ViewportControls, WorkspaceDivider } from './ui/ViewportControls'

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light')
  const [expanded, setExpanded] = useState(true)
  const [sidebarWidth, setSidebarWidth] = useState(240)
  const [windowWidth, setWindowWidth] = useState(window.innerWidth)
  const [agentApi, setAgentApi] = useState<{ config?: AgentApiConfig; online: boolean }>(() => ({ config: loadAgentApi(), online: true }))
  const [openAgentGeneration, setOpenAgentGeneration] = useState<number>()
  const launcher = useRef<HTMLButtonElement>(null)
  const returnAgentFocus = useRef(false)
  const root = useRef<HTMLElement>(null)
  useLayoutEffect(() => { document.documentElement.dataset.theme = theme }, [theme])
  useLayoutEffect(() => {
    const observe = new ResizeObserver(([entry]) => setWindowWidth(Math.floor(entry.contentRect.width)))
    observe.observe(root.current!)
    return () => observe.disconnect()
  }, [])
  const minSidebar = windowWidth < 800 ? 184 : 200
  const maxSidebar = Math.max(minSidebar, Math.min(480, windowWidth - 280))
  const shownSidebar = Math.min(maxSidebar, Math.max(minSidebar, sidebarWidth))
  const editor = useEditor(theme)
  const { agent } = editor
  const agentOpen = openAgentGeneration === agent.generation
  const compactAgent = agentOpen && windowWidth < 640
  const sidebarShown = expanded && !compactAgent

  function updateAgentApi(next: typeof agentApi) {
    setAgentApi(next)
    return next.config === agentApi.config || saveAgentApi(next.config)
  }

  function closeAgent() {
    agent.close()
    returnAgentFocus.current = true
    setOpenAgentGeneration(undefined)
  }

  useLayoutEffect(() => {
    if (agentOpen || !returnAgentFocus.current) return
    returnAgentFocus.current = false
    launcher.current?.focus({ preventScroll: true })
  }, [agentOpen])

  function markLabel(scope: { address: SceneAddress; objectIds: readonly string[] }) {
    const pageNumber = editor.document?.pages.findIndex(page => page.id === scope.address.pageId)
    return `${pageNumber !== undefined && pageNumber >= 0 ? `第 ${pageNumber + 1} 页` : '当前画布'} · ${scope.objectIds.length} 个图元`
  }
  const { scene, tool, selected, editing } = editor
  const single = selected.length === 1 ? selected[0] : undefined
  const selectedIds = new Set(selected.map(object => object.id))
  const size = scene.objects.length
  const status = editing ? '正在编辑文字' : single ? `已选中 1 个${objectKinds[objectKind(single)].label}`
    : selected.length ? `已选中 ${selected.length} 个对象` : `${size} 个对象`
  const hint = editing ? '在画布上输入文字 · 点击空白结束编辑'
    : editor.hand ? '按住拖动画布，只移动视图'
    : editor.continuing === 'bound' ? '点击落点继续折线 · 确认后更新原末端连接 · Esc 取消'
    : editor.continuing ? '点击落点继续折线 · Esc 取消'
    : tool === 'text' ? '点击画布添加文字' : tool === 'stroke' ? '按住拖动绘制 · 松手可继续下一笔'
    : curveTool(tool) ? '按住拖出走向 · 松手生成平滑曲线'
    : editor.snap && connectorTool(tool) ? '拖出线段 · 端点靠近轮廓可吸附'
    : tool !== 'select' ? `在画布上拖出${objectKinds[tool].label}`
    : single?.type === 'text' ? '拖动文字移动 · 双击编辑'
    : single && isConnector(single) && single.path?.kind === 'polyline' ? '点击末端继续折线 · 拖动端点可改接'
    : single && hasBinding(single) ? '拖动圆形端点可改接或解除'
    : single ? '拖动对象移动 · 控制点缩放或旋转'
    : selected.length ? '拖动可整体移动 · Shift 可调整选区' : '先选一个绘图工具'
  const agentHint = tool === 'select' && !editing && !editor.hand && !editor.continuing && selected.length > 0

  return (
    <main ref={root} className="editor" data-sidebar={sidebarShown ? 'expanded' : 'collapsed'}
      style={sidebarShown ? { gridTemplateColumns: `${shownSidebar}px 8px minmax(0, 1fr)` } : undefined} onMouseDownCapture={event => {
      if (!(event.target instanceof Element)) return
      // Keep the IME focused until the clicked action decides whether to end the edit.
      if (editor.isComposing() && event.target.closest('button')) event.preventDefault()
      // Export can read a property preview without blurring and committing its input.
      if (editor.hasPendingProperties() && event.target.closest('.export-action')) event.preventDefault()
      if ((editing || editor.hasPendingProperties()) &&
        (event.target.closest('.agent-launcher, .agent-panel, .agent-quick') ||
          (event.button === 2 && event.target.closest('.canvas-host, .object-select')))) event.preventDefault()
    }}>
      <aside className="sidebar" aria-label="项目侧栏">
        <div className="sidebar-head">
          <button type="button" className="sidebar-toggle" aria-controls="sidebar-content"
            aria-label={sidebarShown ? '收起侧栏' : '展开侧栏'} disabled={compactAgent} aria-expanded={sidebarShown}
            onClick={() => setExpanded(!expanded)}><Icon name="sidebar" /></button>
          {sidebarShown && <div className="brand"><span className="logo"><Icon name="logo" /></span>文档矢量画布</div>}
        </div>
        {!sidebarShown && <p className="rail-label" aria-hidden="true">项目</p>}
        <div className="sidebar-inner" id="sidebar-content" hidden={!sidebarShown}>
          <section className="file-panel" aria-label="项目操作">
            <b className="file-name">{editor.projectName}</b>
            <FileMenu busy={editor.reading} openProgress={editor.openProgress} canExport={selected.length > 0 && !editing}
              onSave={editor.saveProject} onNew={editor.newProject} onOpen={editor.openLocalProject} onExport={editor.exportSelection}
              documentKind={editor.document?.source.kind} onDocumentExport={editor.beginDocumentExport}
              canDocumentExport={!editing && !editor.importing} onCancelOpen={editor.cancelOpen} />
          </section>
          <div className="sidebar-scroll">
            {editor.document ? <PageNavigator pages={editor.document.pages} active={editor.pageId} hiddenBackgrounds={editor.hiddenBackgrounds}
              onPage={editor.selectPage} onToggleBackground={editor.togglePageBackground} reader={editor.pageReader}>
              <ObjectNavigator key={scene.id} objects={scene.objects} selected={selectedIds} editing={editing} embedded
                 onSelect={editor.selectFromNavigator} onLocate={editor.locateFromNavigator} onAgentContext={agent.openInput} />
            </PageNavigator> : <ObjectNavigator key={scene.id} objects={scene.objects} selected={selectedIds} editing={editing}
               onSelect={editor.selectFromNavigator} onLocate={editor.locateFromNavigator} onAgentContext={agent.openInput} />}
          </div>
          {single && !editing && <PropertiesPanel key={single.id} object={single} objects={scene.objects} onLocate={editor.locateFromNavigator}
            onChange={changes => editor.updateProperties(single.id, changes)}
            onPreview={changes => editor.previewProperties(single.id, changes)}
            onFinish={() => editor.finishPropertyPreview(single.id)} />}
          <div className="themes" role="group" aria-label="主题">
            <button type="button" aria-pressed={theme === 'light'} onClick={() => setTheme('light')}><Icon name="sun" />亮色</button>
            <button type="button" aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')}><Icon name="moon" />暗色</button>
          </div>
        </div>
      </aside>
      {sidebarShown && <WorkspaceDivider width={shownSidebar} min={minSidebar} max={maxSidebar} onWidth={setSidebarWidth} />}
      <section className="workspace" aria-label="画布工作区">
        <div className="workspace-desk" data-agent-open={agentOpen}>
          <div className="space">
            <div className="stage-head">
              <Toolbar tool={tool} hand={editor.hand} snap={editor.snap} editing={editing} onTool={editor.setTool} onHand={editor.toggleHand} onSnap={editor.toggleSnap}
                onUndo={editor.undo} onRedo={editor.redo}
                canUndo={editor.canUndo} canRedo={editor.canRedo} onImage={editor.importImage} imageBusy={editor.importing || editor.reading} />
              {editor.notice && <div className="notice" role="alert">
                <Icon name="notice" /><span><b>{editor.notice.title}</b> {editor.notice.message}</span>
              </div>}
            </div>
            <div className="sheet-zone">
              <section className="sheet" aria-label="画布">
                <div ref={editor.host} className="canvas-host" data-testid="canvas-stage" tabIndex={0} aria-label="画布图元操作区"
                  onKeyDown={event => {
                    if (editing || !selected.length || event.nativeEvent.isComposing || !(event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey))) return
                    event.preventDefault()
                    const box = event.currentTarget.getBoundingClientRect()
                    agent.openInput(box.x + box.width / 2, box.y + box.height / 2, event.currentTarget)
                  }}><canvas ref={editor.canvas} /></div>
                {agentOpen && agent.picking && <AgentRegionPicker label={agent.picking === 'source' ? '框选 PDF 原文' : '框选流程图放置区域'} onPick={agent.finishRegion} onCancel={agent.cancelPicker} />}
                <span className="sheet-label" aria-hidden="true">{editor.document ? `${editor.document.source.kind.toUpperCase()} / ${String(editor.pageIndex + 1).padStart(2, '0')}` : 'PERSONAL / 01'}</span>
                {(agent.preview || agent.location || agent.quick) && <span className="agent-canvas-state" role="status">
                  {agent.preview ? 'Agent 预览 · 尚未应用' : agent.quick ? '正在填写画布交互' : '已定位交互 · 仅高亮'}
                </span>}
                {!editor.document && size === 0 && tool === 'select' && !editing && <div className="empty">
                  <span className="empty-icon"><Icon name="rect" /></span>
                  <b>从一张空白画布开始</b><span>选择「矩形」拖出图形，或用「文字」加一行说明。</span>
                </div>}
              </section>
            </div>
          </div>
          <button type="button" className="agent-launcher" ref={launcher} aria-controls="canvas-agent" aria-expanded={agentOpen} hidden={agentOpen}
            onClick={() => setOpenAgentGeneration(agent.generation)}><Icon name="agent" />Agent</button>
          {agentOpen && <AgentPanel agent={agent} label={markLabel} onClose={closeAgent} api={agentApi} onApiChange={updateAgentApi} focusOnOpen={!editing && !editor.hasPendingProperties()} />}
        </div>
        <footer className="statusbar">
          <div className="status-meta"><span role="status">{status}</span><span className="separator" aria-hidden="true" /><span>{hint}{agentHint ? ' · 右键与 Agent 交流' : ''}</span></div>
          <div className="edit-actions" role="group" aria-label="对象操作">
            <button type="button" disabled={editing || !selected.length} onClick={editor.copy}>复制</button>
            <button type="button" disabled={editing || !editor.canPaste} onClick={editor.paste}>粘贴</button>
            <button type="button" disabled={editing || !selected.length} onClick={editor.remove}>删除</button>
          </div>
          <ViewportControls editor={root} editing={editing} zoom={editor.zoom} onZoom={editor.zoomTo} onFit={editor.fitContent} />
        </footer>
      </section>
      {agent.quick && agent.anchor && <AgentQuickInput key={`${agent.anchor.x}:${agent.anchor.y}:${agent.quick.objectIds.join('|')}`}
        agent={agent} objects={scene.objects} label={markLabel} onConfirm={() => setOpenAgentGeneration(agent.generation)} />}
      {editor.documentExport && <DocumentExportDialog {...editor.documentExport} onDownload={editor.downloadDocument} onClose={editor.closeDocumentExport} />}
    </main>
  )
}
