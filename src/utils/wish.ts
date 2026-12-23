import { dictionaryLabel } from '../features/dictionaries/catalog.ts'
import { categories, campuses, rewards, genders } from '../types/wish.ts'
import type { WishInput, WishPublicContent, WishResult, WishState } from '../types/wish.ts'

export function reviewLabel(state: WishState, stage?: string, phase?: string) {
  if (state === 'ready' && phase && phase !== 'collecting')
    return '审核已通过，活动已停收，尚未发布'
  if (state === 'pending_review') {
    switch (stage) {
      case 'media_pending':
        return '图片检测中'
      case 'processing':
        return '系统检测中'
      case 'human_required':
        return '待人工复核'
      case 'delayed':
        return '处理延迟，请勿重复提交'
      default:
        return '审核中'
    }
  }
  return wishStateLabels[state]
}
export function emptyWish(): WishInput {
  return {
    title: '',
    topics: [],
    title_topics: [],
    category: 'help',
    body: '',
    campus: 'any',
    reward_method: 'sincere_thanks',
    duration_days: 7,
  }
}
export function boxTag(tag?: string) {
  return '#' + (tag || '任务盒').trim().replace(/^[#＃]+/, '')
}
export function validateWish(input: WishInput): string {
  if (
    input.image_ids &&
    (input.image_ids.length > 3 || new Set(input.image_ids).size !== input.image_ids.length)
  )
    return '最多选择三张不同的照片'
  if (input.identity_mode && !['named', 'semi'].includes(input.identity_mode))
    return '请选择有效的身份展示方式'
  if (!input.title.trim()) return '请填写心愿标题'
  if (Array.from(input.title).length > 40) return '心愿标题不能超过 40 个字'
  const box = input.category === 'task_box'
  if (!box) {
    if (input.reward_method === 'custom' && !input.reward_text?.trim()) return '请填写报答方式'
    if (input.reward_method !== 'custom' && input.reward_text) return '请选择自己填写后输入报答方式'
    if (Array.from(input.reward_text || '').length > 100) return '报答方式不能超过 100 个字'
  }
  if (!input.body.trim()) return '请填写心愿正文'
  if (Array.from(input.body).length > 500) return '心愿正文不能超过 500 个字'
  if (
    box &&
    (!input.task_box_event_id ||
      !Number.isSafeInteger(input.expected_task_box_event_version) ||
      Number(input.expected_task_box_event_version) < 1)
  )
    return '请重新选择正在收集的活动。'
  if (
    !box &&
    (!Number.isInteger(input.duration_days) || input.duration_days < 1 || input.duration_days > 90)
  )
    return '有效期须为 1 至 90 天的整数'
  if (!box && !categories.some((item) => item.value === input.category)) return '请选择有效分类'
  if (!campuses.some((item) => item.value === input.campus)) return '请选择有效校区'
  if (!box && !rewards.some((item) => item.value === input.reward_method))
    return '请选择有效报答方式'
  const tags = input.identity_tags
  if (tags) {
    if (tags.gender !== undefined && !genders.some((item) => item.value === tags.gender))
      return '请选择有效性别'
    if (tags.grade !== undefined && (typeof tags.grade !== 'string' || tags.grade.length === 0))
      return '在读年级不能为空'
    if (tags.campus !== undefined && !campuses.some((item) => item.value === tags.campus))
      return '请选择有效校区'
  }
  return ''
}
// 固定协议状态保持完整，显示名称按当前字典快照响应式读取。
export const wishStateLabels: Record<WishState, string> = {
  get draft() {
    return dictionaryLabel('wish_state', 'draft')
  },
  get pending_review() {
    return dictionaryLabel('wish_state', 'pending_review')
  },
  get ready() {
    return dictionaryLabel('wish_state', 'ready')
  },
  get published() {
    return dictionaryLabel('wish_state', 'published')
  },
  get matching() {
    return dictionaryLabel('wish_state', 'matching')
  },
  get realized() {
    return dictionaryLabel('wish_state', 'realized')
  },
  get fulfilled() {
    return dictionaryLabel('wish_state', 'fulfilled')
  },
  get withdrawn() {
    return dictionaryLabel('wish_state', 'withdrawn')
  },
  get expired() {
    return dictionaryLabel('wish_state', 'expired')
  },
  get rejected() {
    return dictionaryLabel('wish_state', 'rejected')
  },
}
// 公开列表只取公开投影；屏障、待审或非上架状态不借本人正文补位。
export function publicWishBody(wish: WishResult): string {
  return !wish.privacy_review_required && wish.current_state === 'published'
    ? wish.public?.body || ''
    : ''
}
export function ownWishBody(wish: WishResult): string {
  return wish.privacy_review_required ? '' : wish.own_content?.body || wish.public?.body || ''
}

// 作者可能正在查看更新后的私有稿，只有正文对应的公开版本才能提供展示提示。
export function wishContentNotice(
  displayed: WishResult['own_content'] | WishPublicContent | null | undefined,
  projection: WishPublicContent | null | undefined,
  currentVersion?: number,
) {
  if (!displayed || !projection) return ''
  return displayed === projection || projection.content_version === currentVersion
    ? projection.notice_text
    : ''
}
