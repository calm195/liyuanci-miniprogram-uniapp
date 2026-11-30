import type { MaterialKind } from './learning'
export type ResourceFeedbackKind = 'valid' | 'link_invalid' | 'outdated' | 'incomplete'
export interface ResourceCategory {
  id: string
  name: string
  is_course: boolean
}
export interface ResourceFeedback {
  resource_id: string
  content_version: number
  kind: ResourceFeedbackKind
  version: number
  updated_at: string
}
export interface ResourceFile {
  id: string
  name: string
  content_type: string
  size: number
}
export interface ResourceFeedbackSummary {
  content_version: number
  valid: number
  link_invalid: number
  outdated: number
  incomplete: number
  total: number
}
export interface ResourceSummary {
  course_id: string | null
  offering_id: string | null
  kind: MaterialKind | null
  course_name: string | null
  teacher_name: string | null
  college_name: string | null
  view_count?: number
  favorited?: boolean
  feedback_summary: ResourceFeedbackSummary
  file?: ResourceFile | null

  id: string
  title: string
  category: ResourceCategory
  version: number
  created_at: string
  updated_at: string
  published_at: string
  description_excerpt: string
}
export interface ResourceDetail extends Omit<ResourceSummary, 'description_excerpt'> {
  description: string
  download_url: string
  extraction_code: string | null
  content_version: number
  my_feedback_version: number
  my_feedback: ResourceFeedback | null
  allowed_actions: ('copy_download' | 'submit_feedback')[]
}
export interface ResourceDownload {
  file?: ResourceFile | null
  resource_id: string
  version: number
  download_url: string
  extraction_code: string | null
  copy_text: string
}
export interface ResourcePage<T> {
  items: T[]
  next_cursor: string | null
}
export interface ResourceQuery {
  entry_id?: string
  course_id?: string
  offering_id?: string
  scope?: 'common'
  kind?: MaterialKind
  category_id?: string
  q?: string
  cursor?: string
  limit?: number
}
export interface ResourceFeedbackReceipt {
  resource_id: string
  content_version: number
  my_feedback: ResourceFeedback | null
  my_feedback_version: number
  feedback_summary: ResourceFeedbackSummary
}
export interface ResourceFeedbackInput {
  kind: ResourceFeedbackKind | null
  expected_content_version: number
  expected_feedback_version: number
}
