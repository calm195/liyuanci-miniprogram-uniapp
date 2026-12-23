import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { loadRuntime } from './support/page-runtime.ts'

const endpoint = 'https://synthetic-1234567890.cos.ap-shanghai.myqcloud.com'
const original = { 'Idempotency-Key': 'same-key' }
const receipt = { id: 'accepted' }

class RequestError extends Error {
  code: number
  error_code: string
  request_id: string
  statusCode: number
  businessError: boolean

  constructor(
    message: string,
    code: number,
    error_code = '',
    request_id = '',
    statusCode = 0,
    businessError = statusCode >= 400,
  ) {
    super(message)
    this.code = code
    this.error_code = error_code
    this.request_id = request_id
    this.statusCode = statusCode
    this.businessError = businessError
  }
}

type Request = Record<string, unknown>
type Upload = Request & {
  success: (output: { statusCode: number }) => void
  fail: (output: { errMsg: string }) => void
}

async function setup({
  intent,
  confirm,
  send,
  fallback,
}: {
  intent?: (input: Request) => unknown
  confirm?: (input: Request) => unknown
  send?: (input: Upload) => void
  fallback?: (input: Request) => unknown
} = {}) {
  const source = readFileSync(new URL('../src/utils/media-upload.ts', import.meta.url), 'utf8')
  const requestCalls: Request[] = []
  const uploads: Upload[] = []
  const progress: number[] = []
  const recovery = {}
  let epoch = 1
  let visible = true
  const runtime = await loadRuntime(source, {
    RequestError,
    uploadFailure: (detail: string) => {
      const code = detail.includes('domain') ? 'UPLOAD_DOMAIN_NOT_ALLOWED' : 'UPLOAD_TIMEOUT'
      return new RequestError('上传未结束', -1, code)
    },
    session: { getEpoch: () => epoch },
    uni: {
      getFileInfo: async () => ({ size: 2049 }),
      uploadFile: (input: Upload) => {
        uploads.push(input)
        if (send) send(input)
        else input.success({ statusCode: 204 })
      },
    },
    request: async (input: Request) => {
      requestCalls.push(input)
      if (input.url === '/media-upload-intents') {
        return intent
          ? intent(input)
          : {
              url: endpoint,
              fields: { key: 'staged-object', policy: 'synthetic' },
              ticket: 'confirm',
            }
      }
      if (input.filePath) return fallback ? fallback(input) : receipt
      return confirm ? confirm(input) : receipt
    },
  })
  const options = {
    url: '/wish-images',
    filePath: 'temporary-photo',
    header: original,
    timeout: 5000,
    validReceipt: (value: { id?: string } | undefined) => value?.id === receipt.id,
    onUploadProgress: (percent: number) => progress.push(percent),
  }
  return {
    uploadMediaFile: runtime.uploadMediaFile,
    session: { getEpoch: () => epoch },
    upload: () => runtime.uploadMediaFile(options, { recovery, active: () => visible }),
    requestCalls,
    uploads,
    options,
    recovery,
    progress,
    changeSession: () => epoch++,
    leavePage: () => {
      visible = false
    },
  }
}

const confirmationHeaders = {
  ...original,
  'X-Media-Upload-Ticket': 'confirm',
}

test('默认直传签名 URL，预约和确认沿用同键，COS 不收到业务凭据', async () => {
  const { upload, requestCalls, uploads, options, progress } = await setup()
  assert.deepEqual(await upload(), receipt)
  assert.equal(requestCalls[0]?.url, '/media-upload-intents')
  assert.deepEqual(requestCalls[0]?.data, {
    target: '/api/v1/wish-images',
    method: 'POST',
    size: 2049,
    name: 'photo',
    media: 'application/octet-stream',
  })
  assert.deepEqual(requestCalls[0]?.header, original)
  assert.equal(uploads[0]?.url, endpoint)
  assert.equal(uploads[0]?.filePath, options.filePath)
  assert.equal(uploads[0]?.header, undefined)
  assert.deepEqual(requestCalls[1]?.header, confirmationHeaders)
  assert.equal(requestCalls[1]?.filePath, undefined)
  assert.deepEqual(progress, [100])
})

test('预约通道故障或微信域名拒绝时沿用原文件和幂等键中转一次', async () => {
  for (const recipe of [
    {
      intent: () => {
        throw new RequestError('旧 API', 404, '', '', 404)
      },
    },
    {
      intent: () => {
        throw new RequestError('签名不可用', 503, 'MEDIA_UPLOAD_DIRECT_UNAVAILABLE', '', 503)
      },
    },
    {
      intent: () => {
        throw new RequestError('预约超时', -1, 'REQUEST_TIMEOUT')
      },
    },
    { send: (input: Upload) => input.fail({ errMsg: 'url not in domain list' }) },
    { send: (input: Upload) => input.success({ statusCode: 403 }) },
  ]) {
    const { upload, requestCalls, options } = await setup(recipe)
    assert.deepEqual(await upload(), receipt)
    assert.equal(requestCalls.length, 2)
    assert.equal(requestCalls[1]?.filePath, options.filePath)
    assert.deepEqual(requestCalls[1]?.header, original)
  }
})

test('COS 超时和同键冲突先核实已暂存对象，明确对象缺失时才中转', async () => {
  for (const send of [
    (input: Upload) => input.fail({ errMsg: 'uploadFile:fail timeout' }),
    (input: Upload) => input.success({ statusCode: 409 }),
  ]) {
    const resolved = await setup({ send })
    assert.deepEqual(await resolved.upload(), receipt)
    assert.deepEqual(resolved.requestCalls[1]?.header, confirmationHeaders)
    assert.equal(resolved.requestCalls[1]?.filePath, undefined)
  }
  const missing = await setup({
    confirm: () => {
      throw new RequestError('暂存对象缺失', 404, 'MEDIA_UPLOAD_STAGING_MISSING', '', 404)
    },
  })
  assert.deepEqual(await missing.upload(), receipt)
  assert.equal(missing.requestCalls.length, 3)
  assert.deepEqual(missing.requestCalls[2]?.header, original)
  assert.equal(missing.requestCalls[2]?.filePath, missing.options.filePath)
})

test('确认结果未知时同票同键核实，后续明确的暂存错误仍保留原请求', async () => {
  let confirms = 0
  const { upload, requestCalls, uploads } = await setup({
    confirm: () => {
      switch (++confirms) {
        case 1:
          throw new RequestError('代理未返回业务响应', 404, '', '', 404, false)
        case 2:
          throw new RequestError('暂存读取不可用', 503, 'MEDIA_UPLOAD_DIRECT_UNAVAILABLE', '', 503)
        default:
          return receipt
      }
    },
  })
  await assert.rejects(upload(), /结果尚未确认/)
  assert.deepEqual(await upload(), receipt)
  assert.equal(uploads.length, 1)
  assert.equal(requestCalls.length, 4)
  for (const call of requestCalls.slice(1)) {
    assert.deepEqual(call.header, confirmationHeaders)
    assert.equal(call.filePath, undefined)
  }
})

test('过期的原确认只在用户重试时续签并核实，沿用原对象且无需重新上传', async () => {
  let confirms = 0
  let reservations = 0
  const { upload, requestCalls, uploads } = await setup({
    confirm: () => {
      switch (++confirms) {
        case 1:
        case 2:
          return { malformed: true }
        case 3:
          throw new RequestError('票据过期', 503, 'MEDIA_UPLOAD_TICKET_EXPIRED', '', 503)
        default:
          return receipt
      }
    },
    intent: () => ({
      url: endpoint,
      fields: { key: 'staged-object' },
      ticket: 'ticket-' + ++reservations,
    }),
  })
  await assert.rejects(upload(), /结果尚未确认/)
  assert.deepEqual(await upload(), receipt)
  assert.equal(uploads.length, 1)
  assert.equal(reservations, 2)
  assert.deepEqual(requestCalls[0]?.data, requestCalls[4]?.data)
  assert.deepEqual(requestCalls[0]?.header, requestCalls[4]?.header)
  for (const call of requestCalls.slice(1, 4))
    assert.deepEqual(call.header, { ...original, 'X-Media-Upload-Ticket': 'ticket-1' })
  assert.deepEqual(requestCalls[5]?.header, { ...original, 'X-Media-Upload-Ticket': 'ticket-2' })
})

test('审核中保留原确认票据，中转结果未知时原样核实服务端上传', async () => {
  let confirms = 0
  const review = await setup({
    confirm: () => {
      if (++confirms === 1) throw new RequestError('审核中', 409, 'MEDIA_REVIEW_PENDING', '', 409)
      return receipt
    },
  })
  await assert.rejects(review.upload(), /审核中/)
  assert.deepEqual(await review.upload(), receipt)
  assert.equal(review.uploads.length, 1)
  assert.deepEqual(review.requestCalls[2]?.header, confirmationHeaders)

  let uploads = 0
  const server = await setup({
    send: (upload) => upload.fail({ errMsg: 'url not in domain list' }),
    fallback: () => {
      if (++uploads === 1) throw new RequestError('中转超时', -1, 'UPLOAD_TIMEOUT')
      return receipt
    },
  })
  await assert.rejects(server.upload(), /中转超时/)
  assert.deepEqual(await server.upload(), receipt)
  assert.equal(server.requestCalls.length, 3)
  assert.equal(server.uploads.length, 1)
  assert.deepEqual(server.requestCalls[2], server.requestCalls[1])
})

test('两端限流、取消、业务拒绝和签名地址不合法时不切到服务器上传', async () => {
  for (const recipe of [
    {
      intent: () => {
        throw new RequestError('限流', 429, 'RATE_LIMITED', '', 429)
      },
    },
    {
      intent: () => {
        throw new RequestError('未授权', 403, 'FORBIDDEN', '', 403)
      },
    },
    { send: (input: Upload) => input.success({ statusCode: 429 }) },
    { send: (input: Upload) => input.fail({ errMsg: 'uploadFile:fail abort' }) },
    { intent: () => ({ url: endpoint + '.invalid', fields: {}, ticket: 'confirm' }) },
    {
      confirm: () => {
        throw new RequestError('业务拒绝', 400, 'VALIDATION_FAILED', '', 400)
      },
    },
  ]) {
    const { upload, requestCalls } = await setup(recipe)
    await assert.rejects(upload())
    assert.equal(
      requestCalls.some(({ filePath }) => !!filePath),
      false,
    )
  }
})

test('换号和离页都停止当前确认和自动回退', async () => {
  for (const stop of ['changeSession', 'leavePage'] as const) {
    const scenario = await setup({
      send: (input: Upload) => {
        scenario[stop]()
        input.fail({ errMsg: 'url not in domain list' })
      },
    })
    await assert.rejects(scenario.upload(), /会话或页面已变化/)
    assert.equal(scenario.requestCalls.length, 1)
  }
})

async function feedbackService(fixture: Awaited<ReturnType<typeof setup>>) {
  const source = readFileSync(new URL('../src/api/task-box.ts', import.meta.url), 'utf8')
  const api = await loadRuntime(source, {
    RequestError,
    createImageDownloadQueue: () => ({}),
    session: fixture.session,
    uploadMediaFile: fixture.uploadMediaFile,
  })
  return {
    upload: (taskId = 'task-a', version = 3, key = 'same-key', path = 'temporary-photo') =>
      api.uploadFeedback(path, { id: taskId, version }, key, {
        active: () => true,
        recovery: fixture.recovery,
      }),
    failure: api.boxFailure,
  }
}
const reviewing = new RequestError('待审', 409, 'MEDIA_REVIEW_PENDING', '', 409)
const approved = { id: 'image-id', status: 'approved', version: 1 }

test('任务反馈直传绑定任务与版本，检查中同票据核实，拒绝切换原图、键、任务或账号', async () => {
  let n = 0
  const fixture = await setup({
    confirm: () => {
      if (n++ === 0) throw reviewing
      return approved
    },
  })
  const api = await feedbackService(fixture)
  await assert.rejects(api.upload(), /待审/)
  assert.match(api.failure(reviewing), /原图重试/)
  assert.equal((fixture.requestCalls[0]?.data as Request).value, 'task-a:3')
  assert.deepEqual(fixture.requestCalls[0]?.header, original)
  await assert.rejects(api.upload('task-b'), /已变化/)
  await assert.rejects(api.upload('task-a', 4), /已变化/)
  await assert.rejects(api.upload('task-a', 3, 'other'), /已变化/)
  await assert.rejects(api.upload('task-a', 3, 'same-key', 'other-path'), /已变化/)
  assert.deepEqual(await api.upload(), approved)
  fixture.changeSession()
  await assert.rejects(api.upload(), /已变化/)
  assert.equal(fixture.uploads.length, 1)
  assert.deepEqual(
    fixture.requestCalls.slice(1).map((o) => o.header),
    [confirmationHeaders, confirmationHeaders],
  )
  assert.equal(fixture.uploads[0]?.header, undefined)
})
test('反馈中转同键同图保留版本，收到 approved 后才接受图片', async () => {
  let n = 0
  const fixture = await setup({
    intent: () => {
      throw new RequestError('旧API', 404, '', '', 404)
    },
    fallback: () => {
      n++
      if (n === 1) throw reviewing
      if (n === 2) return { ...approved, status: 'pending' }
      return approved
    },
  })
  const api = await feedbackService(fixture)
  await assert.rejects(api.upload(), /待审/)
  await assert.rejects(api.upload(), /接口返回格式错误/)
  assert.deepEqual(await api.upload(), approved)
  assert.equal(fixture.uploads.length, 0)
  assert.equal(fixture.requestCalls.length, 4)
  for (const req of fixture.requestCalls.slice(1)) {
    assert.equal(req.url, '/task-box-feedback-images')
    assert.equal(req.method, 'POST')
    assert.equal(req.filePath, 'temporary-photo')
    assert.deepEqual(req.header, original)
    assert.deepEqual(req.uploadFormData, { task_id: 'task-a', expected_version: '3' })
  }
})
