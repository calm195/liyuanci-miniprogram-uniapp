import { replaceDictionaries } from '../src/features/dictionaries/catalog.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { readFileSync } from 'node:fs'
import { session } from '../src/utils/session.ts'
import { resourceSchemas, resourceOperations } from '../src/utils/resource-contract.ts'
import { matchesResourceSchema, normalizeResourceText } from '../src/utils/resource-schema.ts'
import {
  fixture,
  sample,
  resourcesRuntime,
  setupResourcePage,
  envelope,
  learningEnvelope,
  feedbackReceipt,
  resourceId,
  categoryId,
} from './support/resources-runtime.ts'
import { loadRuntime, pageScript, settle } from './support/page-runtime.ts'
import { reactive } from 'vue'
import type { Input } from './support/resources-runtime.ts'
import { beijingTime } from '../src/utils/capsules.ts'

test('REQ-023：正式学生schema字段/约束完整，正反夹具和31个规范文本向量均消费', () => {
  function constraints(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(constraints)
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value)
          .filter(([k]) => !['description', 'default'].includes(k))
          .map(([k, v]) => [
            k,
            k === 'properties'
              ? Object.fromEntries(
                  Object.entries(v as object).map(([name, part]) => [name, constraints(part)]),
                )
              : constraints(v),
          ]),
      )
    return value
  }
  for (const [name, schema] of Object.entries(resourceSchemas))
    assert.deepEqual(schema, constraints(fixture.schemas[name]), name)
  assert.ok(resourceSchemas.ResourceDetail!.properties!.description)
  for (const f of fixture.fixtures)
    assert.equal(
      matchesResourceSchema(resourceSchemas[f.schema]!, f.value, resourceSchemas),
      f.valid,
      f.name,
    )
  for (const f of fixture.text_vectors) {
    if (f.valid) assert.equal(normalizeResourceText(f.kind, f.value), f.normalized, f.name)
    else assert.throws(() => normalizeResourceText(f.kind, f.value), f.name)
  }
  assert.equal(beijingTime('2026-10-29T20:15:00.123456Z'), '2026-10-30 04:15:00')
})
test('资料响应接受代理重复的no-store，仍拒绝缓存冲突与非法正文', async () => {
  session.setToken('synthetic-resource-cache-tests')
  const validBody = envelope(sample('resourceCategoriesList'))
  const api = await resourcesRuntime(async () => validBody)
  for (const header of [
    { 'Cache-Control': 'no-store, no-store' },
    { 'cache-control': ' No-Store , NO-STORE ' },
    { 'Cache-Control': 'no-store', 'cache-control': 'no-store' },
  ]) {
    assert.equal(
      api.validResourceResponse('resourceCategoriesList', { ...validBody, header }),
      true,
    )
    assert.equal(
      api.validResourceResponse('resourceCategoriesList', {
        ...validBody,
        header,
        data: { ...validBody.data, unexpected: 'synthetic-unknown-field' },
      }),
      false,
    )
  }
  for (const header of [
    {},
    { 'Cache-Control': '' },
    { 'Cache-Control': 'no-store,' },
    { 'Cache-Control': 'no-store, public' },
    { 'Cache-Control': 'no-store, max-age=60' },
    { 'Cache-Control': 'no-store', 'cache-control': 'public' },
    { 'Cache-Control': ['no-store'] },
  ]) {
    assert.equal(
      api.validResourceResponse('resourceCategoriesList', { ...validBody, header }),
      false,
    )
  }
})
test('REQ-023：五接口完整路径、200封装、错误码配对、no-store及未知字段拒绝', async () => {
  session.setToken('synthetic-resource-tests')
  let response: {
    statusCode: number
    data: Record<string, unknown>
    header: Record<string, string>
  } = envelope(null)
  const api = await resourcesRuntime(async () => response)
  const methods: Record<string, () => Promise<unknown>> = {
    resourceCategoriesList: () => api.listResourceCategories(),
    resourcesList: () => api.listResources(),
    resourceDetail: () => api.getResource(resourceId),
    resourceDownloadInfo: () => api.getResourceDownload(resourceId, 3),
    resourceFeedbackPut: () =>
      api.putResourceFeedback(
        resourceId,
        { kind: 'valid', expected_content_version: 2, expected_feedback_version: 0 },
        'synthetic-key',
      ),
  }
  for (const exchange of fixture.exchanges) {
    response = envelope(
      exchange.operation_id === 'resourceFeedbackPut'
        ? feedbackReceipt('valid')
        : sample(exchange.operation_id),
    )
    assert.deepEqual(await methods[exchange.operation_id]!(), response.data.data)
    const sent = api.calls.at(-1)!
    const spec = resourceOperations[exchange.operation_id as keyof typeof resourceOperations]
    assert.equal(sent.method, spec.method)
    assert.equal(
      sent.url.split('?')[0],
      'https://synthetic.invalid/api/v1' + spec.path.replace('{id}', resourceId),
    )
    assert.equal(
      api.validResourceResponse(exchange.operation_id, { ...response, statusCode: 201 }),
      false,
    )
    assert.equal(
      api.validResourceResponse(exchange.operation_id, { ...response, header: {} }),
      false,
    )
    assert.equal(
      api.validResourceResponse(exchange.operation_id, {
        ...response,
        data: { ...response.data, extra: true },
      }),
      false,
    )
  }
  for (const e of fixture.error_examples) {
    const wire = {
      statusCode: e.http_status,
      data: e.body,
      header: { 'Cache-Control': 'no-store' },
    }
    assert.equal(api.validResourceResponse(e.operation_id, wire), true)
    assert.equal(
      api.validResourceResponse(e.operation_id, {
        ...wire,
        data: { ...e.body, data: { secret: 'no' } },
      }),
      false,
    )
    assert.equal(
      api.validResourceResponse(e.operation_id, {
        ...wire,
        data: { ...e.body, error_code: 'UNKNOWN' },
      }),
      false,
    )
  }
  response = {
    statusCode: 403,
    data: {
      code: 403,
      message: '合成拒绝',
      error_code: 'VERIFICATION_REQUIRED',
      request_id: 'synthetic',
    },
    header: { 'Cache-Control': 'no-store' },
  }
  await assert.rejects(api.getResource(resourceId), {
    statusCode: 403,
    error_code: 'VERIFICATION_REQUIRED',
  })
  assert.ok(session.getToken())
})
test('REQ-023：目标/版本/复制文本和本人反馈绑定，错误响应不可当成功', async () => {
  session.setToken('synthetic-target-test')
  let data = { ...sample('resourceDownloadInfo'), resource_id: categoryId }
  const api = await resourcesRuntime(async () => envelope(data))
  await assert.rejects(api.getResourceDownload(resourceId, 3))
  data = { ...sample('resourceDownloadInfo'), version: 4 }
  await assert.rejects(api.getResourceDownload(resourceId, 3))
  data = { ...sample('resourceDownloadInfo'), copy_text: '注入其他剪贴板文本' }
  await assert.rejects(api.getResourceDownload(resourceId, 3))
  data = {
    ...sample('resourceDetail'),
    my_feedback: { ...sample('resourceFeedbackPut'), content_version: 3 },
  }
  await assert.rejects(api.getResource(resourceId))
  data = { ...sample('resourceFeedbackPut'), content_version: 3 }
  await assert.rejects(
    api.putResourceFeedback(
      resourceId,
      { kind: 'valid', expected_content_version: 2, expected_feedback_version: 0 },
      'key',
    ),
  )
  const before = api.calls.length
  await assert.rejects(async () => api.listResources({ q: '😀'.repeat(101) }))
  await assert.rejects(async () => api.listResources({ limit: 1.5 }))
  await assert.rejects(async () => api.listResourceCategories({ cursor: '' }))
  await assert.rejects(api.getResource('invalid'))
  assert.equal(api.calls.length, before)
})
test('REQ-023：游客及四种认证，禁言仍可读取但无反馈动作', async () => {
  for (const state of ['guest', 'unverified', 'pending', 'rejected'] as const) {
    const s = await setupResourcePage('index', state)
    assert.equal(s.api.calls.length, 0)
    assert.equal(s.runtime.page.ready.value, false)
    assert.ok(s.runtime.page.gate.value)
  }
  const guest = await setupResourcePage('detail', 'guest')
  assert.equal(guest.api.calls.length, 0)
  assert.equal(guest.runtime.detail.value, null)
  assert.match(guest.runtime.page.gate.value, /登录后完成学生认证/)
  const s = await setupResourcePage('detail')
  s.setDetail({ ...s.detail(), allowed_actions: ['copy_download'] })
  await s.runtime.load()
  await s.runtime.submit('valid')
  assert.equal(s.api.calls.filter((x: Input) => x.method === 'PUT').length, 0)
  await s.runtime.copy(false)
  assert.equal(s.clipboard(), sample('resourceDownloadInfo').copy_text)
})
test('REQ-023：分类完整翻页、搜索交集、晚到结果与循环游标', async () => {
  const s = await setupResourcePage('index')
  let categoryCalls = 0
  s.transport(async (input) => {
    if (input.url.includes('/learning/entries'))
      return learningEnvelope({ items: [], next_cursor: null })
    if (input.url.includes('resource-categories')) {
      categoryCalls++
      const after = input.url.includes('cursor=')
      return envelope({
        items: [{ id: after ? resourceId : categoryId, name: '合成分类', is_course: false }],
        next_cursor: after ? null : 'next-category',
      })
    }
    return envelope(sample('resourcesList'))
  })
  s.runtime.switchTab('plaza')
  await setImmediate()
  assert.equal(categoryCalls, 2)
  assert.equal(s.runtime.categories.value.length, 2)
  s.runtime.category.value = categoryId
  s.runtime.keyword.value = '  数学  '
  await s.runtime.search()
  const url = s.api.calls.at(-1)!.url
  assert.match(url, /category_id=ac230/)
  assert.match(url, /q=%E6%95%B0%E5%AD%A6/)
  let done: (value: ReturnType<typeof envelope>) => void = () => {}
  s.transport(
    () =>
      new Promise((resolve) => {
        done = resolve
      }),
  )
  s.runtime.keyword.value = '旧查询'
  const old = s.runtime.search()
  await settle()
  s.transport(async (input) =>
    (input.url.includes('/learning/') ? learningEnvelope : envelope)({
      items: [],
      next_cursor: null,
    }),
  )
  s.runtime.keyword.value = '新查询'
  await s.runtime.search()
  done(envelope(sample('resourcesList')))
  await old
  assert.equal(s.runtime.results.rows.value.length, 0)
  s.transport(async (input) =>
    input.url.includes('/resources?')
      ? envelope({ ...sample('resourcesList'), next_cursor: 'loop' })
      : (input.url.includes('/learning/') ? learningEnvelope : envelope)({
          items: [],
          next_cursor: null,
        }),
  )
  await s.runtime.search()
  await s.runtime.more()
  assert.equal(s.runtime.results.rows.value.length, 1)
  assert.match(s.runtime.page.error.value, /分页/)
})
test('REQ-023：每次复制重新取链，剪贴板失败/409刷新不兜底；隐藏或换会话拒绝晚到结果', async () => {
  const s = await setupResourcePage('detail')
  await s.runtime.copy(true)
  await s.runtime.copy(false)
  assert.equal(s.api.calls.filter((x: Input) => x.url.includes('download-info')).length, 2)
  s.failClipboard()
  await s.runtime.copy(false)
  assert.match(s.runtime.page.error.value, /复制失败/)
  let done: (value: ReturnType<typeof envelope>) => void = () => {}
  s.transport(
    () =>
      new Promise((resolve) => {
        done = resolve
      }),
  )
  const copying = s.runtime.copy(false)
  await settle()
  s.hide()
  done(envelope(sample('resourceDownloadInfo')))
  await copying
  assert.equal(s.runtime.detail.value, null)
  assert.equal(s.runtime.page.notice.value, '')
  const second = await setupResourcePage('detail')
  second.delayClipboard()
  const pending = second.runtime.copy(false)
  await settle()
  session.setToken('synthetic-new-account')
  second.finishClipboard()
  await pending
  assert.equal(second.runtime.detail.value, null)
  assert.equal(second.runtime.page.notice.value, '')
  const third = await setupResourcePage('detail')
  third.transport(async (input) =>
    input.url.includes('download-info')
      ? {
          statusCode: 409,
          data: { code: 409, error_code: 'VERSION_CONFLICT', message: '合成冲突', request_id: 's' },
          header: { 'Cache-Control': 'no-store' },
        }
      : envelope({ ...sample('resourceDetail'), my_feedback: null }),
  )
  await third.runtime.copy(false)
  assert.equal(third.clipboard(), '')
  assert.match(third.runtime.page.notice.value, /再次操作/)
})
test('REQ-023：反馈初次0/改选版本、网络未知同键同体重试，409不自动重投', async () => {
  const s = await setupResourcePage('detail')
  await s.runtime.submit('valid')
  const first = s.api.calls.find((x: Input) => x.method === 'PUT')!
  assert.equal(first.data?.expected_feedback_version, 0)
  assert.equal(s.runtime.detail.value.my_feedback.kind, 'valid')
  await s.runtime.submit('outdated')
  assert.equal(s.api.calls.at(-1)!.data?.expected_feedback_version, 1)
  let fail = true
  s.transport(async (input) => {
    if (fail) throw new Error('合成网络超时')
    return envelope(feedbackReceipt(input.data?.kind as string | null, 3))
  })
  await s.runtime.submit('incomplete')
  assert.ok(s.runtime.pending.value)
  const original = s.api.calls.at(-1)!
  await s.runtime.submit('valid')
  assert.equal(s.api.calls.at(-1), original)
  fail = false
  await s.runtime.submit()
  assert.deepEqual(s.api.calls.at(-1), original)
  assert.equal(s.runtime.detail.value.my_feedback.kind, 'incomplete')
  const writes = s.api.calls.filter((x: Input) => x.method === 'PUT').length
  s.transport(async (input) =>
    input.method === 'PUT'
      ? {
          statusCode: 409,
          data: { code: 409, error_code: 'VERSION_CONFLICT', message: '合成冲突', request_id: 's' },
          header: { 'Cache-Control': 'no-store' },
        }
      : envelope({ ...sample('resourceDetail'), my_feedback: null }),
  )
  await s.runtime.submit('valid')
  assert.equal(s.api.calls.filter((x: Input) => x.method === 'PUT').length, writes + 1)
  assert.equal(s.runtime.pending.value, null)
  assert.equal(s.runtime.detail.value.my_feedback, null)
})
test('资料反馈遭限流后保留原始请求并在重试时复用', async () => {
  const s = await setupResourcePage('detail')
  const limited = fixture.error_examples.find(
    (item: { operation_id: string; http_status: number }) =>
      item.operation_id === 'resourceFeedbackPut' && item.http_status === 429,
  )
  let first = true
  s.transport(async (input) => {
    if (first) {
      first = false
      return {
        statusCode: 429,
        data: limited.body,
        header: { 'Cache-Control': 'no-store' },
      }
    }
    return envelope(feedbackReceipt(input.data?.kind as string | null, 1))
  })
  await s.runtime.submit('valid')
  assert.ok(s.runtime.pending.value)
  await s.runtime.submit()
  const writes = s.api.calls.filter((input: Input) => input.method === 'PUT')
  assert.deepEqual(writes[0], writes[1])
  assert.equal(s.runtime.pending.value, null)
})
test('REQ-023：403清空敏感详情，401清会话，投稿入口离页关闭', async () => {
  const s = await setupResourcePage('detail')
  s.transport(async () => ({
    statusCode: 403,
    data: { code: 403, error_code: 'FORBIDDEN', message: '合成受限', request_id: 's' },
    header: { 'Cache-Control': 'no-store' },
  }))
  await s.runtime.copy(false)
  assert.equal(s.runtime.detail.value, null)
  assert.equal(s.clipboard(), '')
  s.transport(async () => ({
    statusCode: 401,
    data: { code: 401, error_code: 'UNAUTHENTICATED', message: '合成失效', request_id: 's' },
    header: { 'Cache-Control': 'no-store' },
  }))
  await s.runtime.load()
  assert.equal(session.getToken(), '')
  const source = readFileSync(
    new URL('../src/components/ResourceContribution.vue', import.meta.url),
    'utf8',
  )
  assert.match(source, /投稿二维码暂未配置/)
  assert.match(source, /mode="widthFix"/)
  assert.doesNotMatch(source, /uploadFile|sendMessage|navigateTo/)
  const index = await setupResourcePage('index')
  index.runtime.switchTab('plaza')
  index.runtime.openContribution()
  assert.equal(index.runtime.contribution.value, true)
  index.hide()
  assert.equal(index.runtime.contribution.value, false)
  const home = readFileSync(new URL('../src/pages/index/index.vue', import.meta.url), 'utf8')
  assert.doesNotMatch(home, /label: '资料广场'/)
  const { mainNavigation } = await import('../src/utils/navigation.ts')
  assert.equal(
    mainNavigation.find((entry) => entry.key === 'resources')?.url,
    '/pages/resources/index',
  )
  const requestSource = readFileSync(new URL('../src/utils/request.ts', import.meta.url), 'utf8')
  assert.match(requestSource, /validateResponse/)
})

test('投稿二维码只读取当前 API 的版本化图片，游客和登录账号共用一份公开配置', async () => {
  let data: unknown
  const adapter = await loadRuntime(
    readFileSync(new URL('../src/api/resource-submission-qr.ts', import.meta.url), 'utf8'),
    {
      config: { apiBaseUrl: 'https://campus.example/api/v1/' },
      request(options: { url: string; auth: boolean }) {
        assert.equal(options.url, '/resource-submission-qr')
        assert.equal(options.auth, false)
        return data
      },
    },
  )
  data = { version: 0, image_url: null }
  assert.equal(await adapter.getResourceSubmissionQr(), null)
  data = { version: 2, image_url: '/api/v1/resource-submission-qr/images/2' }
  assert.equal(
    await adapter.getResourceSubmissionQr(),
    'https://campus.example/api/v1/resource-submission-qr/images/2',
  )
  for (const invalid of [
    null,
    {},
    { version: 2, image_url: 'https://other.example/qr' },
    { version: 2, image_url: '/api/v1/resource-submission-qr/images/1' },
    { version: 0, image_url: '' },
  ]) {
    data = invalid
    await assert.rejects(adapter.getResourceSubmissionQr())
  }
})

test('投稿二维码每次打开重新读取，区分空态与失败；更换后可预览，新旧请求不会串用', async () => {
  const props = reactive({ open: false })
  const replies: Array<(url: string | null) => void> = []
  const failures: Array<(error: Error) => void> = []
  const views: string[] = []
  const component = await loadRuntime(
    pageScript(new URL('../src/components/ResourceContribution.vue', import.meta.url)) +
      '\nexport {imageUrl,state,load,imageFailed,preview}',
    {
      getResourceSubmissionQr: () =>
        new Promise<string | null>((resolve, reject) => {
          replies.push(resolve)
          failures.push(reject)
        }),
      defineProps: () => props,
      defineEmits: () => () => {},
      onUnmounted() {},
      uni: {
        previewImage(options: { urls: string[]; current: string }) {
          assert.deepEqual(options.urls, [options.current])
          views.push(options.current)
        },
      },
    },
  )
  assert.equal(replies.length, 0)
  props.open = true
  assert.equal(component.state.value, 'loading')
  replies[0]!(null)
  await settle()
  assert.equal(component.state.value, 'empty')
  component.preview()
  assert.deepEqual(views, [])
  props.open = false
  props.open = true
  failures[1]!(new Error('网络不可用'))
  await settle()
  assert.equal(component.state.value, 'failed')
  const retry = component.load()
  replies[2]!('first')
  await retry
  component.imageFailed('first')
  replies[3]!('replacement')
  await settle()
  component.imageFailed('first')
  component.preview()
  assert.deepEqual(views, ['replacement'])
  component.imageFailed('replacement')
  replies[4]!('replacement')
  await settle()
  assert.equal(component.state.value, 'failed')
  assert.equal(replies.length, 5)
  props.open = false
  props.open = true
  props.open = false
  props.open = true
  replies[6]!('latest')
  replies[5]!('outdated')
  await settle()
  assert.equal(component.imageUrl.value, 'latest')
})

test('资料四类固定点评独立于展示字典，改选与取消响应保持个人版本', async () => {
  const page = await setupResourcePage('detail')
  replaceDictionaries({ version: 103, items: [] })
  const { resourceFeedbackChoices } = await import('../src/utils/resources.ts')
  assert.deepEqual(
    resourceFeedbackChoices.map((item) => item.label),
    ['有效', '链接失效', '年代久远', '不全'],
  )
  await page.runtime.submit('valid')
  assert.equal(page.runtime.detail.value.feedback_summary.valid, 1)
  await page.runtime.submit('outdated')
  assert.equal(page.runtime.detail.value.feedback_summary.valid, 0)
  assert.equal(page.runtime.detail.value.feedback_summary.outdated, 1)
  await page.runtime.submit('outdated')
  assert.equal(page.api.calls.at(-1)!.data?.kind, null)
  assert.equal(page.runtime.detail.value.my_feedback, null)
  assert.equal(page.runtime.detail.value.my_feedback_version, 3)
  await page.runtime.submit('incomplete')
  assert.equal(page.api.calls.at(-1)!.data?.expected_feedback_version, 3)
})
