import { request, RequestError } from '@/utils/request'
import { session } from '@/utils/session'
import { config } from '@/config'
import { createImageDownloadQueue } from '@/utils/image-download-queue'
import { uploadMediaFile, type MediaUploadContext } from '@/utils/media-upload'
import type {
  BoxHome,
  BoxPrivateCard,
  BoxEvent,
  BoxPage,
  BoxDetail,
  BoxHistory,
  BoxReceipt,
} from '@/types/task-box'
import type { IdentityInput } from '@/types/whispers'
import {
  boxEvent,
  boxHome,
  privateCard,
  boxReceipt,
  boxDetail,
  boxPage,
  historyRow,
  checkBox,
  revealed,
  validBoxBody,
} from '@/utils/task-box'

const escaped = encodeURIComponent
const query = (page: number) => 'page=' + page + '&page_size=20'
export async function boxEvents() {
  const events: BoxEvent[] = []
  for (let page = 1; ; page++) {
    const result = boxPage(
      await request<BoxPage<BoxEvent>>({
        boxRead: 'compatible',
        url: '/task-box-events?' + query(page),
        publicRead: true,
        silent: true,
      }),
      page,
    )
    events.push(...result.items.map(boxEvent))
    if (!result.items.length || page * result.page_size >= result.total) break
  }
  return events.filter(
    (event) => event.enabled && (event.phase === 'collecting' || event.phase === 'open'),
  )
}
export async function boxEventHistory(page: number) {
  const result = boxPage(
    await request<BoxPage<BoxEvent>>({
      boxRead: 'compatible',
      url: '/task-box-events/history?' + query(page),
      publicRead: true,
      silent: true,
    }),
    page,
  )
  const items = result.items.map(boxEvent)
  checkBox(items.every((event) => revealed(event.phase)))
  return { ...result, items }
}
export async function readBoxEvent(id: string) {
  if (!id) return
  try {
    const event = boxEvent(
      await request<BoxEvent>({
        boxRead: 'compatible',
        url: '/task-box-events/' + escaped(id),
        publicRead: true,
        silent: true,
      }),
    )
    checkBox(event.id === id && (event.phase === 'collecting' || revealed(event.phase)))
    return event
  } catch (error) {
    if (
      error instanceof RequestError &&
      error.statusCode === 404 &&
      error.error_code === 'NOT_FOUND'
    )
      return
    throw error
  }
}
export async function myBoxes(role: 'owner' | 'sender', eventId: string, page: number) {
  const result = boxPage(
    await request<BoxPage<BoxHistory>>({
      boxRead: 'compatible',
      url:
        '/me/task-boxes?role=' +
        role +
        '&' +
        query(page) +
        (eventId ? '&event_id=' + escaped(eventId) : ''),
      silent: true,
    }),
    page,
  )
  return {
    ...result,
    items: result.items.map((row) => {
      checkBox(!eventId || eventId === row.event_id)
      return historyRow(row, role === 'owner')
    }),
  }
}
const wishTasks = (id: string) => '/wishes/' + escaped(id) + '/task-box-tasks'
const taskPath = (id: string) => '/task-box-tasks/' + escaped(id)
export async function readTasks(
  id: string,
  eventId: string,
  owner: boolean,
  page: number,
  anonymous: boolean,
  listVersion?: string,
) {
  const result = await request<BoxDetail>({
    boxRead: listVersion ? 'required' : 'compatible',
    url:
      wishTasks(id) +
      '?' +
      query(page) +
      (listVersion ? '&list_version=' + escaped(listVersion) : ''),
    // 登录态包含本人提交状态，不将受限读取自动降级为游客请求。
    auth: !anonymous,
    silent: true,
  })
  return boxDetail(result, eventId, page, owner)
}
export type BoxCommand = {
  url: string
  method: 'POST' | 'PUT'
  data: Record<string, unknown>
  key: string
  target?: string
}
export async function runBoxCommand({ url, method, data, key, target }: BoxCommand) {
  const receipt = await request<BoxReceipt>({
    url,
    method,
    data,
    header: { 'Idempotency-Key': key },
    silent: true,
  })
  const result = boxReceipt(receipt, target)
  if (url.endsWith('/withdraw')) checkBox(result.status === 'withdrawn')
  else if (url.endsWith('/task-box-tasks') || method === 'PUT') checkSubmission(result)
  else checkBox(['pending', 'approved', 'rejected', 'withdrawn', 'removed'].includes(result.status))
  return result
}
function checkSubmission(receipt: BoxReceipt) {
  checkBox(['submitted', 'withdrawn', 'rejected', 'removed'].includes(receipt.status))
}
export function sendTask(
  id: string,
  event: BoxEvent,
  version: number,
  kind: string,
  body: string,
  identity: IdentityInput,
  profileVersion: number,
  key: string,
) {
  checkBox(event.kinds.includes(kind) && validBoxBody(body))
  return runBoxCommand({
    url: wishTasks(id),
    method: 'POST',
    data: {
      kind,
      body,
      sealed_preview_version: 1,
      expected_task_box_event_version: event.version,
      expected_post_version: version,
      identity,
      expected_profile_version: profileVersion,
    },
    key,
  })
}
export async function resolveTask(wishId: string, key: string) {
  const receipt = await request<BoxReceipt>({
    url: '/me/task-box-receipts/resolve',
    method: 'POST',
    data: { wish_id: wishId, key },
    silent: true,
  })
  const result = boxReceipt(receipt)
  if (result.status === 'not_accepted') return null
  checkSubmission(result)
  return result
}

export async function myBoxHome() {
  return boxHome(
    await request<BoxHome>({ url: '/me/task-boxes/home', boxRead: 'required', silent: true }),
  )
}
export async function boxCategories(keyword = '', cursor = '') {
  const data = await request<{ items: { name: string }[]; next_cursor?: string | null }>({
    url:
      '/task-box-categories?limit=20' +
      (keyword.trim() ? '&q=' + escaped(keyword.trim()) : '') +
      (cursor ? '&cursor=' + escaped(cursor) : ''),
    boxRead: 'required',
    silent: true,
  })
  checkBox(
    Array.isArray(data?.items) &&
      data.items.every(
        (row) =>
          typeof row?.name === 'string' && row.name.trim() === row.name && row.name.length > 0,
      ) &&
      (!data.next_cursor || typeof data.next_cursor === 'string'),
  )
  return data
}
const ownCardPath = (id: string) => '/me/task-box-tasks/' + escaped(id)
export async function myBoxCard(id: string, wishId: string, eventId: string) {
  const row = await request<BoxPrivateCard>({
    url: ownCardPath(id),
    boxRead: 'required',
    silent: true,
  })
  return privateCard(row, id, wishId, eventId)
}
export async function editMyCard(card: BoxPrivateCard, body: string, key: string) {
  checkBox(
    validBoxBody(body) &&
      card.allowed_actions.includes('edit') &&
      card.event.phase === 'collecting',
  )
  return runBoxCommand({
    url: ownCardPath(card.id),
    method: 'PUT',
    data: {
      body,
      expected_revision: card.revision,
      expected_task_box_event_version: card.event.version,
    },
    target: card.id,
    key,
  })
}
export async function resolveCardEdit(id: string, key: string) {
  const receipt = await request<BoxReceipt>({
    url: ownCardPath(id) + '/resolve',
    method: 'POST',
    data: { key },
    silent: true,
  })
  if (receipt?.status === 'not_accepted' && receipt.id === id) return null
  const result = boxReceipt(receipt, id)
  checkSubmission(result)
  return result
}
export type BoxAction =
  'reply' | 'edit' | 'withdraw' | 'withdrawReply' | 'report' | 'feedback' | 'withdrawFeedback'
export function taskCommand(
  action: BoxAction,
  subject: BoxReceipt,
  key: string,
  body = '',
  imageIds: string[] = [],
  signer?: { identity: IdentityInput; expected_profile_version: number },
): BoxCommand {
  const target = subject.id
  const data = { expected_version: subject.version }
  const path = taskPath(target)
  if (action === 'withdrawFeedback')
    return {
      url: '/me/task-box-feedback/' + escaped(target) + '/withdraw',
      method: 'POST',
      data,
      key,
      target,
    }
  if (action === 'withdraw' || action === 'withdrawReply')
    return { url: path + '/withdraw', method: 'POST', data, key, target }
  checkBox(validBoxBody(body))
  if (action === 'report')
    return { url: path + '/report', method: 'POST', data: { ...data, reason: body }, key }
  if (action === 'reply')
    return { url: path + '/replies', method: 'POST', data: { ...data, body, ...signer }, key }
  if (action === 'edit') return { url: path, method: 'PUT', data: { ...data, body }, key, target }
  checkBox(
    imageIds.length <= 3 &&
      new Set(imageIds).size === imageIds.length &&
      imageIds.every((id) => !!id),
  )
  return {
    url: path + '/feedback',
    method: 'POST',
    data: { ...data, body, image_ids: imageIds },
    key,
  }
}
export function refused(error: unknown) {
  return (
    error instanceof RequestError &&
    error.error_code !== 'MEDIA_REVIEW_PENDING' &&
    (error.error_code === 'REQUEST_NOT_SENT' ||
      (error.businessError &&
        error.statusCode >= 400 &&
        error.statusCode < 500 &&
        ![401, 408, 429].includes(error.statusCode)))
  )
}
export function boxFailure(error: unknown) {
  if (error instanceof RequestError) {
    if (error.error_code === 'TASK_BOX_CARD_LIMIT') return '本盒已投满 2 张，请管理已有投递。'
    if (error.error_code === 'CLIENT_UPGRADE_REQUIRED') return '请更新小程序后再试。'
    if (error.error_code === 'MEDIA_REVIEW_PENDING')
      return '图片审核中，请稍后保持原图重试。本次反馈尚未提交。'
    switch (error.statusCode) {
      case 401:
        return '登录已过期，请重新登录。'
      case 403:
        return '当前无权操作，请核对认证和发言资格。'
      case 404:
      case 410:
        return '内容已不可用。'
      case 409:
        return '活动或内容已变化，请核对后再操作。'
      case 429:
        return '操作过于频繁，请稍后再试。'
    }
    return error.message
  }
  return '任务盒信息暂不可用。'
}
// 一份重试凭证只核实同一会话、原图和任务快照，禁止用新任务或新账号续传。
const uploadScopes = new WeakMap<MediaUploadContext['recovery'], string>()
export async function uploadFeedback(
  filePath: string,
  subject: BoxReceipt,
  key: string,
  context: MediaUploadContext,
) {
  const scope = JSON.stringify([session.getEpoch(), subject.id, subject.version, key, filePath])
  const original = uploadScopes.get(context.recovery)
  if (original && original !== scope)
    throw new RequestError('任务或账号已变化，请重新选择图片。', -1, 'SESSION_CHANGED')
  uploadScopes.set(context.recovery, scope)
  return uploadMediaFile<BoxReceipt>(
    {
      url: '/task-box-feedback-images',
      filePath,
      timeout: 120000,
      header: { 'Idempotency-Key': key },
      uploadFormData: { task_id: subject.id, expected_version: String(subject.version) },
      reservationValue: subject.id + ':' + subject.version,
      validReceipt: (result) =>
        typeof result?.id === 'string' &&
        !!result.id.trim() &&
        result.status === 'approved' &&
        Number.isSafeInteger(result.version) &&
        result.version > 0,
    },
    context,
  )
}
const downloads = createImageDownloadQueue(3)
// 反馈图片每次按反馈版本重新授权，私有临时路径不写入缓存。
export function releaseBoxImage(path: string) {
  if (path) uni.getFileSystemManager?.().unlink({ filePath: path, fail: () => {} })
}
export function feedbackImage(
  feedback: BoxReceipt,
  id: string,
  variant: 'thumbnail' | 'preview' | 'original',
  anonymous: boolean,
) {
  const epoch = session.getEpoch()
  const token = anonymous ? '' : session.getToken()
  const path =
    '/task-box-feedback-images/' +
    escaped(id) +
    '?feedback_id=' +
    escaped(feedback.id) +
    '&expected_version=' +
    feedback.version +
    '&variant=' +
    variant
  return downloads.request(JSON.stringify([epoch, path, anonymous]), () => {
    let download: UniApp.DownloadTask | undefined
    let cancelled = false
    const promise = new Promise<string>((resolve, reject) => {
      if (epoch !== session.getEpoch()) return reject(new Error('请重新打开图片'))
      download = uni.downloadFile({
        url: config.apiBaseUrl.replace(/\/$/, '') + path,
        header: {
          'X-Task-Box-Version': '1',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        timeout: 30000,
        success: (res) => {
          if (cancelled || epoch !== session.getEpoch() || res.statusCode !== 200) {
            releaseBoxImage(res.tempFilePath)
            reject(new Error('图片暂不可查看'))
          } else resolve(res.tempFilePath)
        },
        fail: () => reject(new Error('图片暂不可查看')),
      })
    })
    return {
      promise,
      cancel() {
        cancelled = true
        download?.abort()
      },
    }
  })
}
