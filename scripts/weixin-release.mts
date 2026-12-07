import { isIP } from 'node:net'
import { URL } from 'node:url'

// 微信发布制品只使用 HTTPS 域名和已支持的正式、体验 API 路径。
export function assertReleaseApi(value: unknown): asserts value is string {
  const error = new Error('微信构建需要 HTTPS 域名及 /api/v1 或 /preview/api/v1 路径')
  if (
    typeof value !== 'string' ||
    value.trim() !== value ||
    !value.startsWith('https://') ||
    !/^https:\/\/(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z](?:[a-z\d-]*[a-z\d])?(?::\d+)?\/(?:preview\/)?api\/v1\/?$/i.test(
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
    !/^\/(?:preview\/)?api\/v1\/?$/.test(endpoint.pathname) ||
    /\.(?:localhost|local)$/.test(endpoint.hostname) ||
    endpoint.port === '0'
  )
    throw error
}
