import type { BoxWish } from './task-box'
import type { ContentSearch } from './content'
export const categories = [
  { value: 'help', label: '求助' },
  { value: 'team', label: '组队' },
  { value: 'items', label: '物品' },
  { value: 'dating', label: '脱单' },
  { value: 'skill_exchange', label: '技能交换' },
  { value: 'other', label: '其他' },
] as const
export const campuses = [
  { value: 'wushan', label: '五山' },
  { value: 'university_town', label: '大学城' },
  { value: 'international', label: '国际校区' },
  { value: 'any', label: '不限' },
] as const
export const rewards = [
  { value: 'milk_tea', label: '请奶茶' },
  { value: 'meal', label: '请饭' },
  { value: 'reciprocal_gift', label: '同款回礼' },
  { value: 'skill_exchange', label: '技能互换' },
  { value: 'sincere_thanks', label: '一句真诚感谢' },
  { value: 'custom', label: '自己填写' },
] as const
export type WishState =
  | 'draft'
  | 'pending_review'
  | 'ready'
  | 'published'
  | 'matching'
  | 'realized'
  | 'fulfilled'
  | 'withdrawn'
  | 'expired'
  | 'rejected'
export const genders = [
  { value: 'male', label: '男' },
  { value: 'female', label: '女' },
  { value: 'undisclosed', label: '保密' },
] as const
export interface IdentityTags {
  campus?: (typeof campuses)[number]['value']
  grade?: string
  // 省略表示未填写，与主动选择保密不同。
  gender?: (typeof genders)[number]['value']
}
export interface WishImage {
  id: string
  url: string
  scan_state?: string
}
export interface WishInput extends BoxWish {
  expected_task_box_event_version?: number
  topics?: string[]
  title_topics?: string[]
  image_ids?: string[]
  identity_mode?: 'named' | 'semi'
  title: string
  reward_text?: string
  identity_tags?: IdentityTags
  identity_tags_from_profile?: boolean
  identity_dictionary_version?: number
  category: (typeof categories)[number]['value'] | 'task_box'
  body: string
  campus: (typeof campuses)[number]['value']
  reward_method: (typeof rewards)[number]['value']
  duration_days: number
}
export interface WishSupport {
  support_count: number
  supported: boolean
}
export type WishWriteReceipt = {
  id: string
  version: number
  content_version: number
  current_state: WishState
  task_box_event_id?: string
}
export interface WishResult extends BoxWish {
  review_stage?: string
  public_visible?: boolean
  hidden?: boolean
  limited_revision?: boolean
  author_unverified?: boolean
  story_topics?: string[]
  inherited_topics?: string[]
  is_owner?: boolean
  comments_open?: boolean
  comments_epoch?: number
  application_count?: number
  comment_count?: number
  view_count?: number
  favorited?: boolean
  images?: WishImage[]
  first_published_at?: string | null
  published_at?: string | null
  support?: WishSupport
  id: string
  version: number
  content_version?: number
  current_state: WishState
  allowed_actions: string[]
  application_in_progress?: boolean
  application_requires_owner_verification?: boolean
  unread_application_count?: number
  privacy_review_required?: boolean
  story_review_result?: {
    decision: 'pending' | 'approved' | 'rejected'
    content_version: number
    reason?: string
    revision_suggestion?: string
  }
  expires_at?: string | null
  participant?: WishPublicContent
  own_content?: Omit<WishInput, 'title' | 'reward_method' | 'duration_days'> &
    Partial<Pick<WishInput, 'title' | 'reward_method' | 'duration_days'>>
  public?: WishPublicContent
  review_result?: {
    decision: 'pending' | 'approved' | 'rejected'
    content_version: number
    reason?: string
    revision_suggestion?: string
  }
}
export interface WishPublicContent extends Partial<WishSupport>, BoxWish {
  author_unverified?: boolean
  topics?: string[]
  title_topics?: string[]
  inherited_topics?: string[]
  is_owner?: boolean
  images?: WishImage[]
  identity_mode?: 'named' | 'semi'
  first_published_at?: string | null
  published_at?: string | null
  application_count?: number
  comment_count?: number
  view_count?: number
  favorited?: boolean
  comments_open?: boolean
  comments_epoch?: number
  title?: string
  reward_text?: string
  author?: {
    id: string
    nickname: string
    identity_tags?: IdentityTags
    grade_label?: string
    display_id?: string
    avatar_url?: string
    profile_available?: boolean
  }
  id: string
  body: string
  content_version: number
  school_related: boolean
  notice_codes: string[]
  notice_text: string
  category?: WishInput['category']
  campus?: WishInput['campus']
  reward_method?: WishInput['reward_method']
  expires_at?: string
}
export interface WishPage {
  items: WishResult[]
  next_cursor: string | null
}
export interface WishFilters extends ContentSearch {
  task_box_category?: string
  task_box_event_id?: string
  category?: WishInput['category']
  campus?: WishInput['campus']
  state?: WishState
  cursor?: string
  limit?: number
}
