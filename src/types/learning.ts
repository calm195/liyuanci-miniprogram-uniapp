export const courseTypes = {
  general_elective: '通选课',
  professional_required: '专业必修课',
  professional_elective: '专业选修课',
} as const
export const creditCategories = { humanities: '人文', science: '科学', arts: '艺术' } as const
export const selectableCreditOptions = Array.from({ length: 15 }, (_, index) => ({
  value: String(index + 1),
  name: `${index + 1}学分`,
}))
export type CreditCategory = keyof typeof creditCategories
export interface Credits {
  credits: number | null
  credit_category: CreditCategory | null
}
export function creditLabel(value: Credits) {
  const name = value.credit_category ? creditCategories[value.credit_category] : ''
  return value.credits == null
    ? (name ? name + ' · ' : '') + '学分待补充'
    : name + value.credits + '分'
}
export const teachingStyles = { strict: '严格', balanced: '平和', relaxed: '放松' } as const
export const materialKinds = {
  courseware: '课件',
  notes: '笔记',
  midterm_exam: '期中试卷',
  final_exam: '期末试卷',
  other: '其他',
} as const
export type CourseType = keyof typeof courseTypes
export type TeachingStyle = keyof typeof teachingStyles
export type MaterialKind = keyof typeof materialKinds
export interface CatalogItem {
  id: string
  name: string
  enabled: boolean
  version: number
}
export interface Course extends CatalogItem, Credits {
  type: CourseType
  offering_id?: string
}
export interface Teacher extends CatalogItem {
  college_id: string
  college_name: string
}
export interface Grading {
  regular: number
  exam: number
  paper: number
  lab: number
}
export interface StyleResult {
  my_style: TeachingStyle | null
  my_style_version: number
  style_summary: Record<TeachingStyle, number>
}
export interface Offering extends StyleResult {
  id: string
  course_id: string
  course_name: string
  teacher_id: string
  teacher_name: string
  college_id: string
  college_name: string
  enabled: boolean
  version: number
  classroom_weeks: number | null
  lab_weeks: number | null
  grading: Grading | null
  can_vote: boolean
}
export interface CourseDetail extends Course {
  offerings: Offering[]
}
export interface TeacherDetail extends Teacher {
  courses: Course[]
}
export const topicNames = {
  award: '评优',
  postgraduate: '保研考研',
  civil_service: '考公',
} as const
export type TopicGroup = keyof typeof topicNames
export interface Guide {
  academic_year: string
  audience: string
  source: string
  body: string
  updated_date: string
  source_url: string | null
}
export interface LearningEntry extends CatalogItem {
  code: string
  group: TopicGroup | 'quick'
  entry_type: 'guide' | 'list' | 'quick'
  category_ids: string[]
  sort_order: number
  guide: Guide | null
}
export interface StyleReceipt extends StyleResult {
  offering_id: string
  can_vote: boolean
}

export const applicationKinds = {
  teacher: '新增教师',
  course: '新增课程',
  course_credit: '完善课程学分',
  offering: '任课关系',
} as const
export const applicationStates = {
  pending: '待审核',
  approved: '已通过',
  rejected: '已驳回',
} as const
export const applicationOutcomes = {
  created: '新建并发布',
  filled: '已补齐教学信息',
  updated: '已更新课程学分',
  existing: '目录已有',
} as const
export const applicationVoteStates = {
  none: '本次未投票',
  deferred: '开课获批后计票',
  applied: '本次提交的选择已计票',
  superseded: '以本人较新的投票操作为准',
  discarded: '本次选择未计票',
} as const
export type ApplicationKind = keyof typeof applicationKinds
export type ApplicationStatus = keyof typeof applicationStates
export interface TeachingFacts {
  classroom_weeks?: number | null
  lab_weeks?: number | null
  grading?: Grading | null
}
export interface ApplicationFacts extends TeachingFacts, Partial<Credits> {
  offering_id?: string
  course_version?: number
  base?: Credits
  changes?: Partial<Credits>
  name?: string
  college_id?: string
  college_name?: string
  teacher_id?: string
  teacher_name?: string
  course_id?: string
  course_name?: string
  course_type?: CourseType
  type?: CourseType
}
export interface LearningApplication {
  id: string
  type: ApplicationKind
  status: ApplicationStatus
  version: number
  submitted_at: string
  facts: ApplicationFacts
  note: string | null
  resubmits_id: string | null
  decided_at: string | null
  rejection_reason: string | null
  result: null | {
    outcome: keyof typeof applicationOutcomes
    target_id: string
    available: boolean
    course_id?: string
    teacher_id?: string
    applied_fields?: string[]
    filled_fields: string[]
  }
  vote_choice: TeachingStyle | null
  vote_state: keyof typeof applicationVoteStates
  vote_receipt: StyleReceipt | null
}
export interface OfferingContext {
  teacher: Teacher
  course: Course
  offering: Offering | null
  my_pending_application_id: string | null
  can_apply: boolean
}
export interface ApplicationInput {
  type: ApplicationKind
  facts: ApplicationFacts
  note?: string
  resubmits_id?: string
  vote_choice?: TeachingStyle
  expected_course_version?: number
  expected_offering_version?: number
  expected_vote_version?: number
}
