// 与服务端一致，恰好 2 KB 的图片也会被拒绝。
export const minImageUploadBytes = 2 * 1024 + 1
export const imageUploadTooSmall = '请选择大于 2 KB 的图片。'

export const contentImageMaxBytes = 4 * 1024 * 1024
export const contentImageMaxPixels = 16_777_216
export const contentImageMinEdge = 21

export const contentImageMessages = {
  CONTENT_IMAGE_TOO_SMALL: imageUploadTooSmall,
  CONTENT_IMAGE_TOO_LARGE: '单张图片不能超过 4 MiB，请压缩后重选。',
  CONTENT_IMAGE_NORMALIZED_TOO_LARGE: '图片处理后超过 4 MiB，请降低分辨率或裁剪后重选。',
  CONTENT_IMAGE_PIXELS_EXCEEDED: '图片总像素超过约 1678 万，请降低分辨率后重选。',
  CONTENT_IMAGE_DIMENSIONS_TOO_SMALL: '图片宽和高都需要大于 20 像素，请重新选择。',
  CONTENT_IMAGE_INVALID_FORMAT: '无法读取图片，请重新选择可正常打开的 JPG 或 PNG。',
} as const

export function contentImageUploadMessage(code: string, status?: number) {
  if (Object.prototype.hasOwnProperty.call(contentImageMessages, code))
    return contentImageMessages[code as keyof typeof contentImageMessages]
  if (status === 413) return contentImageMessages.CONTENT_IMAGE_TOO_LARGE
  if (status === 415) return contentImageMessages.CONTENT_IMAGE_INVALID_FORMAT
  if (status === 400) return '服务端未能处理这张图片，请降低分辨率或重新选择 JPG 或 PNG。'
}
