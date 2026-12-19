import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { reactive } from 'vue'
import { createPinia, defineStore, setActivePinia } from 'pinia'
import { loadRuntime, pageScript, settle } from './support/page-runtime.ts'
import {
  canWriteConversation,
  mergeMessages,
  isMessageStatus,
  notificationConversation,
  notificationDestination,
} from '../src/utils/chat.ts'
import { createVisiblePoller } from '../src/utils/visible-poller.ts'
import { messageStatusLabels } from '../src/types/chat.ts'
import { displayFriendly } from '../src/utils/time.ts'
import type {
  AppNotification,
  Conversation,
  DeliveredMessage,
  MessageStatus,
  RawDeliveredMessage,
  RawMessagesPage,
} from '../src/types/chat.ts'

const actor = {
  id: 'synthetic-student',
  version: 99,
  verification: 'verified' as const,
  allowed_actions: [],
}
const conversation: Conversation = {
  id: 'synthetic-conversation',
  version: 8,
  can_write: true,
  write_epoch: 4,
}
// 服务端原始消息：模拟传输层返回，仍需经过接口层换算。
const deliveredRaw = (id: string, seq: number): RawDeliveredMessage => ({
  message_id: id,
  delivery_seq: seq,
  submitted_at: '2026-10-23T01:00:00Z',
  delivered_at: '2026-10-23T01:01:00Z',
  body: '合成消息',
})
// 页面使用的消息：与接口层换算结果同形，供纯函数用例直接构造。
const delivered = (id: string, seq: number): DeliveredMessage => ({
  message_id: id,
  delivery_seq: seq,
  body: '合成消息',
  submittedAtText: '10月23日 09:00',
  submittedAtRaw: '2026-10-23T01:00:00Z',
  deliveredAtText: '10月23日 09:01',
  deliveredAtRaw: '2026-10-23T01:01:00Z',
})
type Transport = {
  url: string
  method?: string
  data?: Record<string, unknown>
  header?: Record<string, string>
}

async function chatStore(user: { user: { id: string } }, session: { getEpoch: () => number }) {
  setActivePinia(createPinia())
  const module = await loadRuntime(
    readFileSync(new URL('../src/stores/chat.ts', import.meta.url), 'utf8'),
    { defineStore, useUserStore: () => user, session },
  )
  return module.useChatStore()
}

test('REQ-007 / AR-001：慢审后达按最终序号合并，空页不推进，错误游标与重复拒绝', () => {
  const b = delivered('synthetic-b', 1)
  const a = delivered('synthetic-a', 2)
  const first = mergeMessages([], { items: [b], next_after_seq: 1 }, 0)
  const second = mergeMessages(first.items, { items: [a], next_after_seq: 2 }, first.afterSeq)
  assert.deepEqual(
    second.items.map((item) => item.message_id),
    ['synthetic-b', 'synthetic-a'],
  )
  assert.equal(mergeMessages(second.items, { items: [], next_after_seq: 2 }, 2).afterSeq, 2)
  assert.throws(() => mergeMessages([], { items: [], next_after_seq: 1 }, 0))
  assert.throws(() => mergeMessages([], { items: [a, b], next_after_seq: 1 }, 0))
  assert.throws(() => mergeMessages([b], { items: [b], next_after_seq: 1 }, 1))
  assert.equal(canWriteConversation(actor, true, conversation, 'synthetic-other'), false)
  assert.equal(
    canWriteConversation(actor, true, { ...conversation, can_write: false }, conversation.id),
    false,
  )
  assert.equal(
    canWriteConversation(actor, true, { ...conversation, write_epoch: -1 }, conversation.id),
    false,
  )
  assert.equal(
    isMessageStatus(
      { message_id: 'synthetic-a', status: 'pending', delivery_seq: 1 },
      'synthetic-a',
    ),
    false,
  )
})
test('REQ-007：可见轮询在请求完成后等3秒，不重叠；停止丢弃旧任务的再次调度', async () => {
  let complete: (() => void) | undefined
  const queued = new Map<number, () => void>()
  const delays: number[] = []
  let sequence = 0
  let calls = 0
  const poller = createVisiblePoller(
    async () => {
      calls++
      await new Promise<void>((resolve) => {
        complete = resolve
      })
    },
    {
      set: (callback, delay) => {
        delays.push(delay)
        queued.set(++sequence, callback)
        return sequence as unknown as ReturnType<typeof setTimeout>
      },
      clear: (timer) => {
        queued.delete(timer as unknown as number)
      },
    },
  )
  poller.start()
  assert.equal(calls, 1)
  assert.equal(queued.size, 0)
  complete!()
  await settle()
  assert.deepEqual(delays, [3000])
  const callback = queued.values().next().value!
  queued.clear()
  callback()
  assert.equal(calls, 2)
  poller.stop()
  complete!()
  await settle()
  assert.equal(queued.size, 0)
})
test('REQ-018：真实Pinia只保存回执与状态，换账号和同账号新会话均清空', async () => {
  let epoch = 1
  const user = reactive({ user: { ...actor } })
  const store = await chatStore(user, { getEpoch: () => epoch })
  store.track(conversation.id, {
    message_id: 'synthetic-outgoing',
    status: 'pending_scan',
    delivery_seq: null,
  })
  assert.equal(store.receipts[conversation.id][0].status, 'pending')
  assert.equal(
    Object.prototype.hasOwnProperty.call(store.receipts[conversation.id][0], 'body'),
    false,
  )
  epoch++
  store.syncSession()
  assert.deepEqual(store.receipts, {})
  store.track(conversation.id, {
    message_id: 'synthetic-new',
    status: 'pending_scan',
    delivery_seq: null,
  })
  user.user.id = 'synthetic-other'
  assert.deepEqual(store.receipts, {})
})
async function setup() {
  const state = reactive({ epoch: 1 })
  let target: Conversation | null = { ...conversation }
  const user = reactive({
    user: { ...actor },
    validated: true,
    isLoggedIn: true,
    refresh: async () => {},
  })
  const session = { getEpoch: () => state.epoch, getToken: () => 'synthetic-token' }
  const store = await chatStore(user, session)
  const calls: Transport[] = []
  const pages: RawMessagesPage[] = []
  const statuses: Record<string, MessageStatus> = {}
  const hooks: Record<string, (query?: { id: string }) => void> = {}
  let stops = 0
  let pollTask: (() => Promise<void>) | undefined
  class RequestError extends Error {
    statusCode: number
    constructor(status: number) {
      super('合成错误')
      this.statusCode = status
    }
  }
  let command: (input: Transport) => Promise<unknown> = async () => ({
    message_id: 'synthetic-outgoing',
    status: 'pending_scan',
    delivery_seq: null,
  })
  let reads: (input: Transport) => Promise<unknown> = async (input) => {
    if (input.url.startsWith('/me/conversations'))
      return { items: target ? [{ ...target }] : [], next_cursor: null }
    if (input.url.startsWith('/conversations/'))
      return (
        pages.shift() || {
          items: [],
          next_after_seq: Number(/after_seq=(\d+)/.exec(input.url)![1]),
        }
      )
    const id = input.url.split('/')[3]!
    return statuses[id] || { message_id: id, status: 'pending', delivery_seq: null }
  }
  const request = async (input: Transport) => {
    calls.push(structuredClone(input))
    return input.method ? command(input) : reads(input)
  }
  const api = await loadRuntime(
    readFileSync(new URL('../src/api/chat.ts', import.meta.url), 'utf8'),
    { request, displayFriendly },
  )
  Object.assign(globalThis, {
    uni: {
      showModal: (input: { success: (result: { confirm: boolean }) => void }) =>
        input.success({ confirm: true }),
    },
  })
  const page = await loadRuntime(
    pageScript(new URL('../src/pages/chat/index.vue', import.meta.url)) +
      '\nexport { refresh, send, draft, attempt, afterSeq, timeline, outgoing, canSend, error, notice, sending, reading, nearBottom, scrollTarget, unreadArrival, acknowledgeRead, scrollLatest };',
    {
      ...api,
      config: { useMock: false },
      useUserStore: () => user,
      useChatStore: () => store,
      session,
      RequestError,
      canWriteConversation,
      mergeMessages,
      isMessageStatus,
      messageStatusLabels,
      createVisiblePoller: (task: () => Promise<void>) => {
        pollTask = task
        return {
          start: () => {
            void task()
          },
          stop: () => {
            stops++
          },
        }
      },
      onLoad: (fn: typeof hooks.load) => {
        hooks.load = fn!
      },
      onShow: (fn: typeof hooks.show) => {
        hooks.show = fn!
      },
      onHide: (fn: typeof hooks.hide) => {
        hooks.hide = fn!
      },
      onUnload: (fn: typeof hooks.unload) => {
        hooks.unload = fn!
      },
    },
  )
  hooks.load!({ id: conversation.id })
  hooks.show!()
  await settle()
  return {
    page,
    calls,
    pages,
    statuses,
    store,
    user,
    hooks,
    api,
    RequestError,
    session,
    stops: () => stops,
    poll: () => pollTask!(),
    setTarget: (value: Conversation | null) => {
      target = value
    },
    setCommand: (value: typeof command) => {
      command = value
    },
    setReads: (value: typeof reads) => {
      reads = value
    },
    changeSession: () => {
      state.epoch++
    },
  }
}
const writes = (calls: Transport[]) => calls.filter((call) => call.method)
test('REQ-007：202仅进入待审回执，审核状态序号不推进聊天增量；慢审A后达不漏读', async () => {
  const s = await setup()
  s.page.draft.value = ' 合成原文 '
  await s.page.send()
  assert.deepEqual(writes(s.calls)[0]!.data, {
    body: ' 合成原文 ',
    client_message_id: writes(s.calls)[0]!.data!.client_message_id,
    expected_write_epoch: 4,
  })
  assert.equal(s.page.timeline.value.length, 0)
  assert.equal(s.page.outgoing.value[0].status, 'pending')
  s.statuses['synthetic-outgoing'] = {
    message_id: 'synthetic-outgoing',
    status: 'delivered',
    delivery_seq: 2,
  }
  s.pages.push({ items: [deliveredRaw('synthetic-b', 1)], next_after_seq: 1 })
  await s.poll()
  assert.equal(s.page.afterSeq.value, 1)
  s.pages.push({ items: [deliveredRaw('synthetic-outgoing', 2)], next_after_seq: 2 })
  await s.poll()
  assert.equal(s.page.afterSeq.value, 2)
  assert.equal(s.page.timeline.value.length, 2)
  assert.equal(s.page.outgoing.value.length, 0)
  await s.poll()
  assert.equal(s.page.afterSeq.value, 2)
})
test('REQ-007：503/弱网重试复用client_message_id、正文、写代次和幂等键', async () => {
  const s = await setup()
  let count = 0
  s.setCommand(async () => {
    if (++count === 1) throw new s.RequestError(503)
    return { message_id: 'synthetic-outgoing', status: 'pending_scan', delivery_seq: null }
  })
  s.page.draft.value = '原合成消息'
  await s.page.send()
  assert.ok(s.page.attempt.value)
  s.page.draft.value = '不能替换原重试正文'
  await s.page.send(true)
  assert.equal(writes(s.calls).length, 2)
  assert.deepEqual(writes(s.calls)[1]!.data, writes(s.calls)[0]!.data)
  assert.deepEqual(writes(s.calls)[1]!.header, writes(s.calls)[0]!.header)
  assert.equal(s.page.attempt.value, null)
})
test('聊天发送遇到超时状态和限流时保留原始消息及幂等键', async () => {
  for (const status of [408, 429]) {
    const s = await setup()
    let first = true
    s.setCommand(async () => {
      if (first) {
        first = false
        throw new s.RequestError(status)
      }
      return { message_id: 'synthetic-outgoing', status: 'pending_scan', delivery_seq: null }
    })
    s.page.draft.value = '原消息'
    await s.page.send()
    assert.ok(s.page.attempt.value)
    await s.page.send(true)
    assert.deepEqual(writes(s.calls)[0], writes(s.calls)[1])
    assert.equal(s.page.attempt.value, null)
  }
})
test('REQ-007/018：409不自动重写，只读、失效资格和空白消息不能发送', async () => {
  const s = await setup()
  s.page.draft.value = '  '
  await s.page.send()
  assert.equal(writes(s.calls).length, 0)
  s.page.draft.value = '合成消息'
  s.setCommand(async () => {
    s.setTarget({ ...conversation, can_write: false, write_epoch: 5 })
    throw new s.RequestError(409)
  })
  await s.page.send()
  assert.equal(writes(s.calls).length, 1)
  assert.equal(s.page.canSend.value, false)
  assert.match(s.page.error.value, /手动发送/)
  await s.page.send()
  assert.equal(writes(s.calls).length, 1)
  s.user.validated = false
  assert.equal(s.page.timeline.value.length, 0)
})
test('REQ-018：离开停止轮询、清正文与输入；迟到发送不写回执，新会话不读旧记录', async () => {
  const s = await setup()
  let finish: ((value: unknown) => void) | undefined
  s.setCommand(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  s.page.draft.value = '不可恢复的合成输入'
  const pending = s.page.send()
  await s.page.send()
  assert.equal(writes(s.calls).length, 1)
  s.hooks.hide!()
  assert.equal(s.page.draft.value, '')
  assert.equal(s.page.timeline.value.length, 0)
  assert.equal(s.stops(), 1)
  finish!({ message_id: 'synthetic-late', status: 'pending_scan', delivery_seq: null })
  await pending
  assert.deepEqual(s.store.receipts, {})
  s.setTarget({ ...conversation, id: 'synthetic-new-conversation' })
  s.hooks.load!({ id: 'synthetic-new-conversation' })
  s.hooks.show!()
  await settle()
  assert.ok(
    s.calls.some(
      (item) =>
        item.url === '/conversations/synthetic-new-conversation/messages?after_seq=0&limit=50',
    ),
  )
  assert.equal(s.page.outgoing.value.length, 0)
})
test('REQ-018：失去会话读取权或403时移除旧时间线和发送资格，账号变化清回执', async () => {
  const s = await setup()
  s.pages.push({ items: [deliveredRaw('synthetic-readable', 1)], next_after_seq: 1 })
  await s.poll()
  assert.equal(s.page.timeline.value.length, 1)
  s.setReads(async () => {
    throw new s.RequestError(403)
  })
  await s.poll()
  assert.equal(s.page.timeline.value.length, 0)
  assert.equal(s.page.canSend.value, false)
  s.user.user.id = 'synthetic-other'
  assert.deepEqual(s.store.receipts, {})
})
test('REQ-007：会话在分页后才能授权；游标循环拒绝，离开后不继续翻页', async () => {
  const calls: Transport[] = []
  let active = true
  const api = await loadRuntime(
    readFileSync(new URL('../src/api/chat.ts', import.meta.url), 'utf8'),
    {
      displayFriendly,
      request: async (input: Transport) => {
        calls.push(input)
        return input.url.includes('cursor=')
          ? { items: [conversation], next_cursor: null }
          : { items: [], next_cursor: 'synthetic.cursor' }
      },
    },
  )
  assert.equal((await api.findConversation(conversation.id)).id, conversation.id)
  assert.equal(calls[1]!.url, '/me/conversations?cursor=synthetic.cursor')
  active = false
  const previous = calls.length
  assert.equal(await api.findConversation(conversation.id, () => active), null)
  assert.equal(calls.length, previous)
  const loop = await loadRuntime(
    readFileSync(new URL('../src/api/chat.ts', import.meta.url), 'utf8'),
    { request: async () => ({ items: [], next_cursor: 'same.cursor' }) },
  )
  await assert.rejects(() => loop.findConversation('synthetic-missing'), /游标异常/)
})
test('REQ-006：仅送达通知可解析为会话，其他不透明引用不能当URL跳转', () => {
  assert.equal(
    notificationConversation({
      id: 'synthetic-n',
      version: 1,
      kind: 'message_delivered',
      read: false,
      target_ref: conversation.id,
    }),
    conversation.id,
  )
  for (const kind of ['crisis_care', 'penalty_notice', 'message_reviewed', 'unknown'])
    assert.equal(
      notificationConversation({
        id: 'synthetic-n',
        version: 1,
        kind,
        read: false,
        target_ref: 'https://example.invalid',
      }),
      null,
    )
})
test('通知按服务端目标类型跳转，不能把目标引用作为任意页面地址', () => {
  const note: AppNotification = {
    id: 'notice',
    version: 1,
    kind: 'application_active',
    read: false,
    target_ref: 'wish?other=1',
  }
  assert.equal(notificationDestination(note), null)
  assert.deepEqual(notificationDestination({ ...note, target_kind: 'wish_applications' }), {
    url: '/pages/applications/index?wishId=wish%3Fother%3D1',
    label: '查看应愿申请',
  })
  assert.deepEqual(
    notificationDestination({ ...note, target_kind: 'my_application', target_ref: 'application' }),
    { url: '/pages/applications/index?applicationId=application', label: '查看申请结果' },
  )
})
function pauseInboxResponse() {
  let release!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  return { wait, release }
}
async function setupInbox(cold = false) {
  const state = reactive({ epoch: 1 })
  const session = { getEpoch: () => state.epoch, getToken: () => 'synthetic-token' }
  const user = reactive({
    user: cold ? null : { ...actor, verification: 'rejected' },
    validated: !cold,
    refresh: async () => {},
  })
  let unread = { refresh: async () => {} }
  let pendingList: Promise<void> | undefined
  const hooks: Record<string, () => void> = {}
  const calls: Transport[] = []
  let rows: AppNotification[] = [
    {
      id: 'synthetic-notification',
      version: 6,
      read: false,
      kind: 'message_delivered',
      target_ref: conversation.id,
      notice: '通用合成提示',
    },
  ]
  class RequestError extends Error {
    statusCode = 409
  }
  let command = async (input: Transport) => ({
    ...rows[0],
    read: true,
    version: Number(input.data!.expected_version) + 1,
  })
  const api = await loadRuntime(
    readFileSync(new URL('../src/api/chat.ts', import.meta.url), 'utf8'),
    {
      displayFriendly,
      request: async (input: Transport) => {
        calls.push(structuredClone(input))
        if (input.method) return command(input)
        const items = structuredClone(rows)
        await pendingList
        return input.url.startsWith('/me/notifications')
          ? {
              items,
              next_cursor: input.url.includes('cursor=')
                ? 'notification.next'
                : 'notification.cursor',
            }
          : { items: [conversation], next_cursor: null }
      },
    },
  )
  const page = await loadRuntime(
    pageScript(new URL('../src/pages/inbox/index.vue', import.meta.url)) +
      '\nexport { load, markRead, openNotification, notificationRows, unreadCount, notice, error };',
    {
      ...api,
      useUserStore: () => user,
      useUnreadStore: () => unread,
      useLoginRefresh: (fn: () => void) => {
        hooks.login = fn
      },
      config: { useMock: false },
      session,
      RequestError,
      notificationDestination,
      onShow: (fn: () => void) => {
        hooks.show = fn
      },
      onHide: (fn: () => void) => {
        hooks.hide = fn
      },
      onUnload: (fn: () => void) => {
        hooks.unload = fn
      },
    },
  )
  if (!cold) {
    hooks.show!()
    await settle()
  }
  return {
    page,
    calls,
    hooks,
    user,
    RequestError,
    session,
    setUnread: (store: typeof unread) => {
      unread = store
    },
    pauseList: () => {
      const gate = pauseInboxResponse()
      pendingList = gate.wait
      return gate.release
    },
    changeSession: () => {
      state.epoch++
    },
    setRows: (value: typeof rows) => {
      rows = value
    },
    setCommand: (value: typeof command) => {
      command = value
    },
  }
}
test('通知中心冷启动：本人身份与页面任一先就绪都只读取一次，隐藏后不补读', async () => {
  for (const order of ['页面先到', '身份先到', '刷新中恢复', '中途隐藏']) {
    const s = await setupInbox(true)
    const restore = () => {
      s.user.user = { ...actor }
      s.user.validated = true
    }
    if (order === '身份先到') restore()
    if (order === '刷新中恢复') s.user.refresh = async () => restore()
    s.hooks.show!()
    await settle()
    if (!s.user.user) {
      assert.equal(s.calls.length, 0)
      if (order === '中途隐藏') s.hooks.hide!()
      restore()
      await settle()
    }
    if (order === '中途隐藏') {
      assert.equal(s.calls.length, 0)
      s.hooks.show!()
      await settle()
    }
    assert.equal(s.calls.length, 1, order)
    s.hooks.login!()
    await settle()
    assert.equal(s.calls.length, 1, order)
    assert.equal(s.page.error.value, '')
    assert.equal(s.page.notificationRows.value.length, 1)
    s.user.refresh = async () => {}
    s.user.user!.id = 'synthetic-other'
    assert.equal(s.page.notificationRows.value.length, 0)
    s.hooks.login!()
    await settle()
    assert.equal(s.calls.length, 2)
    s.changeSession()
    assert.equal(s.page.notificationRows.value.length, 0)
    s.hooks.unload!()
  }
})
test('通知跳转立即返回：旧列表和已读回执无论谁先到，列表与底栏均收敛到已读', async () => {
  for (const receiptFirst of [false, true]) {
    const s = await setupInbox()
    const row: AppNotification = { ...s.page.notificationRows.value[0] }
    let server = row
    const runtime = await loadRuntime(
      readFileSync(new URL('../src/stores/unread.ts', import.meta.url), 'utf8'),
      {
        defineStore,
        useUserStore: () => s.user,
        session: s.session,
        config: { useMock: false },
        createVisiblePoller: (task: () => Promise<void>) => ({ start: task, stop: () => {} }),
        notificationSummary: async () => ({ unread_count: server.read ? 0 : 1 }),
        uni: { $on: () => {} },
      },
    )
    const unread = runtime.useUnreadStore(createPinia())
    s.setUnread(unread)
    unread.start()
    await settle()
    assert.equal(unread.count, 1)
    const read = pauseInboxResponse()
    const finishList = s.pauseList()
    s.setCommand(async () => {
      await read.wait
      server = { ...row, read: true, version: 7 }
      return server
    })
    Object.assign(globalThis, {
      uni: {
        navigateTo(input: { success: () => void }) {
          s.hooks.hide!()
          input.success()
        },
      },
    })
    const opening = s.page.openNotification(s.page.notificationRows.value[0])
    await settle()
    s.setRows([{ ...row, target_ref: undefined }])
    s.hooks.show!()
    await settle()
    assert.equal(s.calls.length, 3)
    if (receiptFirst) {
      read.release()
      await opening
      finishList()
    } else {
      finishList()
      await settle()
      read.release()
      await opening
    }
    await settle()
    const latest = s.page.notificationRows.value[0]
    assert.equal(latest.read, server.read)
    assert.equal(latest.version, server.version)
    assert.equal(latest.target_ref, undefined)
    assert.equal(s.page.unreadCount.value, 0)
    assert.equal(unread.count, 0)
    assert.equal(writes(s.calls).length, 1)
    s.setRows([{ ...row, version: 8 }])
    await s.page.load()
    assert.equal(s.page.unreadCount.value, 1)
    assert.equal(s.page.notificationRows.value[0].version, 8)
    s.changeSession()
    s.setRows([row])
    await s.page.load()
    assert.equal(s.page.unreadCount.value, 1)
    unread.stop()
    s.hooks.unload!()
  }
})
test('之前账号或令牌的迟到已读回执不能影响同编号的新通知', async () => {
  for (const account of [true, false]) {
    const s = await setupInbox()
    const read = pauseInboxResponse()
    const row = s.page.notificationRows.value[0]
    s.setCommand(async () => {
      await read.wait
      return { ...row, read: true, version: 7 }
    })
    const pending = s.page.markRead(row)
    if (account) s.user.user!.id = 'another'
    else s.changeSession()
    await s.page.load()
    read.release()
    await pending
    assert.equal(s.page.unreadCount.value, 1)
    assert.equal(s.page.notificationRows.value[0].version, 6)
  }
})
test('心愿发布、驳回和评论通知经列表及已读回执后均可打开对应心愿，失效目标不跳转', async () => {
  const s = await setupInbox()
  for (const kind of ['wish_published', 'wish_rejected', 'wish_comment']) {
    const note: AppNotification = {
      id: `synthetic-${kind}`,
      version: 6,
      kind,
      read: false,
      target_kind: 'wish',
      target_ref: 'synthetic-wish?other=1',
      ...(kind === 'wish_comment' ? { comment_id: 'synthetic-comment' } : {}),
    }
    s.setRows([note])
    await s.page.load()
    const destination = {
      url: '/pages/wish-detail/index?id=synthetic-wish%3Fother%3D1',
      label: '查看心愿',
    }
    assert.deepEqual(notificationDestination(s.page.notificationRows.value[0]), destination, kind)
    await s.page.markRead(s.page.notificationRows.value[0])
    assert.equal(s.page.notificationRows.value[0].read, true)
    assert.deepEqual(notificationDestination(s.page.notificationRows.value[0]), destination, kind)

    // 服务端不再提供目标时，保留通用通知，不根据通知类型或评论编号猜测入口。
    s.setRows([{ ...note, target_kind: undefined, target_ref: undefined }])
    await s.page.load()
    assert.equal(notificationDestination(s.page.notificationRows.value[0]), null)
    s.setRows([{ ...note, target_ref: '' }])
    await s.page.load()
    assert.equal(notificationDestination(s.page.notificationRows.value[0]), null)
  }
  s.hooks.unload!()
})
test('REQ-006/018：通知已读绑定本人列表对象与通知6而非Me99，已读不代表普通写权限', async () => {
  const s = await setupInbox()
  assert.equal(s.page.unreadCount.value, 1)
  await s.page.markRead({ ...s.page.notificationRows.value[0] })
  assert.equal(writes(s.calls).length, 0)
  assert.equal(
    notificationDestination(s.page.notificationRows.value[0])?.url,
    `/pages/chat/index?id=${conversation.id}`,
  )
  await s.page.markRead(s.page.notificationRows.value[0])
  assert.deepEqual(writes(s.calls)[0]!.data, { expected_version: 6 })
  assert.ok(writes(s.calls)[0]!.header?.['Idempotency-Key'])
  assert.equal(s.page.unreadCount.value, 0)
  await s.page.markRead(s.page.notificationRows.value[0])
  assert.equal(writes(s.calls).length, 1)
})
test('REQ-006：通知分页只传本人游标，409重读不重发，离开或账号变化清列表与跳转依据', async () => {
  const s = await setupInbox()
  await s.page.load(true)
  assert.ok(s.calls.some((input) => input.url === '/me/notifications?cursor=notification.cursor'))
  assert.equal(s.page.notificationRows.value.length, 1)
  s.setCommand(async () => {
    throw new s.RequestError('合成冲突')
  })
  await s.page.markRead(s.page.notificationRows.value[0])
  assert.equal(writes(s.calls).length, 1)
  assert.match(s.page.notice.value, /手动确认/)
  const old = s.page.notificationRows.value[0]
  s.user.user!.id = 'synthetic-other'
  await s.page.markRead(old)
  assert.equal(writes(s.calls).length, 1)
  assert.equal(s.page.notificationRows.value.length, 0)
  s.hooks.hide!()
  assert.equal(s.page.unreadCount.value, 0)
})

test('REQ-018：同账号更换令牌立即清输入与回执，从零重读消息且丢弃旧请求', async () => {
  const s = await setup()
  s.pages.push({ items: [deliveredRaw('synthetic-old', 7)], next_after_seq: 7 })
  await s.poll()
  s.store.track(conversation.id, {
    message_id: 'synthetic-pending',
    status: 'pending_scan',
    delivery_seq: null,
  })
  s.page.draft.value = '旧会话草稿'
  let finish: ((value: unknown) => void) | undefined
  s.setCommand(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const sending = s.page.send()
  s.changeSession()
  assert.equal(s.page.draft.value, '')
  assert.equal(s.page.afterSeq.value, 0)
  assert.deepEqual(s.store.receipts, {})
  await settle()
  assert.equal(
    s.calls[s.calls.length - 1]!.url,
    `/conversations/${conversation.id}/messages?after_seq=0&limit=50`,
  )
  finish!({ message_id: 'synthetic-late', status: 'pending_scan', delivery_seq: null })
  await sending
  assert.deepEqual(s.store.receipts, {})
  assert.equal(s.page.sending.value, false)
})

test('REQ-007/018：轮询重复启动和快速返回等待旧请求结束，已停止的回调不发请求', async () => {
  const queued: (() => void)[] = []
  const completions: (() => void)[] = []
  let calls = 0
  const poller = createVisiblePoller(
    async () => {
      calls++
      await new Promise<void>((resolve) => completions.push(resolve))
    },
    {
      set: (callback) => {
        queued.push(callback)
        return 1 as unknown as ReturnType<typeof setTimeout>
      },
      clear: () => {},
    },
  )
  poller.start()
  poller.start()
  poller.stop()
  poller.start()
  assert.equal(calls, 1)
  completions.shift()!()
  await settle()
  assert.equal(calls, 2)
  completions.shift()!()
  await settle()
  assert.equal(queued.length, 1)
  poller.stop()
  queued[0]!()
  assert.equal(calls, 2)
})

test('REQ-006/018：通知游标循环时清投影并停止翻页，刷新后可重新读取', async () => {
  const s = await setupInbox()
  await s.page.load(true)
  assert.equal(s.page.notificationRows.value.length, 1)
  await s.page.load(true)
  assert.equal(s.page.notificationRows.value.length, 0)
  assert.match(s.page.error.value, /读取失败/)
  const count = s.calls.length
  await s.page.load(true)
  assert.equal(s.calls.length, count)
  await s.page.load()
  assert.equal(s.page.notificationRows.value.length, 1)
})

test('REQ-007：静默空轮询复用列表，上翻时新消息不抢滚动位置或输入', async () => {
  const s = await setup()
  s.pages.push({
    items: Array.from({ length: 50 }, (_, i) => deliveredRaw(`history-${i}`, i + 1)),
    next_after_seq: 50,
  })
  await s.poll()
  const previous = s.page.timeline.value
  s.page.draft.value = '正在输入'
  await s.poll()
  assert.equal(s.page.timeline.value, previous)
  s.page.nearBottom.value = false
  s.page.scrollTarget.value = ''
  s.pages.push({ items: [deliveredRaw('second', 51)], next_after_seq: 51 })
  await s.poll()
  assert.equal(s.page.scrollTarget.value, '')
  assert.equal(s.page.unreadArrival.value, true)
  assert.equal(s.page.draft.value, '正在输入')
})

test('聊天已读只确认可见末条：上翻和后台新消息保持未读，超时复用请求', async () => {
  const s = await setup()
  s.setTarget({ ...conversation, last_read_seq: 0, has_unread: true })
  let fail = true
  s.setCommand(async (input) => {
    assert.equal(input.url, `/conversations/${conversation.id}/read`)
    if (fail) throw new Error('合成断网')
    return { id: conversation.id, last_read_seq: input.data!.last_read_seq }
  })
  s.pages.push({ items: [deliveredRaw('first', 1)], next_after_seq: 1 })
  await s.poll()
  await settle()
  const first = writes(s.calls)[0]!
  assert.deepEqual(first.data, { last_read_seq: 1 })
  fail = false
  await s.page.acknowledgeRead()
  assert.deepEqual(writes(s.calls)[1], first)
  const count = writes(s.calls).length
  s.page.nearBottom.value = false
  s.setTarget({ ...conversation, last_read_seq: 1, has_unread: true })
  s.pages.push({ items: [deliveredRaw('second', 2)], next_after_seq: 2 })
  await s.poll()
  assert.equal(writes(s.calls).length, count)
  await s.page.scrollLatest()
  assert.deepEqual(writes(s.calls).at(-1)!.data, { last_read_seq: 2 })
  s.hooks.hide!()
  await s.page.acknowledgeRead()
  assert.equal(writes(s.calls).length, count + 1)
})

test('聊天已读离页后重新进入可继续确认，旧回执不能解除新请求的锁', async () => {
  const s = await setup()
  s.setTarget({ ...conversation, last_read_seq: 0 })
  const completions: ((value: unknown) => void)[] = []
  s.setCommand(() => new Promise((resolve) => completions.push(resolve)))
  s.pages.push({ items: [deliveredRaw('first', 1)], next_after_seq: 1 })
  const oldRead = s.poll()
  await settle()
  assert.equal(completions.length, 1)
  s.hooks.hide!()
  s.pages.push({ items: [deliveredRaw('first', 1)], next_after_seq: 1 })
  s.hooks.show!()
  await settle()
  assert.equal(completions.length, 2)
  completions[0]!({ id: conversation.id, last_read_seq: 1 })
  await oldRead
  await s.page.acknowledgeRead()
  assert.equal(completions.length, 2)
  completions[1]!({ id: conversation.id, last_read_seq: 1 })
  await settle()
  assert.deepEqual(writes(s.calls)[0], writes(s.calls)[1])
})

test('聊天读取响应在隐藏或换会话后返回，不提交阅读确认', async () => {
  for (const leave of ['hide', 'session']) {
    const s = await setup()
    s.setTarget({ ...conversation, last_read_seq: 0 })
    let finish!: (value: unknown) => void
    s.setReads(async (input) =>
      input.url.startsWith('/me/conversations')
        ? { items: [{ ...conversation, last_read_seq: 0 }], next_cursor: null }
        : new Promise((resolve) => {
            finish = resolve
          }),
    )
    const loading = s.poll()
    await settle()
    s.hooks.hide!()
    if (leave === 'session') s.changeSession()
    finish({ items: [deliveredRaw('late', 1)], next_after_seq: 1 })
    await loading
    assert.equal(writes(s.calls).length, 0)
  }
})

test('通知跳转成功后自动已读，隐藏不取消确认；失败跳转和已读通知不重复写入', async () => {
  const s = await setupInbox()
  const row = s.page.notificationRows.value[0]
  let succeed = false
  Object.assign(globalThis, {
    uni: {
      navigateTo: (input: { url: string; success: () => void; fail: () => void }) => {
        assert.equal(input.url, `/pages/chat/index?id=${conversation.id}`)
        assert.equal(writes(s.calls).length, 0)
        if (succeed) {
          s.hooks.hide!()
          input.success()
        } else input.fail()
      },
    },
  })
  await s.page.openNotification(row)
  assert.equal(writes(s.calls).length, 0)
  assert.match(s.page.error.value, /无法打开/)
  succeed = true
  await s.page.openNotification(row)
  assert.equal(writes(s.calls).length, 1)
  assert.deepEqual(writes(s.calls)[0]!.data, { expected_version: 6 })
  s.setRows([{ ...row, read: true, version: 7 }])
  s.hooks.show!()
  await settle()
  Object.assign(globalThis, {
    uni: { navigateTo: (input: { success: () => void }) => input.success() },
  })
  await s.page.openNotification(s.page.notificationRows.value[0])
  assert.equal(writes(s.calls).length, 1)
})

test('通知跳转中换账号或令牌不产生新身份写入，未知结果重试保持原键', async () => {
  const s = await setupInbox()
  Object.assign(globalThis, {
    uni: {
      navigateTo: (input: { success: () => void }) => {
        s.changeSession()
        input.success()
      },
    },
  })
  await s.page.openNotification(s.page.notificationRows.value[0])
  assert.equal(writes(s.calls).length, 0)
  await s.page.load()
  s.setCommand(async () => {
    throw new Error('合成超时')
  })
  Object.assign(globalThis, {
    uni: {
      navigateTo: (input: { success: () => void }) => {
        s.hooks.hide!()
        input.success()
      },
    },
  })
  await s.page.openNotification(s.page.notificationRows.value[0])
  const attempt = writes(s.calls)[0]
  s.hooks.show!()
  await settle()
  await s.page.markRead(s.page.notificationRows.value[0])
  assert.deepEqual(writes(s.calls)[1], attempt)
})

test('通知已读遇到限流不换幂等键，手动重试保留通知版本', async () => {
  const s = await setupInbox()
  s.setCommand(async () => {
    const failure = new s.RequestError('合成限流')
    failure.statusCode = 429
    throw failure
  })
  await s.page.markRead(s.page.notificationRows.value[0])
  await s.page.markRead(s.page.notificationRows.value[0])
  assert.equal(writes(s.calls).length, 2)
  assert.deepEqual(writes(s.calls)[0], writes(s.calls)[1])
})

test('三域评论未通过通知不推测原文链接，暖评可按当前账号重读本人记录', () => {
  const notice = { id: 'notice', version: 1, read: false }
  for (const kind of ['wish_comment_rejected', 'guide_comment_rejected']) {
    assert.equal(notificationDestination({ ...notice, kind }), null)
    assert.equal(
      notificationDestination({ ...notice, kind, target_ref: 'other-id', target_kind: 'wish' }),
      null,
    )
  }
  assert.deepEqual(notificationDestination({ ...notice, kind: 'whisper_comment_rejected' }), {
    url: '/pages/whispers/settings?tab=comments',
    label: '查看我的暖评',
  })
})
