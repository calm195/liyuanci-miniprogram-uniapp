import { config } from '@/config'
import { uploadMediaFile, type MediaUploadContext } from '@/utils/media-upload'
import { isAllowedApiBaseUrl, request } from '@/utils/request'
import { createImageDownloadQueue } from '@/utils/image-download-queue'
import { session } from '@/utils/session'
import type { WhisperImage } from '@/types/whispers'

const downloads = createImageDownloadQueue(3)
export type WhisperImagePost = { id: string; version: number }

function imagePath(id: string, post?: WhisperImagePost) {
  return post
    ? `/whispers/posts/${encodeURIComponent(post.id)}/images/${post.version}/${encodeURIComponent(id)}`
    : `/me/whispers/images/${encodeURIComponent(id)}`
}

export function uploadWhisperImage(
  filePath: string,
  key: string,
  onUploadProgress?: (percent: number) => void,
  context?: MediaUploadContext,
) {
  return uploadMediaFile<WhisperImage>(
    {
      url: '/me/whispers/images',
      filePath,
      timeout: 120000,
      onUploadProgress,
      header: { 'Idempotency-Key': key, 'X-Whisper-Media-Version': '1' },
      validReceipt: (image) =>
        typeof image?.id === 'string' &&
        /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(image.id) &&
        ['pending', 'approved', 'rejected'].includes(image.scan_state),
    },
    context,
  )
}

// 从可信的 API 地址和结构化标识拼路径，不向外部 URL 发送会话。
export function requestWhisperImage(
  id: string,
  post?: WhisperImagePost,
  variant: 'original' | 'thumbnail' | 'preview' = 'original',
  anonymous = false,
  revision?: string,
) {
  const epoch = session.getEpoch()
  const token = anonymous ? undefined : session.getToken()
  const path = imagePath(id, post)
  const query = variant === 'original' ? '' : `?variant=${variant}`
  const pinned = revision ? `&preview_revision=${encodeURIComponent(revision)}` : ''
  return downloads.request(JSON.stringify([epoch, anonymous, path, variant, revision]), () => {
    let task: UniApp.DownloadTask | undefined
    const failure = () => new Error('图片暂不可查看')
    const promise = new Promise<string>((resolve, reject) => {
      if (
        epoch !== session.getEpoch() ||
        config.useMock ||
        !isAllowedApiBaseUrl(config.apiBaseUrl) ||
        (!post && !token)
      ) {
        reject(failure())
        return
      }
      task = uni.downloadFile({
        url: config.apiBaseUrl.replace(/\/$/, '') + path + query + pinned,
        timeout: 30000,
        header: token ? { Authorization: `Bearer ${token}` } : {},
        success: (result) => {
          if (epoch === session.getEpoch() && result.statusCode === 200)
            resolve(result.tempFilePath)
          else reject(failure())
        },
        fail: () => reject(failure()),
      })
    })
    return { promise, cancel: () => task?.abort() }
  })
}

export function whisperPreviewRevision(id: string, post?: WhisperImagePost, anonymous = false) {
  return request<{ revision: string }>({
    url: imagePath(id, post) + '?variant=preview&metadata=1',
    auth: anonymous ? false : undefined,
    publicRead: !!post && !anonymous,
    silent: true,
  })
}
