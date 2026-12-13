import { config } from '@/config'
import { session } from '@/utils/session'
import { isAllowedApiBaseUrl } from '@/utils/request'
import { guideImageId } from '@/utils/guide-markdown'
import type { GuideImage } from '@/api/guides'

export function communityImageUrl(value?: string) {
  if (!value) return ''
  if (value.startsWith('/api/v1/')) return config.apiBaseUrl.replace(/\/api\/v1\/?$/, '') + value
  if (value.startsWith('/guide-images/') || value.startsWith('/home/banner-assets/'))
    return config.apiBaseUrl.replace(/\/$/, '') + value
  if (/^https:\/\/[^/]+\//.test(value)) return value
  return ''
}

export type GuideImageVariant = 'thumbnail' | 'preview' | 'original'
export type GuideImageScope = { kind: 'owner' } | { kind: 'public'; guideId: string }

export function guideImageUrl(
  image: GuideImage | undefined | null,
  variant: GuideImageVariant,
  scope: GuideImageScope,
  ids: readonly string[],
) {
  if (!image || !guideImageId(image.id) || !ids.includes(image.id)) return ''
  if (scope.kind === 'public' && !guideImageId(scope.guideId)) return ''
  const path =
    '/api/v1/guide-images/' +
    image.id +
    '/' +
    variant +
    (scope.kind === 'public' ? '?guide_id=' + scope.guideId : '')
  const base = config.apiBaseUrl.replace(/\/$/, '')
  if (
    image[`${variant}_url` as const] !== path ||
    !isAllowedApiBaseUrl(base) ||
    !base.endsWith('/api/v1')
  )
    return ''
  return base.slice(0, -7) + path
}

export class GuideImageError extends Error {
  constructor(public readonly statusCode?: number) {
    super('图片暂不可查看。')
  }
}

export function downloadGuideImage(
  image: GuideImage | undefined,
  variant: GuideImageVariant,
  scope: GuideImageScope,
  ids: readonly string[],
) {
  const url = guideImageUrl(image, variant, scope, ids)
  const epoch = session.getEpoch()
  const token = scope.kind === 'owner' ? session.getToken() : ''
  return new Promise<string>((resolve, reject) => {
    if (!url || (scope.kind === 'owner' && !token)) {
      reject(new GuideImageError())
      return
    }
    uni.downloadFile({
      url,
      ...(token ? { header: { Authorization: 'Bearer ' + token } } : {}),
      success(result) {
        if (result.statusCode === 200 && result.tempFilePath && session.getEpoch() === epoch)
          resolve(result.tempFilePath)
        else reject(new GuideImageError(result.statusCode))
      },
      fail: () => reject(new GuideImageError()),
    })
  })
}
