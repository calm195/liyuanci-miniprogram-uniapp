import type {
  ApplicationInput,
  ApplicationKind,
  Grading,
  LearningApplication,
  OfferingContext,
  TeachingStyle,
} from '../types/learning.ts'
import { courseTypes } from '../types/learning.ts'
import { normalizeResourceText, resourceId } from './resource-schema.ts'
import { learningLink } from './learning.ts'

export const gradingLabels = { regular: '平时', exam: '考试', paper: '论文', lab: '实验' } as const
export const gradingKeys = Object.keys(gradingLabels) as (keyof Grading)[]
export function applicationDraft() {
  return {
    name: '',
    type: '',
    teacher_id: '',
    course_id: '',
    college_id: '',
    regular: '',
    exam: '',
    paper: '',
    lab: '',
    classroom_weeks: '',
    lab_weeks: '',
    note: '',
    vote: '' as TeachingStyle | '',
  }
}
export type ApplicationDraft = ReturnType<typeof applicationDraft>
export function resubmissionDraft(a: LearningApplication): ApplicationDraft {
  const f = a.facts,
    d = applicationDraft()
  Object.assign(d, {
    name: f.name ?? '',
    type: f.type ?? '',
    teacher_id: f.teacher_id ?? '',
    course_id: f.course_id ?? '',
    college_id: f.college_id ?? '',
    note: a.note ?? '',
    classroom_weeks: String(f.classroom_weeks ?? ''),
    lab_weeks: String(f.lab_weeks ?? ''),
  })
  for (const k of gradingKeys) d[k] = String(f.grading?.[k] ?? '')
  return d
}
export class DraftError extends Error {
  readonly field: string
  constructor(field: string, message: string) {
    super(message)
    this.field = field
  }
}
function integer(value: string, field: string, label: string, max: number): number | null {
  if (!value.trim()) return null
  const n = Number(value.trim())
  if (!/^\d+$/.test(value.trim()) || !Number.isInteger(n) || n > max)
    throw new DraftError(field, label + '须为 0 至 ' + max + ' 的整数。')
  return n
}
export function applicationInput(
  kind: ApplicationKind,
  d: ApplicationDraft,
  ctx: OfferingContext | null,
  parent: string,
): ApplicationInput {
  const note = d.note.trim()
  if (Array.from(note).length > 200) throw new DraftError('note', '核对说明最多 200 字。')
  const input: ApplicationInput = {
    type: kind,
    facts: {},
    ...(note ? { note } : {}),
    ...(parent ? { resubmits_id: parent } : {}),
  }
  if (kind !== 'offering') {
    try {
      input.facts.name = normalizeResourceText('title', d.name) ?? ''
    } catch {
      throw new DraftError('name', '请输入 1–100 字的有效名称。')
    }
    if (kind === 'teacher') {
      if (!resourceId(d.college_id)) throw new DraftError('college', '请选择所属学院。')
      input.facts.college_id = d.college_id
    } else {
      if (!Object.prototype.hasOwnProperty.call(courseTypes, d.type))
        throw new DraftError('course-type', '请选择课程类型。')
      input.facts.type = d.type as keyof typeof courseTypes
    }
    return input
  }
  if (
    !ctx ||
    ctx.teacher.id !== d.teacher_id ||
    ctx.course.id !== d.course_id ||
    !ctx.can_apply ||
    ctx.my_pending_application_id
  )
    throw new DraftError('pair', '请先核对当前可申请的教师与课程。')
  const o = ctx.offering
  const classroom =
    o?.classroom_weeks == null
      ? integer(d.classroom_weeks, 'classroom_weeks', '课室周数', 2147483647)
      : null
  const lab =
    o?.lab_weeks == null ? integer(d.lab_weeks, 'lab_weeks', '实验周数', 2147483647) : null
  let grading: Grading | null = null
  if (o?.grading == null && gradingKeys.some((k) => d[k].trim())) {
    grading = { regular: 0, exam: 0, paper: 0, lab: 0 }
    for (const k of gradingKeys) {
      const n = integer(d[k], k, gradingLabels[k] + '占比', 100)
      if (n == null) throw new DraftError(k, '请填齐四项计分占比，或整组留空。')
      grading[k] = n
    }
    if (Object.values(grading).reduce((a, b) => a + b, 0) !== 100)
      throw new DraftError('regular', '四项计分占比合计须为 100%。')
  }
  if (o && classroom == null && lab == null && !grading)
    throw new DraftError('facts', '请至少填写一项当前缺失的教学信息。仅投票可进入课程详情。')
  input.facts = {
    teacher_id: d.teacher_id,
    course_id: d.course_id,
    classroom_weeks: classroom,
    lab_weeks: lab,
    grading,
  }
  input.expected_offering_version = o?.version ?? 0
  if (d.vote) {
    input.vote_choice = d.vote
    if (o) input.expected_vote_version = o.my_style_version
  }
  return input
}
export function applicationTitle(a: LearningApplication) {
  return a.type === 'offering'
    ? [a.facts.course_name, a.facts.teacher_name].filter(Boolean).join(' · ')
    : a.facts.name
}
export function publishedApplicationLink(a: LearningApplication) {
  const r = a.result
  if (a.status !== 'approved' || !r?.available) return ''
  if (a.type === 'offering')
    return r.course_id && r.teacher_id
      ? learningLink('course', {
          id: r.course_id,
          offering_id: r.target_id,
          teacher_id: r.teacher_id,
          exact: '1',
        })
      : ''
  return learningLink(a.type, { id: r.target_id })
}
