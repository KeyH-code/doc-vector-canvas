export const defaultAgentApi = { baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', apiKey: '' }
export const agentApiPath = '/api/agent/chat'

export type AgentApiConfig = Readonly<typeof defaultAgentApi>

export const isLoopback = (host?: string | boolean) =>
  host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]'

export function chatEndpoint(baseUrl: string) {
  if (baseUrl.length > 2048) return
  try {
    const url = new URL(baseUrl)
    if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback(url.hostname))) ||
        url.username || url.password || url.search || url.hash) return
    const path = url.pathname.replace(/\/+$/, '')
    url.pathname = path.endsWith('/chat/completions') ? path : path + '/chat/completions'
    return url.href
  } catch { return undefined }
}

export function validApiModel(model: string) {
  return !!model.trim() && model.length <= 200 && !/[\x00-\x1f\x7f]/.test(model)
}

export function validApiKey(key: string) {
  return /^[\x21-\x7e]{0,4096}$/.test(key)
}

const settingsKey = 'doc-vector-canvas.agent-api'

export function loadAgentApi(): AgentApiConfig | undefined {
  try {
    const stored = window.localStorage.getItem(settingsKey)
    if (!stored) return
    const config = JSON.parse(stored) as Partial<AgentApiConfig> | null
    if (config && typeof config.baseUrl === 'string' && typeof config.model === 'string' && typeof config.apiKey === 'string' &&
      chatEndpoint(config.baseUrl) && validApiModel(config.model) && validApiKey(config.apiKey)) {
      return { baseUrl: config.baseUrl, model: config.model, apiKey: config.apiKey }
    }
  } catch { return undefined }
}

export function saveAgentApi(config?: AgentApiConfig) {
  try {
    if (config) window.localStorage.setItem(settingsKey, JSON.stringify(config))
    else window.localStorage.removeItem(settingsKey)
    return true
  } catch { return false }
}
