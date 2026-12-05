const TIMEOUT_MS = 6000

async function request(path, { method = 'GET', body } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)

  try {
    const response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
      cache: 'no-store',
    })

    let data = null
    try {
      data = await response.json()
    } catch {
      data = null
    }

    if (!response.ok) {
      throw new Error(data?.error || `请求失败（HTTP ${response.status}）`)
    }
    if (!data || typeof data !== 'object') {
      throw new Error('提醒服务返回了无效响应')
    }
    return data
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new Error('连接提醒服务超时，请确认服务端已启动')
    }
    if (error instanceof TypeError) {
      throw new Error('无法连接提醒服务，请确认服务端已启动')
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
}

export const fetchState = () => request('/state')

export const putState = (state) => request('/state', { method: 'PUT', body: state })

export const fetchReminder = () => request('/reminder')

export const saveReminder = (settings) =>
  request('/reminder', { method: 'PUT', body: settings })

export const sendTestEmail = (settings) =>
  request('/reminder/test', { method: 'POST', body: settings })
