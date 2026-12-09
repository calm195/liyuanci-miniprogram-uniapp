import assert from 'node:assert/strict'
import test from 'node:test'
import { reactive } from 'vue'
import { notificationDestination } from '../src/utils/chat.ts'
import { pageTicket } from '../src/utils/page-scope.ts'
import { loadRuntime, pageScript, settle } from './support/page-runtime.ts'
import type { AppNotification } from '../src/types/chat.ts'
import { WhisperTestError as RequestError } from './support/whispers-runtime.ts'

test('未认证账号可提交 500 个码点，超限不上送，超时原内容原键重试', async () => {
  const user = reactive({ validated: true, user: { id: '本人', verification: 'unverified' } })
  const calls: [string, string][] = []
  let show = () => {}
  const runtime = await loadRuntime(
    pageScript(new URL('../src/pages/feedback/index.vue', import.meta.url)) +
      '\nexport {body, send, submitted, pending}',
    {
      useUserStore: () => user,
      session: { getToken: () => '合成会话', getEpoch: () => 1 },
      pageTicket,
      RequestError,
      getCurrentInstance: () => null,
      onShow: (callback: () => void) => {
        show = callback
      },
      submitFeedback: async (body: string, key: string) => {
        calls.push([body, key])
        if (calls.length === 1) throw new RequestError('超时', -1)
        return { id: '反馈', status: 'pending' }
      },
    },
  )
  show()
  runtime.body.value = '🐟'.repeat(501)
  await runtime.send()
  assert.deepEqual(calls, [])
  runtime.body.value = '  ' + '🐟'.repeat(500) + '  '
  await runtime.send()
  assert.ok(runtime.pending.value)
  await runtime.send()
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[0], calls[1])
  assert.equal(Array.from(calls[0]![0]).length, 500)
  assert.equal(runtime.submitted.value, true)
})

test('反馈通知只有本人详情确认后才使用通知当前版本标已读', async () => {
  const user = reactive({ validated: true, user: { id: '本人' }, refresh: async () => {} })
  const notice: AppNotification = {
    id: '通知',
    version: 3,
    kind: 'feedback_reply',
    target_kind: 'feedback',
    target_ref: '反馈',
    read: false,
  }
  const reads: { id: string; version: number }[] = []
  let show = () => {}
  let viewed: ((id: string) => void) | undefined
  const runtime = await loadRuntime(
    pageScript(new URL('../src/pages/inbox/index.vue', import.meta.url)) +
      '\nexport {notificationRows, openNotification, markRead}',
    {
      useUserStore: () => user,
      session: { getToken: () => '合成会话', getEpoch: () => 1 },
      config: { useMock: false },
      notificationDestination,
      RequestError,
      onShow: (callback: () => void) => {
        show = callback
      },
      listNotifications: async () => ({ items: [notice], next_cursor: null }),
      readNotification: async (input: { id: string; version: number }) => {
        reads.push(input)
        return { ...notice, read: true, version: 4 }
      },
      uni: {
        navigateTo(options: {
          events: { feedbackReplyViewed: (id: string) => void }
          success: () => void
        }) {
          viewed = options.events.feedbackReplyViewed
          options.success()
        },
      },
    },
  )
  show()
  await settle()
  const item = runtime.notificationRows.value[0]
  await runtime.markRead(item)
  await runtime.openNotification(item)
  assert.deepEqual(reads, [])
  viewed?.('另一条反馈')
  assert.deepEqual(reads, [])
  viewed?.(notice.target_ref!)
  await settle()
  assert.deepEqual(reads, [{ id: notice.id, version: 3 }])
  assert.equal(runtime.notificationRows.value[0].read, true)
})
