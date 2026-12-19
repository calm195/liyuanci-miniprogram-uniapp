import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createPinia, defineStore } from 'pinia'
import { loadRuntime, pageScript, settle } from './support/page-runtime.ts'

test('活动投稿区分超时、连接异常、限流、服务异常和回执缺失，核实使用同键同文', async () => {
  const source = (path: string) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')
  let scenario = ''
  const sent: { key: string; data: unknown }[] = []
  const notices: string[] = []
  const session = { getToken: () => 'synthetic-student', getEpoch: () => 1 }
  const requestModule = await loadRuntime(source('utils/request.ts'), {
    session,
    config: { apiBaseUrl: 'https://synthetic.invalid/api/v1' },
    uni: {
      $emit(event: string) {
        notices.push(event)
      },
      request(input: {
        header: Record<string, string>
        data: unknown
        success: (response: unknown) => void
        fail: (failure: unknown) => void
      }) {
        sent.push({ key: input.header['Idempotency-Key']!, data: input.data })
        if (scenario === 'timeout' || scenario === 'network') {
          input.fail({ errMsg: 'request:fail ' + scenario })
          return
        }
        if (['429', '503'].includes(scenario)) {
          input.success({
            statusCode: Number(scenario),
            data: { code: 1, request_id: 'request-1', message: '不展示内部错误详情' },
          })
          return
        }
        input.success({
          statusCode: 200,
          data: {
            code: 0,
            request_id: 'request-1',
            data: {
              id: 'submission-1',
              event_id: 'event-1',
              receipt_no: scenario === 'malformed' ? '' : 'receipt-1',
              accepted_at: '2026-12-13T00:00:00Z',
            },
          },
        })
      },
    },
  })
  const api = await loadRuntime(source('api/events.ts'), { request: requestModule.request })
  const store = await loadRuntime(source('stores/event-submissions.ts'), {
    defineStore,
    session,
    submitEvent: api.submitEvent,
    RequestError: requestModule.RequestError,
  })
  const commands = store.useEventSubmissions(createPinia())
  for (const [mode, copy] of [
    ['timeout', '等待投稿回复超时'],
    ['network', '投稿时连接异常'],
    ['429', '操作太频繁'],
    ['503', '投稿服务暂时不可用'],
    ['malformed', '投稿回执不完整'],
  ] as const) {
    scenario = mode
    const count = sent.length
    const draft = commands.draftFor('event-1')
    draft.title = '我的标题'
    draft.body = '稿件正文'
    draft.command = { key: mode, data: { title: draft.title, body: draft.body } }
    await assert.rejects(commands.verify('event-1'))
    assert.ok(draft.failureMessage.includes(copy))
    assert.ok(!draft.failureMessage.includes('不展示内部'))
    assert.deepEqual(draft.command, { key: mode, data: { title: '我的标题', body: '稿件正文' } })
    scenario = '429'
    await assert.rejects(commands.verify('event-1'))
    scenario = 'ok'
    assert.equal((await commands.verify('event-1')).receipt_no, 'receipt-1')
    assert.deepEqual(sent.slice(count), [sent[count], sent[count], sent[count]])
    assert.equal(draft.failureMessage, '')
    assert.equal(draft.command, undefined)
    commands.reset('event-1')
  }
  assert.deepEqual(notices, [])
})

test('活动详情与我的投稿：超时后的网关错误保留原键，只有可信业务拒绝才结束核实', async () => {
  const source = (path: string) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')
  const session = { getToken: () => 'synthetic-student', getEpoch: () => 1 }
  const event = { id: 'event-1', title: '站内征集', mode: 'internal', can_submit: true }
  const receipt = {
    id: 'submission-1',
    event_id: event.id,
    receipt_no: 'receipt-1',
    accepted_at: '2026-12-13T00:00:00Z',
    event_title_at_accept: event.title,
    status: 'pending',
  }
  const sent: { key: string; data: unknown }[] = []
  const accepted = new Set<string>()
  let response: { statusCode: number; data: unknown } | undefined
  const uni = {
    $emit: () => {},
    request(input: {
      url: string
      method?: string
      header: Record<string, string>
      data: unknown
      success: (result: unknown) => void
      fail: (error: unknown) => void
    }) {
      const success = (data: unknown) =>
        input.success({ statusCode: 200, data: { code: 0, request_id: 'req', data } })
      if (input.url.includes('/me/event-submission-groups'))
        return success({
          items: accepted.size ? [{ ...receipt, count: accepted.size, group_token: 'group' }] : [],
        })
      if (input.method !== 'POST') return success(event)
      const key = input.header['Idempotency-Key']!
      sent.push({ key, data: input.data })
      if (response) return input.success(response)
      accepted.add(key)
      if (sent.length === 1) return input.fail({ errMsg: 'request:fail timeout' })
      success(receipt)
    },
  }
  const { request, RequestError } = await loadRuntime(source('utils/request.ts'), {
    uni,
    session,
    config: { apiBaseUrl: 'https://synthetic.invalid/api/v1' },
  })
  const api = await loadRuntime(source('api/events.ts'), { request })
  const store = await loadRuntime(source('stores/event-submissions.ts'), {
    defineStore,
    session,
    submitEvent: api.submitEvent,
    RequestError,
  })
  const commands = store.useEventSubmissions(createPinia())
  let keyNumber = 0
  const context = {
    ...api,
    RequestError,
    uni,
    session,
    isFinalSubmissionFailure: store.isFinalSubmissionFailure,
    useEventSubmissions: () => commands,
    resourceCommandKey: () => 'key-' + ++keyNumber,
    onLoad: (load: (query: object) => void) => load({ id: event.id, tab: 'activities' }),
    onShow: (show: () => void) => show(),
  }
  const detail = await loadRuntime(
    pageScript(new URL('../src/pages/events/detail.vue', import.meta.url)) +
      '\nexport {draft,submit}',
    context,
  )
  const mine = await loadRuntime(
    pageScript(new URL('../src/pages/events/mine.vue', import.meta.url)) +
      '\nexport {verify,pending,groups}',
    context,
  )
  await settle()
  const failure = (code: number) => ({
    statusCode: code,
    data: { code, request_id: 'req', error_code: 'NOT_FOUND', message: '活动已关闭' },
  })
  for (const verify of [detail.submit, () => mine.verify(event.id)]) {
    for (const error of [
      { statusCode: 404, data: '<html>gateway</html>' },
      { statusCode: 404, data: { code: 404, message: '缺少错误码和标识' } },
      failure(408),
      failure(429),
    ]) {
      commands.reset(event.id)
      sent.length = 0
      accepted.clear()
      detail.draft.value.title = '合成标题'
      detail.draft.value.body = '合成稿件'
      response = undefined
      await detail.submit()
      assert.equal(mine.pending.value.length, 1)
      response = error
      await verify()
      assert.equal(mine.pending.value.length, 1)
      assert.equal(detail.draft.value.command.key, sent[0]!.key)
      response = undefined
      await verify()
      assert.deepEqual(sent, [sent[0], sent[0], sent[0]])
      assert.equal(accepted.size, 1)
      assert.equal(mine.pending.value.length, 0)
      assert.equal(detail.draft.value.receipt.receipt_no, receipt.receipt_no)
      if (verify !== detail.submit) assert.equal(mine.groups.value[0].count, 1)
    }
    commands.reset(event.id)
    accepted.clear()
    detail.draft.value.title = '合成标题'
    detail.draft.value.body = '合成稿件'
    response = failure(429)
    await detail.submit()
    response = failure(404)
    await verify()
    assert.equal(mine.pending.value.length, 0)
    assert.equal(detail.draft.value.command, undefined)
    assert.equal(detail.draft.value.body, '合成稿件')
  }
})
