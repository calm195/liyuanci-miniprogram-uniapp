import { config } from '@/config'
import type { ApiResponse } from '@/types/api'
import { session } from './session'
import { contentSafetyMessage } from './content-safety'
export class RequestError extends Error {
  constructor(
    message: string,
    public readonly code: number,
    public readonly error_code = '',
    public readonly request_id = '',
    public readonly statusCode = 0,
    public readonly details?: unknown,
    public readonly block_index?: number,
    public readonly image_position?: number,
    public readonly businessError = false,
    public readonly retryAfter?: number,
  ) {
    super(message)
    this.name = 'RequestError'
  }
}
export interface RequestResponse {
  statusCode: number
  data: unknown
  header?: Record<string, unknown>
}

// 普通 HTTP 错误也会包装成 RequestError，只有服务端信封可用于结束写命令。
function hasBusinessError(response: RequestResponse) {
  if (!response.data || typeof response.data !== 'object' || Array.isArray(response.data))
    return false
  const body = response.data as Partial<ApiResponse<unknown>>
  const responseId = Object.entries(response.header ?? {}).find(
    ([name]) => name.toLowerCase() === 'x-request-id',
  )?.[1]
  return (
    response.statusCode >= 400 &&
    body.code === response.statusCode &&
    typeof body.message === 'string' &&
    typeof body.request_id === 'string' &&
    !!body.request_id.trim() &&
    (responseId === undefined || responseId === body.request_id) &&
    typeof body.error_code === 'string' &&
    /^[A-Z][A-Z_0-9]*$/.test(body.error_code)
  )
}
function retryDelay(header: RequestResponse['header']) {
  const value = String(
    Object.entries(header ?? {}).find(([name]) => name.toLowerCase() === 'retry-after')?.[1] ?? '',
  ).trim()
  if (!/^[0-9]+$/.test(value)) return undefined
  const seconds = Number(value)
  return Number.isSafeInteger(seconds) && seconds > 0 ? seconds : undefined
}
type RequestOptions = Omit<UniApp.RequestOptions, 'success' | 'fail' | 'complete' | 'url'> & {
  url: string
  auth?: boolean
  legacyComment?: boolean
  // 仅约定的任务盒 GET 请求声明新读取能力。公开混排缺少回显时仅保留旧版基础内容。
  boxRead?: 'required' | 'compatible'
  // 只有服务端允许匿名读取的 GET 才可开启，保留有效会话下的个性化投影。
  publicRead?: boolean
  silent?: boolean
  filePath?: string
  uploadFormData?: Record<string, string>
  onUploadProgress?: (percent: number) => void
  // 模块可按自己的正式契约验证封装、状态码与响应头。
  validateResponse?: (response: RequestResponse) => boolean
}
// 仅将明确的学生卡限制错误转换为可操作提示，不直接展示服务器内部消息。
function responseErrorMessage(
  status: number,
  code: string | undefined,
  path: string,
  auth: boolean | undefined,
) {
  if (code === 'CLIENT_UPGRADE_REQUIRED') return '请更新小程序后再操作'
  const safetyMessage = contentSafetyMessage({ error_code: code })
  if (safetyMessage) return safetyMessage
  if (status === 401) {
    if (path === '/auth/wechat-sessions') return '微信登录凭据无效，请重新登录'
    if (auth !== false) return '登录已过期，请重新登录'
  }
  if (path === '/me/student-card-assets') {
    if (status === 413 || code === 'STUDENT_CARD_IMAGE_TOO_LARGE')
      return '图片超过服务器大小上限，请压缩或裁剪后重新上传'
    if (code === 'STUDENT_CARD_NORMALIZED_IMAGE_TOO_LARGE')
      return '图片处理后超过服务器大小上限，请裁剪或降低分辨率后重新上传'
    if (code === 'STUDENT_CARD_PIXELS_EXCEEDED')
      return '图片像素超过服务器上限，请降低分辨率后重新上传'
    if (status === 400) return '服务器无法处理这张图片，请重新选择可正常打开的 PNG 或 JPEG 图片'
  }
  return '请求未完成，请稍后重试'
}

export function uploadFailure(message: string | undefined) {
  // 微信原生错误可能包含本地文件路径，只提取固定错误类型。
  const detail = message ?? ''
  if (/url not in domain list|domain.*not.*(?:allow|valid)/i.test(detail))
    return new RequestError('上传地址未通过微信校验', -1, 'UPLOAD_DOMAIN_NOT_ALLOWED')
  if (/timeout|timed out/i.test(detail))
    return new RequestError('等待上传结果超时', -1, 'UPLOAD_TIMEOUT')
  if (/no such file|file not found|file does not exist/i.test(detail))
    return new RequestError('本地图片无法读取', -1, 'UPLOAD_FILE_UNREADABLE')
  return new RequestError('未收到上传结果', -1, 'UPLOAD_TRANSPORT_FAILED')
}

// 开发联调仅放行回环和私有局域网 HTTP，避免把令牌发送到公网明文地址。
export function isAllowedApiBaseUrl(value: string): boolean {
  if (/^https:\/\/[^/]+(?:\/[^?#]*)?$/.test(value)) return true
  if (!config.isDev) return false
  const match = /^http:\/\/(localhost|\[::1\]|[0-9.]+)(?::([0-9]{1,5}))?(?:\/[^?#]*)?$/.exec(value)
  if (!match || (match[2] && (+match[2] < 1 || +match[2] > 65535))) return false
  if (match[1] === 'localhost' || match[1] === '[::1]') return true
  const octets = match[1]!.split('.')
  if (octets.some((part) => !/^(0|[1-9][0-9]{0,2})$/.test(part))) return false
  const parts = octets.map(Number)
  if (parts.length !== 4 || parts.some((part) => part < 0 || part > 255)) return false
  const [first, second] = parts
  return (
    first === 127 ||
    first === 10 ||
    (first === 172 && second! >= 16 && second! <= 31) ||
    (first === 192 && second === 168)
  )
}
// 同一过期会话的并发公开读取均可回到游客态；手动退出或换号后旧请求仍失效。
let lastExpiration: { before: number; after: number } | undefined

// 缺少回显时不能接受新版字段，也不重复请求带浏览记录的详情。旧包已支持的核实、撤回仍可使用。
function compatibleBoxData(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(compatibleBoxData)
  if (!value || typeof value !== 'object') return value
  const row: Record<string, unknown> = { ...value }
  for (const key of [
    'task_count',
    'completed_count',
    'card_kinds',
    'sealed_preview_version',
    'sealed_cards',
    'legacy_sealed_count',
    'quota',
    'list_version',
    'has_more',
  ])
    delete row[key]
  for (const key of ['items', 'public', 'mine'])
    if (key in row) row[key] = compatibleBoxData(row[key])
  return row
}
// 仅向配置的接口地址发送内存会话令牌；不记录请求正文或凭据。
export async function request<T>(options: RequestOptions): Promise<T> {
  const epoch = session.getEpoch()
  // 本请求引起的过期清理可以反馈；换号后的旧请求不能向新会话弹出提示。
  let feedbackEpoch = epoch
  try {
    if (config.useMock) throw new RequestError('合成模式不发送 API 请求', -1, 'REQUEST_NOT_SENT')
    if (!isAllowedApiBaseUrl(config.apiBaseUrl))
      throw new RequestError(
        config.isDev
          ? '请配置 HTTPS 或本机、局域网 HTTP API 地址（含 /api/v1）'
          : '请配置 HTTPS API 地址（含 /api/v1）',
        -1,
        'REQUEST_NOT_SENT',
      )
    // 游标是不透明字符串，点号等合法查询字符不能当作路径穿越。
    const pathname = options.url.split('?')[0]!
    let decodedPath = pathname
    let invalidPath = false
    // 代理与服务端可能分别解码，逐层检查编码分隔符后的点段。
    try {
      decodedPath = decodeURIComponent(decodedPath)
    } catch {
      invalidPath = true
    }
    while (!invalidPath) {
      if (decodedPath.split(/[\\/]/).some((part) => part === '.' || part === '..')) {
        invalidPath = true
        break
      }
      // 后续仅解码可能影响路径归一化的字符，保留资源标识中的字面百分号。
      const next = decodedPath.replace(/%(?:25|2e|2f|5c)/gi, (part) =>
        String.fromCharCode(Number.parseInt(part.slice(1), 16)),
      )
      if (next === decodedPath) break
      decodedPath = next
    }
    if (!/^\/(?!\/)[a-zA-Z0-9/_?=&%~.!'()*-]*$/.test(options.url) || invalidPath)
      throw new RequestError('接口路径无效', -1, 'REQUEST_NOT_SENT')
    const token = session.getToken()
    const boxRead =
      (!options.method || options.method === 'GET') && !options.filePath && options.boxRead
    const canRetryPublic =
      options.publicRead &&
      options.auth !== false &&
      token &&
      !options.filePath &&
      (!options.method || options.method === 'GET')
    async function readAsGuest() {
      feedbackEpoch = session.getEpoch()
      return request<T>({ ...options, auth: false, publicRead: false, silent: true })
    }
    const response = await new Promise<RequestResponse>((resolve, reject) => {
      const transport = {
        ...options,
        url: config.apiBaseUrl.replace(/\/$/, '') + options.url,
        timeout: options.timeout ?? 15000,
        header: {
          'X-Wish-Identity-Version': '2',
          ...(!options.filePath || pathname.startsWith('/task-box-')
            ? { 'X-Task-Box-Version': '1' }
            : {}),
          ...(boxRead ? { 'X-Task-Box-Read-Version': '2' } : {}),
          ...(options.legacyComment ? {} : { 'X-Comment-Experience-Version': '1' }),
          'X-Content-Notice-Version': '2',
          'X-Content-Topics-Version': '2',
          'X-Author-Verification-Version': '1',
          ...(options.filePath ? {} : { 'Content-Type': 'application/json' }),
          ...options.header,
          ...(options.auth !== false && token ? { Authorization: `Bearer ${token}` } : {}),
        },
        success: resolve,
        fail: (failure: UniApp.GeneralCallbackResult) => {
          // 微信错误可能携带地址等内部细节，只保留可识别的故障类别。
          const timeout = /timeout|timed out/i.test(failure?.errMsg ?? '')
          reject(
            timeout
              ? new RequestError('等待服务回复超时，请稍后再试', -1, 'REQUEST_TIMEOUT')
              : new RequestError('连接服务失败，请稍后再试', -1, 'REQUEST_TRANSPORT_FAILED'),
          )
        },
      }
      if (options.filePath) {
        let finished = false
        const task = uni.uploadFile({
          url: transport.url,
          filePath: options.filePath,
          name: 'file',
          formData: options.uploadFormData,
          header: transport.header,
          timeout: transport.timeout,
          success: (response) => {
            finished = true
            let body: unknown
            try {
              body = JSON.parse(response.data)
            } catch {
              // 无效正文仍走统一状态处理，确保上传返回 401 时清理会话。
              body = null
            }
            transport.success({ statusCode: response.statusCode, data: body })
          },
          fail: (failure) => {
            finished = true
            reject(uploadFailure(failure.errMsg))
          },
        })
        if (options.onUploadProgress) {
          task?.onProgressUpdate?.(({ progress }) => {
            if (!finished && epoch === session.getEpoch()) options.onUploadProgress?.(progress)
          })
        }
      } else {
        uni.request(transport)
      }
    })
    // 平台回调只交付响应；校验放在 Promise 之后，校验器抛错也会正常拒绝请求。
    if (epoch !== session.getEpoch()) {
      const expired =
        !session.getToken() &&
        lastExpiration?.before === epoch &&
        lastExpiration.after === session.getEpoch()
      if (expired && canRetryPublic) return await readAsGuest()
      // 同一令牌刚被并发 401 清掉时，仍核验注销受理凭据。换号、重新登录及普通响应一律隔离。
      if (
        !expired ||
        !token ||
        options.auth === false ||
        options.method !== 'POST' ||
        options.url !== '/me/deletion-requests' ||
        response.statusCode !== 202
      )
        throw new RequestError('会话已变化，请重新操作', -1, 'SESSION_CHANGED')
    }
    const body = response.data as ApiResponse<T>
    if (response.statusCode === 401 && options.auth !== false && token) {
      session.clear()
      feedbackEpoch = session.getEpoch()
      uni.$emit('auth:expired')
      // 账号订阅者会同步再次清理空会话；仍视为本次失效，不能误判成换号。
      if (!session.getToken()) {
        feedbackEpoch = session.getEpoch()
        lastExpiration = { before: epoch, after: feedbackEpoch }
        if (canRetryPublic) return await readAsGuest()
      }
    }
    if (options.validateResponse && !options.validateResponse(response))
      throw new RequestError('接口返回格式不符合约定', -3)
    if (response.statusCode === 204) return undefined as T
    if (
      response.statusCode >= 200 &&
      response.statusCode < 300 &&
      (!body || typeof body.code !== 'number' || typeof body.request_id !== 'string')
    )
      throw new RequestError(
        '接口返回格式错误',
        -2,
        'INVALID_RECEIPT',
        typeof body?.request_id === 'string' ? body.request_id : '',
        response.statusCode,
      )
    if (response.statusCode < 200 || response.statusCode >= 300 || body?.code !== 0)
      throw new RequestError(
        responseErrorMessage(
          response.statusCode,
          body?.error_code,
          pathname,
          options.publicRead && !token ? false : options.auth,
        ),
        body?.code || response.statusCode,
        body?.error_code,
        body?.request_id,
        response.statusCode,
        body?.details,
        typeof body?.block_index === 'number' ? body.block_index : undefined,
        typeof body?.image_position === 'number' ? body.image_position : undefined,
        hasBusinessError(response),
        retryDelay(response.header),
      )
    if (!body || typeof body.request_id !== 'string' || !('data' in body))
      throw new RequestError(
        '接口返回格式错误',
        -2,
        'INVALID_RECEIPT',
        body.request_id,
        response.statusCode,
      )
    if (boxRead) {
      const echoes = Object.entries(response.header || {}).filter(
        ([k]) => k.toLowerCase() === 'x-task-box-read-version',
      )
      if (echoes.length !== 1 || echoes[0]?.[1] !== '2') {
        if (boxRead === 'compatible' && !echoes.length) return compatibleBoxData(body.data) as T
        throw new RequestError(
          '任务盒读取能力暂不可用，请稍后重试。',
          -3,
          'BOX_VERSION_UNCONFIRMED',
        )
      }
    }
    return body.data
  } catch (error) {
    if (feedbackEpoch !== session.getEpoch())
      throw new RequestError('会话已变化，请重新操作', -1, 'SESSION_CHANGED')
    const failure = error instanceof RequestError ? error : new RequestError('请求处理失败', -1)
    if (!options.silent) uni.$emit?.('app:notice', { message: failure.message, kind: 'error' })
    throw failure
  }
}
