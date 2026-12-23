import { request, RequestError, uploadFailure } from './request'
import { session } from './session'

type DirectConfirmation = { ticket: string; size: number; outcomeUnknown: boolean }

export type MediaUploadRecovery = {
  pending?: { kind: 'server' } | ({ kind: 'direct' } & DirectConfirmation)
}

export type MediaUploadContext = { recovery: MediaUploadRecovery; active: () => boolean }

type Options<T> = {
  url: string
  filePath: string
  header: Record<string, string>
  timeout: number
  uploadFormData?: Record<string, string>
  // 直传票据按目标用途绑定授权所需字段。普通资料继续只使用版本。
  reservationValue?: string
  onUploadProgress?: (percent: number) => void
  validReceipt: (receipt: T) => boolean
}

const uploadHost =
  /^https:\/\/[a-z0-9][a-z0-9-]{0,49}-[0-9]{5,20}\.cos\.[a-z]{2}-[a-z0-9]+(?:-[a-z0-9]+)*\.myqcloud\.com\/?$/

type Intent = { url: string; fields: Record<string, string>; ticket: string }

function timeoutOrNetwork(error: RequestError) {
  return [
    'REQUEST_TIMEOUT',
    'REQUEST_TRANSPORT_FAILED',
    'UPLOAD_TIMEOUT',
    'UPLOAD_TRANSPORT_FAILED',
  ].includes(error.error_code)
}

function intentUnavailable(error: unknown) {
  return (
    error instanceof RequestError &&
    (error.statusCode === 404 ||
      error.statusCode === 408 ||
      (error.statusCode >= 500 &&
        (!error.businessError || error.error_code === 'MEDIA_UPLOAD_DIRECT_UNAVAILABLE')) ||
      timeoutOrNetwork(error))
  )
}

function confirmationUnavailable(error: unknown) {
  return (
    error instanceof RequestError &&
    error.businessError &&
    ((error.statusCode === 404 && error.error_code === 'MEDIA_UPLOAD_STAGING_MISSING') ||
      (error.statusCode === 503 &&
        ['MEDIA_UPLOAD_DIRECT_UNAVAILABLE', 'MEDIA_UPLOAD_TICKET_EXPIRED'].includes(
          error.error_code,
        )))
  )
}

function outcomeUnknown(error: unknown) {
  return (
    error instanceof RequestError &&
    (timeoutOrNetwork(error) ||
      error.error_code === 'INVALID_RECEIPT' ||
      error.statusCode === 408 ||
      error.statusCode >= 500 ||
      (error.statusCode >= 400 &&
        !error.businessError &&
        ![401, 403, 413, 429].includes(error.statusCode)))
  )
}

function uncertainReceipt() {
  return new RequestError(
    '上传结果尚未确认，请使用原请求核实。',
    -2,
    'MEDIA_UPLOAD_OUTCOME_UNKNOWN',
  )
}

function uploadToCOS<T>(
  intent: Intent,
  options: Options<T>,
  active: () => boolean,
): Promise<'confirm' | 'server'> {
  return new Promise((resolve, reject) => {
    let finished = false
    const task = uni.uploadFile({
      url: intent.url,
      filePath: options.filePath,
      name: 'file',
      formData: intent.fields,
      timeout: options.timeout,
      success: ({ statusCode }) => {
        finished = true
        // 重复对象或不确定的上游响应都先核实暂存对象。
        if ([200, 204, 408, 409].includes(statusCode) || statusCode >= 500) resolve('confirm')
        else if (statusCode === 429)
          reject(
            new RequestError('上传过于频繁，请稍后使用原请求重试。', 429, 'RATE_LIMITED', '', 429),
          )
        else resolve('server')
      },
      fail: (failure) => {
        finished = true
        if (/abort|cancel/i.test(failure?.errMsg ?? '')) {
          reject(new RequestError('上传已取消。', -1, 'UPLOAD_CANCELLED'))
          return
        }
        const error = uploadFailure(failure?.errMsg)
        if (error.error_code === 'UPLOAD_FILE_UNREADABLE') reject(error)
        else resolve(error.error_code === 'UPLOAD_DOMAIN_NOT_ALLOWED' ? 'server' : 'confirm')
      },
    })
    task?.onProgressUpdate?.(({ progress }) => {
      if (finished) return
      if (!active()) task.abort()
      else options.onUploadProgress?.(Math.min(progress, 99))
    })
  })
}

// 两条传输路径共用文件、表单和原幂等键，业务令牌只交给同源接口。
export async function uploadMediaFile<T>(
  options: Options<T>,
  context?: MediaUploadContext,
): Promise<T> {
  const epoch = session.getEpoch()
  const recovery = context?.recovery ?? {}
  const active = () => epoch === session.getEpoch() && (context?.active() ?? true)
  function guard() {
    if (!active()) throw new RequestError('会话或页面已变化，请重新操作。', -1, 'SESSION_CHANGED')
  }
  function accept(receipt: T) {
    guard()
    if (!options.validReceipt(receipt))
      throw new RequestError('接口返回格式错误', -2, 'INVALID_RECEIPT')
    delete recovery.pending
    return receipt
  }
  async function serverUpload() {
    guard()
    recovery.pending = { kind: 'server' }
    try {
      return accept(
        await request<T>({
          url: options.url,
          method: 'POST',
          silent: true,
          filePath: options.filePath,
          timeout: options.timeout,
          header: options.header,
          uploadFormData: options.uploadFormData,
          onUploadProgress: options.onUploadProgress,
        }),
      )
    } catch (error) {
      guard()
      if (
        !outcomeUnknown(error) &&
        !(error instanceof RequestError && [409, 429].includes(error.statusCode))
      )
        delete recovery.pending
      throw error
    }
  }
  async function reserve(size: number) {
    guard()
    const intent = await request<Intent>({
      url: '/media-upload-intents',
      method: 'POST',
      header: options.header,
      timeout: Math.min(options.timeout, 8000),
      silent: true,
      data: {
        target: '/api/v1' + options.url,
        method: 'POST',
        size,
        name: 'photo',
        media: 'application/octet-stream',
        ...(options.uploadFormData
          ? { value: options.reservationValue ?? options.uploadFormData.expected_version }
          : {}),
      },
    })
    guard()
    if (
      typeof intent?.url !== 'string' ||
      !uploadHost.test(intent.url) ||
      !intent.fields ||
      typeof intent.fields !== 'object' ||
      Array.isArray(intent.fields) ||
      !Object.entries(intent.fields).every(
        ([name, value]) => name !== 'file' && typeof value === 'string',
      ) ||
      typeof intent.ticket !== 'string' ||
      !intent.ticket
    )
      throw new Error('图片上传授权不符合约定')
    return intent
  }

  async function confirm(
    pending: Extract<MediaUploadRecovery['pending'], { kind: 'direct' }>,
    rechecking: boolean,
  ): Promise<T> {
    let renewed = false
    let replayed = false
    while (true) {
      guard()
      const before = pending.outcomeUnknown
      pending.outcomeUnknown = true
      try {
        return accept(
          await request<T>({
            url: options.url,
            method: 'POST',
            silent: true,
            timeout: options.timeout,
            header: { ...options.header, 'X-Media-Upload-Ticket': pending.ticket },
          }),
        )
      } catch (error) {
        guard()
        if (confirmationUnavailable(error)) {
          if (!before && !rechecking) return serverUpload()
          // 用户核实逾期的原请求时，仅重签同一个暂存对象。
          if (
            rechecking &&
            !renewed &&
            error instanceof RequestError &&
            error.error_code === 'MEDIA_UPLOAD_TICKET_EXPIRED'
          ) {
            try {
              const intent = await reserve(pending.size)
              pending.ticket = intent.ticket
            } catch {
              guard()
              throw uncertainReceipt()
            }
            renewed = true
            continue
          }
          throw uncertainReceipt()
        }
        if (outcomeUnknown(error)) {
          if (replayed) throw uncertainReceipt()
          replayed = true
          continue
        }
        pending.outcomeUnknown = before
        if (!(error instanceof RequestError && [409, 429].includes(error.statusCode)))
          delete recovery.pending
        throw error
      }
    }
  }

  guard()
  if (recovery.pending?.kind === 'server') return serverUpload()
  if (recovery.pending?.kind === 'direct') return confirm(recovery.pending, true)
  if (typeof uni.getFileInfo !== 'function') return serverUpload()
  const file = await uni.getFileInfo({ filePath: options.filePath }).catch(() => null)
  guard()
  if (!file || !Number.isSafeInteger(file.size) || file.size < 1) return serverUpload()
  let intent: Intent
  try {
    intent = await reserve(file.size)
  } catch (error) {
    guard()
    if (intentUnavailable(error)) return serverUpload()
    throw error
  }
  const outcome = await uploadToCOS(intent, options, active)
  guard()
  if (outcome === 'server') return serverUpload()
  options.onUploadProgress?.(100)
  const pending = {
    kind: 'direct' as const,
    ticket: intent.ticket,
    size: file.size,
    outcomeUnknown: false,
  }
  recovery.pending = pending
  return confirm(pending, false)
}
