import { config } from '@/config'
import type { GuideDraft } from '@/api/guides'
import { guideImageId, type GuideBlock } from '@/utils/guide-markdown'

export type GuideEditorCommand =
  | {
      action: 'save'
      key: string
      id: string
      version?: number
      input: GuideDraft
      submitAfter: boolean
      ready: boolean
    }
  | { action: 'submit'; key: string; id: string; version: number; input?: GuideDraft }
  | { action: 'delete'; key: string; id: string; version: number }
  | {
      action: 'withdraw'
      key: string
      id: string
      attempt: string
      version: number
      input?: GuideDraft
    }

export type GuideRecoveryRecord = {
  window: string
  id: string
  base?: number
  time: number
  title: string
  body: string
  rows?: GuideBlock[]
  category: GuideDraft['category']
  images: { key: string; id?: string }[]
  pending?: GuideEditorCommand
  confirmed?: string
  conflict?: boolean
  imageEdit?: { anchor: number; position?: number; replacing: boolean; addedKeys?: string[] }
}
export class GuideRecoveryError extends Error {
  constructor(public readonly kind: 'read' | 'damaged' | 'write' | 'clear') {
    super(kind)
  }
}

const active = new Set<string>()
const blockedOwners = new Set<string>()
const categories = new Set(['life', 'competition', 'innovation', 'food', 'travel', 'other'])
const keyPrefix = (owner: string) =>
  'liyuanci:guide-editor:' +
  encodeURIComponent(config.apiBaseUrl) +
  ':' +
  encodeURIComponent(owner) +
  ':'
const windowKey = (owner: string, window: string) => keyPrefix(owner) + 'window:' + window
const scopedKey = (owner: string, id: string, window: string) =>
  keyPrefix(owner) + 'draft:' + (id || 'new') + ':window:' + window
const blockedKey = (owner: string) => keyPrefix(owner) + 'closing'
const version = (value: unknown) => Number.isSafeInteger(value) && Number(value) > 0
type StoredWindow = { key: string; window: string; id?: string }

function validDraft(draft: GuideDraft) {
  return (
    draft &&
    typeof draft.title === 'string' &&
    typeof draft.body === 'string' &&
    categories.has(draft.category) &&
    Array.isArray(draft.image_ids) &&
    draft.image_ids.every(guideImageId)
  )
}
function validCommand(command: GuideEditorCommand | undefined, record: GuideRecoveryRecord) {
  if (command === undefined) return true
  if (!command || typeof command.key !== 'string' || !command.key || command.id !== record.id)
    return false
  if (command.action === 'save')
    return (
      (command.id ? version(command.version) : command.version === undefined) &&
      validDraft(command.input) &&
      typeof command.ready === 'boolean' &&
      typeof command.submitAfter === 'boolean'
    )
  if (!command.id || !version(command.version)) return false
  if (command.action === 'delete') return true
  if (command.action !== 'submit' && command.action !== 'withdraw') return false
  return (
    (command.input === undefined || validDraft(command.input)) &&
    (command.action !== 'withdraw' || guideImageId(command.attempt))
  )
}

function validEditorRows(rows: unknown): rows is GuideBlock[] {
  if (!Array.isArray(rows)) return false
  return rows.every((block) => {
    if (!block || typeof block !== 'object') return false
    if (block.type === 'blank') return true
    if (block.type === 'image')
      return guideImageId(block.image_id) && typeof block.caption === 'string'
    if (block.type === 'heading' && block.level !== 2 && block.level !== 3) return false
    if (
      block.type === 'list_item' &&
      (typeof block.ordered !== 'boolean' || (block.ordered && !version(block.number)))
    )
      return false
    if (!['heading', 'list_item', 'paragraph', 'quote'].includes(block.type)) return false
    return (
      Array.isArray(block.spans) &&
      block.spans.every((span: unknown) => {
        if (!span || typeof span !== 'object') return false
        return (
          'text' in span &&
          typeof span.text === 'string' &&
          'bold' in span &&
          typeof span.bold === 'boolean'
        )
      })
    )
  })
}

function parseRecord({ window, id }: StoredWindow, data: unknown) {
  const record = data as GuideRecoveryRecord | undefined
  try {
    if (
      !record ||
      record.window !== window ||
      (id !== undefined && record.id !== id) ||
      (record.id !== '' && !guideImageId(record.id)) ||
      (record.base !== undefined && !version(record.base)) ||
      !Number.isSafeInteger(record.time) ||
      typeof record.title !== 'string' ||
      typeof record.body !== 'string' ||
      (record.rows !== undefined && !validEditorRows(record.rows)) ||
      !categories.has(record.category) ||
      !Array.isArray(record.images) ||
      record.images.some(
        (entry) =>
          !entry ||
          typeof entry.key !== 'string' ||
          !entry.key ||
          (entry.id !== undefined && !guideImageId(entry.id)),
      ) ||
      new Set(record.images.map((image) => image.key)).size !== record.images.length ||
      (record.confirmed !== undefined && typeof record.confirmed !== 'string') ||
      (record.conflict !== undefined && typeof record.conflict !== 'boolean') ||
      (record.imageEdit !== undefined &&
        (!record.imageEdit ||
          !Number.isSafeInteger(record.imageEdit.anchor) ||
          record.imageEdit.anchor < 0 ||
          typeof record.imageEdit.replacing !== 'boolean' ||
          (record.imageEdit.addedKeys !== undefined &&
            (!Array.isArray(record.imageEdit.addedKeys) ||
              !record.imageEdit.addedKeys.every((key) => typeof key === 'string'))))) ||
      !validCommand(record.pending, record)
    )
      throw new Error()
  } catch {
    throw new GuideRecoveryError('damaged')
  }
  return record
}

function storedWindows(owner: string): StoredWindow[] {
  try {
    if (blockedOwners.has(owner) || uni.getStorageSync(blockedKey(owner))) throw new Error()
    const prefix = keyPrefix(owner)
    const windows: StoredWindow[] = []
    for (const key of uni.getStorageInfoSync().keys) {
      if (!key.startsWith(prefix)) continue
      const path = key.slice(prefix.length)
      if (path.startsWith('window:') && path.length > 7) {
        windows.push({ key, window: path.slice(7) })
        continue
      }
      const scoped = /^draft:([^:]+):window:(.+)$/.exec(path)
      if (scoped && (scoped[1] === 'new' || guideImageId(scoped[1])))
        windows.push({ key, window: scoped[2]!, id: scoped[1] === 'new' ? '' : scoped[1] })
    }
    return windows
  } catch {
    throw new GuideRecoveryError('read')
  }
}

// 首存由新建窗口绑定正式稿件。新位置已落盘时，不能恢复未能清理的旧副本。
function scopePriority({ id }: StoredWindow) {
  return id === undefined ? 0 : id === '' ? 1 : 2
}
function preferredWindows(owner: string) {
  const chosen = new Map<string, StoredWindow>()
  for (const record of storedWindows(owner)) {
    const previous = chosen.get(record.window)
    if (!previous || scopePriority(previous) < scopePriority(record))
      chosen.set(record.window, record)
  }
  return chosen.values()
}
function readWindow({ key }: StoredWindow) {
  let raw: unknown
  try {
    raw = uni.getStorageSync(key)
  } catch {
    throw new GuideRecoveryError('read')
  }
  try {
    if (typeof raw === 'string') return JSON.parse(raw) as unknown
  } catch {
    /* 破损副本原样保留。 */
  }
  throw new GuideRecoveryError('damaged')
}
function recordId(data: unknown) {
  if (!data || typeof data !== 'object' || !('id' in data)) return undefined
  return data.id === '' || guideImageId(data.id) ? data.id : undefined
}

export function guideRecoveryWindows(owner: string, id: string) {
  const records: GuideRecoveryRecord[] = []
  let failure: unknown
  for (const stored of preferredWindows(owner)) {
    if (active.has(windowKey(owner, stored.window))) continue
    let scope = stored.id
    if (scope !== undefined && scope !== id) continue
    try {
      const data = readWindow(stored)
      scope ??= recordId(data)
      if (scope === id) records.push(parseRecord(stored, data))
      else if (scope === undefined && id === '') throw new GuideRecoveryError('damaged')
    } catch (error) {
      // 无法识别的旧版记录可能是已写入但未收到回执的首稿，只拦新建入口。
      if ((scope ?? '') === id) failure ??= error
    }
  }
  if (!records.length && failure) throw failure
  return records.sort((a, b) => b.time - a.time)
}
export function claimGuideRecovery(owner: string, window: string) {
  active.add(windowKey(owner, window))
}
export function releaseGuideRecovery(owner: string, window: string) {
  active.delete(windowKey(owner, window))
}
export function writeGuideRecovery(owner: string, record: GuideRecoveryRecord) {
  const key = scopedKey(owner, record.id, record.window)
  try {
    if (blockedOwners.has(owner) || uni.getStorageSync(blockedKey(owner))) throw new Error()
    uni.setStorageSync(key, JSON.stringify(record))
  } catch {
    throw new GuideRecoveryError('write')
  }
  for (const obsolete of [windowKey(owner, record.window), scopedKey(owner, '', record.window)]) {
    if (obsolete === key) continue
    try {
      uni.removeStorageSync(obsolete)
    } catch {
      /* 主记录已经写入，恢复时优先使用该窗口的新位置。 */
    }
  }
}
export function clearGuideRecovery(owner: string, window: string) {
  try {
    const matching = storedWindows(owner)
      .filter((record) => record.window === window)
      .sort((a, b) => scopePriority(a) - scopePriority(b))
    for (const { key } of matching) uni.removeStorageSync(key)
  } catch {
    throw new GuideRecoveryError('clear')
  }
}
export function clearDeletedGuideRecovery(owner: string, id: string) {
  for (const stored of preferredWindows(owner)) {
    let scope = stored.id
    if (scope === undefined) {
      try {
        scope = recordId(readWindow(stored))
      } catch {
        continue
      }
    }
    if (scope === id) clearGuideRecovery(owner, stored.window)
  }
}

export function guideLogoutWarning(owner: string) {
  try {
    for (const stored of preferredWindows(owner)) {
      if (parseRecord(stored, readWindow(stored)).pending) return true
    }
    return false
  } catch {
    return true
  }
}

export function clearGuideRecoveryAccount(owner: string) {
  blockedOwners.add(owner)
  try {
    uni.setStorageSync(blockedKey(owner), '1')
    const prefix = keyPrefix(owner)
    for (const key of uni.getStorageInfoSync().keys) {
      if (key.startsWith(prefix + 'window:') || key.startsWith(prefix + 'draft:'))
        uni.removeStorageSync(key)
    }
    uni.removeStorageSync(blockedKey(owner))
    blockedOwners.delete(owner)
  } catch {
    throw new GuideRecoveryError('clear')
  }
}
