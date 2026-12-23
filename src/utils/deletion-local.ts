import { config } from '@/config'
import { clearGuideRecoveryAccount } from '@/utils/guide-recovery'
import { preferenceKey } from '@/utils/whisper-comment-preference'
import { PREFIX } from '@/utils/storage'

// 只清除本次注销的环境与账号，保留其他用户的草稿、游客偏好和外观设置。
export function clearDeletionLocal(owner: string) {
  if (!owner) return false
  let complete = true
  try {
    clearGuideRecoveryAccount(owner)
  } catch {
    complete = false
  }
  const api = config.apiBaseUrl
  const drafts = ['wish', 'whisper'].map(
    (kind) =>
      PREFIX + ['content-draft-v1', api, kind, owner].map(encodeURIComponent).join(':') + ':',
  )
  drafts.push(PREFIX + ['task-box-submit', api, owner].map(encodeURIComponent).join(':') + ':')
  const keys = new Set([
    preferenceKey(owner),
    'liyuanci:hidden-wishes:' + api + ':' + owner,
    'comment-avatar-disclosure:' + api + ':' + owner,
  ])
  try {
    for (const key of uni.getStorageInfoSync().keys)
      if (drafts.some((prefix) => key.startsWith(prefix))) keys.add(key)
  } catch {
    complete = false
  }
  for (const key of keys) {
    try {
      uni.removeStorageSync(key)
    } catch {
      complete = false
    }
  }
  return complete
}
