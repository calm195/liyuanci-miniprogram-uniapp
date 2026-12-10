import { request, RequestError } from './request'
import { session } from './session'

type Options = {
  url: string
  filePath: string
  header: Record<string, string>
  timeout: number
  uploadFormData?: Record<string, string>
  onUploadProgress?: (percent: number) => void
}

const uploadHost =
  /^https:\/\/[a-z0-9][a-z0-9-]{0,49}-[0-9]{5,20}\.cos\.[a-z]{2}-[a-z0-9]+(?:-[a-z0-9]+)*\.myqcloud\.com\/?$/

// COS 只收到表单授权。业务令牌继续由同源请求适配器管理。
export async function uploadMediaFile<T>(options: Options): Promise<T> {
  const fallback = () => request<T>({ ...options, method: 'POST', silent: true })
  if (import.meta.env?.VITE_MEDIA_DIRECT_UPLOAD !== 'true' || typeof uni.getFileInfo !== 'function')
    return fallback()
  const epoch = session.getEpoch()
  function checkSession() {
    if (epoch !== session.getEpoch()) throw new RequestError('会话已变化，请重新操作', -1)
  }
  const file = await uni.getFileInfo({ filePath: options.filePath }).catch(() => null)
  checkSession()
  if (!file || !Number.isSafeInteger(file.size) || file.size < 1) return fallback()
  let intent: { url: string; fields: Record<string, string>; ticket: string }
  try {
    intent = await request({
      url: '/media-upload-intents',
      method: 'POST',
      header: options.header,
      silent: true,
      data: {
        target: '/api/v1' + options.url,
        method: 'POST',
        size: file.size,
        name: 'photo',
        media: 'application/octet-stream',
        ...(options.uploadFormData ? { value: options.uploadFormData['expected_version'] } : {}),
      },
    })
  } catch (error) {
    checkSession()
    if (error instanceof RequestError && error.statusCode === 404) return fallback()
    throw error
  }
  checkSession()
  if (
    !uploadHost.test(intent?.url) ||
    !intent.fields ||
    typeof intent.fields !== 'object' ||
    !Object.entries(intent.fields).every(
      ([name, value]) => name !== 'file' && typeof value === 'string',
    ) ||
    typeof intent.ticket !== 'string' ||
    !intent.ticket
  )
    throw new Error('图片上传授权不符合约定')
  await new Promise<void>((resolve, reject) => {
    let finished = false
    const task = uni.uploadFile({
      url: intent.url,
      filePath: options.filePath,
      name: 'file',
      formData: intent.fields,
      timeout: options.timeout,
      success: ({ statusCode }) => {
        finished = true
        // 同一预约的对象可能已上传，提交原预约核对正式回执。
        if ([200, 204, 409].includes(statusCode)) resolve()
        else reject(new Error('图片暂未上传成功，请重试'))
      },
      fail: () => {
        finished = true
        reject(new Error('未收到图片上传结果，请重试'))
      },
    })
    if (options.onUploadProgress) {
      task?.onProgressUpdate?.(({ progress }) => {
        if (!finished && epoch === session.getEpoch()) options.onUploadProgress?.(progress)
      })
    }
  })
  checkSession()
  options.onUploadProgress?.(100)
  return request<T>({
    url: options.url,
    method: 'POST',
    silent: true,
    timeout: options.timeout,
    header: { ...options.header, 'X-Media-Upload-Ticket': intent.ticket },
  })
}
