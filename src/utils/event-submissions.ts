import type { EventSubmission } from '@/api/events'

export const submissionStatus: Record<EventSubmission['status'], string> = {
  pending: '待处理',
  processing: '处理中',
  accepted: '已采纳',
  rejected: '未采纳',
}
