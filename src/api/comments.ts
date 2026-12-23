import { request, RequestError } from '@/utils/request'
import type { ModuleConfig, NicknameState, Tags } from '@/types/whispers'

export type Domain = 'wish' | 'whisper' | 'guide'
export type Capabilities = Record<
  Domain,
  { read: number; write: number; min_write: number; reconcile: number }
>
export type Candidates = {
  profile_version: number
  profile_nickname?: string
  hide_identity_tags: boolean
  avatar_url?: string
  profile_tags?: Tags
  grade_dictionary: ModuleConfig['grade_dictionary']
  anonymous: { state: string; label?: string }
  semi: { state: string }
  named: { state: string; active?: NicknameState['active'] }
}
export const commentCapabilities = () =>
  request<Capabilities>({ url: '/me/comment-capabilities', silent: true })
export const commentIdentities = () =>
  request<Candidates>({ url: '/me/comment-identities', silent: true })
export const ownWishComment = (id: string) =>
  request<import('@/types/interactions').WishComment>({
    url: '/me/wish-comments/' + encodeURIComponent(id),
    silent: true,
  })

export const historyLabels = {
  all: '全部',
  wish: '心愿',
  whisper: '悄悄话',
  guide: '攻略',
  course: '课程短评',
  offering: '授课体验',
} as const
export const historyStatuses = {
  pending: '待审核',
  published: '已公开',
  rejected: '未通过',
  withdrawn: '已撤回',
  removed: '已下架',
  unavailable: '当前不可见',
} as const
export type HistoryFilter = keyof typeof historyLabels
type HistorySource = Exclude<HistoryFilter, 'all'>
export type HistoryRow = {
  source: HistorySource
  id: string
  kind: 'comment' | 'reply' | 'supplement'
  submitted_at: string
  version: number
  status: keyof typeof historyStatuses
  body: string
  reason: string
  target: {
    id: string
    title: string
    task_box_entry_id?: string
    root_id?: string
    reply_to_id?: string
    offering_id?: string
    teacher_name?: string
    college_name?: string
    content_version?: number
  } | null
  allowed_actions: ('locate' | 'edit' | 'withdraw' | 'resubmit')[]
}
type HistoryPage = {
  items: HistoryRow[]
  next_cursor: string | null
  sources: Partial<Record<HistorySource, 'ok' | 'disabled' | 'forbidden' | 'unavailable'>>
}
const validId = (s: unknown) =>
  typeof s === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(s)
const sources = (Object.keys(historyLabels) as HistoryFilter[]).filter(
  (s): s is HistorySource => s !== 'all',
)
function validHistoryItem(row: HistoryRow, page: HistoryPage, filter: HistoryFilter) {
  if (
    !row ||
    !sources.includes(row.source) ||
    page.sources[row.source] !== 'ok' ||
    (filter !== 'all' && filter !== row.source) ||
    !validId(row.id) ||
    !Number.isSafeInteger(row.version) ||
    row.version <= 0 ||
    !['comment', 'reply', 'supplement'].includes(row.kind) ||
    !Object.keys(historyStatuses).includes(row.status) ||
    typeof row.body !== 'string' ||
    typeof row.reason !== 'string' ||
    typeof row.submitted_at !== 'string' ||
    !Number.isFinite(Date.parse(row.submitted_at)) ||
    !Array.isArray(row.allowed_actions) ||
    row.allowed_actions.some((v) => !['locate', 'edit', 'withdraw', 'resubmit'].includes(v))
  )
    return false
  const t = row.target
  if (t?.task_box_entry_id !== undefined) {
    return (
      row.source === 'wish' &&
      row.status === 'published' &&
      ['comment', 'reply'].includes(row.kind) &&
      validId(t.task_box_entry_id) &&
      validId(t.id) &&
      typeof t.title === 'string' &&
      !!t.title.trim() &&
      !!row.body.trim() &&
      row.allowed_actions.length === 1 &&
      row.allowed_actions[0] === 'locate'
    )
  }
  return (
    t === null ||
    (!!t &&
      validId(t.id) &&
      typeof t.title === 'string' &&
      !!t.title &&
      (!['wish', 'whisper'].includes(row.source) ||
        !row.allowed_actions.includes('locate') ||
        !!t.content_version) &&
      [t.root_id, t.reply_to_id, t.offering_id].every((id) => id === undefined || validId(id)) &&
      [t.teacher_name, t.college_name].every((s) => s === undefined || typeof s === 'string') &&
      (t.content_version === undefined ||
        (Number.isSafeInteger(t.content_version) && t.content_version > 0)) &&
      (row.source !== 'offering' || validId(t.offering_id)))
  )
}
export async function getCommentHistory(
  source: HistoryFilter = 'all',
  cursor?: string,
  limit = 20,
) {
  if (
    !Object.keys(historyLabels).includes(source) ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 50
  )
    throw new RequestError('请重新选择评论来源。', -2)
  const page = await request<HistoryPage>({
    url:
      `/me/comment-history?source=${source}&limit=${limit}` +
      (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
    silent: true,
  })
  const expected = source === 'all' ? sources : [source]
  if (
    !page?.sources ||
    !expected.every((s) =>
      ['ok', 'disabled', 'forbidden', 'unavailable'].includes(page.sources[s] ?? ''),
    ) ||
    (page.next_cursor !== null &&
      (!page.next_cursor || typeof page.next_cursor !== 'string' || page.next_cursor === cursor)) ||
    !Array.isArray(page.items) ||
    page.items.length > limit ||
    !page.items.every((row) => validHistoryItem(row, page, source))
  )
    throw new RequestError('评论记录不完整。', -3)
  return page
}

// 同一门课可有多次独立的驳回。需要重提旧记录时重新核对本人历史，不把最新摘要当作原文。
export async function rejectedLearningComment(
  source: 'course' | 'offering',
  id: string,
  courseId: string,
  offeringId: string,
  active: () => boolean,
) {
  if (!validId(id)) return null
  let cursor: string | undefined
  const seen = new Set<string>()
  do {
    const page = await getCommentHistory(source, cursor, 50)
    if (!active() || page.sources[source] !== 'ok') return null
    const row = page.items.find((item) => item.id === id)
    if (row) {
      if (
        row.status !== 'rejected' ||
        row.target?.id !== courseId ||
        (source === 'offering' && row.target.offering_id !== offeringId) ||
        !row.allowed_actions.includes('resubmit')
      )
        return null
      return {
        id: row.id,
        body: row.body,
        status: 'rejected' as const,
        reason: row.reason,
        version: row.version,
      }
    }
    cursor = page.next_cursor || undefined
    if (cursor && seen.has(cursor)) throw new RequestError('评论历史位置已变化。', -3)
    if (cursor) seen.add(cursor)
  } while (cursor && active())
  return null
}
