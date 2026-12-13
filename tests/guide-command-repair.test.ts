import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { GuideDraft } from '../src/api/guides.ts'
import * as markdown from '../src/utils/guide-markdown.ts'
import * as editorBlocks from '../src/utils/guide-block-editor.ts'
import { loadRuntime, pageScript, settle } from './support/page-runtime.ts'

const guide = '6a0e4a7b-a423-46c8-ac46-2d6b64e612c4'
const another = '6a0e4a7b-a423-46c8-ac46-2d6b64e612c5'
const attempt = '6a0e4a7b-a423-46c8-ac46-2d6b64e612c6'
const imageA = '6a0e4a7b-a423-46c8-ac46-2d6b64e612c1'
const imageB = '6a0e4a7b-a423-46c8-ac46-2d6b64e612c2'
const owner = 'guide-replay-author'
const draft: GuideDraft = {
  title: '原窗口',
  body: '原稿\n![原说明](guide-image:' + imageA + ')',
  category: 'life',
  image_ids: [imageA, imageB],
}
type Transfer = {
  url: string
  method?: string
  data?: unknown
  header: Record<string, string>
  success: (response: { statusCode: number; data: unknown; header?: object }) => void
  fail: (error: { errMsg: string }) => void
}

function receipt(content: GuideDraft, version: number, status = 'draft') {
  return {
    ...content,
    id: guide,
    version,
    status,
    body_blocks: markdown.parseGuideBody(content.body, content.image_ids),
    images: content.image_ids.map((id) => ({
      id,
      status: 'ready',
      thumbnail_url: '/api/v1/guide-images/' + id + '/thumbnail',
      preview_url: '/api/v1/guide-images/' + id + '/preview',
      original_url: '/api/v1/guide-images/' + id + '/original',
    })),
    can_submit: true,
    submit_blockers: [],
  }
}
function success(request: Transfer, data: unknown) {
  request.success({
    statusCode: 200,
    data: { code: 0, message: '成功', request_id: 'local', data },
  })
}
const runtimeFile = (name: string) =>
  readFileSync(new URL('../src/' + name, import.meta.url), 'utf8')

async function harness(transfer: (request: Transfer) => void) {
  const disk = new Map<string, string>()
  const requests: Transfer[] = []
  const session = { getEpoch: () => 1, getToken: () => 'synthetic' }
  const config = { apiBaseUrl: 'https://example.invalid/api/v1', useMock: false }
  const uni = {
    request: (request: Transfer) => {
      requests.push(request)
      transfer(request)
    },
    $emit() {},
    hideKeyboard() {},
    downloadFile(options: { success: (result: object) => void }) {
      options.success({ statusCode: 200, tempFilePath: '/tmp/guide-thumb.jpg' })
    },
    getStorageSync: (key: string) => disk.get(key),
    getStorageInfoSync: () => ({ keys: [...disk.keys()] }),
    setStorageSync: (key: string, value: string) => disk.set(key, value),
    removeStorageSync: (key: string) => disk.delete(key),
  }
  const storage = await loadRuntime(runtimeFile('utils/guide-recovery.ts'), {
    ...markdown,
    config,
    uni,
  })
  const runtime = await loadRuntime(runtimeFile('utils/request.ts'), { config, uni, session })
  const api = await loadRuntime(runtimeFile('api/guides.ts'), runtime)
  const images = await loadRuntime(runtimeFile('utils/guide-images.ts'), {
    ...runtime,
    ...markdown,
    config,
  })
  const commands = await loadRuntime(runtimeFile('utils/guide-commands.ts'), {
    ...markdown,
    ...images,
  })
  let keys = 0
  async function page(id = '') {
    let show = () => {}
    let unload = () => {}
    let onLoad: (query: { id: string }) => void = () => {}
    const editor = await loadRuntime(
      pageScript(new URL('../src/pages/guides/editor.vue', import.meta.url)) +
        '\nexport {id, baseline, conflict, pending, remote, input, item, title, rows, entries, save, execute, restoreLocal, recoveryChoices}',
      {
        ...markdown,
        ...editorBlocks,
        ...runtime,
        ...api,
        ...images,
        ...commands,
        ...storage,
        session,
        uni,
        interactionKey: () => 'command-' + ++keys,
        useUserStore: () => ({ user: { id: owner }, validated: true }),
        useContentPublishingPolicyStore: () => ({
          requiresVerification: () => false,
          refresh: async () => {},
        }),
        onLoad: (handler: typeof onLoad) => {
          onLoad = handler
        },
        onShow: (handler: () => void) => {
          show = handler
        },
        onUnload: (handler: () => void) => {
          unload = handler
        },
      },
    )
    onLoad({ id })
    show()
    await settle()
    return { editor, unload }
  }
  return { requests, disk, page, ...storage }
}

test('原送审尝试已结束仍可核实，同一尝试的较新稿件不能替换本地基线', async () => {
  const cases = [
    { outcome: 'withdrawn', status: 'withdrawn', body: '另一窗口写了正文。' },
    { outcome: 'rejected', status: 'rejected', body: draft.body.replace('原说明', '新说明') },
    { outcome: 'approved', status: 'draft', image_ids: [imageB, imageA] },
    { outcome: 'approved', status: 'draft', body: draft.body },
  ]
  for (const { status, outcome, ...changes } of cases) {
    let sent = false
    let contradict = true
    const current = receipt({ ...draft, ...changes }, 4, status)
    const { page, requests, guideRecoveryWindows } = await harness((request) => {
      if (request.url.endsWith('/submissions')) {
        if (!sent) {
          sent = true
          request.fail({ errMsg: 'request:fail timeout' })
        } else {
          success(request, {
            ...current,
            attempt_id: attempt,
            command_attempt: { id: attempt, status: contradict ? 'pending' : outcome },
          })
          contradict = false
        }
      } else if (request.method === 'PUT') {
        success(request, { ...receipt(draft, 2), saved_version: 2 })
      } else {
        success(request, sent ? current : receipt(draft, 1))
      }
    })
    const { editor, unload } = await page(guide)
    await editor.save(true)
    assert.equal(editor.pending.value.action, 'submit', outcome)
    assert.equal(editor.baseline, 2)
    await editor.execute()
    assert.equal(editor.pending.value.action, 'submit', outcome)
    await editor.execute()
    assert.equal(editor.pending.value, undefined, outcome)
    assert.equal(editor.baseline, 2, outcome)
    assert.equal(editor.conflict.value, true, outcome)
    assert.equal(editor.remote.value.version, 4, outcome)
    assert.deepEqual(editor.input(), draft, outcome)
    await editor.save()
    const writes = requests.filter(({ method }: Transfer) => method === 'PUT' || method === 'POST')
    assert.equal(writes.length, 4)
    assert.equal(writes[1]!.header['Idempotency-Key'], writes[2]!.header['Idempotency-Key'])
    assert.equal(writes[1]!.header['Idempotency-Key'], writes[3]!.header['Idempotency-Key'])
    unload()
    const [saved] = guideRecoveryWindows(owner, guide)
    assert.equal(saved.base, 2)
    assert.equal(saved.conflict, true)
    assert.equal(saved.body, draft.body)
    assert.equal(saved.pending, undefined)
  }
})

test('首存丢回执后遇代理 4xx、错误信封或限流，重启仍核实同一件首稿', async () => {
  let step = 0
  const injections = [
    ...[400, 403, 404, 409].map((statusCode) => ({ statusCode, data: '<html>代理错误</html>' })),
    {
      statusCode: 409,
      data: {
        code: 409,
        error_code: 'VERSION_CONFLICT',
        message: '请求未完成',
        request_id: 'body',
      },
      header: { 'X-Request-ID': 'header' },
    },
    {
      statusCode: 429,
      data: { code: 429, error_code: 'RATE_LIMITED', message: '请求未完成', request_id: 'local' },
    },
  ]
  const payload = { ...draft, body: '只保存一篇。', image_ids: [] }
  const { page, requests } = await harness((request) => {
    assert.equal(request.method, 'POST')
    assert.ok(request.url.endsWith('/me/guides'))
    step++
    if (step === 1) request.fail({ errMsg: 'request:fail timeout' })
    else if (step <= injections.length + 1) request.success(injections[step - 2]!)
    else success(request, { ...receipt(payload, 1), saved_version: 1 })
  })
  const { editor, unload } = await page()
  editor.title.value = payload.title
  editor.rows.value = [{ key: 'row', block: markdown.parseGuideBody(payload.body, [])[0] }]
  await editor.save()
  const key = editor.pending.value.key
  for (const step of injections.keys()) {
    await editor.execute()
    assert.equal(requests.length, step + 2)
    assert.equal(editor.pending.value.key, key)
    assert.equal(editor.id.value, '')
    assert.equal(editor.conflict.value, false)
    await editor.save()
  }
  unload()
  const { editor: reopened } = await page()
  assert.equal(reopened.recoveryChoices.value.length, 1)
  await reopened.restoreLocal(reopened.recoveryChoices.value[0])
  await reopened.execute()
  assert.equal(reopened.id.value, guide)
  assert.equal(reopened.baseline, 1)
  assert.equal(reopened.pending.value, undefined)
  assert.equal(requests.length, injections.length + 2)
  assert.ok(requests.every((request: Transfer) => request.header['Idempotency-Key'] === key))
  for (const { data } of requests) assert.deepEqual(data, payload)
})

test('可信版本冲突结束该请求，原稿保留并对照可信新版', async () => {
  const remote = { ...draft, title: '另一窗口已保存' }
  let rejected = false
  const { page } = await harness((request) => {
    if (request.method === 'PUT') {
      rejected = true
      request.success({
        statusCode: 409,
        header: { 'X-Request-ID': 'local' },
        data: {
          code: 409,
          error_code: 'VERSION_CONFLICT',
          message: '请求未完成',
          request_id: 'local',
        },
      })
    } else success(request, rejected ? receipt(remote, 2) : receipt(draft, 1))
  })
  const { editor } = await page(guide)
  await editor.save()
  assert.equal(editor.pending.value, undefined)
  assert.equal(editor.baseline, 1)
  assert.equal(editor.conflict.value, true)
  assert.equal(editor.remote.value.title, remote.title)
  assert.deepEqual(editor.input(), draft)
})

test('本机损坏记录不阻塞其他稿件或同稿健康窗口，首存绑定后不恢复旧位置', async () => {
  const { disk, guideRecoveryWindows, writeGuideRecovery, clearDeletedGuideRecovery } =
    await harness(() => assert.fail('存储核对无需发送请求'))
  const record = {
    id: guide,
    window: 'damaged',
    time: 1,
    base: 1,
    category: 'life',
    title: '待重读',
    body: '正文',
    images: [],
  }
  writeGuideRecovery(owner, record)
  const damaged = [...disk.keys()][0]!
  disk.set(damaged, '{"不完整')
  writeGuideRecovery(owner, { ...record, window: 'other', id: another })
  assert.equal(guideRecoveryWindows(owner, another)[0].window, 'other')
  assert.throws(() => guideRecoveryWindows(owner, guide), { kind: 'damaged' })
  writeGuideRecovery(owner, { ...record, window: 'healthy' })
  assert.equal(guideRecoveryWindows(owner, guide)[0].window, 'healthy')
  assert.equal(disk.get(damaged), '{"不完整')

  writeGuideRecovery(owner, { ...record, id: '', window: 'creation', base: undefined })
  const [oldKey, oldValue] = [...disk.entries()].find(([key]) =>
    key.endsWith(':new:window:creation'),
  )!
  writeGuideRecovery(owner, { ...record, window: 'creation' })
  disk.set(oldKey, oldValue)
  assert.deepEqual(guideRecoveryWindows(owner, ''), [])
  assert.ok(
    guideRecoveryWindows(owner, guide).some(
      ({ window }: { window: string }) => window === 'creation',
    ),
  )
  clearDeletedGuideRecovery(owner, guide)
  assert.deepEqual(guideRecoveryWindows(owner, guide), [])
  assert.equal(disk.has(oldKey), false)
  assert.equal(guideRecoveryWindows(owner, another).length, 1)
})
