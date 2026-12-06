import { config } from '@/config'
import { request } from '@/utils/request'

// 图片与 API 同源，版本路径随负责人更换二维码而变化。游客与登录用户读取同一份公开配置。
export async function getResourceSubmissionQr(): Promise<string | null> {
  const metadata = await request<{ version?: unknown; image_url?: unknown } | null>({
    url: '/resource-submission-qr',
    auth: false,
    silent: true,
  })
  if (metadata?.version === 0 && metadata.image_url === null) return null
  const version = metadata?.version
  if (
    typeof version !== 'number' ||
    !Number.isSafeInteger(version) ||
    version < 1 ||
    metadata?.image_url !== `/api/v1/resource-submission-qr/images/${version}`
  )
    throw new Error('投稿二维码配置无效')
  return `${config.apiBaseUrl.replace(/\/$/, '')}/resource-submission-qr/images/${version}`
}
