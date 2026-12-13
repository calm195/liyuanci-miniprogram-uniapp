import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { contentImageMaxBytes } from '../src/utils/image-upload.ts'
import * as markdown from '../src/utils/guide-markdown.ts'
import * as editorBlocks from '../src/utils/guide-block-editor.ts'
import { loadRuntime, pageScript } from './support/page-runtime.ts'

const id = '6a0e4a7b-a423-46c8-ac46-2d6b64e612c4'
const attemptId = '6a0e4a7b-a423-46c8-ac46-2d6b64e612c5'
const otherAttemptId = '6a0e4a7b-a423-46c8-ac46-2d6b64e612c6'

async function realEditorHelpers() {
  const disk = new Map<string, string>()
  const config = { apiBaseUrl: 'https://example.invalid/api/v1' }
  const recovery = await loadRuntime(
    readFileSync(new URL('../src/utils/guide-recovery.ts', import.meta.url), 'utf8'),
    {
      ...markdown,
      config,
      uni: {
        getStorageSync: (key: string) => disk.get(key),
        getStorageInfoSync: () => ({ keys: [...disk.keys()] }),
        setStorageSync: (key: string, value: string) => disk.set(key, value),
        removeStorageSync: (key: string) => disk.delete(key),
      },
    },
  )
  const images = await loadRuntime(
    readFileSync(new URL('../src/utils/guide-images.ts', import.meta.url), 'utf8'),
    { ...markdown, config, isAllowedApiBaseUrl: () => true },
  )
  const commands = await loadRuntime(
    readFileSync(new URL('../src/utils/guide-commands.ts', import.meta.url), 'utf8'),
    { ...markdown, ...images },
  )
  return { ...markdown, ...editorBlocks, ...images, ...commands, ...recovery, disk }
}

const verifiedUser = () => ({
  user: { id: 'verified-guide-author' },
  validated: true,
  refresh: async () => {},
})

test('攻略编辑器上传 1–4 MiB 原件，跳过超限图并保留最多十张', async () => {
  const requests: { url: string; filePath: string; header: Record<string, string> }[] = []
  const api = await loadRuntime(
    readFileSync(new URL('../src/api/guides.ts', import.meta.url), 'utf8'),
    {
      request: async (options: (typeof requests)[number]) => {
        requests.push(options)
        return {
          id: '6a0e4a7b-a423-46c8-ac46-' + String(requests.length).padStart(12, '0'),
          status: 'ready',
        }
      },
    },
  )
  let open: () => void = () => {}
  let count = 0
  const notices: { message: string }[] = []
  const sizes = [
    [1_353_648, contentImageMaxBytes + 1, contentImageMaxBytes],
    Array<number>(9).fill(4096),
  ]
  const editor = await loadRuntime(
    pageScript(new URL('../src/pages/guides/editor.vue', import.meta.url)) +
      '\nexport { choose, entries, revisionRead }',
    {
      ...(await realEditorHelpers()),
      ...api,
      onShow: (handler: () => void) => {
        open = handler
      },
      useContentPublishingPolicyStore: () => ({
        requiresVerification: () => false,
        refresh: async () => {},
      }),
      useUserStore: verifiedUser,
      session: { getEpoch: () => 1, getToken: () => 'synthetic' },
      interactionKey: (() => {
        let key = 0
        return () => 'synthetic-key-' + ++key
      })(),
      uni: {
        $emit: (_name: string, notice: { message: string }) => notices.push(notice),
        getImageInfo: async () => ({ type: 'jpeg', width: 1024, height: 1024 }),
        chooseImage: async (options: { count: number; sizeType: string[] }) => {
          assert.equal(options.count, count === 0 ? 10 : 8)
          assert.deepEqual(options.sizeType, ['original'])
          const selection = sizes[count]!
          const group = ++count
          return {
            tempFilePaths: selection.map((_, i) => `original-${group}-${i}.jpg`),
            tempFiles: selection.map((size) => ({ size })),
          }
        },
      },
    },
  )
  open()
  assert.equal(editor.revisionRead.value, true)
  await editor.choose()
  assert.deepEqual(
    requests.map((request) => request.filePath),
    ['original-1-0.jpg', 'original-1-2.jpg'],
  )
  assert.match(notices[0]!.message, /4 MiB/)
  await editor.choose()
  await editor.choose()
  assert.equal(count, 2)
  assert.equal(requests.length, 10)
  assert.equal(editor.entries.value.length, 10)
  assert.ok(requests.every(({ url }) => url === '/guide-images'))
  assert.equal(new Set(requests.map((entry) => entry.header['Idempotency-Key'])).size, 10)
})

test('攻略送审回执区分当前自动通过、正在审核和历史操作', async () => {
  const cases = [
    { status: 'published', outcome: 'approved', automatic: true, message: '攻略已自动通过审核。' },
    { status: 'published', outcome: 'approved', automatic: false, message: '攻略已通过审核。' },
    { status: 'pending', outcome: 'pending', automatic: false, message: '攻略已送审。' },
    { status: 'pending', outcome: 'pending', automatic: false, hidden: true },
    {
      status: 'published',
      outcome: 'approved',
      automatic: true,
      previous: true,
      message: '已核实上次送审结果（已通过）。请对照本机与服务端稿件后继续。',
    },
  ]
  for (const { status, outcome, automatic, previous, hidden, message } of cases) {
    let open: () => void = () => {}
    let hide: () => void = () => {}
    const notices: string[] = []
    const detailReads: string[] = []
    const draft = {
      id,
      title: '校园自习攻略',
      body: '从图书馆出发。',
      category: 'life',
      version: 1,
      status: 'draft',
      images: [],
      image_ids: [],
      can_submit: true,
      submit_blockers: [],
      body_blocks: markdown.parseGuideBody('从图书馆出发。', []),
    }
    const submitted = { ...draft, revision: 2 }
    const published = { ...draft, title: '上次公开的攻略', body: '上次公开正文', revision: 1 }
    const editor = await loadRuntime(
      pageScript(new URL('../src/pages/guides/editor.vue', import.meta.url)) +
        '\nexport { save, title, rows, item, conflict, remote }',
      {
        ...(await realEditorHelpers()),
        onShow: (handler: () => void) => {
          open = handler
        },
        onHide: (handler: () => void) => {
          hide = handler
        },
        guideCategories: [{ value: 'life', label: '生活' }],
        useContentPublishingPolicyStore: () => ({
          requiresVerification: () => false,
          refresh: async () => {},
        }),
        useUserStore: verifiedUser,
        session: { getEpoch: () => 1, getToken: () => 'synthetic' },
        interactionKey: () => 'synthetic-key',
        getMyGuide: async (id: string) => {
          detailReads.push(id)
          return {
            ...draft,
            status,
            version: previous ? 4 : 2,
            attempt_id: previous ? otherAttemptId : attemptId,
            submission_snapshot: submitted,
            public_snapshot: published,
            public_visible: true,
          }
        },
        saveGuide: async () => ({ ...draft, saved_version: draft.version }),
        submitGuide: async () => {
          if (hidden) hide()
          return {
            ...draft,
            status,
            version: previous ? 4 : 2,
            attempt_id: previous ? otherAttemptId : attemptId,
            command_attempt: { id: attemptId, status: outcome, automatic },
          }
        },
        uni: {
          $emit: (_name: string, notice: { message: string }) => notices.push(notice.message),
          hideKeyboard: () => {},
        },
      },
    )
    open()
    editor.title.value = draft.title
    editor.rows.value = draft.body_blocks.map((block) => ({ key: 'test-row', block }))
    await editor.save(true)
    assert.deepEqual(notices, message ? [message] : [])
    if (previous) {
      assert.equal(editor.conflict.value, true)
      assert.equal(editor.remote.value?.status, status)
      assert.equal(editor.item.value?.version, draft.version)
    } else assert.equal(editor.item.value?.status, status)
    if (hidden) {
      assert.deepEqual(detailReads, [])
      open()
      await Promise.resolve()
    }
    assert.deepEqual(detailReads, status === 'pending' || previous ? [draft.id] : [])
    if (status === 'pending') {
      assert.equal(editor.item.value?.submission_snapshot?.title, submitted.title)
      assert.equal(editor.item.value?.public_snapshot?.title, published.title)
    }
  }
})

test('保存结果未知后复用原命令，对方换版时保留本地副本并停止续送', async () => {
  let show = () => {}
  let leave = () => {}
  const helpers = await realEditorHelpers()
  const calls: { guide: string; version: number | undefined; draft: object; key: string }[] = []
  const saved = {
    id,
    status: 'draft',
    version: 1,
    saved_version: 1,
    title: '甲的稿件',
    category: 'life',
    body: '甲的正文',
    image_ids: [],
    images: [],
    can_submit: true,
    submit_blockers: [],
  }
  const remote = {
    ...saved,
    title: '乙的稿件',
    body: '乙的正文',
    version: 2,
    body_blocks: markdown.parseGuideBody('乙的正文', []),
  }
  const editor = await loadRuntime(
    pageScript(new URL('../src/pages/guides/editor.vue', import.meta.url)) +
      '\nexport { save, execute, title, rows, pending, conflict, remote, id, startWindow }',
    {
      ...helpers,
      RequestError: Error,
      onShow: (handler: () => void) => {
        show = handler
      },
      onUnload: (handler: () => void) => {
        leave = handler
      },
      guideCategories: [{ value: 'life', label: '生活' }],
      useContentPublishingPolicyStore: () => ({
        refresh: async () => {},
        requiresVerification: () => false,
      }),
      useUserStore: verifiedUser,
      session: { getToken: () => 'synthetic', getEpoch: () => 1 },
      interactionKey: (() => {
        let count = 0
        return () => 'key-' + ++count
      })(),
      saveGuide: async (guide: string, version: number | undefined, draft: object, key: string) => {
        calls.push({ guide, version, draft, key })
        if (calls.length === 1) throw new Error('丢失首次回执')
        return remote
      },
      getMyGuide: async () => remote,
      submitGuide: () => assert.fail('有更新版本时不得续送'),
      uni: { $emit: () => {}, hideKeyboard: () => {} },
    },
  )
  show()
  editor.title.value = saved.title
  editor.rows.value = [{ key: 'row-a', block: markdown.parseGuideBody(saved.body, [])[0] }]
  await editor.save(true)
  assert.equal(editor.pending.value.action, 'save')
  assert.equal(helpers.disk.size, 1)
  await editor.execute()
  assert.deepEqual(calls, [calls[0], calls[0]])
  assert.equal(editor.id.value, id)
  assert.equal(editor.conflict.value, true)
  assert.equal(editor.title.value, '甲的稿件')
  assert.equal(editor.remote.value.title, '乙的稿件')
  leave()
  const [record] = helpers.guideRecoveryWindows('verified-guide-author', id)
  assert.equal(record.title, '甲的稿件')
  assert.equal(record.confirmed, calls[0]?.key)
  assert.equal(record.pending, undefined)
})

test('本机攻略副本按账号、窗口和原命令隔离，完成或离页不清理别的窗口', async () => {
  const {
    writeGuideRecovery,
    clearGuideRecovery,
    guideRecoveryWindows,
    claimGuideRecovery,
    releaseGuideRecovery,
    disk,
  } = await realEditorHelpers()
  const base = { id, time: 1, base: 1, category: 'life', title: '两窗口', body: '原文', images: [] }
  const first = {
    ...base,
    window: 'first',
    pending: { action: 'submit', key: 'sent-1', id, version: 1 },
  }
  const second = {
    ...base,
    window: 'second',
    pending: { action: 'withdraw', key: 'sent-2', id, version: 1, attempt: attemptId },
  }
  writeGuideRecovery('甲', first)
  writeGuideRecovery('甲', second)
  writeGuideRecovery('乙', { ...first, title: '乙的副本' })
  claimGuideRecovery('甲', first.window)
  assert.deepEqual(
    guideRecoveryWindows('甲', id).map((record: { window: string }) => record.window),
    ['second'],
  )
  releaseGuideRecovery('甲', first.window)
  clearGuideRecovery('甲', second.window)
  assert.equal(guideRecoveryWindows('甲', id)[0].pending.key, 'sent-1')
  assert.equal(guideRecoveryWindows('乙', id)[0].title, '乙的副本')
  disk.set([...disk.keys()][0]!, '{坏记录')
  assert.throws(() => guideRecoveryWindows('甲', id), { kind: 'damaged' })
  assert.equal(disk.size, 2)
})
