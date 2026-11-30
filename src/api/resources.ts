import { request, RequestError } from '@/utils/request'
import type { RequestResponse } from '@/utils/request'
import { session } from '@/utils/session'
import { resourceOperations } from '@/utils/resource-contract'
import { resourceSchemas } from '@/utils/resource-contract-extensions'
import {
  matchesResourceSchema,
  normalizeResourceText,
  resourceId,
  utf8Length,
} from '@/utils/resource-schema'
import type {
  ResourceCategory,
  ResourceDetail,
  ResourceDownload,
  ResourceFeedbackReceipt,
  ResourceFeedbackInput,
  ResourcePage,
  ResourceQuery,
  ResourceSummary,
} from '@/types/resource'

type Operation = keyof typeof resourceOperations
export class ResourceEntryUnavailable extends RequestError {
  constructor(failure: RequestError) {
    super(
      '资料入口已停用或不可访问，请选择其他入口。',
      failure.code,
      failure.error_code,
      failure.request_id,
      failure.statusCode,
    )
  }
}
const valid = (name: string, data: unknown) =>
  !!resourceSchemas[name] && matchesResourceSchema(resourceSchemas[name]!, data, resourceSchemas)
function invalid(): never {
  throw new RequestError('资料接口参数或返回数据不符合约定', -3)
}
function idPath(id: string) {
  if (!resourceId(id)) invalid()
  return encodeURIComponent(id.toLowerCase())
}
function queryString(query: Record<string, string | number | undefined>) {
  const entries = Object.entries(query).filter(([, value]) => value !== undefined)
  if (
    entries.reduce((size, [key, value]) => size + utf8Length(key) + utf8Length(String(value)), 0) >
    8192
  )
    invalid()
  return entries.map(([k, v]) => `${k}=${encodeURIComponent(v!)}`).join('&')
}
function pageQuery(query: { cursor?: string; limit?: number }, maximum: number) {
  if (
    query.cursor !== undefined &&
    (typeof query.cursor !== 'string' || !query.cursor || Array.from(query.cursor).length > 2048)
  )
    invalid()
  if (
    query.limit !== undefined &&
    (!Number.isSafeInteger(query.limit) || query.limit < 1 || query.limit > maximum)
  )
    invalid()
}
export function validResourceResponse(
  operation: Operation,
  response: RequestResponse,
  entryScoped = false,
): boolean {
  const spec = resourceOperations[operation]
  const cache = Object.entries(response.header ?? {}).filter(
    ([k]) => k.toLowerCase() === 'cache-control',
  )
  // 代理与应用都可能发送 no-store，微信会将同名响应头合并为逗号列表。
  // 仅接受非空且全部为 no-store 的指令；未知或冲突指令仍按契约失败关闭。
  if (
    !cache.length ||
    !cache.every(
      ([, value]) =>
        typeof value === 'string' &&
        value.split(',').every((directive) => directive.trim().toLowerCase() === 'no-store'),
    )
  )
    return false
  if (response.statusCode === 200) return valid(spec.output, response.data)
  const body = response.data
  const errors: Readonly<Record<string, readonly string[]>> = spec.errors
  return (
    !!body &&
    typeof body === 'object' &&
    !Array.isArray(body) &&
    valid(`Error${response.statusCode}`, body) &&
    // 只有带专题或快捷分区参数的资料列表新增入口不存在的响应。
    ((operation === 'resourcesList' && entryScoped && response.statusCode === 404) ||
      !!errors[response.statusCode]?.includes(String((body as Record<string, unknown>).error_code)))
  )
}
async function call<T>(
  operation: Operation,
  url: string,
  {
    data,
    key,
    entryScoped,
  }: { data?: ResourceFeedbackInput; key?: string; entryScoped?: boolean } = {},
): Promise<T> {
  if (!session.getToken()) throw new RequestError('请先登录', 401, 'UNAUTHENTICATED', '', 401)
  const epoch = session.getEpoch()
  const result = await request<unknown>({
    url,
    method: resourceOperations[operation].method,
    data,
    header: key ? { 'Idempotency-Key': key } : undefined,
    silent: true,
    validateResponse: (response) => validResourceResponse(operation, response, entryScoped),
  })
  if (epoch !== session.getEpoch()) throw new RequestError('会话已变化，请重新操作', -1)
  const schema = resourceSchemas[resourceOperations[operation].output]?.properties?.data
  if (!schema || !matchesResourceSchema(schema, result, resourceSchemas)) invalid()
  return result as T
}
export function listResourceCategories(
  query: { cursor?: string; limit?: number } = {},
): Promise<ResourcePage<ResourceCategory>> {
  if (Object.keys(query).some((k) => !['cursor', 'limit'].includes(k))) invalid()
  pageQuery(query, 100)
  const qs = queryString(query)
  return call('resourceCategoriesList', '/resource-categories' + (qs ? '?' + qs : ''))
}
export async function listResources(
  query: ResourceQuery = {},
): Promise<ResourcePage<ResourceSummary>> {
  if (
    Object.keys(query).some(
      (k) =>
        ![
          'cursor',
          'limit',
          'category_id',
          'q',
          'entry_id',
          'course_id',
          'offering_id',
          'scope',
          'kind',
        ].includes(k),
    )
  )
    invalid()
  pageQuery(query, 50)
  for (const id of [query.category_id, query.entry_id, query.course_id, query.offering_id])
    if (id !== undefined && !resourceId(id)) invalid()
  if (query.scope !== undefined && (query.scope !== 'common' || query.offering_id)) invalid()
  if (
    query.kind !== undefined &&
    !['courseware', 'notes', 'midterm_exam', 'final_exam', 'other'].includes(query.kind)
  )
    invalid()
  const q = query.q === undefined ? undefined : normalizeResourceText('q', query.q) || undefined
  const qs = queryString({ ...query, category_id: query.category_id?.toLowerCase(), q })
  try {
    return await call('resourcesList', '/resources' + (qs ? '?' + qs : ''), {
      entryScoped: Boolean(query.entry_id),
    })
  } catch (failure) {
    if (query.entry_id && failure instanceof RequestError && failure.statusCode === 404)
      throw new ResourceEntryUnavailable(failure)
    throw failure
  }
}
export async function getResource(id: string): Promise<ResourceDetail> {
  const value = await call<ResourceDetail>('resourceDetail', `/resources/${idPath(id)}`)
  if (value.id !== id.toLowerCase()) invalid()
  return value
}
export async function getResourceDownload(id: string, version: number): Promise<ResourceDownload> {
  if (!Number.isSafeInteger(version) || version < 1) invalid()
  const value = await call<ResourceDownload>(
    'resourceDownloadInfo',
    `/resources/${idPath(id)}/download-info?expected_version=${version}`,
  )
  if (value.resource_id !== id.toLowerCase() || value.version !== version) invalid()
  return value
}
export async function putResourceFeedback(
  id: string,
  input: ResourceFeedbackInput,
  key: string,
): Promise<ResourceFeedbackReceipt> {
  if (!valid('PutFeedback', input) || !/^[!-~]{1,128}$/.test(key)) invalid()
  const snapshot = { ...input }
  const value = await call<ResourceFeedbackReceipt>(
    'resourceFeedbackPut',
    `/resources/${idPath(id)}/feedback`,
    { data: snapshot, key },
  )
  if (
    value.resource_id !== id.toLowerCase() ||
    value.content_version !== snapshot.expected_content_version ||
    value.my_feedback_version < snapshot.expected_feedback_version ||
    (value.my_feedback !== null &&
      (value.my_feedback.resource_id !== value.resource_id ||
        value.my_feedback.content_version !== value.content_version ||
        value.my_feedback.version !== value.my_feedback_version)) ||
    value.feedback_summary.content_version !== value.content_version
  )
    invalid()
  return value
}
