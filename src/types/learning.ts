export const courseTypes = {
  general_elective: '通选课',
  professional_required: '专业必修课',
  professional_elective: '专业选修课',
} as const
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
export interface Course extends CatalogItem {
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
  style: TeachingStyle | null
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
