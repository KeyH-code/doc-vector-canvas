import { useLayoutEffect, useRef, useState } from 'react'
import { chatEndpoint, defaultAgentApi, validApiKey, validApiModel, type AgentApiConfig } from '../agent/apiConfig'

export function AgentApiDialog({ config, online, onApply, onLocal, onClear, onCancel }: {
  config?: AgentApiConfig; online: boolean
  onApply: (config: AgentApiConfig) => void; onLocal: () => void; onClear: () => void; onCancel: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [baseUrl, setBaseUrl] = useState(config?.baseUrl ?? defaultAgentApi.baseUrl)
  const [model, setModel] = useState(config?.model ?? defaultAgentApi.model)
  const [apiKey, setApiKey] = useState(config?.apiKey ?? '')
  const [error, setError] = useState('')

  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => { if (element.open) element.close() }
  }, [])

  return <dialog ref={dialog} className="agent-api-dialog" aria-labelledby="agent-api-title"
    onCancel={event => { event.preventDefault(); onCancel() }} onKeyDown={event => event.stopPropagation()}>
    <h2 id="agent-api-title">API 配置</h2>
    <p>填写支持 Chat Completions 流式接口的服务。配置保存在当前浏览器，下次打开时默认在线。</p>
    <form noValidate onSubmit={event => {
      event.preventDefault()
      const settings = { baseUrl: baseUrl.trim(), model: model.trim(), apiKey: apiKey.trim() }
      if (!chatEndpoint(settings.baseUrl)) { setError('请输入 HTTPS 地址。本机服务可使用 HTTP，地址中请勿包含凭据或查询参数。'); return }
      if (!validApiModel(settings.model)) { setError('请填写有效的 Model ID。'); return }
      if (!validApiKey(settings.apiKey)) { setError('API Key 格式无效，请检查后重试。'); return }
      onApply(settings)
    }}>
      <label>Base URL
        <input type="url" value={baseUrl} required maxLength={2048} autoFocus onChange={event => {
          if (config?.apiKey && apiKey === config.apiKey) setApiKey('')
          setBaseUrl(event.target.value); setError('')
        }} />
      </label>
      <label>API Key
        <input type="password" value={apiKey} maxLength={4096} autoComplete="off" spellCheck={false}
          placeholder="本地免鉴权服务可留空" onChange={event => { setApiKey(event.target.value); setError('') }} />
      </label>
      <label>Model
        <input type="text" value={model} required maxLength={200} spellCheck={false}
          onChange={event => { setModel(event.target.value); setError('') }} />
      </label>
      {error && <div className="agent-feedback" role="alert">{error}</div>}
      <div className="agent-actions">
        {config && <button className="agent-button" type="button" onClick={onClear}>清除配置</button>}
        {online && <button className="agent-button" type="button" onClick={onLocal}>切回本地</button>}
        <button className="agent-button" type="button" onClick={onCancel}>取消</button>
        <button className="agent-button agent-primary" type="submit">保存并启用在线模式</button>
      </div>
    </form>
  </dialog>
}
