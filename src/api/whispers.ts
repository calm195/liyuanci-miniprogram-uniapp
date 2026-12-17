import { request, RequestError, type RequestResponse } from '@/utils/request'
import { session } from '@/utils/session'
import { whisperOperations, whisperSchemas } from '@/utils/whispers-contract-extensions'
import { matchesSchema } from '@/utils/whispers-schema'
import { contentSearchParams } from '@/utils/content-search'
import type { ContentSearch } from '@/types/content'
import type { WhisperInputs, WhisperOutputs, WhisperOperation } from '@/types/whispers'

export async function getAnonymousWhisperName() {
  const result = await request<{ display_name: string }>({
    url: '/me/whispers/anonymous-name',
    method: 'POST',
    silent: true,
  })
  if (
    !/^小鲤鱼(?=[A-Za-z0-9]*[A-Za-z])(?=[A-Za-z0-9]*[0-9])[A-Za-z0-9]{6}$/.test(
      result?.display_name,
    )
  )
    throw new Error('署名暂不可用，请重试。')
  return result.display_name
}

function normalizeCapsuleDetail(result: unknown): unknown {
  if (typeof result !== 'object' || result === null || Array.isArray(result)) return result
  const { preview, ...detail } = result as Record<string, unknown>
  // 已部署接口复用列表投影，详情中的摘要为空或等于已解锁正文的前三个码点。
  if (
    preview === null ||
    (detail.status === 'unlocked' &&
      typeof detail.body === 'string' &&
      preview === Array.from(detail.body).slice(0, 3).join(''))
  ) {
    return detail
  }
  return result
}

// API 与类型共用固定目录，所有操作均走真实 request，不加载合成样例。
export function listWhisperPosts(
  query: WhisperInputs['whisperPostsList']['query'],
  search: ContentSearch,
) {
  return requestWhisper('whisperPostsList', { query }, contentSearchParams(search))
}

export function callWhisper<K extends WhisperOperation>(
  operation: K,
  input: WhisperInputs[K],
  {
    anonymous = false,
    reconcile = false,
    onDirectoryState,
  }: { anonymous?: boolean; reconcile?: boolean; onDirectoryState?: (state: string) => void } = {},
): Promise<WhisperOutputs[K]> {
  return requestWhisper(operation, input, '', anonymous, reconcile, onDirectoryState)
}

async function requestWhisper<K extends WhisperOperation>(
  operation: K,
  input: WhisperInputs[K],
  searchParams = '',
  anonymous = false,
  reconcile = false,
  onDirectoryState?: (state: string) => void,
): Promise<WhisperOutputs[K]> {
  const spec = whisperOperations[operation]
  if (!spec || !matchesSchema(spec.input, input, whisperSchemas))
    throw new RequestError('请求参数不符合接口约定', -2)
  if (spec.private && !session.getToken())
    throw new RequestError('请先登录', 401, 'UNAUTHENTICATED', '', 401)
  const epoch = session.getEpoch()
  // 在发送前复制，确保等待期间的表单修改不会改变同次请求。
  const snapshot = JSON.parse(JSON.stringify(input)) as {
    path?: Record<string, string>
    query?: Record<string, string | number>
    data?: Record<string, unknown>
    key?: string
  }
  let url = spec.path.replace(/\{([^}]+)\}/g, (_, key: string) =>
    encodeURIComponent(snapshot.path![key]!),
  )
  const query = Object.entries(snapshot.query ?? {})
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('&')
  const params = [query, searchParams].filter(Boolean).join('&')
  if (params) url += '?' + params
  const publicRead = !spec.private && spec.method === 'GET'
  if (anonymous && !publicRead)
    throw new RequestError('当前操作需要登录', 401, 'UNAUTHENTICATED', '', 401)
  const response = await request<unknown>({
    url,
    method: spec.method,
    ...((operation === 'whisperCommentCreate' || operation === 'whisperCommentUpdate') &&
    !snapshot.data?.expected_profile_version
      ? { legacyComment: true }
      : {}),
    data: reconcile ? { original_request: snapshot.data } : snapshot.data,
    header: {
      'X-Whisper-Media-Version': '1',
      ...(reconcile ? { 'X-Comment-Reconcile': '1' } : {}),
      'X-Whisper-Anonymous-Name-Version': '1',
      ...(snapshot.key ? { 'Idempotency-Key': snapshot.key } : {}),
    },
    publicRead,
    ...(operation === 'whisperHelpGet' && onDirectoryState
      ? {
          validateResponse: (res: RequestResponse) => {
            const value = Object.entries(res.header ?? {}).find(
              ([name]) => name.toLowerCase() === 'help-directory-state',
            )?.[1]
            onDirectoryState(typeof value === 'string' ? value : '')
            return true
          },
        }
      : {}),
    ...(anonymous ? { auth: false } : {}),
    silent: true,
  })
  // 公开读取由请求层管理过期后的游客重试；私有结果仍按原会话校验。
  if (!publicRead && epoch !== session.getEpoch())
    throw new RequestError('会话已变化，请重新操作', -1)
  if (reconcile && (response as { command_outcome?: string })?.command_outcome === 'not_accepted')
    throw new RequestError('原请求未受理，正文已保留，可重新选择回复对象。', -4, 'NOT_ACCEPTED')
  const result = operation === 'whisperCapsuleGet' ? normalizeCapsuleDetail(response) : response
  if (spec.output ? !matchesSchema(spec.output, result, whisperSchemas) : result !== undefined)
    throw new RequestError('接口返回格式不符合约定，请刷新后重试', -3)
  return result as WhisperOutputs[K]
}
