import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { reactive } from 'vue'
import { createPinia, defineStore, setActivePinia } from 'pinia'
import { loadRuntime, pageScript, settle } from './support/page-runtime.ts'
import {
  canDeleteAccount,
  validDeletionReceipt,
  deletionAccepted,
  deletionStatus,
} from '../src/utils/deletion.ts'

const actor = {
  id: 'synthetic-owner',
  version: 8,
  verification: 'unverified' as const,
  allowed_actions: ['postMeDeletionRequests'],
  penalty_notice: '合成受限状态',
}
const accepted = {
  deletion_receipt: 'synthetic-job.synthetic-authentication',
  status: 'processing',
}
type Input = {
  url: string
  method?: string
  auth?: boolean
  data?: unknown
  header?: Record<string, string>
}
class RequestError extends Error {
  statusCode: number
  constructor(statusCode: number) {
    super('合成失败')
    this.statusCode = statusCode
  }
}
async function setup(realRequest = false) {
  setActivePinia(createPinia())
  let epoch = 1
  let token = 'synthetic-token'
  let clears = 0
  const user = reactive({
    user: structuredClone(actor) as typeof actor | null,
    validated: true,
    isLoggedIn: true,
    expired: false,
    refresh: async () => {},
    clearSession: () => {
      clears++
      epoch++
      token = ''
      user.user = null
      user.validated = false
      user.isLoggedIn = false
    },
  })
  const config = { useMock: false, apiBaseUrl: 'https://review.invalid/api/v1' }
  const purged: string[] = []
  const session = { getEpoch: () => epoch, getToken: () => token }
  const calls: Input[] = []
  let transport: (input: Input) => Promise<unknown> = async (input) =>
    input.method === 'POST' ? accepted : { status: 'processing' }
  const http = await loadRuntime(
    readFileSync(new URL('../src/utils/request.ts', import.meta.url), 'utf8'),
    {
      config,
      session: {
        ...session,
        clear: () => {
          token = ''
          epoch++
        },
      },
      uni: {
        request: (input: Input & { success: (value: unknown) => void; fail: () => void }) => {
          void transport(input).then(input.success, input.fail)
        },
        $emit: (event: string) => {
          if (event === 'auth:expired') {
            user.clearSession()
            user.expired = true
          }
        },
      },
    },
  )
  const api = await loadRuntime(
    readFileSync(new URL('../src/api/deletion.ts', import.meta.url), 'utf8'),
    {
      request: async (input: Input) => {
        calls.push(input)
        return realRequest ? http.request(input) : transport(input)
      },
    },
  )
  const module = await loadRuntime(
    readFileSync(new URL('../src/stores/deletion.ts', import.meta.url), 'utf8'),
    {
      defineStore,
      useUserStore: () => user,
      config,
      session,
      RequestError: realRequest ? http.RequestError : RequestError,
      ...api,
      canDeleteAccount,
      validDeletionReceipt,
      deletionAccepted,
      deletionStatus,
      clearDeletionLocal: (owner: string) => {
        purged.push(owner)
        return true
      },
    },
  )
  const store = module.useDeletionStore()
  return {
    store,
    purged,
    http,
    user,
    calls,
    config,
    session,
    clears: () => clears,
    epoch: () => {
      epoch++
    },
    transport: (fn: typeof transport) => {
      transport = fn
    },
  }
}
test('REQ-018：注销使用本人账号版本及受限动作，不要求学生认证；回执和状态严格投影', () => {
  assert.equal(canDeleteAccount(actor, true), true)
  assert.equal(canDeleteAccount({ ...actor, allowed_actions: [] }, true), false)
  assert.equal(canDeleteAccount(actor, false), false)
  assert.equal(canDeleteAccount({ ...actor, version: 0 }, true), false)
  for (const value of ['', '..', 'a/b', 'a?token=private', 'a#b', 'a b'])
    assert.equal(validDeletionReceipt(value), false)
  assert.equal(
    deletionAccepted(accepted as Parameters<typeof deletionAccepted>[0]),
    accepted.deletion_receipt,
  )
  assert.throws(() =>
    deletionAccepted({ ...accepted, status: 'completed' } as unknown as Parameters<
      typeof deletionAccepted
    >[0]),
  )
  assert.deepEqual(
    deletionStatus({ status: 'processing', retryable_error: 'synthetic-internal-code' }),
    { status: 'processing', retryable_error: 'retry_pending' },
  )
  assert.throws(() =>
    deletionStatus({ status: 'failed' } as unknown as Parameters<typeof deletionStatus>[0]),
  )
})
test('REQ-018：受理只称processing，立即清理本地会话；回执查询无账号认证', async () => {
  const h = await setup()
  await h.store.submit(actor.id, 1, actor.version)
  assert.equal(h.store.receipt, accepted.deletion_receipt)
  assert.equal(h.store.status.status, 'processing')
  assert.equal(h.user.user, null)
  assert.equal(h.clears(), 1)
  assert.deepEqual(h.calls[0]!.data, { confirmation: 'delete_account', expected_version: 8 })
  await h.store.read()
  assert.equal(h.calls[1]!.auth, false)
  assert.equal(h.calls[1]!.url, '/deletion-receipts/' + accepted.deletion_receipt)
  await h.store.submit(actor.id, 1, 8)
  assert.equal(h.calls.length, 2)
})
test('REQ-018：未知结果锁住新请求，人工重试保留同一版本、正文与幂等键', async () => {
  const h = await setup()
  h.transport(async () => {
    throw new Error('合成网络中断')
  })
  await h.store.submit(actor.id, 1, 8)
  assert.equal(h.store.uncertain, true)
  await h.store.submit(actor.id, 1, 8)
  assert.equal(h.calls.length, 1)
  h.transport(async () => accepted)
  await h.store.submit('', -1, -1, true)
  assert.deepEqual(h.calls[1], h.calls[0])
  assert.equal(h.store.uncertain, false)
  assert.equal(h.clears(), 1)
})
test('REQ-018：并发提交仅一次，版本/账号/会话变化及Mock拒绝发起', async () => {
  const h = await setup()
  await h.store.submit(actor.id, 1, 7)
  await h.store.submit('forged', 1, 8)
  await h.store.submit(actor.id, 2, 8)
  h.config.useMock = true
  await h.store.submit(actor.id, 1, 8)
  assert.equal(h.calls.length, 0)
  h.config.useMock = false
  let finish!: (value: unknown) => void
  h.transport(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const pending = h.store.submit(actor.id, 1, 8)
  await h.store.submit(actor.id, 1, 8)
  assert.equal(h.calls.length, 1)
  finish(accepted)
  await pending
})
test('REQ-018：409只要求重读不自动重发；401或畸形回执不能称受理成功', async () => {
  for (const code of [409, 401, 500, 0]) {
    const h = await setup()
    h.transport(async () => {
      if (code) throw new RequestError(code)
      return { status: 'processing', deletion_receipt: '' }
    })
    await h.store.submit(actor.id, 1, 8)
    assert.equal(h.calls.length, 1)
    assert.equal(h.store.receipt, '')
    assert.equal(h.clears(), 0)
    assert.equal(h.store.uncertain, code !== 409)
    if (code === 409) assert.equal(h.user.validated, false)
  }
})
test('REQ-018：换账号晚到受理不清新会话，旧回执不交给新账号', async () => {
  const h = await setup()
  let finish!: (value: unknown) => void
  h.transport(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const pending = h.store.submit(actor.id, 1, 8)
  h.user.user = { ...actor, id: 'synthetic-other' }
  h.epoch()
  finish(accepted)
  await pending
  assert.equal(h.clears(), 0)
  assert.equal(h.store.receipt, '')
  assert.equal(h.store.submitting, false)
})
test('REQ-018：401清理账号后保留结果不明，同账号代次变化不接受旧回执', async () => {
  for (const mode of ['401', 'epoch']) {
    const h = await setup()
    h.transport(async () => {
      if (mode === '401') {
        h.user.clearSession()
        throw new RequestError(401)
      }
      h.epoch()
      return accepted
    })
    await h.store.submit(actor.id, 1, 8)
    assert.equal(h.store.uncertain, true)
    assert.equal(h.store.receipt, '')
    assert.equal(h.store.submitting, false)
  }
})
test('REQ-018：完成仅接受服务端终态，查询失败清旧状态且不解释为完成', async () => {
  const h = await setup()
  await h.store.submit(actor.id, 1, 8)
  h.transport(async () => ({ status: 'completed', account_id: 'synthetic-extra' }))
  await h.store.read()
  assert.deepEqual(h.store.status, { status: 'completed' })
  h.transport(async () => {
    throw new RequestError(404)
  })
  await h.store.read()
  assert.equal(h.store.status, null)
  assert.ok(h.store.error)
  assert.equal(h.store.receipt, accepted.deletion_receipt)
})
test('REQ-018：匿名查询不登录也可用，畸形句柄不请求，切账号丢弃晚到进度', async () => {
  const h = await setup()
  h.user.clearSession()
  await h.store.read('../invalid')
  assert.equal(h.calls.length, 0)
  let finish!: (value: unknown) => void
  h.transport(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const pending = h.store.read(accepted.deletion_receipt)
  h.user.user = { ...actor, id: 'synthetic-new' }
  finish({ status: 'completed' })
  await pending
  assert.equal(h.store.status, null)
  assert.equal(h.store.receipt, '')
})
async function page(realRequest = false) {
  const h = await setup(realRequest)
  const launches: string[] = []
  const hooks: Record<string, () => unknown> = {}
  let callback: ((value: { confirm: boolean }) => void) | undefined
  const r = await loadRuntime(
    pageScript(new URL('../src/pages/deletion/index.vue', import.meta.url)) +
      '\nexport { acknowledged, confirmDeletion, refresh, busy, eligible, maySubmit, notice }',
    {
      config: h.config,
      useUserStore: () => h.user,
      useDeletionStore: () => h.store,
      session: h.session,
      canDeleteAccount,
      validDeletionReceipt,
      uni: {
        reLaunch: (options: { url: string }) => {
          assert.equal(options.url, '/pages/profile/index')
          launches.push(options.url)
        },
        showModal: (options: { success: (value: { confirm: boolean }) => void }) => {
          callback = options.success
        },
      },
      onShow: (fn: () => unknown) => {
        hooks.show = fn
      },
      onHide: (fn: () => unknown) => {
        hooks.hide = fn
      },
      onUnload: (fn: () => unknown) => {
        hooks.unload = fn
      },
    },
  )
  hooks.show!()
  await settle()
  return { ...h, r, hooks, launches, confirm: (confirm: boolean) => callback!({ confirm }) }
}
test('REQ-018：显式勾选加弹窗确认，取消和离页阻止写入，确认后版本复核', async () => {
  const h = await page()
  await h.r.confirmDeletion()
  assert.equal(h.calls.length, 0)
  h.r.acknowledged.value = true
  await h.r.confirmDeletion()
  h.confirm(false)
  assert.equal(h.calls.length, 0)
  assert.equal(h.r.acknowledged.value, false)
  h.r.acknowledged.value = true
  await h.r.confirmDeletion()
  h.hooks.hide!()
  h.confirm(true)
  assert.equal(h.calls.length, 0)
  h.hooks.show!()
  await settle()
  h.r.acknowledged.value = true
  await h.r.confirmDeletion()
  h.user.user!.version++
  h.confirm(true)
  await settle()
  assert.equal(h.calls.length, 0)
})
test('注销资格读取失败时保持关闭，重试成功后恢复提交', async () => {
  const h = await page()
  h.r.acknowledged.value = true
  assert.equal(h.r.maySubmit.value, true)
  h.user.refresh = async () => {
    throw new Error('合成网络中断')
  }
  await h.r.refresh()
  assert.equal(h.r.eligible.value, false)
  assert.match(h.r.notice.value, /读取失败/)
  await h.r.confirmDeletion()
  assert.equal(h.calls.length, 0)
  h.user.refresh = async () => {}
  await h.r.refresh()
  assert.equal(h.r.maySubmit.value, true)
})

test('REQ-018：离页不丢在途受理，确认后直接返回个人中心', async () => {
  const h = await page()
  h.r.acknowledged.value = true
  let finish!: (value: unknown) => void
  h.transport(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  await h.r.confirmDeletion()
  h.confirm(true)
  h.hooks.hide!()
  finish(accepted)
  await settle()
  assert.equal(h.store.receipt, accepted.deletion_receipt)
  assert.equal(h.clears(), 1)
})

test('REQ-018：结果不明后会话过期仍保留提示，应用恢复不并发刷新注销会话', async () => {
  const h = await setup()
  h.transport(async () => {
    throw new Error('合成断网')
  })
  await h.store.submit(actor.id, 1, 8)
  h.user.clearSession()
  assert.equal(h.store.uncertain, true)
  assert.ok(h.store.error)
  const app = readFileSync(new URL('../src/App.vue', import.meta.url), 'utf8')
  assert.ok(app.includes('deletion.submitting || deletion.uncertain'))
})

test('注销响应丢失自动以原参数和原键核实一次，收到受理后清理会话', async () => {
  const h = await page()
  let first = true
  h.transport(async () => {
    if (first) {
      first = false
      throw new Error('超时')
    }
    return accepted
  })
  h.r.acknowledged.value = true
  await h.r.confirmDeletion()
  h.confirm(true)
  await settle()
  assert.equal(h.calls.length, 2)
  assert.deepEqual(h.calls[0], h.calls[1])
  assert.equal(h.clears(), 1)
  assert.equal(h.r.acknowledged.value, false)
})
test('注销会话失效不能自动重放，受理前核对版本发现变化须重新确认', async () => {
  const h = await page()
  h.user.refresh = async () => {
    h.user.user!.version++
  }
  h.r.acknowledged.value = true
  await h.r.confirmDeletion()
  assert.equal(h.r.acknowledged.value, false)
  assert.equal(h.calls.length, 0)
  h.user.refresh = async () => {}
  h.transport(async () => {
    h.user.clearSession()
    throw new RequestError(401)
  })
  h.r.acknowledged.value = true
  await h.r.confirmDeletion()
  h.confirm(true)
  await settle()
  assert.equal(h.calls.length, 1)
  assert.equal(h.store.uncertain, true)
  assert.equal(h.store.receipt, '')
})
test('注销隔离本机个人偏好和设备草稿，其他环境和其他账号保留', async () => {
  const account = 'student'
  const removed: string[] = []
  const r = await loadRuntime(
    readFileSync(new URL('../src/utils/deletion-local.ts', import.meta.url), 'utf8'),
    {
      config: { apiBaseUrl: 'local' },
      PREFIX: 'uni-starter:',
      preferenceKey: (owner: string) => 'preference:' + owner,
      clearGuideRecoveryAccount: (owner: string) => removed.push('guide:' + owner),
      uni: {
        getStorageInfoSync: () => ({
          keys: [
            'uni-starter:content-draft-v1:local:wish:student:new',
            'uni-starter:content-draft-v1:local:whisper:student:new',
            'uni-starter:content-draft-v1:other:wish:student:new',
            'uni-starter:content-draft-v1:local:wish:peer:new',
            'uni-starter:theme',
          ],
        }),
        removeStorageSync: (key: string) => removed.push(key),
      },
    },
  )
  assert.equal(r.clearDeletionLocal(account), true)
  assert.equal(removed.length, 6)
  assert.ok(removed.every((key) => key.includes(account) && !key.includes('other')))
})

test('注销采用实际请求层，未读 401 和受理 202 先后次序均只清一次并重置页面，换号拒绝回执', async () => {
  for (const order of ['expired-first', 'accepted-first', 'switched', 'invalid']) {
    const h = await page(true)
    let poll!: (value: unknown) => void
    let deletion!: (value: unknown) => void
    h.transport(
      (input) =>
        new Promise((resolve) => {
          if (input.method === 'POST') deletion = resolve
          else poll = resolve
        }),
    )
    const unread = h.http
      .request({ url: '/me/notifications/summary', silent: true })
      .catch(() => {})
    h.r.acknowledged.value = true
    await h.r.confirmDeletion()
    h.confirm(true)
    const expire = async () => {
      poll({ statusCode: 401, data: { code: 401, request_id: 'expired' } })
      await unread
    }
    if (order !== 'accepted-first') await expire()
    if (order === 'switched') {
      h.user.user = { ...actor, id: 'new-owner' }
      h.epoch()
    }
    deletion({
      statusCode: 202,
      data: { code: 0, request_id: 'accepted', data: order === 'invalid' ? {} : accepted },
    })
    await settle()
    if (order === 'accepted-first') await expire()
    assert.deepEqual(h.purged, [actor.id])
    assert.equal(h.clears(), 1)
    assert.equal(h.store.uncertain, order === 'invalid')
    const success = order === 'expired-first' || order === 'accepted-first'
    assert.equal(h.store.receipt, success ? accepted.deletion_receipt : '')
    assert.equal(h.launches.length, success ? 1 : 0)
    if (success) assert.equal(h.user.expired, false)
    if (order === 'switched') assert.equal(h.user.user?.id, 'new-owner')
  }
})

test('注销回包丢失，原键核实收到 401 时清私有数据，仍保留未知结果', async () => {
  const h = await page(true)
  h.transport(async () => {
    if (h.calls.length === 1) throw new Error('超时')
    return { statusCode: 401, data: { code: 401, request_id: 'expired' } }
  })
  h.r.acknowledged.value = true
  await h.r.confirmDeletion()
  h.confirm(true)
  await settle()
  assert.equal(h.calls.length, 2)
  assert.deepEqual(h.calls[0], h.calls[1])
  assert.deepEqual(h.purged, [actor.id])
  assert.equal(h.store.uncertain, true)
  assert.equal(h.store.receipt, '')
  assert.equal(h.launches.length, 0)
})
