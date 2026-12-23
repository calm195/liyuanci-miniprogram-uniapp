export type BoxPhase = 'draft' | 'scheduled' | 'collecting' | 'paused' | 'open' | 'closed'
export type BoxEvent = {
  id: string
  name: string
  description: string
  starts_at: string
  opens_at: string
  enabled: boolean
  version: number
  category: string
  tag: string
  kinds: string[]
  phase: BoxPhase
  server_time: string
}
export interface BoxProgress {
  task_count?: number
  completed_count?: number
  card_kinds?: string[]
}
export type BoxHome = {
  server_time: string
  event: BoxEvent | null
  can_create: boolean
  box:
    | (BoxProgress & {
        wish_id?: string
        title?: string
        current_state: string
        allowed_actions?: string[]
        review_stage?: string
      })
    | null
}
export type BoxPrivateCard = {
  id: string
  wish_id: string
  revision: number
  body: string
  kind: string
  label: string
  event: BoxEvent
  allowed_actions: ('edit' | 'withdraw')[]
}
export interface BoxWish extends BoxProgress {
  task_box_event_name?: string
  task_box_category?: string
  task_box_event_id?: string
  task_box_event_version?: number
  task_box_tag?: string
  task_box_opens_at?: string
  task_box_phase?: BoxPhase
}
export type BoxReceipt = { sealed_preview_version?: 1; id: string; version: number; status: string }
export type BoxFeedback = BoxReceipt & { body: string; image_ids: string[]; reason?: string }
export type BoxTask = BoxReceipt & {
  kind: string
  body: string
  created_at: string
  mine: boolean
  label?: string
  feedback?: BoxFeedback
  replies: BoxTask[]
}
export type BoxHistory = BoxProgress &
  BoxReceipt & {
    review_stage?: string
    ordinal?: number
    wish_id: string
    title: string
    event_id: string
    event_name: string
    opens_at: string
    phase: BoxPhase
    task?: BoxTask
  }
export type BoxPage<T> = { items: T[]; total: number; page: number; page_size: number }
export type BoxDetail = BoxPage<BoxTask> & {
  event: BoxEvent
  mine: BoxReceipt[]
  sealed_cards?: { kind: string; label: string }[]
  legacy_sealed_count?: number
  list_version?: string
  has_more?: boolean
  quota?: { limit: number; used: number; remaining: number }
  task_count?: number
  completed_count?: number
}
