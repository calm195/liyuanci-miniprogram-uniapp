import { wishPayload } from '@/utils/task-box'
import { request } from '@/utils/request'
import type {
  WishFilters,
  WishWriteReceipt,
  WishInput,
  WishPage,
  WishPublicContent,
  WishResult,
  WishSupport,
} from '@/types/wish'
export const getWish = (id: string, trackView = false, silent = false) =>
  request<WishResult>({
    boxRead: 'compatible',
    url: `/wishes/${encodeURIComponent(id)}${trackView ? '?view=1' : ''}`,
    publicRead: true,
    silent,
  })

export function publicWishCard(content: WishPublicContent): WishResult {
  return {
    id: content.id,
    version: 0,
    current_state: 'published',
    allowed_actions: [],
    public: content,
  }
}

// 广场复核要求与列表同一公开投影。会话失效后由广场恢复游客首批。
export async function recheckPublicWishCard(id: string) {
  const card = await request<(WishResult & { projection?: string }) | null>({
    boxRead: 'compatible',
    url: `/wishes/${encodeURIComponent(id)}?projection=plaza`,
    silent: true,
  })
  if (
    card?.projection !== 'plaza' ||
    card.id !== id ||
    card.current_state !== 'published' ||
    card.public?.id !== id ||
    typeof card.public.body !== 'string' ||
    !card.public.body ||
    !Number.isSafeInteger(card.public.support_count) ||
    typeof card.public.supported !== 'boolean'
  ) {
    throw new Error('暂时无法确认公开心愿卡片')
  }
  return publicWishCard(card.public)
}

export const getOwnWish = (id: string) =>
  request<WishResult>({
    boxRead: 'compatible',
    url: `/me/wishes/${encodeURIComponent(id)}`,
    silent: true,
  })

// 分享只读取公开投影，避免作者或参与者会话返回自己的私有内容。
export const getPublicWish = (id: string, trackView = false) =>
  request<WishResult>({
    boxRead: 'compatible',
    url: `/wishes/${encodeURIComponent(id)}${trackView ? '?view=1' : ''}`,
    auth: false,
  })

export function setWishSupport(id: string, supported: boolean) {
  return request<WishSupport>({
    url: `/wishes/${encodeURIComponent(id)}/support`,
    method: supported ? 'PUT' : 'DELETE',
    silent: true,
  })
}

export type WishLifecycleAction = 'withdraw' | 'rollback' | 'complete' | 'exception-exit'
export function changeWishState(
  wish: Pick<WishResult, 'id' | 'version'>,
  action: WishLifecycleAction,
  key: string,
  rollback?: { target: 'matching' | 'published'; refresh_expiry: boolean },
) {
  if (action === 'rollback' && !rollback) throw new Error('请选择回退目标')
  return request<WishResult>({
    url: `/wishes/${encodeURIComponent(wish.id)}/${action}`,
    method: 'POST',
    data: { expected_version: wish.version, ...(action === 'rollback' ? rollback : {}) },
    header: { 'Idempotency-Key': key },
  })
}

function query(filters: WishFilters) {
  return Object.entries(filters)
    .filter(([, value]) => value !== undefined && value !== '')
    .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
    .join('&')
}
export async function listWishes(own: boolean, filters: WishFilters, retryAsGuest = true) {
  if (
    !own &&
    ((filters.task_box_event_id && (filters.task_box_category || filters.category)) ||
      (filters.task_box_category && filters.category !== 'task_box'))
  )
    throw new Error('请重新选择任务盒范围。')
  const search = query(
    own
      ? { state: filters.state, cursor: filters.cursor, limit: filters.limit }
      : {
          category: filters.category,
          task_box_event_id: filters.task_box_event_id,
          task_box_category: filters.task_box_category,
          keyword: filters.keyword?.trim(),
          sort: filters.sort,
          campus: filters.campus,
          cursor: filters.cursor,
          limit: filters.limit,
        },
  )
  if (own)
    return request<WishPage>({
      boxRead: 'compatible',
      url: `/me/wishes${search ? '?' + search : ''}`,
    })
  const page = await request<{ items: WishPublicContent[]; next_cursor: string | null }>({
    url: `/wishes${search ? '?' + search : ''}`,
    boxRead:
      filters.task_box_event_id || filters.category === 'task_box' ? 'required' : 'compatible',
    publicRead: retryAsGuest,
    ...(retryAsGuest ? {} : { silent: true }),
  })
  // 公开接口返回正文投影；转换仅供卡片展示，不赋予任何本人写入动作。
  return {
    ...page,
    items: page.items.map(publicWishCard),
  }
}
export function createWish(input: WishInput, key: string) {
  return request<WishWriteReceipt>({
    url: '/wishes',
    method: 'POST',
    data: wishPayload(input),
    header: { 'Idempotency-Key': key },
  })
}
export function updateWish(
  wish: WishResult,
  input: WishInput,
  refreshExpiry: boolean,
  key: string,
) {
  return request<WishWriteReceipt>({
    url: `/wishes/${encodeURIComponent(wish.id)}/content`,
    method: 'PUT',
    data:
      input.category === 'task_box'
        ? { ...wishPayload(input), expected_version: wish.version }
        : { ...wishPayload(input), refresh_expiry: refreshExpiry, expected_version: wish.version },
    header: { 'Idempotency-Key': key },
  })
}
export function submitWishReview(wish: WishResult | WishWriteReceipt, key: string) {
  return request<WishWriteReceipt>({
    url: `/wishes/${encodeURIComponent(wish.id)}/submit-review`,
    method: 'POST',
    data: {
      expected_version: wish.version,
      content_version: wish.content_version,
      publish_intent: true,
    },
    header: { 'Idempotency-Key': key },
  })
}
export function publishWish(wish: WishResult, key: string) {
  return request<WishResult>({
    url: `/wishes/${encodeURIComponent(wish.id)}/publish`,
    method: 'POST',
    data: { expected_version: wish.version },
    header: { 'Idempotency-Key': key },
  })
}
export function deleteWishDraft(wish: WishResult, key: string) {
  return request<void>({
    url: `/wishes/${encodeURIComponent(wish.id)}/draft`,
    method: 'DELETE',
    data: { expected_version: wish.version },
    header: { 'Idempotency-Key': key },
  })
}
