// 学生端使用的认证状态、本人资料与会话接口类型。
export type VerificationState = 'unverified' | 'pending' | 'verified' | 'rejected'
export interface UserInfo {
  id: string
  version: number
  avatar_url?: string
  avatar_id?: string
  grade_options?: { code: string; label: string }[]
  enrollment_year?: number
  education_level?: 'undergraduate' | 'master' | 'doctor' | ''
  grade_override?: string
  identity_tags?: import('./wish').IdentityTags
  mbti?: string
  nickname?: string
  verification: VerificationState
  hide_identity_tags?: boolean
  allowed_actions: string[]
  penalty_notice?: string
}
export interface Session {
  token: string
  me: UserInfo
}
export interface Verification {
  request_id: string
  version: number
  status: 'pending' | 'approved' | 'rejected'
  reason?: string
  revision_suggestion?: string
}
export interface ApiResponse<T> {
  code: number
  message: string
  data: T
  request_id: string
  details?: unknown
  error_code?: string
  block_index?: number
  image_position?: number
}

export interface StudentCardAsset {
  asset_id: string
  scan_status: 'pending' | 'approved' | 'rejected'
  scanned_at?: string
}
export interface VerificationInput {
  student_number: string
  name: string
  asset_id: string
  // 首次无审核记录时省略；重提取当前审核记录版本，不能使用本人或资产版本。
  expected_version?: number
}
