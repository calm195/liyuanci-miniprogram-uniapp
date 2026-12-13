import { ref, watch } from 'vue'
import { config } from '@/config'
import { session } from '@/utils/session'
import { storage } from '@/utils/storage'

type SavedDraft<T> = {
  version?: number
  value: T
}

// 设备草稿只对已验证账号恢复，按 API、内容类型和编辑目标隔离。
export function useContentDraft<T extends object>(
  kind: 'wish' | 'whisper',
  owner: () => string,
  fields: () => T,
  serialize: (value: T) => string = JSON.stringify,
) {
  const message = ref('')
  let current: {
    key: string
    owner: string
    epoch: number
    version?: number
    serverVersion?: number
    baseline: string
  } | null = null

  function pause() {
    current = null
    message.value = ''
  }

  function open(
    target: string,
    version: number | undefined,
    apply: (value: T) => void,
    unsaved?: T,
  ) {
    pause()
    const account = owner()
    if (!account || !session.getToken()) return false
    const key = ['content-draft-v1', config.apiBaseUrl, kind, account, target || 'new']
      .map(encodeURIComponent)
      .join(':')
    const stored = storage.get<SavedDraft<T>>(key)
    const defaultFields = serialize(fields())
    const draft = unsaved ?? stored?.value
    if (draft && typeof draft === 'object' && !Array.isArray(draft)) apply(draft)
    current = {
      key,
      owner: account,
      epoch: session.getEpoch(),
      baseline: defaultFields,
      version: stored ? stored.version : version,
      serverVersion: version,
    }
    persist()
    return true
  }

  function active() {
    return !!current && current.owner === owner() && current.epoch === session.getEpoch()
  }

  function persist() {
    if (!current || !active()) return false
    const value = fields()
    try {
      if (serialize(value) === current.baseline) return remove()
      storage.set(current.key, { value, version: current.version } satisfies SavedDraft<T>)
      message.value =
        current.version === current.serverVersion
          ? '草稿已自动保存到本机'
          : '云端版本已更新，已恢复本机草稿，请核对后提交。'
      return true
    } catch {
      message.value = '本机草稿保存失败，请暂时保留当前编辑页面。'
      return false
    }
  }

  function remove() {
    if (current && (!active() || storage.remove(current.key) === false)) {
      message.value = '暂时无法删除本机草稿，请留在编辑页重试。'
      return false
    }
    message.value = ''
    return true
  }

  function discard() {
    if (!remove()) return false
    pause()
    return true
  }

  function finish() {
    if (current && active()) storage.remove(current.key)
    pause()
  }

  watch(fields, persist, { deep: true, flush: 'sync' })
  watch(() => session.getEpoch() ?? 0, pause, { flush: 'sync' })
  watch(
    owner,
    (account) => {
      // 同一会话资格暂时无法确认时暂停写入，重新确认后保存当前编辑内容。
      if (!account || !current) return
      if (account !== current.owner) pause()
      else persist()
    },
    { flush: 'sync' },
  )
  return { message, open, pause, finish, discard, persist }
}
