import { request, RequestError } from '@/utils/request'
import { session } from '@/utils/session'
import { matchesResourceSchema, normalizeResourceText, resourceId } from '@/utils/resource-schema'
import type { ResourceSchema } from '@/utils/resource-schema'
import { courseTypes, teachingStyles, topicNames } from '@/types/learning'
import type {
  Course,
  CourseDetail,
  CourseType,
  Teacher,
  TeacherDetail,
  LearningEntry,
  StyleReceipt,
  TeachingStyle,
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
const identity = { id: uuid, name: str, version: positive, enabled: bool },
  courseFields = { ...identity, type: enumeration(Object.keys(courseTypes)) },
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
  style: nullable(style),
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
  data?: { style: TeachingStyle | null; expected_vote_version: number },
  key?: string,
): Promise<T> {
  if (!session.getToken()) throw new RequestError('请先登录', 401, 'UNAUTHENTICATED', '', 401)
  const epoch = session.getEpoch()
  const value = await request<unknown>({
    url: '/learning/' + url,
    silent: true,
    method: data ? 'PUT' : 'GET',
    ...(data ? { data, header: { 'Idempotency-Key': key } } : {}),
  })
  if (epoch !== session.getEpoch()) throw new RequestError('会话已变化，请重新操作', -1)
  if (!matchesResourceSchema(schema, value, {})) invalid()
  return value as T
}
export interface CatalogQuery {
  q?: string
  type?: CourseType
  cursor?: string
  limit?: number
}
function filter(input: CatalogQuery) {
  if (input.type && !Object.prototype.hasOwnProperty.call(courseTypes, input.type)) invalid()
  if (
    input.limit !== undefined &&
    (!Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 100)
  )
    invalid()
  if (input.cursor !== undefined && (!input.cursor || input.cursor.length > 2048)) invalid()
  return query({ ...input, q: input.q ? normalizeResourceText('q', input.q) : undefined })
}
export const listCourses = (input: CatalogQuery = {}) =>
  call<ResourcePage<Course>>('courses' + filter(input), pageOf(course))
export const listTeachers = (input: Omit<CatalogQuery, 'type'> = {}) =>
  call<ResourcePage<Teacher>>('teachers' + filter(input), pageOf(teacher))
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
  )
  if (result.offering_id !== idPath(id) || result.my_style_version < version) invalid()
  return result
}
