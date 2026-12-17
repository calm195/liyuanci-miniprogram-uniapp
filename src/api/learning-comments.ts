import { request, RequestError } from '@/utils/request'
import { matchesResourceSchema, resourceId } from '@/utils/resource-schema'
import type { ResourceSchema } from '@/utils/resource-schema'
import { learningCommentStatuses } from '@/types/learning-comments'
import type { LearningCommentsPage, MyLearningComment } from '@/types/learning-comments'
import {
  learningCommentLength,
  learningCommentLimit,
  learningCommentPageSize,
  trimLearningComment,
} from '@/utils/learning-comments'

const uuid: ResourceSchema = { type: 'string', format: 'uuid' }
const bool: ResourceSchema = { type: 'boolean' }
const nullable = (schema: ResourceSchema): ResourceSchema => ({ oneOf: [schema, { type: 'null' }] })
const object = (properties: Record<string, ResourceSchema>): ResourceSchema => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
})
const body = { type: 'string' }
const personal = object({
  id: uuid,
  body,
  status: { enum: Object.keys(learningCommentStatuses) },
  reason: nullable({ type: 'string' }),
  version: { type: 'integer', minimum: 1 },
})
const listing = object({
  items: {
    type: 'array',
    items: object({
      id: uuid,
      body,
      published_at: { type: 'string' },
      is_mine: bool,
      can_report: bool,
    }),
  },
  total: { type: 'integer', minimum: 0 },
  next_cursor: nullable({ type: 'string', minLength: 1 }),
  my_comment: nullable(personal),
  can_publish: bool,
  can_withdraw: bool,
})

function invalid(): never {
  throw new RequestError('学习评论接口参数或返回数据不符合约定', -3)
}
function pathId(id: string) {
  return resourceId(id) ? id.toLowerCase() : invalid()
}
type Scope = 'offering' | 'course'
const commentPath = (id: string, scope: Scope) =>
  (scope === 'course' ? '/learning/courses/' : '/learning/offerings/') + pathId(id) + '/comments'
async function write(url: string, data: object, key: string) {
  if (!/^[!-~]{1,128}$/.test(key)) invalid()
  const result = await request<unknown>({
    url,
    method: 'POST',
    data,
    silent: true,
    header: { 'Idempotency-Key': key },
  })
  if (!matchesResourceSchema(personal, result, {})) invalid()
  return result as MyLearningComment
}

export async function getLearningComments(
  targetId: string,
  cursor?: string,
  limit = learningCommentPageSize,
  scope: Scope = 'offering',
) {
  if (cursor !== undefined && (!cursor || cursor.length > 2048)) invalid()
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) invalid()
  const result = await request<unknown>({
    url:
      commentPath(targetId, scope) +
      '?limit=' +
      limit +
      (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
    silent: true,
  })
  if (!matchesResourceSchema(listing, result, {})) invalid()
  const page = result as LearningCommentsPage
  if (
    page.items.length > limit ||
    page.total < page.items.length ||
    page.items.some(
      (item) =>
        !Number.isFinite(Date.parse(item.published_at)) || (item.is_mine && item.can_report),
    ) ||
    new Set(page.items.map((item) => item.id)).size !== page.items.length
  )
    invalid()
  return page
}

export function postLearningComment(
  targetId: string,
  value: string,
  key: string,
  previousId?: string,
  scope: Scope = 'offering',
) {
  const body = trimLearningComment(value)
  const count = learningCommentLength(body)
  if (count < 1 || count > learningCommentLimit) invalid()
  return write(
    commentPath(targetId, scope),
    { body, ...(previousId ? { previous_comment_id: pathId(previousId) } : {}) },
    key,
  )
}

export async function withdrawLearningComment(
  commentId: string,
  version: number,
  key: string,
  scope: Scope = 'offering',
) {
  const id = pathId(commentId)
  if (!Number.isSafeInteger(version) || version < 1) invalid()
  const result = await write(
    (scope === 'course' ? '/me/course-comments/' : '/me/learning-comments/') + id + '/withdraw',
    { expected_version: version },
    key,
  )
  if (result.id !== id || result.status !== 'withdrawn' || result.version <= version) invalid()
  return result
}
