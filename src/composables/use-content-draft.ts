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

  function draftKey(target: string) {
    return ['content-draft-v1', config.apiBaseUrl, kind, owner(), target || 'new']
      .map(encodeURIComponent)
      .join(':')
  }
  type Binding = { cloudId: string; contentVersion: number }
  // 新建前只探测，选择继续之前不启动持久化监听，不将空表单写回旧稿。
  function probe(target: string) {
    if (!owner() || !session.getToken()) return
    try {
      const stored = storage.get<SavedDraft<T> | Binding>(draftKey(target), true)
      if (
        stored != null &&
        (typeof stored !== 'object' || !('cloudId' in stored || 'value' in stored))
      )
        return { unavailable: true } as const
      return stored
    } catch {
      return { unavailable: true } as const
    }
  }
  function drop(target: string) {
    return !!owner() && !!session.getToken() && storage.remove(draftKey(target)) !== false
  }
  function bindCloud(cloudId: string, contentVersion: number) {
    if (!current || !active()) return
    const key = current.key
    pause()
    try {
      storage.set(key, { cloudId, contentVersion } satisfies Binding)
    } catch {
      message.value = '草稿已存入云端，本机副本暂时无法清理。'
    }
  }
  function finishCloud(target: string, id: string, version: number | undefined) {
    const value = probe(target)
    if (value && 'cloudId' in value && value.cloudId === id && value.contentVersion === version)
      return drop(target)
    return true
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
    const key = draftKey(target)
    let stored: SavedDraft<T> | null
    try {
      stored = storage.get<SavedDraft<T>>(key, kind === 'wish')
    } catch {
      message.value = '本机草稿暂不可读取，已保留原稿。'
      return false
    }
    const defaultFields = serialize(fields())
    const draft = unsaved ?? stored?.value
    if (draft && typeof draft === 'object' && !Array.isArray(draft)) apply(draft)
    current = {
      key,
      owner: account,
      epoch: session.getEpoch(),
      baseline: defaultFields,
      version: stored && 'value' in stored ? stored.version : version,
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
  return { message, open, pause, finish, discard, persist, probe, drop, bindCloud, finishCloud }
}
