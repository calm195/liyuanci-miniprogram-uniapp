import { request } from '@/utils/request'

export type FeedbackReceipt = {
  id: string
  status: 'pending' | 'resolved'
  created_at: string
  version: number
}

export type FeedbackDetail = FeedbackReceipt & {
  body: string
  reply: string | null
  resolved_at: string | null
}

export const submitFeedback = (body: string, key: string) =>
  request<FeedbackReceipt>({
    url: '/me/feedback',
    method: 'POST',
    data: { body },
    header: { 'Idempotency-Key': key },
    silent: true,
  })

export const readFeedback = (id: string) =>
  request<FeedbackDetail>({ url: `/me/feedback/${encodeURIComponent(id)}`, silent: true })
