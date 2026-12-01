import { request, RequestError } from '@/utils/request'
import { session } from '@/utils/session'
import { matchesResourceSchema, normalizeResourceText, resourceId } from '@/utils/resource-schema'
import type { ResourceSchema } from '@/utils/resource-schema'
import {
  applicationKinds,
  applicationStates,
  applicationOutcomes,
  applicationVoteStates,
  courseTypes,
  creditCategories,
  teachingStyles,
  topicNames,
} from '@/types/learning'
import type {
  Course,
  CourseDetail,
  CourseType,
  CreditCategory,
  Teacher,
  TeacherDetail,
  LearningEntry,
  StyleReceipt,
  TeachingStyle,
  ApplicationInput,
  ApplicationStatus,
  CatalogItem,
  LearningApplication,
  OfferingContext,
} from '@/types/learning'
import type { ResourcePage } from '@/types/resource'
const uuid: ResourceSchema = { type: 'string', format: 'uuid' },
  str: ResourceSchema = { type: 'string' },
  nonnegative: ResourceSchema = { type: 'integer', minimum: 0 },
  positive: ResourceSchema = { type: 'integer', minimum: 1 },
  bool: ResourceSchema = { type: 'boolean' }
const object = (
  properties: Record<string, ResourceSchema>,
  optional: string[] = [],
): ResourceSchema => ({
  type: 'object',
  properties,
  required: Object.keys(properties).filter((k) => !optional.includes(k)),
  additionalProperties: false,
})
const array = (items: ResourceSchema): ResourceSchema => ({ type: 'array', items })
const nullable = (schema: ResourceSchema): ResourceSchema => ({ oneOf: [schema, { type: 'null' }] })
const enumeration = (values: string[]): ResourceSchema => ({ type: 'string', enum: values })
const creditFields = {
  credits: nullable({ type: 'integer', minimum: 1, maximum: 2147483647 }),
  credit_category: nullable(enumeration(Object.keys(creditCategories))),
}
const identity = { id: uuid, name: str, version: positive, enabled: bool },
  courseFields = { ...identity, ...creditFields, type: enumeration(Object.keys(courseTypes)) },
  teacherFields = { ...identity, college_id: uuid, college_name: str }
const style = enumeration(Object.keys(teachingStyles)),
  pct = { type: 'integer', minimum: 0, maximum: 100 }
const voteFields = {
  style_summary: object({ strict: nonnegative, balanced: nonnegative, relaxed: nonnegative }),
  my_style: nullable(style),
  my_style_version: nonnegative,
  can_vote: bool,
}
const offering = object({
  id: uuid,
  course_id: uuid,
  course_name: str,
  teacher_id: uuid,
  teacher_name: str,
  college_id: uuid,
  college_name: str,
  version: positive,
  enabled: bool,
  classroom_weeks: nullable(nonnegative),
  lab_weeks: nullable(nonnegative),
  grading: nullable(object({ regular: pct, exam: pct, paper: pct, lab: pct })),
  ...voteFields,
})
const course = object({ ...courseFields, offering_id: uuid }, ['offering_id']),
  teacher = object(teacherFields),
  courseDetail = object({ ...courseFields, offerings: array(offering) }),
  teacherDetail = object({ ...teacherFields, courses: array(course) })
const guide = object({
  academic_year: str,
  audience: str,
  source: str,
  body: str,
  updated_date: str,
  source_url: nullable(str),
})
const entry = object({
  ...identity,
  code: str,
  group: enumeration([...Object.keys(topicNames), 'quick']),
  entry_type: enumeration(['quick', 'list', 'guide']),
  category_ids: array(uuid),
  sort_order: { type: 'integer' },
  guide: nullable(guide),
})
const receipt = object({ offering_id: uuid, ...voteFields })
const pageOf = (row: ResourceSchema) =>
  object({ items: array(row), next_cursor: nullable({ type: 'string', minLength: 1 }) })
function invalid(): never {
  throw new RequestError('学习接口参数或返回数据不符合约定', -3)
}
function idPath(value: string) {
  return resourceId(value) ? value.toLowerCase() : invalid()
}
function query(values: Record<string, unknown>) {
  const parts = Object.entries(values)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
  return parts.length ? '?' + parts.join('&') : ''
}
async function call<T>(
  url: string,
  schema: ResourceSchema,
  data?: ApplicationInput | { style: TeachingStyle | null; expected_vote_version: number },
  key?: string,
  method: 'PUT' | 'POST' = 'PUT',
  version: '2.2' | 'legacy' = '2.2',
): Promise<T> {
  if (!session.getToken()) throw new RequestError('请先登录', 401, 'UNAUTHENTICATED', '', 401)
  const epoch = session.getEpoch()
  const value = await request<unknown>({
    url: '/learning/' + url,
    silent: true,
    method: data ? method : 'GET',
    ...(data ? { data } : {}),
    header: {
      ...(data ? { 'Idempotency-Key': key } : {}),
      ...(version === '2.2' ? { 'X-Learning-Version': '2.2' } : {}),
    },
    validateResponse: (r) =>
      version === 'legacy' ||
      r.statusCode < 200 ||
      r.statusCode >= 300 ||
      Object.entries(r.header || {}).some(
        ([k, v]) => k.toLowerCase() === 'x-learning-version' && v === '2.2',
      ),
  })
  if (epoch !== session.getEpoch()) throw new RequestError('会话已变化，请重新操作', -1)
  if (!matchesResourceSchema(schema, value, {})) invalid()
  return value as T
}
export interface CatalogQuery {
  q?: string
  name?: string
  type?: CourseType
  credits?: number
  credit_category?: CreditCategory
  college_id?: string
  cursor?: string
  limit?: number
}
function filter(input: CatalogQuery) {
  if (input.q && input.name) invalid()
  if (
    input.credits !== undefined &&
    (!Number.isSafeInteger(input.credits) || input.credits < 1 || input.credits > 2147483647)
  )
    invalid()
  if (
    input.credit_category &&
    (!(input.credit_category in creditCategories) ||
      (input.type && input.type !== 'general_elective'))
  )
    invalid()
  if (input.college_id && !resourceId(input.college_id)) invalid()
  if (input.type && !Object.prototype.hasOwnProperty.call(courseTypes, input.type)) invalid()
  if (
    input.limit !== undefined &&
    (!Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 100)
  )
    invalid()
  if (input.cursor !== undefined && (!input.cursor || input.cursor.length > 2048)) invalid()
  return query({
    ...input,
    name: input.name ? normalizeResourceText('title', input.name) : undefined,
    q: input.q ? normalizeResourceText('q', input.q) : undefined,
  })
}
export const listCourses = (input: Omit<CatalogQuery, 'college_id'> = {}) =>
  call<ResourcePage<Course>>('courses' + filter(input), pageOf(course))
export const listTeachers = (
  input: Omit<CatalogQuery, 'type' | 'credits' | 'credit_category'> = {},
) => call<ResourcePage<Teacher>>('teachers' + filter(input), pageOf(teacher))
export const listEntries = (input: Pick<CatalogQuery, 'limit' | 'cursor'> = {}) =>
  call<ResourcePage<LearningEntry>>('entries' + filter(input), pageOf(entry))
export async function getCourse(id: string) {
  const result = await call<CourseDetail>('courses/' + idPath(id), courseDetail)
  if (
    result.id !== idPath(id) ||
    result.offerings.some(
      (o) =>
        o.course_id !== result.id ||
        (o.grading && Object.values(o.grading).reduce((a, b) => a + b, 0) !== 100),
    )
  )
    invalid()
  return result
}
export async function getTeacher(id: string) {
  const result = await call<TeacherDetail>('teachers/' + idPath(id), teacherDetail)
  if (result.id !== idPath(id)) invalid()
  return result
}
export async function getEntry(id: string) {
  const result = await call<LearningEntry>('entries/' + idPath(id), entry)
  if (result.id !== idPath(id)) invalid()
  return result
}
export async function putStyle(
  id: string,
  target: TeachingStyle | null,
  version: number,
  key: string,
  protocol: '2.2' | 'legacy' = '2.2',
) {
  if (
    (target !== null && !Object.prototype.hasOwnProperty.call(teachingStyles, target)) ||
    !Number.isSafeInteger(version) ||
    version < 0 ||
    !/^[!-~]{1,128}$/.test(key)
  )
    invalid()
  const result = await call<StyleReceipt>(
    'offerings/' + idPath(id) + '/style-vote',
    receipt,
    { style: target, expected_vote_version: version },
    key,
    'PUT',
    protocol,
  )
  if (result.offering_id !== idPath(id) || result.my_style_version < version) invalid()
  return result
}

const grade = object({ regular: pct, exam: pct, paper: pct, lab: pct })
const kindSchema = enumeration(Object.keys(applicationKinds))
const courseType = enumeration(Object.keys(courseTypes))
const factsShared = {
  ...creditFields,
  offering_id: uuid,
  course_version: positive,
  base: object(creditFields),
  changes: object(creditFields, Object.keys(creditFields)),
  name: str,
  college_id: uuid,
  college_name: str,
  teacher_id: uuid,
  teacher_name: str,
  course_id: uuid,
  course_name: str,
  type: courseType,
  course_type: courseType,
  grading: nullable(grade),
  classroom_weeks: nullable(nonnegative),
  lab_weeks: nullable(nonnegative),
}
const application = object({
  id: uuid,
  type: kindSchema,
  status: enumeration(Object.keys(applicationStates)),
  version: positive,
  submitted_at: str,
  facts: object(factsShared, Object.keys(factsShared)),
  note: nullable(str),
  resubmits_id: nullable(uuid),
  decided_at: nullable(str),
  rejection_reason: nullable(str),
  result: nullable(
    object(
      {
        outcome: enumeration(Object.keys(applicationOutcomes)),
        target_id: uuid,
        available: bool,
        course_id: uuid,
        teacher_id: uuid,
        filled_fields: array(str),
        applied_fields: array(str),
      },
      ['course_id', 'teacher_id', 'applied_fields'],
    ),
  ),
  vote_choice: nullable(style),
  vote_state: enumeration(Object.keys(applicationVoteStates)),
  vote_receipt: nullable(receipt),
})
const context = object({
  teacher,
  course,
  offering: nullable(offering),
  my_pending_application_id: nullable(uuid),
  can_apply: bool,
})
export const listLearningColleges = (cursor?: string) =>
  call<ResourcePage<CatalogItem>>(
    'colleges' + filter({ limit: 100, cursor }),
    pageOf(object(identity)),
  )
export async function getOfferingContext(teacherId: string, courseId: string, offeringId?: string) {
  const result = await call<OfferingContext>(
    'offering-context' +
      query(
        offeringId
          ? { offering_id: idPath(offeringId) }
          : { teacher_id: idPath(teacherId), course_id: idPath(courseId) },
      ),
    context,
  )
  if (
    (offeringId && result.offering?.id !== idPath(offeringId)) ||
    (teacherId && result.teacher.id !== idPath(teacherId)) ||
    (courseId && result.course.id !== idPath(courseId)) ||
    (result.offering &&
      (result.offering.teacher_id !== result.teacher.id ||
        result.offering.course_id !== result.course.id))
  )
    invalid()
  return result
}
// Go 的 omitempty 会省略未填写的可选事实，提交回执与本人详情仍须指向同一组正式标识。
function checkedApplication(a: LearningApplication) {
  const f = a.facts
  if (
    (a.type === 'teacher' && (!f.name || !f.college_id)) ||
    (a.type === 'course' && (!f.name || !f.type)) ||
    (a.type === 'course_credit' &&
      (!f.course_id ||
        !f.course_name ||
        !f.course_type ||
        !f.course_version ||
        !f.base ||
        !f.changes ||
        !Object.keys(f.changes).length ||
        (a.result && a.result.target_id !== f.course_id))) ||
    (a.type === 'offering' && (!f.teacher_id || !f.course_id))
  )
    invalid()
  if (
    a.type === 'course_credit' &&
    f.course_type !== 'general_elective' &&
    f.changes &&
    'credit_category' in f.changes
  )
    invalid()
  if ((a.status === 'approved') !== (a.result !== null)) invalid()
  if (
    a.type === 'offering' &&
    a.result &&
    (a.result.course_id !== f.course_id || a.result.teacher_id !== f.teacher_id)
  )
    invalid()
  return a
}
export async function listLearningApplications(status?: ApplicationStatus, cursor?: string) {
  const page = await call<ResourcePage<LearningApplication>>(
    'me/applications' + query({ status, cursor, limit: 20 }),
    pageOf(application),
  )
  for (const a of page.items) checkedApplication(a)
  return page
}
export async function getLearningApplication(id: string) {
  const a = await call<LearningApplication>('me/applications/' + idPath(id), application)
  if (a.id !== idPath(id)) invalid()
  return checkedApplication(a)
}
export async function submitLearningApplication(
  input: ApplicationInput,
  key: string,
  version: '2.2' | 'legacy' = '2.2',
) {
  if (!/^[!-~]{1,128}$/.test(key)) invalid()
  const a = checkedApplication(
    await call<LearningApplication>('applications', application, input, key, 'POST', version),
  )
  const f = input.facts
  if (
    a.type !== input.type ||
    a.resubmits_id !== (input.resubmits_id ?? null) ||
    a.vote_choice !== (input.vote_choice ?? null)
  )
    invalid()
  if (
    (a.type === 'teacher' && (a.facts.name !== f.name || a.facts.college_id !== f.college_id)) ||
    (a.type === 'course' && (a.facts.name !== f.name || a.facts.type !== f.type)) ||
    (a.type === 'course_credit' &&
      (a.facts.course_id !== f.course_id ||
        a.facts.course_version !== input.expected_course_version ||
        ['credits', 'credit_category'].some((key) => {
          const field = key as keyof NonNullable<typeof f.changes>
          return a.facts.changes?.[field] !== f.changes?.[field]
        }))) ||
    (a.type === 'offering' &&
      (a.facts.teacher_id !== f.teacher_id ||
        a.facts.course_id !== f.course_id ||
        (f.offering_id && a.facts.offering_id !== f.offering_id)))
  )
    invalid()
  return a
}
