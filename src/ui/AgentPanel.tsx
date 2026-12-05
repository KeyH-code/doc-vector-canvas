import { useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent } from 'react'
import { chatEndpoint, type AgentApiConfig } from '../agent/apiConfig'
import { AgentApiDialog } from './AgentApiDialog'
import type { SourceReference } from '../agent/sourceReference'
import type { AgentDraft, AgentOnlineReview } from '../agent/interaction'
import type { CanvasObject } from '../core/scene'
import type { EditorAgent } from '../editor/useEditor'
import { Icon } from './Icon'
import { objectKind, objectKinds } from './ObjectNavigator'

type Mark = NonNullable<EditorAgent['quick']>
type Label = (scope: Mark) => string

function explainError(code: string) {
  switch (code) {
    case 'editor-busy': return '请先结束正在进行的画布操作。'
    case 'invalid-selection': return '请先在画布上选中图元。'
    case 'unsupported-object': return '首批仅支持形状、线和箭头，不会从选区中跳过其他图元。'
    case 'placement-too-small': return '放置区域容不下这些步骤，请框选更大的区域或缩短标签。'
    case 'source-empty': return '本页没有可读的正文。'
    case 'source-hidden': return '请先显示本页底稿。'
    case 'source-length': return '本页正文超过 4000 字。'
    case 'mixed-targets': return '请分别发送原文、历史图元和新交互。'
    case 'limit-exceeded': return '一条消息最多带 4 次交互、共 16 个图元。'
    case 'missing-targets': case 'unknown-object': return '这些图元已找不到，无法定位或修改。'
    case 'invalid-instruction': return '请输入内容，单项最多 1000 字。'
    case 'stale-scope': case 'stale-context': return '画布状态已变化。请重新发起交互。'
    case 'api-auth': return 'API 鉴权失败。请在 API 配置中检查 Key 和服务权限。'
    case 'api-config': return 'API 配置或本轮请求无效。请核对地址、模型和本轮输入。'
    case 'api-endpoint': return 'API 接口未找到，请检查 Base URL 和模型名称。'
    case 'api-model': return 'API 拒绝了请求。请检查模型是否支持 Chat Completions 流式接口。'
    case 'api-bridge': return '本机 API 连接不可用。请通过项目的开发服务或本机预览打开。'
    case 'api-limit': return '请求过多或已有请求正在进行，请稍后再试。'
    case 'api-timeout': return 'API 请求超时，请检查服务状态。'
    case 'no-changes': return '没有需要应用的变化。'
    default: return '没有应用任何改动。请检查交互范围或重试。'
  }
}

function objectNames(objects: readonly CanvasObject[]) {
  const counts = new Map<string, number>()
  return new Map(objects.map(object => {
    const kind = objectKind(object), count = (counts.get(kind) ?? 0) + 1
    counts.set(kind, count)
    return [object.id, `${objectKinds[kind].label} ${count}`]
  }))
}

type ApiState = { config?: AgentApiConfig; online: boolean }

export function AgentPanel({ agent, onClose, label, api, onApiChange }: {
  agent: EditorAgent; onClose: () => void; label: Label; api: ApiState; onApiChange: (state: ApiState) => void
}) {
  const [instruction, setInstruction] = useState('')
  const [feedback, setFeedback] = useState('')
  const [catalog, setCatalog] = useState(false)
  const online = api.online && !!api.config
  const [configOpen, setConfigOpen] = useState(false)
  const [review, setReview] = useState<{ content: AgentOnlineReview; config: AgentApiConfig }>()
  const input = useRef<HTMLTextAreaElement>(null)
  const transcript = useRef<HTMLDivElement>(null)
  const tray = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const composing = useRef(false)
  useLayoutEffect(() => { input.current?.focus({ preventScroll: true }) }, [])
  useLayoutEffect(() => {
    const log = transcript.current
    if (log && follow.current) log.scrollTop = log.scrollHeight
  }, [agent.turns])
  useLayoutEffect(() => { if (tray.current) tray.current.scrollTop = tray.current.scrollHeight }, [agent.drafts])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (composing.current || agent.picking || agent.readingSource) return
    if (online && api.config) {
      const prepared = agent.prepareOnline(instruction)
      if (!prepared.ok) setFeedback(explainError(prepared.code))
      else { setFeedback(''); setReview({ content: prepared.review, config: api.config }) }
      return
    }
    follow.current = true
    const result = agent.send(instruction)
    if (!result.ok) { setFeedback(explainError(result.code)); return }
    sent()
  }

  function sent() {
    setInstruction('')
    setCatalog(false)
    setFeedback('')
    input.current?.focus({ preventScroll: true })
  }

  function cancelReview() {
    if (review) agent.cancelOnline(review.content)
    setReview(undefined)
  }

  function confirmOnline() {
    if (!review) return
    follow.current = true
    const result = agent.sendOnline(review.content, review.config)
    cancelReview()
    if (!result.ok) { setFeedback(explainError(result.code)); return }
    sent()
  }

  function chip(mark: AgentDraft) {
    return <button type="button" className="agent-chip" title="点击定位这次交互" onClick={() => {
      const result = agent.locate(mark)
      setFeedback(result.ok ? '' : explainError(result.code))
    }}>交互 {mark.number} · {label(mark)}</button>
  }

  function locateSource(source: SourceReference) {
    const result = agent.locateSource(source)
    setFeedback(result.ok ? '' : explainError(result.code))
  }

  const source = agent.source
  const historyIds = agent.historyIds ?? []
  const catalogNames = objectNames(agent.objects)
  const preview = agent.preview?.view
  const names = preview && objectNames(preview.before.objects)
  const styleLabel = (value: CanvasObject | undefined) => {
    if (!value || !('stroke' in value)) return ''
    return `${value.stroke} · ${value.strokeStyle === 'dashed' ? '虚线' : '实线'} · 线宽 ${value.strokeWidth}${'fill' in value ? ` · 填充 ${value.fill === 'transparent' ? '透明' : value.fill}` : ''}`
  }

  return <section className="agent-panel" id="canvas-agent" aria-labelledby="agent-title" onKeyDown={event => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing || composing.current || agent.quick) return
    event.preventDefault(); event.stopPropagation(); onClose()
  }}>
    <header className="agent-head">
      <span className="agent-emblem"><Icon name="agent" /></span>
      <div className="agent-heading"><h2 id="agent-title">画布 Agent</h2><p>你决定发送什么、保留什么</p></div>
      <button className="agent-button agent-badge" type="button" aria-haspopup="dialog" data-online={online}
        title={online ? '在线模式 · ' + api.config?.model : '当前为本地模式'}
        onClick={() => setConfigOpen(true)}>API 配置</button>
      <button className="agent-button agent-close" type="button" aria-label="关闭 Agent" onClick={onClose}><Icon name="close" /></button>
    </header>
    <div className="agent-catalog">
      {!!agent.conversation.length && <>
        <button type="button" className="agent-button agent-catalog-toggle" aria-expanded={catalog} aria-controls="agent-catalog-entries"
          onClick={() => setCatalog(value => !value)}>本次对话的图元 · {agent.conversation.length}</button>
        {catalog && <ul id="agent-catalog-entries" aria-label="本次对话的图元">{agent.conversation.map(item => {
          const name = catalogNames.get(item.id), checked = historyIds.includes(item.id)
          return <li key={item.id}>
            <label><input type="checkbox" checked={checked} disabled={!name && !checked} onChange={() => {
              const result = agent.toggleHistory(item.id)
              setFeedback(result.ok ? '' : explainError(result.code))
            }} />{name ?? '图元已删除'}</label>
            <span>{item.turns.map(number => <button className="agent-chip" type="button" key={number} onClick={() => {
              const node = document.getElementById('agent-turn-' + number)
              follow.current = false
              node?.focus({ preventScroll: true })
              node?.scrollIntoView({ block: 'nearest' })
            }}>第 {number} 轮</button>)}</span>
          </li>
        })}</ul>}
      </>}
    </div>
    <div className="agent-transcript" ref={transcript} role="log" aria-label="对话记录" aria-live="off" onScroll={event => {
      const log = event.currentTarget
      follow.current = log.scrollHeight - log.clientHeight - log.scrollTop < 25
    }}>
      {!agent.turns.length && <div className="agent-intro"><b>直接对选中的图元说话</b><p>右键已选图元，在画布上输入并确认。每次确认添加一个标记，可以积累多次再一起发送。</p></div>}
      {agent.turns.map((turn, index) => <div className="agent-turn" key={turn.id} tabIndex={-1} id={"agent-turn-" + (index + 1)}>
        <div className="agent-person"><span>你</span><div className="agent-bubble agent-user">
          {turn.marks.map(mark => <div className="agent-interaction" key={mark.number}>{chip(mark)}<span>{mark.text}</span></div>)}
          {turn.source && <button type="button" className="agent-chip" onClick={() => locateSource(turn.source!)}>
            原文 · 第 {turn.source.number} 页{turn.source.bounds ? ' · 选区' : ' · 本页文字'}
          </button>}
          {turn.style && <button type="button" className="agent-chip" onClick={() => {
            const result = agent.locate(turn.style!)
            setFeedback(result.ok ? '' : explainError(result.code))
          }}>修改图元 · {turn.style.objectIds.length} 项</button>}
          {turn.history && <button type="button" className="agent-chip" onClick={() => {
            const result = agent.locate(turn.history!)
            setFeedback(result.ok ? '' : explainError(result.code))
          }}>历史图元 · {turn.history.objectIds.length} 项</button>}
          {turn.instruction && <p>{turn.instruction}</p>}
        </div></div>
        <div className="agent-person"><span>Agent · {turn.mode === 'deepseek' ? '在线 API' : '本地处理'}</span><div className="agent-bubble" aria-busy={turn.status === 'streaming'}>
          {turn.status === 'kept' && <><strong className="agent-outcome" role="status">已应用到画布</strong>
            {turn.text && <span className="agent-muteword">应用前的建议</span>}</>}
          {turn.status === 'discarded' && <strong className="agent-outcome" role="status">未应用，画布未改动</strong>}
          <p data-testid="agent-reply">{turn.text}</p>
          {turn.status === 'streaming' && <p className="agent-muteword">正在回复…</p>}
          {turn.status === 'failed' && <p className="agent-feedback">{turn.mode === 'deepseek' && turn.error === 'stream-error'
            ? 'API 请求失败或回复中断。请检查网络、Base URL 和模型后重试。' : explainError(turn.error ?? '')}</p>}
          {turn.status === 'cancelled' && <p className="agent-feedback">本次回复或建议已失效。</p>}
          {agent.preview?.turnId === turn.id && preview && <div className="agent-proposal">
            <strong>画布预览 · 尚未应用</strong>
            {preview.createdIds && <p>新增 {preview.createdIds.length} 个可编辑图元</p>}
            <ul hidden={!preview.writtenIds.length}>{preview.writtenIds.map(id => <li key={id}><b>{names?.get(id) ?? '图元'}</b><span>{styleLabel(preview.before.objects.find(object => object.id === id))} → {styleLabel(preview.after.objects.find(object => object.id === id))}</span></li>)}</ul>
            {!!preview.derivedConnectorIds.length && <p className="agent-muteword">另有 {preview.derivedConnectorIds.length} 条绑定线显示随动，未改写记录。</p>}
            <div className="agent-actions">
              <button type="button" className="agent-button agent-primary" onClick={() => {
                const result = agent.keep(turn.id)
                if (!result.ok) setFeedback(explainError(result.code))
                input.current?.focus({ preventScroll: true })
              }}>保留</button>
              <button type="button" className="agent-button" onClick={() => { agent.discard(turn.id); input.current?.focus({ preventScroll: true }) }}>不保留</button>
            </div>
          </div>}
        </div></div>
      </div>)}
    </div>
    <form className="agent-composer" onSubmit={submit} onMouseDown={event => holdComposition(event, composing.current)}>
      {agent.documentKind && <div className="agent-source">
        <button type="button" className="agent-button" onClick={() => {
          if (agent.picking || agent.readingSource) { agent.cancelPicker(); return }
          const result = agent.startSource()
          setFeedback(result.ok ? '' : explainError(result.code))
        }}>{agent.picking || agent.readingSource ? '取消引用' : agent.documentKind === 'pdf' ? '框选 PDF 原文' : '引用本页文字'}</button>
        {source && <><button type="button" className="agent-chip" title={source.text} onClick={() => locateSource(source)}>
          第 {source.number} 页 · {source.text.slice(0, 28)}{source.text.length > 28 ? '…' : ''}
        </button><button type="button" className="agent-button" onClick={() => agent.removeSource()}>移除原文</button>
          {!agent.picking && !agent.readingSource && <button type="button" className="agent-button" onClick={() => {
            const result = agent.startPlacement()
            setFeedback(result.ok ? '' : explainError(result.code))
          }}>框选流程图放置区域</button>}
          {agent.placement && <button type="button" className="agent-chip" onClick={() => agent.clearPlacement()}>已选放置区域 ×</button>}
        </>}
      </div>}
      {!!agent.selectionCount && !agent.picking && !agent.readingSource && <div className="agent-source">
        <button type="button" className="agent-button" aria-pressed={!!agent.styleIds?.length} onClick={() => {
          const result = agent.toggleStyle()
          setFeedback(result.ok ? '' : explainError(result.code))
          if (result.ok) input.current?.focus({ preventScroll: true })
        }}>{agent.styleIds?.length ? '取消改图指令' : '修改选中图元'}</button>
        {agent.styleIds?.length ? <small>{agent.styleIds.length} 个图元待修改</small> : null}
      </div>}
      {!!historyIds.length && <div className="agent-history-pending" aria-label="待发送的历史图元">{historyIds.map(id =>
        <button key={id} type="button" className="agent-chip" onClick={() => agent.toggleHistory(id)}
          aria-label={"移除 " + (catalogNames.get(id) ?? '已删除图元')}>{catalogNames.get(id) ?? '已删除图元'} ×</button>)}</div>}
      {!!agent.drafts.length && <div className="agent-tray" ref={tray} aria-label="待发送的画布交互">
        {agent.drafts.map(mark => <div className="agent-interaction" key={mark.number}>
          {chip(mark)}<span title={mark.text}>{mark.text}</span>
          <button type="button" className="agent-button agent-remove" aria-label={`移除交互 ${mark.number}`} onClick={() => {
            agent.removeDraft(mark.number); input.current?.focus({ preventScroll: true })
          }}>移除</button>
        </div>)}
      </div>}
      <div className="agent-feedback" role="status">
        {feedback || agent.sourceError || (agent.readingSource ? '正在读取原文…' : '') || (agent.location?.missing ? `${agent.location.missing} 个图元已找不到，已定位其余对象。` : '')}
      </div>
      <textarea ref={input} rows={2} maxLength={1000} value={instruction} aria-label="给 Agent 的指令" placeholder={agent.placement ? '可补充流程步骤，或直接使用原文' : agent.styleIds?.length
          ? '例如：改成橙色虚线，线宽 4' : '直接提问，或补充本次消息'}
        onCompositionStart={() => { composing.current = true }} onCompositionEnd={() => { composing.current = false }}
        onChange={event => setInstruction(event.target.value)} />
      <div className="agent-composer-footer"><small>{agent.drafts.length ? `${agent.drafts.length} 次交互待发送` : '右键已选图元可就地输入'} · {online ? '确认后联网' : '不联网'}</small>
        <button type="submit" className="agent-button agent-primary" disabled={!!agent.quick || !!agent.picking || agent.readingSource || (!instruction.trim() && (!!agent.styleIds?.length || (!agent.drafts.length && !historyIds.length && !source)))}><Icon name="send" />{online ? '核对并发送' : agent.placement ? '生成流程图' : '发送'}</button>
      </div>
    </form>
    {configOpen && <AgentApiDialog config={api.config} online={online}
      onApply={config => { onApiChange({ config, online: true }); setConfigOpen(false); setFeedback('') }}
      onLocal={() => { onApiChange({ config: api.config, online: false }); setConfigOpen(false); setFeedback('') }}
      onCancel={() => setConfigOpen(false)} />}
    {review && <AgentOnlineConfirm review={review.content} config={review.config} onCancel={cancelReview} onSend={confirmOnline} />}
  </section>
}

function AgentOnlineConfirm({ review, config, onCancel, onSend }: {
  review: AgentOnlineReview; config: AgentApiConfig; onCancel: () => void; onSend: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => { if (element.open) element.close() }
  }, [])
  return <dialog ref={dialog} className="agent-online-confirm" aria-labelledby="agent-online-title" onCancel={event => {
    event.preventDefault(); onCancel()
  }} onKeyDown={event => event.stopPropagation()}>
    <h2 id="agent-online-title">确认在线发送</h2>
    <p>接收地址 <code>{chatEndpoint(config.baseUrl)}</code></p>
    <p>模型 <code>{config.model}</code>。以下数据将连同固定系统指令发送给所配置的服务。</p>
    <pre tabIndex={0} aria-label="待发送的数据">{review.payload}</pre>
    <p>确认只同意发送。收到建议后，仍需另点「保留」才会改画布。</p>
    <div className="agent-actions"><button className="agent-button" type="button" autoFocus onClick={onCancel}>取消</button>
      <button className="agent-button agent-primary" type="button" onClick={onSend}>确认发送</button></div>
  </dialog>
}

function holdComposition(event: MouseEvent, composing: boolean) {
  if (composing && event.target instanceof Element && event.target.closest('button')) event.preventDefault()
}

export function AgentQuickInput({ agent, label, objects, onConfirm }: {
  agent: EditorAgent; label: Label; objects: readonly CanvasObject[]; onConfirm: () => void
}) {
  const [text, setText] = useState('')
  const [feedback, setFeedback] = useState('')
  const box = useRef<HTMLFormElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const composing = useRef(false)
  const anchor = agent.anchor!
  useLayoutEffect(() => {
    const place = () => {
      const el = box.current
      if (!el) return
      el.style.left = `${Math.max(8, Math.min(anchor.x + 8, window.innerWidth - el.offsetWidth - 8))}px`
      el.style.top = `${Math.max(8, Math.min(anchor.y + 8, window.innerHeight - el.offsetHeight - 8))}px`
    }
    const observe = new ResizeObserver(place)
    observe.observe(box.current!)
    window.addEventListener('resize', place)
    place()
    input.current?.focus({ preventScroll: true })
    return () => { observe.disconnect(); window.removeEventListener('resize', place) }
  }, [anchor])

  function cancel() {
    if (composing.current) return
    agent.cancelDraft()
    if (anchor.trigger.isConnected) anchor.trigger.focus({ preventScroll: true })
  }

  function keyboard(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing || composing.current) return
    event.preventDefault(); event.stopPropagation(); cancel()
  }

  const scope = agent.quick!, names = objectNames(objects)
  return <form ref={box} className="agent-quick" role="dialog" aria-labelledby="agent-quick-title" onKeyDown={keyboard}
    onMouseDown={event => holdComposition(event, composing.current)} onSubmit={event => {
      event.preventDefault()
      if (!text.trim() || composing.current) return
      const result = agent.confirmDraft(text)
      if (!result.ok) { setFeedback(explainError(result.code)); return }
      onConfirm()
    }}>
    <h2 id="agent-quick-title">和 Agent 聊聊这个选区</h2>
    <p>{label(scope)}：{scope.objectIds.map(id => names.get(id)).filter(Boolean).join('、')}</p>
    <textarea ref={input} rows={2} maxLength={1000} value={text} aria-label="本次画布交互内容" placeholder="例如：改成蓝色虚线"
      onCompositionStart={() => { composing.current = true }} onCompositionEnd={() => { composing.current = false }}
      onChange={event => setText(event.target.value)} />
    {feedback && <p role="alert" className="agent-feedback">{feedback}</p>}
    <div className="agent-actions"><button type="button" className="agent-button" onClick={cancel}>取消</button>
      <button type="submit" className="agent-button agent-primary" disabled={!text.trim()}>确认</button></div>
  </form>
}
