import { request } from '@/utils/request'
import type { GuideBlock, GuideIssue } from '@/utils/guide-markdown'

export const guideCategories = [
  { value: 'life', label: '生活' },
  { value: 'competition', label: '比赛' },
  { value: 'innovation', label: '大创' },
  { value: 'food', label: '美食' },
  { value: 'travel', label: '旅游' },
  { value: 'other', label: '其他' },
] as const
export type GuideCategory = (typeof guideCategories)[number]['value']
export type GuideImage = {
  id: string
  thumbnail_url?: string
  preview_url?: string
  original_url?: string
  status?: 'scanning' | 'ready' | 'approved' | 'rejected' | 'failed'
}
export type GuideCard = {
  first_published_at?: string
  id: string
  public_revision: string | number
  title: string
  category: GuideCategory
  cover?: GuideImage | null
  author: { label: string }
  author_unverified: boolean
  revision_pending?: boolean
  total_heat: number
}
export type GuideDetail = GuideCard & {
  body_blocks: GuideBlock[]
  image_ids: string[]
  images: GuideImage[]
  like_count: number
  favorite_count: number
  comment_count: number
  liked: boolean
  favorited: boolean
  can_comment?: boolean
}
export type GuideDraft = {
  title: string
  body: string
  category: GuideCategory
  image_ids: string[]
}
export type GuideVersionSnapshot = GuideDraft & {
  body_blocks: GuideBlock[]
  revision: number
  images: GuideImage[]
}
export type MyGuide = Omit<GuideDraft, 'body'> & {
  id: string
  version: number
  status: 'draft' | 'pending' | 'published' | 'rejected' | 'withdrawn'
  attempt_id?: string | null
  submissions_paused?: boolean
  command_attempt?: { id: string; status: string; automatic?: boolean }
  rejection_reason?: string | null
  public_revision?: number | string | null
  public_snapshot?: GuideVersionSnapshot | null
  submission_snapshot?: GuideVersionSnapshot | null
  public_visible?: boolean
  can_submit: boolean
  submit_blockers: GuideIssue[]
  can_edit?: boolean
  can_withdraw?: boolean
  can_delete?: boolean
  images: GuideImage[]
}
export type MyGuideListItem = MyGuide & { excerpt: string }
export type GuideWriteReceipt = MyGuide & { body: string }
export type GuideSaveReceipt = GuideWriteReceipt & { saved_version: number }
export type MyGuideDetail = GuideWriteReceipt & { body_blocks: GuideBlock[] }
export type GuideDeleteReceipt = { id: string; version: number; status: 'deleted' }
export type GuideComment = {
  avatar_url?: string
  tombstone?: boolean
  id: string
  root_id?: string | null
  body: string | null
  author: { label: string }
  author_unverified: boolean
  reply_to_label?: string
  created_at: string
  reply_count?: number
  can_withdraw?: boolean
  status?: string
}
export type GuideCommentInput = { body: string; reply_to_comment_id?: string }
export type GuideCommentReceipt = {
  command_outcome?: 'not_accepted'
  id: string
  status: string
  root_id?: string
}
export type GuidePage<T> = { items: T[]; next_cursor?: string | null }

export function guideCategoryLabel(category: GuideCategory) {
  return guideCategories.find((item) => item.value === category)?.label ?? '其他'
}
export const myGuideStatus = {
  draft: '草稿',
  pending: '审核中',
  published: '已公开',
  rejected: '未通过审核',
  withdrawn: '已撤回',
} as const

const path = (id: string) => '/guides/' + encodeURIComponent(id)
const mine = (id: string) => '/me' + path(id)
const comments = (id: string) => path(id) + '/comments'
const encodeQuery = (parts: Record<string, string | number | null | undefined>) =>
  Object.entries(parts)
    .flatMap(([key, value]) => (value ? [key + '=' + encodeURIComponent(value)] : []))
    .join('&')
const read = <T>(url: string, publicRead = true) => request<T>({ url, publicRead, silent: true })
const command = <T>(url: string, method: 'POST' | 'PUT' | 'DELETE', key: string, data?: object) =>
  request<T>({ url, method, data, header: { 'Idempotency-Key': key }, silent: true })

export function listGuides(category?: GuideCategory | '', cursor?: string, keyword?: string) {
  return read<GuidePage<GuideCard>>(
    '/guides?' + encodeQuery({ category, cursor, keyword: keyword?.trim(), limit: 20 }),
    false,
  )
}
export const recommendedGuides = () => read<GuidePage<GuideCard>>('/guides/recommendations')
export const getGuide = (id: string, anonymous = false) =>
  request<GuideDetail>({
    url: path(id),
    publicRead: true,
    ...(anonymous ? { auth: false } : {}),
    silent: true,
  })
export const listMyGuides = (cursor?: string) =>
  read<GuidePage<MyGuideListItem>>('/me/guides?' + encodeQuery({ cursor, limit: 20 }), false)
export const getMyGuide = (id: string) => read<MyGuideDetail>(mine(id), false)
export function saveGuide(id: string, version: number | undefined, input: GuideDraft, key: string) {
  return command<GuideSaveReceipt>(
    id ? mine(id) + '/draft' : '/me/guides',
    id ? 'PUT' : 'POST',
    key,
    {
      ...input,
      ...(version !== undefined ? { expected_version: version } : {}),
    },
  )
}
export const submitGuide = (id: string, version: number, key: string) =>
  command<GuideWriteReceipt>(mine(id) + '/submissions', 'POST', key, { expected_version: version })
export const withdrawGuide = (id: string, attempt: string, version: number, key: string) =>
  command<GuideWriteReceipt>(
    mine(id) + '/submissions/' + encodeURIComponent(attempt) + '/withdraw',
    'POST',
    key,
    {
      expected_version: version,
    },
  )
export const deleteGuide = (id: string, version: number, key: string) =>
  command<GuideDeleteReceipt>(mine(id), 'DELETE', key, { expected_version: version })
export const uploadGuideImage = (filePath: string, key: string) =>
  request<GuideImage>({
    url: '/guide-images',
    method: 'POST',
    filePath,
    timeout: 120000,
    header: { 'Idempotency-Key': key },
    silent: true,
  })
export const getGuideImage = (id: string) =>
  read<GuideImage>('/guide-images/' + encodeURIComponent(id), false)
export const retryGuideImage = (id: string) =>
  request<GuideImage>({
    url: '/guide-images/' + encodeURIComponent(id) + '/retry',
    method: 'POST',
    silent: true,
  })
export const setGuideLike = (id: string, liked: boolean, key: string) =>
  command<{ liked: boolean }>(path(id) + '/likes/me', liked ? 'PUT' : 'DELETE', key)
export const listGuideComments = (id: string, cursor?: string) =>
  read<GuidePage<GuideComment>>(comments(id) + '?' + encodeQuery({ cursor, limit: 20 }))
export const listGuideReplies = (id: string, root: string, cursor?: string) =>
  read<GuidePage<GuideComment>>(
    comments(id) +
      '/' +
      encodeURIComponent(root) +
      '/replies?' +
      encodeQuery({ cursor, limit: 20 }),
  )
export const createGuideComment = (
  id: string,
  data: GuideCommentInput,
  key: string,
  reconcile = false,
  legacyComment = false,
) =>
  reconcile
    ? request<GuideCommentReceipt>({
        url: comments(id),
        method: 'POST',
        header: { 'Idempotency-Key': key, 'X-Comment-Reconcile': '1' },
        data: { original_request: data },
        silent: true,
      })
    : request<GuideCommentReceipt>({
        url: comments(id),
        method: 'POST',
        header: { 'Idempotency-Key': key },
        data,
        silent: true,
        legacyComment,
      })
export const withdrawGuideComment = (id: string, commentId: string, key: string) =>
  command<void>(comments(id) + '/' + encodeURIComponent(commentId) + '/withdraw', 'POST', key)
