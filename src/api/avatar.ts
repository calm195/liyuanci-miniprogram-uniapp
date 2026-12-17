import { request } from '@/utils/request'
import { uploadMediaFile, type MediaUploadContext } from '@/utils/media-upload'
import type { UserInfo } from '@/types/api'

export const maxAvatarBytes = 2 * 1024 * 1024

export function uploadAvatar(
  filePath: string,
  version: number,
  key: string,
  context?: MediaUploadContext,
) {
  return uploadMediaFile<UserInfo>(
    {
      url: '/me/avatar',
      // 请求需等待文件传输、图片审核及存储完成，再以服务端回执确认保存。
      timeout: 60_000,
      filePath,
      uploadFormData: { expected_version: String(version) },
      header: { 'Idempotency-Key': key },
      validReceipt: (receipt) =>
        typeof receipt?.id === 'string' &&
        Number.isSafeInteger(receipt.version) &&
        receipt.version >= version + 1 &&
        Array.isArray(receipt.allowed_actions) &&
        (receipt.version > version + 1 || !!receipt.avatar_id),
    },
    context,
  )
}

export function deleteAvatar(version: number, key: string) {
  return request<UserInfo>({
    url: '/me/avatar',
    method: 'DELETE',
    data: { expected_version: version },
    header: { 'Idempotency-Key': key },
    silent: true,
  })
}
