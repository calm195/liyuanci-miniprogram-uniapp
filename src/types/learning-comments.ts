export const learningCommentStatuses = {
  pending: '待审核',
  published: '已公开',
  rejected: '未通过',
  withdrawn: '已撤回',
  removed: '已下架',
} as const

export interface PublicLearningComment {
  id: string
  body: string
  published_at: string
  is_mine: boolean
  can_report: boolean
}

export interface MyLearningComment {
  id: string
  body: string
  status: keyof typeof learningCommentStatuses
  reason: string | null
  version: number
}

export interface LearningCommentsPage {
  items: PublicLearningComment[]
  total: number
  next_cursor: string | null
  my_comment: MyLearningComment | null
  can_publish: boolean
  can_withdraw: boolean
}
