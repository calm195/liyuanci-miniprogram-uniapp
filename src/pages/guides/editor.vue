<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
import { computed, nextTick, ref, watch } from 'vue'
import {
  onHide,
  onLoad,
  onPageScroll,
  onPullDownRefresh,
  onShow,
  onUnload,
} from '@dcloudio/uni-app'
import AppIcon from '@/components/AppIcon.vue'
import AppNotice from '@/components/AppNotice.vue'
import AppPage from '@/components/AppPage.vue'
import GuideAuthorStatus from '@/components/GuideAuthorStatus.vue'
import GuideBlockEditor from '@/components/GuideBlockEditor.vue'
import GuideBody from '@/components/GuideBody.vue'
import GuideReviewVersions from '@/components/GuideReviewVersions.vue'
import LoginLink from '@/components/LoginLink.vue'
import {
  deleteGuide,
  getGuideImage,
  getMyGuide,
  guideCategories,
  guideCategoryLabel,
  saveGuide,
  submitGuide,
  retryGuideImage,
  uploadGuideImage,
  withdrawGuide,
  type GuideCategory,
  type GuideDraft,
  type GuideImage,
  type MyGuide,
  type MyGuideDetail,
} from '@/api/guides'
import { interactionKey } from '@/api/interactions'
import { downloadGuideImage, GuideImageError } from '@/utils/guide-images'
import {
  contentImageMaxBytes,
  contentImageMaxPixels,
  contentImageMessages,
  contentImageMinEdge,
  contentImageUploadMessage,
  imageUploadTooSmall,
  minImageUploadBytes,
} from '@/utils/image-upload'
import { RequestError } from '@/utils/request'
import { pendingOperationMessage } from '@/utils/operation-feedback'
import { session } from '@/utils/session'
import { useContentPublishingPolicyStore } from '@/stores/content-publishing-policy'
import { useUserStore } from '@/stores/user'
import {
  checkGuideDraft,
  guideBodyMatchesProjection,
  guideExcerpt,
  guideImageId,
  guideLineEndings,
  guideLimits,
  guideTitle,
  parseGuideBody,
  serializeGuideBody,
  type GuideBlock,
  type GuideIssue,
} from '@/utils/guide-markdown'
import {
  splitGuideParagraph,
  type GuideEditorRow,
  type GuideEditorSelection,
} from '@/utils/guide-block-editor'
import {
  guideCommandRejected,
  guideImagesReady,
  guideIssueText,
  guideReviewResult,
  guideSaveResult,
  sameGuideContent,
  validGuideWrite,
} from '@/utils/guide-commands'
import {
  claimGuideRecovery,
  clearDeletedGuideRecovery,
  clearGuideRecovery,
  guideRecoveryWindows,
  GuideRecoveryError,
  releaseGuideRecovery,
  writeGuideRecovery,
  type GuideEditorCommand,
  type GuideRecoveryRecord,
} from '@/utils/guide-recovery'

type ImageEntry = {
  key: string
  path: string
  media?: GuideImage
  uploading?: boolean
  error?: string
}
type ImageEdit = {
  anchor: GuideEditorSelection
  replacing: boolean
  addedKeys: string[]
  scrollTop?: number
}
type History = { rows: GuideEditorRow[]; entries: ImageEntry[]; selection?: GuideEditorSelection }
type InvalidImage = { side: string; image: string; revision: number }

const id = ref('')
const title = ref('')
const category = ref<GuideCategory>('life')
const rows = ref<GuideEditorRow[]>([])
const entries = ref<ImageEntry[]>([])
const item = ref<MyGuide>()
const remote = ref<MyGuideDetail>()
const pending = ref<GuideEditorCommand>()
const busy = ref(false)
const reading = ref(false)
const choosing = ref(false)
const uploadBatches = ref(0)
const mutating = ref(false)
const error = ref('')
const storageError = ref('')
const recoveryDamaged = ref(false)
const cleanupFailed = ref(false)
const dirty = ref(false)
const conflict = ref(false)
const revisionRead = ref(false)
const owner = ref('')
const recoveryChoices = ref<GuideRecoveryRecord[]>([])
const preview = ref(false)
const imageEdit = ref<ImageEdit>()
const impact = ref<{ id: string; remove: boolean }[]>([])
const issue = ref<GuideIssue>()
const blockEditor = ref<InstanceType<typeof GuideBlockEditor>>()
const missingSnapshots = ref<Record<string, string[]>>({})
const hiddenSnapshots = ref(false)
const accessBlocked = ref(false)
const undo = ref<History[]>([])
const redo = ref<History[]>([])
const epoch = computed(() => session.getEpoch())
const policy = useContentPublishingPolicyStore()
const user = useUserStore()
const needsVerification = computed(
  () => policy.requiresVerification('guide') && user.user?.verification !== 'verified',
)
const signedIn = computed(() => epoch.value >= 0 && !!session.getToken())
const editingAllowed = computed(
  () =>
    signedIn.value &&
    !!owner.value &&
    revisionRead.value &&
    !reading.value &&
    !busy.value &&
    !pending.value &&
    !conflict.value &&
    !hiddenSnapshots.value &&
    !storageError.value &&
    !mutating.value &&
    item.value?.status !== 'pending' &&
    item.value?.can_edit !== false,
)
const categoryIndex = computed(() =>
  guideCategories.findIndex((entry) => entry.value === category.value),
)
const rowBlocks = computed(() => rows.value.map(({ block }) => block))
const imageIds = computed(() => entries.value.flatMap(({ media }) => (media ? [media.id] : [])))
const images = computed(() => entries.value.flatMap(({ media }) => (media ? [media] : [])))
const imageReferences = computed(() => {
  const counts: Record<string, number> = {}
  for (const block of rowBlocks.value)
    if (block.type === 'image') counts[block.image_id] = (counts[block.image_id] || 0) + 1
  return counts
})
const impactCover = computed(() => {
  const removed = new Set(impact.value.filter((item) => item.remove).map((item) => item.id))
  const next = imageIds.value.find((id) => !removed.has(id))
  if (!next) return '处理后无封面'
  const position = imageIds.value.indexOf(next)
  return position === 0 ? '保留当前封面' : '配图 ' + (position + 1) + ' 将成为封面'
})
const imagePaths = computed(() =>
  Object.fromEntries(
    entries.value.flatMap(({ media, path }) => (media && path ? [[media.id, path]] : [])),
  ),
)
const uploadsUnresolved = computed(
  () => choosing.value || entries.value.some((entry) => !entry.media),
)
const input = (): GuideDraft => ({
  title: guideTitle(title.value),
  category: category.value,
  body: serializeGuideBody(rowBlocks.value),
  image_ids: [...imageIds.value],
})
const previewBlocks = computed(() => {
  try {
    return parseGuideBody(input().body, imageIds.value)
  } catch {
    return rowBlocks.value
  }
})
const editorHeading = computed(() => {
  if (!id.value) return '写攻略'
  if (item.value?.status === 'pending' && !conflict.value) return '审核中的稿件'
  return '编辑稿件'
})
let visible = false
let generation = 0
let foreground = 0
let windowId = ''
let baseline: number | undefined
let confirmed: string | undefined
let timer: ReturnType<typeof globalThis.setTimeout> | undefined
let polling = false
let titleActive = false
let titleSettled: (() => void) | undefined
let group = ''
let groupTime = 0
let authorizedOwner = ''
let pageOffset = 0
let previewOffset = 0
let previewSelection: GuideEditorSelection | undefined
let windowReady = false
let queuedImageRead: InvalidImage | undefined
let runningImageRead = false
let imageReadNeedsRetry = false
let settleImpact: ((confirmed: boolean) => void) | undefined

function newRow(block: GuideBlock = { type: 'blank' }): GuideEditorRow {
  return { key: interactionKey(), block }
}
function attachBlocks(blocks: GuideBlock[]) {
  rows.value = blocks.length ? blocks.map(newRow) : [newRow()]
}
function current(run: number, account: number) {
  return run === generation && epoch.value === account && !!owner.value
}
function note(
  message: string,
  kind: 'success' | 'info' | 'warning' | 'error' | 'uncertain' = 'info',
) {
  if (visible) uni.$emit('app:notice', { message, kind })
}
function storageFailure(failure: unknown) {
  const kind = failure instanceof GuideRecoveryError ? failure.kind : 'write'
  recoveryDamaged.value = kind === 'damaged'
  cleanupFailed.value = kind === 'clear'
  storageError.value =
    kind === 'damaged'
      ? '本机副本记录损坏，已保留原记录。请在我的攻略核对服务端状态。'
      : kind === 'read'
        ? '本机副本暂时无法读取。'
        : kind === 'clear'
          ? '本机副本暂未清理，可重试清理。'
          : '本机副本暂时无法写入，请停留本页并重试。'
}
function record(command = pending.value): GuideRecoveryRecord {
  const edit = imageEdit.value
  return {
    window: windowId,
    id: id.value,
    base: baseline,
    time: Date.now(),
    title: title.value,
    category: category.value,
    body: input().body,
    rows: rowBlocks.value,
    images: entries.value.map(({ key, media }) => ({ key, id: media?.id })),
    pending: command,
    confirmed,
    conflict: conflict.value || undefined,
    imageEdit: edit
      ? {
          anchor: Math.max(
            0,
            rows.value.findIndex((row) => row.key === edit.anchor.key),
          ),
          replacing: edit.replacing,
          position: edit.anchor.start,
          addedKeys: edit.addedKeys,
        }
      : undefined,
  }
}
function persist(snapshot = record()) {
  if (!owner.value || !windowId) return false
  try {
    writeGuideRecovery(owner.value, snapshot)
    storageError.value = ''
    return true
  } catch (failure) {
    storageFailure(failure)
    return false
  }
}
function removeLocal() {
  try {
    clearGuideRecovery(owner.value, windowId)
    storageError.value = ''
    return true
  } catch (failure) {
    storageFailure(failure)
    return false
  }
}
function changed() {
  dirty.value = true
  if (owner.value && windowId) persist()
}
function selectIssue(problem: GuideIssue) {
  issue.value = problem
  error.value = guideIssueText(problem)
  const block =
    problem.block_index === undefined ? undefined : rows.value[problem.block_index]?.block
  if (block?.type === 'image') {
    const references = rows.value
      .slice(0, problem.block_index! + 1)
      .filter((row) => row.block.type === 'image' && row.block.image_id === block.image_id).length
    error.value += ' 同图第 ' + references + ' 处。'
  }
  const selector =
    problem.block_index !== undefined
      ? '#guide-body-' + problem.block_index
      : problem.image_position !== undefined
        ? '#guide-image-' + problem.image_position
        : ''
  if (selector) void nextTick(() => uni.pageScrollTo({ selector, duration: 200 }))
}
function setCategory(event: { detail: { value: string | number } }) {
  const selected = guideCategories[Number(event.detail.value)]
  if (editingAllowed.value && selected) {
    category.value = selected.value
    changed()
  }
}
function setTitle(raw: unknown, blur = false) {
  const event = raw as { detail: { value: string } }
  if (title.value !== event.detail.value && signedIn.value && owner.value) {
    title.value = event.detail.value
    changed()
  }
  if (blur) {
    titleActive = false
    titleSettled?.()
  }
}
async function flushInputs() {
  if (titleActive) {
    const success = await new Promise<boolean>((resolve) => {
      const timeout = globalThis.setTimeout(() => {
        titleSettled = undefined
        resolve(false)
      }, 500)
      titleSettled = () => {
        globalThis.clearTimeout(timeout)
        titleSettled = undefined
        resolve(true)
      }
      uni.hideKeyboard()
    })
    if (!success) return false
  }
  return (await blockEditor.value?.flush()) !== false
}
function remembered() {
  return {
    rows: rows.value.map((row) => ({ ...row })),
    entries: entries.value.map((entry) => ({ ...entry, uploading: false })),
    selection: blockEditor.value?.snapshot(),
  }
}
const latestMedia = new Map<string, GuideImage>()
function history(chain?: string, temporarilyAdded: string[] = []) {
  if (!chain || group !== chain || Date.now() - groupTime > 1000) {
    const before = remembered()
    before.entries = before.entries.filter((entry) => !temporarilyAdded.includes(entry.key))
    undo.value = [...undo.value.slice(-39), before]
  }
  redo.value = []
  group = chain || ''
  groupTime = Date.now()
}
function normalizeRows(value: GuideEditorRow[]) {
  let step = 0
  return value.map((row) => {
    const block = row.block
    if (block.type === 'list_item' && block.ordered)
      return { ...row, block: { ...block, number: ++step } }
    step = 0
    return row
  })
}
function editRows(next: GuideEditorRow[], _selection: GuideEditorSelection, chain?: string) {
  if (!signedIn.value || !owner.value || pending.value || conflict.value || busy.value) return
  if (serializeGuideBody(next.map(({ block }) => block)) === input().body) return
  history(chain)
  rows.value = normalizeRows(next)
  changed()
}
async function restoreHistory(again = false) {
  if (!editingAllowed.value || imageEdit.value || !(await flushInputs())) return
  const from = again ? redo : undo
  const into = again ? undo : redo
  const previous = from.value[from.value.length - 1]
  if (!previous) return
  into.value = [...into.value.slice(-39), remembered()]
  from.value = from.value.slice(0, -1)
  rows.value = previous.rows
  const live = new Map(entries.value.map((entry) => [entry.key, entry]))
  // 属于其他历史步骤的上传保留原条目，已移除的未上传文件不能重做为在途任务。
  entries.value = previous.entries.flatMap((entry) => {
    const existing = live.get(entry.key)
    if (existing) return [existing]
    if (!entry.media) return []
    return [{ ...entry, media: latestMedia.get(entry.media.id) ?? entry.media }]
  })
  for (const entry of entries.value) void imagePath(entry, generation, epoch.value)
  if (again && previous.entries.some((entry) => !entry.media && !live.has(entry.key)))
    note('尚未上传的图片已取消，需要时请重新选择。', 'warning')
  group = ''
  changed()
  void nextTick(() => blockEditor.value?.restore(previous.selection))
  schedulePoll()
}

// 临时下载错误可以重新读取；服务端明确撤权的图片须等待新版稿件。
const failedThumbnails = ref(new Set<string>())
const recoveringThumbnails = ref(false)
async function imagePath(entry: ImageEntry, run: number, account: number) {
  if (
    !entry.media ||
    entry.path ||
    !entries.value.includes(entry) ||
    missingSnapshots.value.editor?.includes(entry.media.id)
  )
    return
  try {
    const path = await downloadGuideImage(
      entry.media,
      'thumbnail',
      { kind: 'owner' },
      imageIds.value,
    )
    if (current(run, account) && entries.value.includes(entry)) {
      entry.path = path
      failedThumbnails.value.delete(entry.key)
    }
  } catch (failure) {
    if (!current(run, account) || !entries.value.includes(entry)) return
    if (
      failure instanceof GuideImageError &&
      failure.statusCode &&
      [401, 403, 404, 410].includes(failure.statusCode)
    ) {
      failedThumbnails.value.delete(entry.key)
      if (id.value && !conflict.value) imageInvalidated('editor', entry.media.id)
    } else failedThumbnails.value.add(entry.key)
  }
}
function mergeImage(image: GuideImage) {
  latestMedia.set(image.id, image)
  return image
}
function applyDraft(result: MyGuideDetail) {
  item.value = result
  baseline = result.version
  title.value = result.title
  category.value = result.category
  attachBlocks(result.body_blocks)
  entries.value = result.image_ids.map((id) => {
    const media = result.images.find((image) => image.id === id)
    return {
      key: id,
      path: '',
      media: mergeImage(media ?? { id }),
      error: media ? undefined : '配图暂不可查看',
    }
  })
  revisionRead.value = true
  conflict.value = false
  hiddenSnapshots.value = false
  accessBlocked.value = false
  if (result.status !== 'pending')
    void Promise.all(entries.value.map((entry) => imagePath(entry, generation, epoch.value)))
  schedulePoll()
}
function validDetail(value: MyGuideDetail, wanted: string) {
  return (
    validGuideWrite(value) &&
    value.id === wanted &&
    guideBodyMatchesProjection(value.body, value.body_blocks, value.image_ids)
  )
}
function unavailable() {
  settleImpact?.(false)
  item.value = undefined
  remote.value = undefined
  title.value = ''
  attachBlocks([])
  entries.value = []
  pending.value = undefined
  revisionRead.value = false
  preview.value = false
  dirty.value = false
  conflict.value = false
  hiddenSnapshots.value = false
  accessBlocked.value = false
  queuedImageRead = undefined
  imageReadNeedsRetry = false
  imageEdit.value = undefined
  undo.value = []
  redo.value = []
  latestMedia.clear()
}
async function load(comparing = false, unavailableImage?: InvalidImage) {
  if (
    !visible ||
    !signedIn.value ||
    !owner.value ||
    !id.value ||
    reading.value ||
    busy.value ||
    choosing.value ||
    uploadBatches.value > 0 ||
    entries.value.some((entry) => entry.uploading)
  )
    return
  const wanted = id.value
  const run = ++generation
  const account = epoch.value
  reading.value = true
  error.value = ''
  try {
    const result = await getMyGuide(wanted)
    if (!current(run, account)) return
    if (!validDetail(result, wanted)) throw new RequestError('攻略详情回执不完整。', -2)
    accessBlocked.value = false
    if (unavailableImage && result.version === unavailableImage.revision) {
      const previous = missingSnapshots.value[unavailableImage.side] || []
      missingSnapshots.value = {
        ...missingSnapshots.value,
        [unavailableImage.side]: [...new Set([...previous, unavailableImage.image])],
      }
    } else if (item.value?.version !== result.version) missingSnapshots.value = {}
    if (comparing || dirty.value || pending.value || conflict.value) {
      remote.value = result
      if (baseline !== undefined && baseline !== result.version && !pending.value)
        conflict.value = true
      if (!conflict.value && !pending.value && dirty.value) {
        item.value = result
        revisionRead.value = true
      }
      hiddenSnapshots.value = false
    } else applyDraft(result)
    return result
  } catch (failure) {
    if (!current(run, account)) return
    const server = failure instanceof RequestError ? failure : undefined
    if (server?.businessError && server.error_code === 'NOT_FOUND') {
      try {
        clearDeletedGuideRecovery(owner.value, wanted)
      } catch (error) {
        storageFailure(error)
      }
      unavailable()
      error.value = '攻略暂时不可见。'
    } else if (server?.statusCode === 401 || server?.statusCode === 403) {
      accessBlocked.value = true
      hiddenSnapshots.value = true
      preview.value = false
      error.value = '当前无法读取攻略，请重新核对登录或权限。'
    } else error.value = '暂时无法读取攻略。'
  } finally {
    if (current(run, account)) reading.value = false
  }
}
async function drainImageRead() {
  const requested = queuedImageRead
  if (
    !requested ||
    !visible ||
    runningImageRead ||
    reading.value ||
    busy.value ||
    choosing.value ||
    uploadBatches.value > 0 ||
    mutating.value ||
    entries.value.some((entry) => entry.uploading)
  )
    return
  runningImageRead = true
  try {
    const result = await load(conflict.value, requested)
    if (queuedImageRead === requested) {
      imageReadNeedsRetry = !result
      if (result) queuedImageRead = undefined
    }
  } finally {
    runningImageRead = false
  }
}
function imageInvalidated(side: string, image: string) {
  if (
    !visible ||
    !item.value ||
    !id.value ||
    reading.value ||
    hiddenSnapshots.value ||
    missingSnapshots.value[side]?.includes(image)
  )
    return
  const revision = item.value.version
  settleImpact?.(false)
  hiddenSnapshots.value = true
  preview.value = false
  queuedImageRead = { side, image, revision }
  void drainImageRead()
}
watch(
  [
    choosing,
    uploadBatches,
    busy,
    reading,
    mutating,
    () => entries.value.some((entry) => entry.uploading),
  ],
  () => {
    if (!imageReadNeedsRetry) void drainImageRead()
  },
)

function schedulePoll() {
  if (timer !== undefined) globalThis.clearTimeout(timer)
  timer = undefined
  if (!visible || polling || !entries.value.some((entry) => entry.media?.status === 'scanning'))
    return
  timer = globalThis.setTimeout(async () => {
    polling = true
    const run = generation
    const account = epoch.value
    try {
      await Promise.all(
        entries.value
          .filter((entry) => entry.media?.status === 'scanning')
          .map(async (entry) => {
            try {
              const image = await getGuideImage(entry.media!.id)
              if (
                current(run, account) &&
                entries.value.includes(entry) &&
                image?.id === entry.media?.id
              ) {
                entry.media = mergeImage(image)
                await imagePath(entry, run, account)
              }
            } catch {
              /* 下轮按原图 ID 核对。 */
            }
          }),
      )
    } finally {
      polling = false
      schedulePoll()
    }
  }, 3000)
}

async function upload(entry: ImageEntry) {
  if (entry.uploading || (entry.media ? entry.media.status !== 'failed' : !entry.path)) return
  const run = generation
  const account = epoch.value
  const active = () => current(run, account) && entries.value.includes(entry)
  entry.uploading = true
  entry.error = ''
  try {
    const result = entry.media
      ? await retryGuideImage(entry.media.id)
      : await uploadGuideImage(entry.path, entry.key)
    if (!active()) return
    if (!guideImageId(result?.id) || (entry.media && entry.media.id !== result.id))
      throw new Error('图片回执无法确认。')
    if (entries.value.some((other) => other !== entry && other.media?.id === result.id)) {
      entries.value = entries.value.filter((candidate) => candidate !== entry)
    } else entry.media = mergeImage(result)
    changed()
    schedulePoll()
  } catch (failure) {
    if (active()) {
      entry.error =
        (failure instanceof RequestError
          ? contentImageUploadMessage(failure.error_code, failure.statusCode)
          : undefined) || '图片上传结果未确认，可重试或移除。'
      note(entry.error, 'warning')
    }
  } finally {
    if (active()) entry.uploading = false
  }
}

async function choose(existing?: ImageEntry) {
  if (
    !editingAllowed.value ||
    choosing.value ||
    (!existing && entries.value.length >= guideLimits.images)
  )
    return
  choosing.value = true
  const run = generation
  const account = epoch.value
  const edit = imageEdit.value
  const active = () => current(run, account) && imageEdit.value === edit
  const accepted: ImageEntry[] = []
  try {
    const count = existing ? 1 : guideLimits.images - entries.value.length
    const selected = await uni.chooseImage({ count, sizeType: ['original'] })
    if (!active()) return
    const paths = Array.isArray(selected.tempFilePaths) ? selected.tempFilePaths : []
    for (const [index, path] of paths.slice(0, count).entries()) {
      if (!active()) return
      const files = Array.isArray(selected.tempFiles) ? selected.tempFiles : []
      const size =
        files[index]?.size ?? (await uni.getFileInfo({ filePath: path }).catch(() => null))?.size
      if (!Number.isSafeInteger(size) || size === undefined) {
        note('无法确认图片大小，请重新选择。', 'warning')
        continue
      }
      if (size < minImageUploadBytes || size > contentImageMaxBytes) {
        note(
          size < minImageUploadBytes ? imageUploadTooSmall : '单张图片不能超过 4 MiB。',
          'warning',
        )
        continue
      }
      const info = await uni.getImageInfo({ src: path }).catch(() => null)
      if (!active()) return
      if (!info || (info.type && !['jpeg', 'jpg', 'png'].includes(info.type.toLowerCase()))) {
        note(contentImageMessages.CONTENT_IMAGE_INVALID_FORMAT, 'warning')
        continue
      }
      if (info.width < contentImageMinEdge || info.height < contentImageMinEdge) {
        note(contentImageMessages.CONTENT_IMAGE_DIMENSIONS_TOO_SMALL, 'warning')
        continue
      }
      if (info.width * info.height > contentImageMaxPixels) {
        note(contentImageMessages.CONTENT_IMAGE_PIXELS_EXCEEDED, 'warning')
        continue
      }
      accepted.push({ key: interactionKey(), path })
    }
    if (!accepted.length || !active()) return
    if (!existing) accepted.splice(Math.max(0, guideLimits.images - entries.value.length))
    else if (!entries.value.includes(existing)) return
    if (!accepted.length) return
    if (!edit) history()
    if (existing) {
      const index = entries.value.indexOf(existing)
      if (index >= 0) entries.value.splice(index, 1, ...accepted)
    } else entries.value.push(...accepted)
    if (imageEdit.value) {
      const previous = existing
        ? imageEdit.value.addedKeys.filter((key) => key !== existing.key)
        : imageEdit.value.addedKeys
      imageEdit.value.addedKeys = [...previous, ...accepted.map((entry) => entry.key)]
    }
    changed()
    uploadBatches.value++
  } catch (failure) {
    if (
      current(run, account) &&
      !String((failure as { errMsg?: string })?.errMsg).includes('cancel')
    )
      note('未能选择图片，请重试。', 'error')
    return
  } finally {
    if (current(run, account)) choosing.value = false
  }
  try {
    for (const asset of accepted) {
      const entry = entries.value.find((entry) => entry.key === asset.key)
      if (entry && active()) await upload(entry)
    }
  } finally {
    if (current(run, account)) uploadBatches.value--
  }
}

function moveImage(index: number, delta: number) {
  if (!editingAllowed.value || imageEdit.value) return
  const into = index + delta
  if (into < 0 || into >= entries.value.length) return
  history()
  const selected = entries.value.splice(index, 1)[0]
  if (selected) entries.value.splice(into, 0, selected)
  changed()
}
function imageImpact(id: string) {
  const index = imageIds.value.indexOf(id)
  const status = images.value.find((image) => image.id === id)?.status
  return (
    '配图 ' +
    (index + 1) +
    (index === 0 ? '当前是封面。若移除，下一张成为封面。' : '现位于本稿配图区。') +
    (status === 'ready' ? '' : '保留时，该图的检测状态仍影响送审。')
  )
}
async function commitStructure(
  next: GuideEditorRow[],
  detached: string[],
  selection?: GuideEditorSelection,
) {
  if (!editingAllowed.value || !(await flushInputs())) return false
  const version = generation
  const account = epoch.value
  mutating.value = true
  try {
    impact.value = [...new Set(detached)]
      .filter((id) => !next.some(({ block }) => block.type === 'image' && block.image_id === id))
      .map((id) => ({ id, remove: false }))
    if (impact.value.length) {
      const confirmed = await new Promise<boolean>((resolve) => {
        settleImpact = resolve
      })
      if (!confirmed) return false
    }
    if (!current(version, account) || !visible || hiddenSnapshots.value) return false
    const remove = new Set(impact.value.filter((item) => item.remove).map((item) => item.id))
    history(undefined, imageEdit.value?.addedKeys)
    rows.value = normalizeRows(next.length ? next : [newRow()])
    entries.value = entries.value.filter((entry) => !entry.media || !remove.has(entry.media.id))
    changed()
    if (selection) void nextTick(() => blockEditor.value?.restore(selection))
    return true
  } finally {
    settleImpact = undefined
    impact.value = []
    if (current(version, account)) mutating.value = false
  }
}
function beginInsert(anchor: GuideEditorSelection) {
  if (!editingAllowed.value || imageEdit.value) return
  if (!rows.value.some((row) => row.key === anchor.key)) {
    note('原插图位置已变化，请重新选择正文位置。', 'warning')
    return
  }
  imageEdit.value = { anchor, replacing: false, addedKeys: [], scrollTop: pageOffset }
  changed()
  void nextTick(() => uni.pageScrollTo({ selector: '#guide-insertion', duration: 160 }))
}
async function beginReplace(key: string) {
  if (!editingAllowed.value || imageEdit.value || !(await flushInputs())) return
  imageEdit.value = {
    anchor: { key, start: 0, end: 0 },
    replacing: true,
    addedKeys: [],
    scrollTop: pageOffset,
  }
  changed()
  void nextTick(() => uni.pageScrollTo({ selector: '#guide-insertion', duration: 160 }))
}
function stopImageEdit(restore = true) {
  const edit = imageEdit.value
  imageEdit.value = undefined
  if (restore && edit?.addedKeys.length)
    entries.value = entries.value.filter((entry) => !edit.addedKeys.includes(entry.key))
  changed()
  if (restore && edit) {
    const index = rows.value.findIndex((row) => row.key === edit.anchor.key)
    void nextTick(() => {
      if (edit.scrollTop !== undefined)
        void uni.pageScrollTo({ scrollTop: edit.scrollTop, duration: 0 })
      else if (index >= 0) void uni.pageScrollTo({ selector: '#guide-body-' + index, duration: 0 })
      if (!edit.replacing) blockEditor.value?.restore(edit.anchor)
    })
  }
}
async function useImage(entry: ImageEntry) {
  const edit = imageEdit.value
  const media = entry.media
  if (!edit || !media || !editingAllowed.value || entry.uploading) return
  if (edit.replacing && !['ready', 'scanning'].includes(media.status || '')) {
    note('请选择检测中或已可用的配图。', 'warning')
    return
  }
  const index = rows.value.findIndex((item) => item.key === edit.anchor.key)
  const selected = rows.value[index]
  if (!selected) {
    stopImageEdit()
    note('原插图位置已变化，请重新选择正文位置。', 'warning')
    return
  }
  const old = selected.block
  if (edit.replacing) {
    if (old.type !== 'image' || old.image_id === media.id) return
    const replacement = { ...selected, block: { ...old, image_id: media.id } }
    const next = rows.value.map((row) => (row.key === selected.key ? replacement : row))
    if (await commitStructure(next, [old.image_id])) stopImageEdit(false)
    return
  }
  const [before, after] = splitGuideParagraph(old, edit.anchor.start)
  const figure = newRow({ type: 'image', image_id: media.id, caption: '' })
  const nextBlock = newRow(after)
  const replacements = [...(before ? [{ ...selected, block: before }] : []), figure, nextBlock]
  const next = [...rows.value.slice(0, index), ...replacements, ...rows.value.slice(index + 1)]
  if (await commitStructure(next, [], { key: nextBlock.key, start: 0, end: 0 }))
    stopImageEdit(false)
}
async function removePosition(key: string) {
  if (!editingAllowed.value || !(await flushInputs())) return
  const selected = rows.value.find((row) => row.key === key)
  if (!selected || selected.block.type !== 'image') return
  await commitStructure(
    rows.value.filter((row) => row !== selected),
    [selected.block.image_id],
  )
}
async function removeImage(entry: ImageEntry) {
  if (
    !editingAllowed.value ||
    (imageEdit.value && !imageEdit.value.addedKeys.includes(entry.key)) ||
    !(await flushInputs())
  )
    return
  const id = entry.media?.id
  const positions = rows.value.filter(
    ({ block }) => block.type === 'image' && block.image_id === id,
  )
  const run = generation
  const account = epoch.value
  const currentEntry = () => current(run, account) && visible && entries.value.includes(entry)
  if (id) {
    mutating.value = true
    try {
      const choice = await uni.showModal({
        title: '从本稿移除配图？',
        content:
          (positions.length ? '该图也会从正文移除，共 ' + positions.length + ' 处。' : '') +
          imageImpact(id),
        confirmText: '移除配图',
      })
      if (!choice.confirm || !currentEntry()) return
    } finally {
      if (current(run, account)) mutating.value = false
    }
  }
  if (!currentEntry()) return
  history()
  const remaining = rows.value.filter((row) => !positions.includes(row))
  rows.value = normalizeRows(remaining.length ? remaining : [newRow()])
  entries.value = entries.value.filter((candidate) => candidate !== entry)
  if (imageEdit.value && !rows.value.some((row) => row.key === imageEdit.value?.anchor.key))
    imageEdit.value = undefined
  changed()
}
async function replaceRange(first: string, last: string, value: string) {
  const start = rows.value.findIndex((row) => row.key === first)
  const end = rows.value.findIndex((row) => row.key === last)
  if (start < 0 || end < 0) return
  const from = Math.min(start, end)
  const to = Math.max(start, end)
  const detached = rows.value
    .slice(from, to + 1)
    .flatMap(({ block }) => (block.type === 'image' ? [block.image_id] : []))
  const replacement =
    value === ''
      ? []
      : guideLineEndings(value)
          .split('\n')
          .map((text) =>
            newRow(
              text ? { type: 'paragraph', spans: [{ text, bold: false }] } : { type: 'blank' },
            ),
          )
  const next = [...rows.value.slice(0, from), ...replacement, ...rows.value.slice(to + 1)]
  if (await commitStructure(next, detached)) blockEditor.value?.stopRange()
}

let activeSaveIntent: { key: string; foreground: number } | undefined
let clearAfterConfirmation = false

function beginCommand(action: GuideEditorCommand) {
  if (!persist({ ...record(), pending: action })) return false
  pending.value = action
  return true
}
function completeCommand(
  action: GuideEditorCommand,
  patch: Partial<GuideRecoveryRecord> = {},
  next?: GuideEditorCommand,
) {
  if (pending.value?.key !== action.key) return false
  if (!persist({ ...record(), ...patch, pending: next, confirmed: action.key })) return false
  confirmed = action.key
  pending.value = next
  return true
}
function clearConfirmed() {
  clearAfterConfirmation = true
  if (removeLocal()) clearAfterConfirmation = false
}
async function execute() {
  const action = pending.value
  if (
    !action ||
    busy.value ||
    reading.value ||
    !signedIn.value ||
    !visible ||
    !owner.value ||
    !revisionRead.value
  )
    return
  if (!persist()) return
  const account = epoch.value
  const run = generation
  const active = () => current(run, account)
  let refresh = false
  let continueSubmit = false
  busy.value = true
  issue.value = undefined
  error.value = ''
  try {
    if (action.action === 'save') {
      const saved = await saveGuide(action.id, action.version, action.input, action.key)
      if (!active()) return
      const result = guideSaveResult(action, saved)
      if (result === 'unknown') throw new RequestError('草稿回执不完整。', -2)
      const sameForeground =
        visible &&
        activeSaveIntent?.key === action.key &&
        activeSaveIntent?.foreground === foreground &&
        !imageEdit.value
      if (result === 'conflict' || !sameGuideContent(action.input, input())) {
        if (!completeCommand(action, { id: saved.id, conflict: true })) return
        id.value = saved.id
        conflict.value = true
        dirty.value = true
        error.value = '本次保存已核实，请对照本机与服务端稿件后继续。'
        note(error.value, 'warning')
        refresh = true
      } else {
        const canContinue =
          action.submitAfter &&
          sameForeground &&
          !hiddenSnapshots.value &&
          action.ready &&
          saved.can_submit === true &&
          saved.submit_blockers.length === 0 &&
          guideImagesReady(saved.image_ids, saved.images)
        const next: GuideEditorCommand | undefined = canContinue
          ? {
              action: 'submit',
              key: interactionKey(),
              id: saved.id,
              version: saved.saved_version,
              input: action.input,
            }
          : undefined
        if (
          !completeCommand(
            action,
            { id: saved.id, base: saved.saved_version, conflict: undefined },
            next,
          )
        )
          return
        id.value = saved.id
        baseline = saved.saved_version
        item.value = saved
        dirty.value = false
        activeSaveIntent = undefined
        if (next) continueSubmit = true
        else {
          clearConfirmed()
          const blocker = saved.submit_blockers[0]
          if (action.submitAfter && blocker) {
            selectIssue(blocker)
            note('草稿已保存。' + error.value, 'warning')
          } else if (action.submitAfter && !action.ready) {
            note('草稿已保存，请检查配图检测状态后手动送审。', 'warning')
          } else if (action.submitAfter && !sameForeground) {
            note('已核实草稿保存，可手动提交审核。', 'success')
          } else note('草稿已保存。', 'success')
        }
      }
    } else if (action.action === 'submit' || action.action === 'withdraw') {
      const result =
        action.action === 'submit'
          ? await submitGuide(action.id, action.version, action.key)
          : await withdrawGuide(action.id, action.attempt, action.version, action.key)
      if (!active()) return
      const state = guideReviewResult(action, result, input())
      if (state === 'unknown') throw new RequestError('审核操作回执不完整。', -2)
      const attempt = result.command_attempt
      if (state === 'conflict') {
        if (!completeCommand(action, { conflict: true })) return
        conflict.value = true
        dirty.value = true
        const original = action.action === 'withdraw' ? '撤回' : '送审'
        const outcome =
          attempt?.status === 'approved'
            ? '已通过'
            : attempt?.status === 'withdrawn'
              ? '已撤回'
              : attempt?.status === 'rejected'
                ? '已驳回'
                : '待审核'
        error.value = `已核实上次${original}结果（${outcome}）。请对照本机与服务端稿件后继续。`
        note(error.value, 'warning')
        refresh = true
      } else {
        if (!completeCommand(action, { base: result.version, conflict: undefined })) return
        dirty.value = false
        item.value = result
        baseline = result.version
        clearConfirmed()
        refresh = action.action === 'withdraw' || result.status === 'pending'
        uni.hideKeyboard()
        const message =
          action.action === 'withdraw'
            ? '已撤回送审，可继续编辑。'
            : result.status === 'pending'
              ? '攻略已送审。'
              : attempt?.automatic
                ? '攻略已自动通过审核。'
                : '攻略已通过审核。'
        note(message, 'success')
      }
    } else {
      const receipt = await deleteGuide(action.id, action.version, action.key)
      if (!active()) return
      if (
        receipt?.id !== action.id ||
        receipt.version !== action.version + 1 ||
        receipt.status !== 'deleted'
      )
        throw new RequestError('删除回执不完整。', -2)
      if (!completeCommand(action)) return
      try {
        clearDeletedGuideRecovery(owner.value, action.id)
      } catch (failure) {
        storageFailure(failure)
      }
      unavailable()
      note('已删除攻略。', 'success')
      if (visible)
        void uni.navigateBack().catch(() => uni.redirectTo({ url: '/pages/guides/mine' }))
    }
  } catch (failure) {
    if (!active()) return
    const server = failure instanceof RequestError ? failure : undefined
    const status = server?.statusCode || 0
    if (
      server?.businessError &&
      ((status === 403 && server.error_code === 'FORBIDDEN') ||
        (status === 404 && server.error_code === 'NOT_FOUND'))
    ) {
      remote.value = undefined
      if (action.id) {
        accessBlocked.value = true
        hiddenSnapshots.value = true
      }
      refresh = !!action.id
      error.value = '攻略当前无法读取，原操作仍可核实。'
    } else if (guideCommandRejected(action, server) && server) {
      const changedVersion = server.error_code === 'VERSION_CONFLICT'
      if (!completeCommand(action, { conflict: changedVersion || undefined })) return
      activeSaveIntent = undefined
      if (changedVersion) {
        conflict.value = true
        dirty.value = true
        refresh = true
      }
      selectIssue(server)
      note(error.value, 'error')
    } else {
      const operations = {
        save: '保存草稿',
        submit: '送审',
        withdraw: '撤回',
        delete: '删除',
      } as const
      const operation = operations[action.action]
      error.value = pendingOperationMessage(
        failure,
        operation,
        '重试并核实' + operation,
        action.action === 'submit' ? '攻略草稿已保存。' : undefined,
      )
    }
  } finally {
    if (active()) busy.value = false
  }
  if (continueSubmit && active()) await execute()
  else if (refresh && active()) await load(conflict.value)
}

async function save(submitAfter = false) {
  if (!editingAllowed.value || !visible) return
  if (uploadsUnresolved.value || imageEdit.value) {
    note('还有未确认的选图、上传或插图，请先处理。', 'warning')
    return
  }
  const run = generation
  const account = epoch.value
  const page = foreground
  if (!(await flushInputs())) {
    note('输入尚未同步，请收起键盘后重试。', 'warning')
    return
  }
  if (
    !editingAllowed.value ||
    !current(run, account) ||
    page !== foreground ||
    uploadsUnresolved.value ||
    imageEdit.value
  )
    return
  const draft = input()
  const invalid = checkGuideDraft(draft.title, draft.body, draft.image_ids)
  if (invalid) {
    selectIssue(invalid)
    note(error.value, 'warning')
    return
  }
  if (id.value && baseline === undefined) return
  const action: GuideEditorCommand = {
    action: 'save',
    key: interactionKey(),
    id: id.value,
    version: baseline,
    submitAfter,
    ready: guideImagesReady(draft.image_ids, images.value),
    input: Object.freeze({ ...draft, image_ids: Object.freeze([...draft.image_ids]) as string[] }),
  }
  if (!beginCommand(action)) return
  activeSaveIntent = submitAfter ? { key: action.key, foreground: page } : undefined
  await execute()
}

async function withdraw() {
  const source = item.value
  if (
    !source?.attempt_id ||
    source.can_withdraw !== true ||
    reading.value ||
    busy.value ||
    pending.value ||
    hiddenSnapshots.value ||
    conflict.value ||
    storageError.value
  )
    return
  if (
    beginCommand({
      action: 'withdraw',
      key: interactionKey(),
      id: source.id,
      attempt: source.attempt_id,
      version: source.version,
      input: input(),
    })
  )
    await execute()
}
async function remove() {
  const source = item.value
  const account = epoch.value
  if (
    !source ||
    source.can_delete !== true ||
    reading.value ||
    busy.value ||
    pending.value ||
    conflict.value ||
    hiddenSnapshots.value ||
    storageError.value
  )
    return
  const choice = await uni.showModal({
    title: '删除整篇攻略？',
    content: '公开、草稿和本次审核都会关闭，删除后无法恢复。',
    confirmText: '删除整篇',
    cancelText: '保留攻略',
  })
  if (
    !choice.confirm ||
    account !== epoch.value ||
    !visible ||
    reading.value ||
    busy.value ||
    pending.value ||
    item.value !== source
  )
    return
  if (
    beginCommand({
      action: 'delete',
      key: interactionKey(),
      id: source.id,
      version: source.version,
    })
  )
    await execute()
}

async function chooseRemote(useRemote: boolean) {
  const latest = remote.value
  const account = epoch.value
  if (
    !conflict.value ||
    !latest ||
    pending.value ||
    busy.value ||
    reading.value ||
    storageError.value
  )
    return
  if (!useRemote && latest.can_edit !== true) return
  const choice = await uni.showModal({
    title: useRemote ? '采用服务端稿件？' : '按最新版本继续编辑？',
    content: useRemote
      ? '此窗口的本地输入会被服务端稿件替换。'
      : '将保留本窗口的编辑内容。下次保存会用它更新服务端版本。',
    confirmText: useRemote ? '采用新稿' : '继续编辑',
  })
  if (!choice.confirm || account !== epoch.value || latest !== remote.value || !visible) return
  if (useRemote) {
    if (!removeLocal()) return
    dirty.value = false
    undo.value = []
    redo.value = []
    imageEdit.value = undefined
    applyDraft(latest)
  } else {
    if (!persist({ ...record(), base: latest.version, conflict: undefined })) return
    item.value = latest
    baseline = latest.version
    conflict.value = false
  }
  remote.value = undefined
  error.value = ''
}
async function discardLocal() {
  if (!dirty.value || pending.value || busy.value || reading.value || !visible) return
  const account = epoch.value
  const result = await uni.showModal({
    title: '放弃此窗口的本地编辑？',
    content: '已保存到服务端的版本会保留。',
    confirmText: '放弃编辑',
  })
  if (!result.confirm || account !== epoch.value || pending.value || !removeLocal()) return
  dirty.value = false
  conflict.value = false
  imageEdit.value = undefined
  error.value = ''
  if (id.value) await load()
  else {
    title.value = ''
    category.value = 'life'
    attachBlocks([])
    entries.value = []
    undo.value = []
    redo.value = []
  }
}

async function restoreLocal(saved: GuideRecoveryRecord) {
  if (windowReady || saved.id !== id.value || !owner.value) return
  const account = epoch.value
  const wanted = id.value
  const detail = wanted ? await load() : undefined
  if (account !== epoch.value || !visible || (wanted && !detail)) return
  let blocks: GuideBlock[]
  try {
    blocks =
      saved.rows ??
      parseGuideBody(
        saved.body,
        saved.images.flatMap((image) => (image.id ? [image.id] : [])),
      )
  } catch {
    storageFailure(new GuideRecoveryError('damaged'))
    return
  }
  windowId = saved.window
  windowReady = true
  claimGuideRecovery(owner.value, windowId)
  recoveryChoices.value = []
  baseline = saved.base
  confirmed = saved.confirmed
  title.value = saved.title
  category.value = saved.category
  attachBlocks(blocks)
  entries.value = saved.images.map(({ key, id }) => {
    if (!id) return { key, path: '', error: '本地图片需要重新选择或移除。' }
    return { key, path: '', media: latestMedia.get(id) ?? { id } }
  })
  pending.value = saved.pending
  conflict.value = !!saved.conflict || (!!detail && saved.base !== detail.version && !saved.pending)
  remote.value = conflict.value ? detail : undefined
  dirty.value = true
  revisionRead.value = true
  if (saved.imageEdit) {
    const row = rows.value[saved.imageEdit.anchor]
    if (row)
      imageEdit.value = {
        anchor: {
          key: row.key,
          start: saved.imageEdit.position ?? 0,
          end: saved.imageEdit.position ?? 0,
        },
        replacing: saved.imageEdit.replacing,
        addedKeys: saved.imageEdit.addedKeys ?? [],
      }
  }
  const run = generation
  void Promise.all(
    entries.value
      .filter((entry) => entry.media)
      .map(async (entry) => {
        const id = entry.media!.id
        try {
          const media = await getGuideImage(id)
          if (current(run, account) && entries.value.includes(entry) && media?.id === id) {
            entry.media = mergeImage(media)
            await imagePath(entry, run, account)
          }
        } catch {
          /* 先恢复 ID 与正文位置，图片状态可重新读取。 */
        }
      }),
  ).finally(schedulePoll)
}
async function startWindow() {
  if (windowReady || !owner.value) return
  windowId = interactionKey()
  windowReady = true
  claimGuideRecovery(owner.value, windowId)
  recoveryChoices.value = []
  if (id.value) await load()
  else {
    attachBlocks([])
    revisionRead.value = true
  }
}
async function openWindow() {
  if (!visible || !signedIn.value || reading.value || windowReady) return
  const account = epoch.value
  if (!user.validated || !user.user?.id) {
    reading.value = true
    try {
      await user.refresh(false, true)
    } catch {
      error.value = '身份暂时无法核对。'
    } finally {
      if (epoch.value === account) reading.value = false
    }
  }
  if (account !== epoch.value || !visible || !signedIn.value || !user.validated || !user.user?.id) {
    if (account === epoch.value && !error.value) error.value = '正在核对登录身份。'
    return
  }
  if (id.value && authorizedOwner && authorizedOwner !== user.user.id) {
    error.value = '会话已变化，请从我的攻略重新进入。'
    return
  }
  owner.value = user.user.id
  authorizedOwner = owner.value
  try {
    recoveryChoices.value = guideRecoveryWindows(owner.value, id.value)
    storageError.value = ''
  } catch (failure) {
    storageFailure(failure)
    return
  }
  if (!recoveryChoices.value.length) await startWindow()
}
async function reload() {
  if (clearAfterConfirmation) {
    clearConfirmed()
    return
  }
  if (!windowReady) await openWindow()
  else if (storageError.value && !persist()) return
  else if (queuedImageRead) await drainImageRead()
  else if (id.value && (!pending.value || hiddenSnapshots.value)) await load(conflict.value)
}
const hasFailedThumbnails = computed(() =>
  entries.value.some((entry) => !entry.path && failedThumbnails.value.has(entry.key)),
)
async function recoverThumbnails() {
  if (!visible || hiddenSnapshots.value || accessBlocked.value || recoveringThumbnails.value) return
  recoveringThumbnails.value = true
  try {
    await Promise.all(
      entries.value
        .filter((entry) => failedThumbnails.value.has(entry.key))
        .map((entry) => imagePath(entry, generation, epoch.value)),
    )
  } finally {
    recoveringThumbnails.value = false
  }
}
function previewDraft(selection?: GuideEditorSelection) {
  if (!visible || hiddenSnapshots.value || !signedIn.value) return
  const draft = input()
  if (uploadsUnresolved.value || imageEdit.value) {
    note('请先完成或取消当前选图、上传与插图。', 'warning')
    return
  }
  const problem = checkGuideDraft(draft.title, draft.body, draft.image_ids)
  if (problem) {
    selectIssue(problem)
    return
  }
  previewOffset = pageOffset
  previewSelection = selection
  preview.value = true
  void uni.pageScrollTo({ scrollTop: 0, duration: 0 })
}
function closePreview() {
  preview.value = false
  void nextTick(() => {
    void uni.pageScrollTo({ scrollTop: previewOffset, duration: 0 })
    blockEditor.value?.restore(previewSelection)
  })
}
function windowDescription(saved: GuideRecoveryRecord) {
  const stage = saved.pending
    ? { save: '待核实保存', submit: '待核实送审', withdraw: '待核实撤回', delete: '待核实删除' }[
        saved.pending.action
      ]
    : '本地编辑'
  return (
    (saved.title || '未命名攻略') +
    ' · ' +
    (saved.base ? '版本 ' + saved.base : '新稿') +
    ' · ' +
    stage +
    ' · ' +
    new Date(saved.time).toLocaleString()
  )
}

watch(
  epoch,
  () => {
    generation++
    if (windowId && owner.value) releaseGuideRecovery(owner.value, windowId)
    unavailable()
    owner.value = ''
    windowId = ''
    windowReady = false
    baseline = undefined
    confirmed = undefined
    clearAfterConfirmation = false
    activeSaveIntent = undefined
    busy.value = false
    reading.value = false
    choosing.value = false
    uploadBatches.value = 0
    mutating.value = false
    titleActive = false
    recoveryChoices.value = []
    failedThumbnails.value.clear()
    missingSnapshots.value = {}
    storageError.value = ''
    error.value = '请核对登录身份后恢复攻略。'
    if (visible && signedIn.value) void nextTick(openWindow)
  },
  { flush: 'sync' },
)
onLoad((query) => {
  id.value = query?.id || ''
})
onShow(() => {
  visible = true
  void policy.refresh()
  if (!windowReady) void openWindow()
  else if (queuedImageRead) void drainImageRead()
  else if (conflict.value && !remote.value && !pending.value) void load(true)
  else if (item.value?.status === 'pending' && !item.value.submission_snapshot) void load()
  schedulePoll()
})
onHide(() => {
  visible = false
  settleImpact?.(false)
  foreground++
  activeSaveIntent = undefined
  if (dirty.value || pending.value) persist()
  schedulePoll()
})
onUnload(() => {
  visible = false
  settleImpact?.(false)
  foreground++
  if (dirty.value || pending.value) persist()
  if (windowId && owner.value) releaseGuideRecovery(owner.value, windowId)
  generation++
  schedulePoll()
})
onPageScroll(({ scrollTop }) => {
  pageOffset = scrollTop
})
onPullDownRefresh(async () => {
  try {
    if (hiddenSnapshots.value || (!pending.value && (id.value || !windowReady))) await reload()
    else schedulePoll()
  } finally {
    uni.stopPullDownRefresh()
  }
})
</script>
<template>
  <AppPage responsive-padding>
    <view class="guide-editor-header">
      <view class="guide-editor-heading">
        <text class="guide-editor-title" role="heading">{{ editorHeading }}</text>
        <view v-if="item && !accessBlocked && !hiddenSnapshots" class="editor-version">
          <GuideAuthorStatus :visible="item.public_visible" :status="item.status" />
          <text v-if="item.status !== 'published'" class="ui-meta">{{
            item.public_revision
              ? item.public_visible === true
                ? '原版本仍可阅读'
                : item.public_visible === false
                  ? '原版本暂不可见'
                  : '原版本状态待确认'
              : '首稿'
          }}</text>
        </view>
      </view>
      <view class="guide-editor-icon" aria-hidden="true"><AppIcon name="book" :size="38" /></view>
    </view>
    <view v-if="!signedIn" class="ui-section editor-login">
      <LoginLink primary>登录后编辑攻略</LoginLink>
    </view>
    <view v-else-if="recoveryChoices.length && !windowReady" class="ui-section editor-panel">
      <text class="editor-section-title">恢复本机编辑</text>
      <button
        v-for="saved in recoveryChoices"
        :key="saved.window"
        class="ui-button"
        :disabled="reading"
        :loading="isPageActionPending('guide-restore-' + saved.window)"
        @click="runPageAction(() => restoreLocal(saved), 'guide-restore-' + saved.window)"
      >
        {{ windowDescription(saved) }}
      </button>
      <button
        class="ui-button"
        :disabled="reading"
        :loading="isPageActionPending('guide-new-window')"
        @click="runPageAction(startWindow, 'guide-new-window')"
      >
        打开新的编辑窗口
      </button>
    </view>
    <view v-else-if="revisionRead && !accessBlocked" class="guide-editor">
      <view v-if="conflict && !hiddenSnapshots" class="ui-section editor-panel">
        <text class="editor-section-title">比较本地与服务端稿件</text>
        <text class="ui-copy">本地稿 · {{ title || '未命名攻略' }}</text>
        <text class="ui-meta">{{ guideExcerpt(previewBlocks) }} · {{ entries.length }} 张配图</text>
        <GuideBody
          v-if="!hiddenSnapshots"
          :blocks="previewBlocks"
          :image-ids="imageIds"
          :images="images"
          :version="baseline || 0"
          :scope="{ kind: 'owner' }"
          :local-paths="imagePaths"
          detached
          identify
        />
        <template v-if="remote">
          <text class="ui-copy"
            >服务端版本 {{ remote.version }} · {{ remote.title || '未命名攻略' }}</text
          >
          <text class="ui-meta"
            >{{ guideCategoryLabel(remote.category) }} · {{ remote.image_ids.length }} 张配图</text
          >
          <GuideBody
            :blocks="remote.body_blocks"
            :image-ids="remote.image_ids"
            :images="remote.images"
            :version="remote.version"
            :scope="{ kind: 'owner' }"
            detached
            identify
          />
          <button
            class="ui-button"
            :loading="isPageActionPending('guide-choose-remote')"
            @click="runPageAction(() => chooseRemote(true), 'guide-choose-remote')"
          >
            采用服务端稿件
          </button>
          <button
            v-if="remote.can_edit"
            class="ui-button"
            :loading="isPageActionPending('guide-keep-local')"
            @click="runPageAction(() => chooseRemote(false), 'guide-keep-local')"
          >
            保留本地，在最新版本上编辑
          </button>
        </template>
      </view>
      <view
        v-if="item?.rejection_reason && !hiddenSnapshots"
        class="editor-review-note is-rejected"
      >
        <text class="editor-note-label">驳回原因</text>
        <text>{{ item.rejection_reason }}</text>
      </view>
      <navigator
        v-if="needsVerification && item?.status !== 'pending' && !hiddenSnapshots"
        class="editor-review-note editor-verification"
        url="/pages/verification/index"
      >
        <text>完成学生认证后可提交审核</text>
        <text aria-hidden="true">›</text>
      </navigator>

      <GuideReviewVersions
        v-if="item?.status === 'pending' && !conflict"
        :key="item.attempt_id || item.version"
        :submitted="hiddenSnapshots ? undefined : item.submission_snapshot"
        :published="hiddenSnapshots ? undefined : item.public_snapshot"
        :public-visible="item.public_visible"
        :reading="reading"
        :missing="missingSnapshots"
        @reload="reload"
        @invalidated="imageInvalidated"
      />
      <template v-else-if="!conflict && !hiddenSnapshots">
        <view v-show="!preview" class="ui-section editor-panel">
          <text class="editor-section-title" role="heading">攻略内容</text>
          <view class="editor-field">
            <text class="editor-label">标题</text>
            <input
              :value="title"
              class="ui-input editor-title-field"
              placeholder="给攻略写个标题"
              aria-label="攻略标题"
              :disabled="!editingAllowed"
              :maxlength="-1"
              @focus="titleActive = true"
              @input="setTitle($event)"
              @blur="setTitle($event, true)"
            />
          </view>
          <view class="editor-field editor-category-field">
            <text class="editor-label">分类</text>
            <picker
              class="editor-category-picker"
              :range="guideCategories"
              range-key="label"
              :value="categoryIndex"
              :disabled="!editingAllowed"
              @change="setCategory"
            >
              <view class="ui-picker editor-category">
                <text class="editor-category-value">{{ guideCategoryLabel(category) }}</text>
                <text class="editor-category-arrow" aria-hidden="true">▾</text>
              </view>
            </picker>
          </view>
          <view class="editor-field">
            <view class="editor-body-heading">
              <text class="editor-label">正文</text>
              <button
                class="ui-button editor-preview-action"
                @touchstart="blockEditor?.capture()"
                @click="blockEditor?.preview()"
              >
                预览
              </button>
            </view>
            <GuideBlockEditor
              ref="blockEditor"
              :rows="rows"
              :paths="imagePaths"
              :disabled="!editingAllowed || !!imageEdit"
              :undoable="!!undo.length"
              :redoable="!!redo.length"
              :issue-index="issue?.block_index"
              @change="editRows"
              @insert="beginInsert"
              @replace="beginReplace"
              @remove="removePosition"
              @range="replaceRange"
              @preview="previewDraft"
              @undo="restoreHistory()"
              @redo="restoreHistory(true)"
            />
          </view>
        </view>

        <view v-if="preview" class="ui-section editor-panel">
          <button class="ui-button" @click="closePreview">返回编辑</button>
          <text class="editor-preview-category">{{ guideCategoryLabel(category) }}</text>
          <text class="editor-preview-title" role="heading">{{ title || '未命名攻略' }}</text>
          <GuideBody
            :blocks="previewBlocks"
            :image-ids="imageIds"
            :images="images"
            :version="baseline || 0"
            :scope="{ kind: 'owner' }"
            :local-paths="imagePaths"
            :missing="missingSnapshots.editor"
            identify
            @invalidated="(image) => imageInvalidated('editor', image)"
          />
        </view>
        <view v-show="!preview" class="ui-section editor-panel">
          <view v-if="imageEdit" id="guide-insertion" class="editor-insertion">
            <text class="editor-section-title">{{
              imageEdit.replacing ? '更换当前插图' : '为当前位置选择配图'
            }}</text>
            <text class="ui-meta">选择下方的本篇配图，也可先添加新图。</text>
            <button class="ui-button" :disabled="mutating" @click="stopImageEdit()">
              取消{{ imageEdit.replacing ? '更换' : '插图' }}
            </button>
          </view>
          <view class="editor-images-heading">
            <view class="editor-images-title">
              <text class="editor-section-title" role="heading">配图</text>
              <text class="ui-meta">首张图片作为封面</text>
            </view>
            <text class="ui-meta editor-image-count">{{ entries.length }} / 10</text>
          </view>
          <view
            v-for="(entry, index) in entries"
            :id="'guide-image-' + index"
            :key="entry.key"
            class="guide-image-row"
            :class="{ 'image-issue': issue?.image_position === index }"
          >
            <image v-if="entry.path" :src="entry.path" mode="aspectFill" />
            <view v-else class="editor-image-placeholder" aria-hidden="true">
              <AppIcon name="book" :size="36" />
            </view>
            <view class="guide-image-steps">
              <text class="guide-image-label">{{
                index === 0 ? '封面' : '第 ' + (index + 1) + ' 张'
              }}</text>
              <text v-if="entry.media" class="ui-meta">{{
                imageReferences[entry.media.id]
                  ? '正文引用 ' + imageReferences[entry.media.id] + ' 次'
                  : '仅在文末'
              }}</text>
              <text
                v-if="entry.uploading || entry.media?.status === 'scanning'"
                class="ui-meta editor-image-progress"
                >处理中…</text
              >
              <text
                v-if="
                  entry.error ||
                  entry.media?.status === 'rejected' ||
                  entry.media?.status === 'failed'
                "
                class="guide-image-error"
                >{{
                  entry.error ||
                  (entry.media?.status === 'failed'
                    ? '图片审核暂时失败，可重试。'
                    : '图片未通过检查')
                }}</text
              >
              <view class="image-actions">
                <button
                  v-if="imageEdit && entry.media"
                  class="ui-button"
                  :disabled="!editingAllowed || entry.uploading"
                  :loading="isPageActionPending('guide-insert-' + entry.key)"
                  @click="runPageAction(() => useImage(entry), 'guide-insert-' + entry.key)"
                >
                  {{ imageEdit.replacing ? '替换成此图' : '插入此处' }}
                </button>
                <button
                  class="ui-button"
                  :disabled="!editingAllowed || !!imageEdit || index === 0"
                  @click="moveImage(index, -1)"
                >
                  前移
                </button>
                <button
                  class="ui-button"
                  :disabled="!editingAllowed || !!imageEdit || index === entries.length - 1"
                  @click="moveImage(index, 1)"
                >
                  后移
                </button>
                <button
                  class="ui-button"
                  :disabled="
                    !editingAllowed || (!!imageEdit && !imageEdit.addedKeys.includes(entry.key))
                  "
                  :loading="isPageActionPending('guide-remove-' + entry.key)"
                  @click="runPageAction(() => removeImage(entry), 'guide-remove-' + entry.key)"
                >
                  移除
                </button>
                <button
                  v-if="entry.error || entry.media?.status === 'failed'"
                  class="ui-button"
                  :disabled="!editingAllowed"
                  :loading="isPageActionPending('guide-retry-image-' + entry.key)"
                  @click="
                    runPageAction(
                      () => (entry.path || entry.media ? upload(entry) : choose(entry)),
                      'guide-retry-image-' + entry.key,
                    )
                  "
                >
                  {{ entry.path || entry.media ? '重试' : '重新选图' }}
                </button>
              </view>
            </view>
          </view>
          <button
            class="ui-button editor-add-image"
            :disabled="!editingAllowed || choosing || entries.length >= 10"
            :loading="isPageActionPending('guide-image-select')"
            @click="runPageAction(choose, 'guide-image-select')"
          >
            <AppIcon name="plus" :size="30" />
            <text class="editor-add-image-label">添加图片</text>
          </button>
        </view>
      </template>

      <view v-if="!preview && !hiddenSnapshots" class="editor-footer">
        <text v-if="uploadsUnresolved || imageEdit" class="ui-meta"
          >请处理选图、上传或插图后再保存。</text
        >
        <view v-if="!pending && !conflict && item?.status !== 'pending'" class="editor-actions">
          <button
            class="ui-button editor-save"
            :disabled="!editingAllowed || uploadsUnresolved || !!imageEdit"
            :loading="isPageActionPending('guide-save')"
            @click="runPageAction(() => save(), 'guide-save')"
          >
            保存草稿
          </button>
          <button
            class="ui-button ui-button-primary editor-submit"
            :disabled="!editingAllowed || uploadsUnresolved || !!imageEdit"
            :loading="isPageActionPending('guide-submit')"
            @click="runPageAction(() => save(true), 'guide-submit')"
          >
            提交审核
          </button>
        </view>
        <button
          v-if="!pending && !conflict && item?.status === 'pending'"
          class="ui-button"
          :disabled="busy || reading"
          :loading="isPageActionPending('guide-withdraw')"
          @click="runPageAction(withdraw, 'guide-withdraw')"
        >
          {{ item.public_revision ? '撤回改稿' : '撤回首稿' }}
        </button>
        <button
          v-if="item && !pending && !conflict"
          class="ui-button editor-delete"
          :disabled="busy || reading"
          :loading="isPageActionPending('guide-delete')"
          @click="runPageAction(remove, 'guide-delete')"
        >
          删除整篇
        </button>
        <button
          v-if="dirty && !pending"
          class="ui-button"
          :disabled="busy || reading"
          :loading="isPageActionPending('guide-discard-local')"
          @click="runPageAction(discardLocal, 'guide-discard-local')"
        >
          放弃此窗口编辑
        </button>
      </view>
    </view>
    <button
      v-if="pending && signedIn && owner && !accessBlocked && !preview"
      class="ui-button ui-button-primary"
      :disabled="busy || reading"
      :loading="isPageActionPending('guide-retry')"
      @click="runPageAction(execute, 'guide-retry')"
    >
      {{
        pending.action === 'submit'
          ? '重试并核实送审'
          : pending.action === 'save'
            ? '重试并核实保存'
            : pending.action === 'withdraw'
              ? '重试并核实撤回'
              : '重试并核实删除'
      }}
    </button>
    <view v-if="impact.length && !hiddenSnapshots" class="editor-impact-overlay">
      <view class="ui-section editor-panel editor-impact" role="dialog" aria-label="处理配图">
        <text class="editor-section-title">处理失去引用的配图</text>
        <scroll-view class="editor-impact-list" scroll-y>
          <view v-for="target in impact" :key="target.id" class="editor-impact-item">
            <text class="ui-meta">{{ imageImpact(target.id) }}</text>
            <view class="editor-actions">
              <button
                class="ui-button"
                :class="{ 'ui-button-primary': !target.remove }"
                @click="target.remove = false"
              >
                保留在文末
              </button>
              <button
                class="ui-button"
                :class="{ 'ui-button-primary': target.remove }"
                @click="target.remove = true"
              >
                从本稿删除
              </button>
            </view>
          </view>
        </scroll-view>
        <text class="ui-meta">{{ impactCover }}</text>
        <view class="editor-actions">
          <button class="ui-button" @click="settleImpact?.(false)">取消</button>
          <button class="ui-button ui-button-primary" @click="settleImpact?.(true)">
            确认修改
          </button>
        </view>
      </view>
    </view>
    <text v-if="reading && !revisionRead" class="ui-state">正在读取攻略…</text>
    <AppNotice :message="storageError" kind="error" />
    <AppNotice :message="error" :kind="pending ? 'uncertain' : 'error'" />
    <navigator
      v-if="storageError && recoveryDamaged && !windowReady && owner"
      class="ui-button"
      url="/pages/guides/mine"
      >到我的攻略核对</navigator
    >
    <AutomaticRead
      scope="guide-draft"
      :enabled="!!(storageError && !windowReady && !recoveryDamaged && signedIn)"
      :busy="reading || busy"
      @read="openWindow()"
    />
    <AutomaticRead
      scope="guide"
      :enabled="
        !!(!storageError && error && (hiddenSnapshots || (!pending && (conflict || !revisionRead))))
      "
      :busy="!!(reading || busy)"
      @read="reload()"
    /><button
      v-if="storageError && windowReady"
      class="ui-button"
      :disabled="reading || busy"
      :loading="isPageActionPending('guide-reload')"
      @click="runPageAction(reload, 'guide-reload')"
    >
      {{ cleanupFailed ? '重试清理本机副本' : '重试保存本机副本' }}
    </button>
    <AutomaticRead
      scope="guide-editor-thumbs"
      :enabled="hasFailedThumbnails && !hiddenSnapshots && !accessBlocked"
      :busy="reading || busy || recoveringThumbnails || choosing"
      @read="recoverThumbnails()"
    />
  </AppPage>
</template>

<style scoped>
.editor-impact-overlay {
  position: fixed;
  z-index: 20;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 28rpx;
  background: rgb(0 0 0 / 40%);
}
.editor-impact {
  width: min(100%, 640rpx);
  box-sizing: border-box;
  background: var(--theme-surface);
}
.editor-impact-list {
  max-height: 48vh;
}
.editor-impact-item {
  display: grid;
  gap: 14rpx;
  padding: 16rpx 0;
}
.editor-field {
  grid-template-columns: minmax(0, 1fr);
}
.editor-body-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.page .editor-preview-action {
  width: auto;
  min-height: 44px;
  margin: 0;
}

.editor-preview-title {
  color: var(--theme-ink);
  font-size: 44rpx;
  line-height: 1.3;
  overflow-wrap: anywhere;
}
.editor-preview-category {
  color: var(--theme-teal);
}
.editor-insertion {
  display: grid;
  padding: 16rpx;
  gap: 10rpx;
  border-radius: 16rpx;
  background: var(--theme-mint);
}
.image-issue {
  outline: 2rpx solid var(--theme-danger);
}

.guide-editor-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
  margin-bottom: 16rpx;
  padding: 18rpx 22rpx;
  border: 1rpx solid var(--theme-line);
  border-radius: 24rpx;
  background: var(--theme-surface);
}
.guide-editor-heading,
.guide-editor,
.editor-panel,
.editor-field,
.editor-footer,
.guide-image-steps {
  display: grid;
  min-width: 0;
}
.guide-editor-heading {
  gap: 8rpx;
}
.editor-field {
  gap: 8rpx;
}
.page .guide-editor-title {
  margin: 0;
  color: var(--theme-ink);
  font-size: 36rpx;
  font-weight: 700;
  line-height: 1.25;
  overflow-wrap: anywhere;
}
.guide-editor-icon {
  display: grid;
  flex-shrink: 0;
  width: 64rpx;
  height: 64rpx;
  place-items: center;
  border-radius: 18rpx;
  background: var(--theme-mint);
}
.editor-version,
.editor-images-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8rpx 12rpx;
}
.editor-images-heading {
  justify-content: space-between;
}
.guide-editor,
.editor-footer {
  gap: 14rpx;
}
.page .editor-panel,
.page .editor-login {
  margin: 0;
  padding: 20rpx;
  border: 1rpx solid var(--theme-line);
  border-radius: 24rpx;
}
.page .editor-panel {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 18rpx;
}
.page .editor-section-title {
  margin: 0;
  color: var(--theme-ink);
  font-size: 30rpx;
  font-weight: 700;
  line-height: 1.4;
}
.editor-review-note {
  display: grid;
  gap: 6rpx;
  padding: 16rpx 22rpx;
  border-radius: 18rpx;
  color: var(--theme-warning-ink);
  background: var(--theme-warning);
  font-size: 26rpx;
  line-height: 1.5;
  overflow-wrap: anywhere;
  word-break: break-word;
}
.editor-review-note.is-rejected {
  color: var(--theme-danger);
  background: var(--theme-peach);
}
.editor-note-label,
.editor-label,
.guide-image-label {
  font-weight: 700;
}
.page .editor-label {
  margin: 0;
  color: var(--theme-ink);
  font-size: 26rpx;
  line-height: 1.4;
}
.page .editor-title-field {
  padding: 0 18rpx;
}
.editor-category-field {
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 20rpx;
}
.page .editor-category-picker {
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
}
.editor-verification,
.page .editor-category {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
}
.editor-verification {
  min-height: 44px;
}
.page .editor-category {
  min-height: 40px;
  padding: 8rpx 18rpx;
}
.page .editor-category-value,
.page .editor-category-arrow {
  margin: 0;
}
.page .editor-category-arrow {
  color: var(--theme-muted);
  font-size: 24rpx;
}
.page .guide-body {
  min-height: 230rpx;
  padding: 16rpx 18rpx;
}
.editor-images-title {
  display: grid;
  gap: 4rpx;
  min-width: 0;
}
.page .editor-image-count {
  flex: 0 0 auto;
  margin: 0;
  padding: 4rpx 12rpx;
  border-radius: 999rpx;
  color: var(--theme-teal);
  background: var(--theme-mint);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.guide-image-row {
  display: flex;
  gap: 14rpx;
  align-items: flex-start;
  min-width: 0;
  padding: 14rpx;
  border: 1rpx solid var(--theme-line);
  border-radius: 18rpx;
}
.guide-image-row image,
.editor-image-placeholder {
  flex: 0 0 104rpx;
  width: 104rpx;
  height: 104rpx;
  border-radius: 14rpx;
}
.editor-image-placeholder {
  display: grid;
  place-items: center;
  background: var(--theme-mint);
}
.guide-image-steps {
  flex: 1;
  gap: 8rpx;
}
.page .guide-image-label,
.page .guide-image-error {
  margin: 0;
  font-size: 24rpx;
  line-height: 1.5;
}
.page .guide-image-error {
  color: var(--theme-danger);
  overflow-wrap: anywhere;
}
.page .editor-image-progress {
  color: var(--theme-teal);
}
.image-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8rpx;
}
.page .image-actions button {
  width: auto;
  min-height: 36px;
  margin: 0;
  padding: 8rpx 12rpx;
  font-size: 24rpx;
  white-space: nowrap;
}
.editor-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12rpx;
}
.page .editor-add-image {
  gap: 10rpx;
  min-height: 44px;
  border-style: dashed;
  color: var(--theme-teal);
  background: var(--theme-canvas);
}
.page .editor-add-image-label {
  margin: 0;
}
.page .editor-actions button,
.page .editor-footer > button {
  min-height: 44px;
  margin: 0;
  padding-inline: 14rpx;
}
.page .editor-actions .editor-save,
.page .editor-actions .editor-submit {
  font-weight: 650;
}
.page .editor-footer .editor-delete {
  justify-self: start;
  width: auto;
  border-color: transparent;
  color: var(--theme-danger);
  background: transparent;
  font-size: 24rpx;
}
</style>
