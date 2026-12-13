import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createPinia, defineStore } from 'pinia'
import { loadRuntime } from './support/page-runtime.ts'

test('发布策略首次按现行权限处理，合并并发读取，旧服务恢复默认规则', async () => {
  const response = {
    version: 2,
    whisper_requires_verification: false,
    wish_requires_verification: false,
    comment_requires_verification: true,
  }
  const calls: unknown[] = []
  class RequestError extends Error {
    readonly statusCode: number
    constructor(statusCode: number) {
      super('合成策略读取失败')
      this.statusCode = statusCode
    }
  }
  let get = async (): Promise<unknown> => response
  const { useContentPublishingPolicyStore } = await loadRuntime(
    readFileSync(new URL('../src/stores/content-publishing-policy.ts', import.meta.url), 'utf8'),
    {
      defineStore,
      config: { useMock: false },
      RequestError,
      request: async (input: unknown) => {
        calls.push(input)
        return get()
      },
    },
  )
  const policy = useContentPublishingPolicyStore(createPinia())
  const policies = () => ['whisper', 'wish', 'comment'].map(policy.requiresVerification)
  assert.deepEqual(policies(), [true, true, false])
  await Promise.all([policy.refresh(), policy.refresh()])
  assert.deepEqual(calls, [
    {
      url: '/content-publishing-policy?version=2',
      method: 'GET',
      auth: false,
      publicRead: true,
      silent: true,
    },
  ])
  assert.deepEqual(policies(), [false, false, true])
  get = async () => ({ ...response, comment_requires_verification: 'true' })
  await policy.refresh()
  assert.deepEqual(policies(), [false, false, true])
  get = async () => {
    throw new RequestError(404)
  }
  await policy.refresh()
  assert.equal(policy.current, null)
  assert.deepEqual(policies(), [true, true, false])
})
