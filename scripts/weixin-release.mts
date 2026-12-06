import { isIP } from 'node:net'
import { URL } from 'node:url'

// 微信正式包使用已登记的 HTTPS 域名和固定 API 前缀，防止本机联调地址进入制品。
export function assertReleaseApi(value: unknown): asserts value is string {
  const error = new Error('微信正式构建需要 HTTPS 域名和 /api/v1 路径，请检查 VITE_API_BASE_URL')
  if (
    typeof value !== 'string' ||
    value.trim() !== value ||
    !value.startsWith('https://') ||
    !/^https:\/\/(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z](?:[a-z\d-]*[a-z\d])?(?::\d+)?\/api\/v1\/?$/i.test(
      value,
    )
  )
    throw error
  let endpoint: URL
  try {
    endpoint = new URL(value)
  } catch {
    throw error
  }
  if (
    isIP(endpoint.hostname) ||
    !['/api/v1', '/api/v1/'].includes(endpoint.pathname) ||
    /\.(?:localhost|local)$/.test(endpoint.hostname) ||
    endpoint.port === '0'
  )
    throw error
}
