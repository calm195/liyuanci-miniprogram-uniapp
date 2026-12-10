import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { loadRuntime } from './support/page-runtime.ts'

test('小程序把待审图片传到 COS，换会话后不发送业务确认', async () => {
  const endpoint = 'https://synthetic-1234567890.cos.ap-shanghai.myqcloud.com'
  const progress: number[] = []
  const options = {
    url: '/wish-images',
    filePath: 'temporary-photo',
    header: { 'Idempotency-Key': 'same-key' },
    timeout: 5000,
    onUploadProgress: (percent: number) => progress.push(percent),
  }
  const calls: Record<string, unknown>[] = []
  const uploads: Record<string, unknown>[] = []
  let epoch = 1
  let changeSession = false
  let location = endpoint
  const source = readFileSync(new URL('../src/utils/media-upload.ts', import.meta.url), 'utf8')
  const runtime = await loadRuntime(
    source.replace('import.meta.env?.VITE_MEDIA_DIRECT_UPLOAD', "'true'"),
    {
      RequestError: Error,
      session: { getEpoch: () => epoch },
      uni: {
        getFileInfo: async () => ({ size: 2049 }),
        uploadFile: (input: Record<string, unknown> & { success: (output: unknown) => void }) => {
          uploads.push(input)
          if (changeSession) epoch++
          input.success({ statusCode: 204 })
        },
      },
      request: async (input: Record<string, unknown>) => {
        calls.push(input)
        if (input.url === '/media-upload-intents')
          return {
            url: location,
            fields: { key: 'staged-object', policy: 'synthetic' },
            ticket: 'confirm',
          }
        return { id: 'published' }
      },
    },
  )
  assert.deepEqual(await runtime.uploadMediaFile(options), { id: 'published' })
  assert.equal(calls[0]?.url, '/media-upload-intents')
  assert.deepEqual(calls[0]?.data, {
    target: '/api/v1/wish-images',
    method: 'POST',
    size: 2049,
    name: 'photo',
    media: 'application/octet-stream',
  })
  assert.equal(uploads[0]?.url, endpoint)
  assert.equal(uploads[0]?.filePath, options.filePath)
  assert.equal(uploads[0]?.header, undefined)
  assert.deepEqual(calls[1]?.header, {
    'Idempotency-Key': 'same-key',
    'X-Media-Upload-Ticket': 'confirm',
  })
  assert.equal(calls[1]?.filePath, undefined)
  assert.deepEqual(progress, [100])

  changeSession = true
  await assert.rejects(runtime.uploadMediaFile(options), /会话已变化/)
  assert.deepEqual(progress, [100])
  assert.equal(calls.length, 3)
  location += '.example.test'
  await assert.rejects(runtime.uploadMediaFile(options), /上传授权不符合约定/)
  assert.equal(uploads.length, 2)
})
