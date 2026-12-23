import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { ref } from 'vue'
import { commentTime } from '../src/utils/time.ts'
import { mergePublicComments } from '../src/utils/comment-order.ts'
import { loadRuntime, settle } from './support/page-runtime.ts'

test('评论按北京时间实时显示跨年及 59、60、3599、3600 秒边界', () => {
  const start = '2026-12-31T15:59:00.000001Z'
  const at = (sec: number) => commentTime(start, Date.parse(start) + sec * 1000)
  assert.deepEqual([59, 60, 3599, 3600].map(at), [
    '23:59 · 刚刚',
    '昨天 23:59 · 1 分钟前',
    '昨天 23:59 · 59 分钟前',
    '昨天 23:59',
  ])
  assert.equal(at(86460), '2026年12月31日 23:59')
  assert.equal(commentTime('bad'), '—')
})

test('同文评论按微秒和 ID 排序，迟到的低版本不能恢复旧行', () => {
  const row = (id: string, version: number, fs: string) => ({
    id,
    version,
    body: '同文',
    published_at: '2026-12-31T15:59:00.' + fs + 'Z',
  })
  const merged = mergePublicComments(
    [row('b', 2, '000002'), row('a', 1, '000002')],
    [row('b', 1, '000001'), row('c', 1, '000001')],
    (i) => i.published_at,
  )
  assert.deepEqual(
    merged.map((i) => i.id + i.version),
    ['c1', 'a1', 'b2'],
  )
})

class Failure extends Error {
  statusCode: number
  retryAfter?: number
  constructor(status: number, retry?: number) {
    super()
    this.statusCode = status
    this.retryAfter = retry
  }
}
const source = (path: string) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')
async function setup(kind = 'wish') {
  const epoch = ref(1)
  let now = 1000
  const timers = new Map<number, () => void>()
  const requests: { url: string; ok: (x: unknown) => void; fail: (e: unknown) => void }[] = []
  const runtime = await loadRuntime(source('composables/use-comment-location.ts'), {
    session: { getEpoch: () => epoch.value, getToken: () => 'token' },
    RequestError: Failure,
    setTimeout: (fn: () => void, ms: number) => {
      timers.set(now + ms, fn)
      return now + ms
    },
    clearTimeout: (token: number) => timers.delete(token),
    Date: { now: () => now },
    request: ({ url }: { url: string }) =>
      new Promise((ok, fail) => requests.push({ url, ok, fail })),
  })
  const rev = ref<number | undefined>(kind === 'guide' ? undefined : 3)
  const location = runtime.useCommentLocation(
    kind,
    () => 'post',
    () => rev.value,
  )
  const events: string[] = []
  const start = () =>
    location.locate(
      () => true,
      (w: { target_id: string; authoritative?: boolean }, focus: boolean) =>
        events.push(w.target_id + (w.authoritative ? ':fresh' : focus ? ':focus' : '')),
    )
  await start()
  function advance(delta: number) {
    now += delta
    for (const [due, fn] of timers)
      if (due <= now) {
        timers.delete(due)
        fn()
      }
  }
  const root = { id: 'root' }
  const visible = (id: string) => ({
    section: 'comments',
    state: 'visible',
    root_id: 'root',
    root,
    target_id: id,
    parent_content_version: rev.value,
    replies: [{ id, root_id: 'root', content_version: 1 }],
  })
  return { start, location, events, requests, rev, epoch, advance, visible }
}

for (const [kind, path] of [
  ['wish', 'wishes'],
  ['whisper', 'whispers/posts'],
  ['guide', 'guides'],
]) {
  test(kind + ' 重复受理去重，同楼乱序仅最新目标定位并复核单根', async () => {
    const { location, requests, events, visible } = await setup(kind)
    const version = kind === 'guide' ? undefined : 1
    for (const id of ['a', 'b', 'b']) location.remember(id, version)
    assert.equal(requests.length, 2)
    assert.equal(
      requests[0]!.url,
      '/me/comment-locations/' + kind + '/post/a' + (version ? '?expected_content_version=1' : ''),
    )
    requests[1]!.ok(visible('b'))
    await settle()
    assert.equal(requests.length, 2)
    requests[0]!.ok(visible('a'))
    await settle()
    assert.equal(requests[2]!.url, '/' + path + '/post/comments/root')
    requests[2]!.ok({ ...visible('a'), replies: [] })
    await settle()
    assert.deepEqual(events, ['b:focus', 'a', 'root:fresh'])
    assert.equal(location.highlighted.value, 'b')
    location.revealed('b')
    assert.equal(location.feedback.value.length, 1)
    location.stop()
  })
}
test('待审排期、限流等待、恢复前台及用户打断', async () => {
  const { location, requests, events, visible, advance, start } = await setup()
  location.remember('a', 1)
  requests[0]!.ok({ state: 'pending' })
  await settle()
  assert.deepEqual(location.feedback.value, [])
  await settle()
  advance(999)
  assert.equal(requests.length, 1)
  advance(1)
  requests[1]!.fail(new Failure(429, 7))
  await settle()
  location.stop()
  await start()
  advance(6999)
  assert.equal(requests.length, 2)
  advance(1)
  location.interrupt()
  requests[2]!.ok(visible('a'))
  await settle()
  assert.deepEqual(events, ['a'])
  assert.equal(location.feedback.value[0].available, true)
  location.stop()
})

test('撤回、换账号及空页父版变化后，晚到窗口无法恢复旧楼', async () => {
  const { location, requests, events, visible, epoch } = await setup()
  location.remember('a', 1)
  location.dismiss('a')
  requests[0]!.ok(visible('a'))
  await settle()
  assert.deepEqual(events, [])
  location.remember('b', 1)
  requests[1]!.ok(visible('b'))
  await settle()
  requests[2]!.ok({ ...visible('b'), parent_content_version: 2, replies: [] })
  await settle()
  assert.deepEqual(events, ['b:focus'])
  location.remember('c', 1)
  epoch.value++
  requests[3]!.ok(visible('c'))
  await settle()
  assert.deepEqual(events, ['b:focus'])
  assert.deepEqual(location.feedback.value, [])
})

test('核实心愿和攻略命令保留原键、路径及冻结请求，不触发新的写入', async () => {
  const request = (o: unknown) => o
  const wish = await loadRuntime(source('api/interactions.ts'), { request })
  const guide = await loadRuntime(source('api/guides.ts'), { request })
  for (const call of [wish.createWishComment, wish.updateWishComment, guide.createGuideComment]) {
    const body = { body: '同文', reply_to_comment_id: 'reply' }
    const first = call('id', body, 'key')
    const next = call('id', body, 'key', true)
    assert.equal(first.url, next.url)
    assert.equal(first.method, next.method)
    assert.deepEqual(next.header, { 'Idempotency-Key': 'key', 'X-Comment-Reconcile': '1' })
    assert.deepEqual(next.data, { original_request: first.data })
  }
})

test('半匿名仅开关已填资料，无资料不写偏好，最后一项不可关闭', async () => {
  const { pageScript } = await import('./support/page-runtime.ts')
  const props = ref<{ identity: unknown }>({ identity: { mode: 'anonymous' } })
  const saved: unknown[] = []
  const candidates = {
    grade_dictionary: { version: 4, items: [{ code: 'first', label: '大一' }] },
    profile_tags: { campus: 'wushan', grade: 'first' },
  }
  const runtime = await loadRuntime(
    pageScript(new URL('../src/components/CommentIdentity.vue', import.meta.url)) +
      '\nexport {choose,toggle,picking,error}',
    {
      defineProps: () => props.value,
      defineEmits: () => (event: string, data: unknown) => {
        if (event === 'change') props.value.identity = data
      },
      useCommentIdentity: () => ({
        candidates,
        issue: () => '',
        choose: (i: unknown) => {
          saved.push(i)
          return i
        },
      }),
      genders: [{ value: 'female', label: '女' }],
      campuses: [{ value: 'wushan', label: '五山' }],
    },
  )
  runtime.choose('semi')
  assert.equal(runtime.picking.value, true)
  runtime.toggle('gender')
  assert.equal(saved.length, 0)
  runtime.toggle('campus')
  await settle()
  runtime.toggle('grade')
  await settle()
  runtime.toggle('campus')
  await settle()
  runtime.toggle('grade')
  assert.equal(saved.length, 3)
  assert.deepEqual(saved.at(-1), { mode: 'semi', dictionary_version: 4, tags: { grade: 'first' } })
  assert.match(runtime.error.value, /至少保留一项/)
})

test('新版暖评结果不明时沿用原键核实，普通 4xx 不解锁，明确未受理才释放', async () => {
  const { whispersRuntime, WhisperTestError } = await import('./support/whispers-runtime.ts')
  const calls: Record<string, unknown>[] = []
  const api = await whispersRuntime(
    async (input) => {
      calls.push(input)
      if (calls.length === 1) throw new WhisperTestError('超时', -1)
      if (calls.length === 2) throw new WhisperTestError('已关评', 409, 'STATE_CONFLICT', '', 409)
      return { command_outcome: 'not_accepted' }
    },
    { getEpoch: () => 1, getToken: () => 'active' },
  )
  const scope = api.createWhisperScope()
  const input = {
    path: { post_id: '6c500000-0000-4000-8000-000000000001' },
    key: '6c500000-0000-4000-8000-000000000002',
    data: {
      body: '原文',
      identity: { mode: 'anonymous' },
      expected_profile_version: 3,
      expected_post_version: 8,
      expected_comments_epoch: 2,
    },
  }
  await assert.rejects(scope.send('whisperCommentCreate', input), /超时/)
  input.data.body = '不同正文'
  await assert.rejects(scope.retry(), /已关评/)
  assert.equal(scope.pending.value.input.data.body, '原文')
  await assert.rejects(scope.retry(), /原请求未受理/)
  assert.equal(scope.pending.value, null)
  assert.equal(calls.length, 3)
  assert.deepEqual(calls[2]!.data, { original_request: calls[0]!.data })
  assert.deepEqual(calls[1]!.header, calls[2]!.header)
  assert.equal((calls[2]!.header as Record<string, string>)['X-Comment-Reconcile'], '1')
  scope.close()
})

test('另一条回复已确认关闭后，旧定位窗口连同其引用作废并重新读取', async () => {
  const { location, events, requests, visible } = await setup()
  location.remember('a', 1)
  location.remember('b', 1)
  requests[1]!.ok({ state: 'closed' })
  await settle()
  const prior = visible('a')
  requests[0]!.ok({
    ...prior,
    replies: [{ ...prior.replies[0], reply_to_comment_id: 'b', reply_to_label: '旧称呼' }],
  })
  await settle()
  assert.deepEqual(events, [])
  assert.equal(requests.length, 3)
  requests[2]!.ok(visible('a'))
  await settle()
  assert.deepEqual(events, ['a'])
  location.stop()
})

test('本人记录只刷新屏内待审项，已跟踪的同版本不重复读取，隐藏后停止', async () => {
  const jobs: (() => void)[] = []
  const reads: string[] = []
  const rows = ['first', 'second', 'third', 'off-screen'].map((id) => ({
    id,
    status: 'scanning',
    version: 1,
    content_version: 1,
  }))
  const query = {
    in: () => query,
    selectAll: () => query,
    boundingClientRect: () => query,
    exec: (fn: (result: unknown[]) => void) =>
      fn([
        rows.map((row, index) => ({
          dataset: { commentId: row.id },
          top: index * 200,
          bottom: index * 200 + 80,
        })),
      ]),
  }
  const runtime = await loadRuntime(source('composables/use-comment-location.ts'), {
    session: { getEpoch: () => 1, getToken: () => 'token' },
    getCurrentInstance: () => ({ proxy: {} }),
    uni: { getWindowInfo: () => ({ windowHeight: 550 }), createSelectorQuery: () => query },
    setTimeout: (fn: () => void) => jobs.push(fn),
    clearTimeout: () => {},
  })
  const refresh = runtime.useOwnCommentRefresh(
    () => rows,
    async (id: string) => {
      reads.push(id)
      return { ...rows.find((i) => i.id === id), status: 'published', version: 2 }
    },
    (row: (typeof rows)[number], fresh: (typeof rows)[number]) => Object.assign(row, fresh),
    (row: (typeof rows)[number]) => row.id === 'second',
  )
  refresh.start()
  jobs.shift()!()
  await settle()
  assert.deepEqual(reads, ['first', 'third'])
  assert.equal(rows[0]!.version, 2)
  refresh.stop()
  jobs.shift()!()
  await settle()
  assert.deepEqual(reads, ['first', 'third'])
})

test('评论与任务共用称呼，按可见性和授权生成全称，头像告知只适用普通评论', async () => {
  const { createPinia, defineStore } = await import('pinia')
  const { publicTagName } = await import('../src/utils/whisper-content.ts')
  const cap = { read: 1, write: 1, min_write: 1, reconcile: 1 }
  const dialogs: string[] = []
  const candidates = {
    profile_version: 9,
    profile_nickname: '小鲤鱼00370126',
    hide_identity_tags: false,
    anonymous: { state: 'ready', label: '小鲤鱼aB1234' },
    semi: { state: 'ready' },
    named: { state: 'ready', active: { nickname_version: 2, label: '已过审昵称' } },
    profile_tags: { campus: 'wushan', grade: 'first', gender: 'female' },
    grade_dictionary: { version: 1, items: [{ code: 'first', label: '大一' }] },
  }
  const store = await loadRuntime(
    readFileSync(new URL('../src/stores/comment-identity.ts', import.meta.url), 'utf8'),
    {
      defineStore,
      publicTagName,
      session: { getToken: () => true, getEpoch: () => 1 },
      config: { apiBaseUrl: 'test' },
      useUserStore: () => ({ user: { id: 'owner' } }),
      commentCapabilities: async () => ({ wish: cap, whisper: cap, guide: cap }),
      commentIdentities: async () => ({ ...candidates }),
      readCommentIdentityPreference: () => ({ identity: { mode: 'anonymous' } }),
      uni: {
        getStorageSync: () => 0,
        setStorageSync: () => {},
        showModal: async (o: { content: string; success?: (r: { confirm: boolean }) => void }) => {
          dialogs.push(o.content)
          o.success?.({ confirm: true })
          return { confirm: true }
        },
      },
    },
  )
  const signer = store.useCommentIdentity(createPinia())
  const id = { mode: 'semi', tags: candidates.profile_tags, dictionary_version: 1 }
  await signer.ready('wish', 9, true, 'task')
  assert.equal(dialogs.length, 0)
  assert.equal(signer.label(id), '小鲤鱼00370126')
  candidates.profile_nickname = ''
  await signer.ready('wish', 9, true, 'taskReply')
  assert.match(dialogs[0]!, /不展示个人头像/)
  assert.equal(signer.label(id), '五山大一女生')
  candidates.hide_identity_tags = true
  await signer.ready('wish', 9)
  assert.equal(signer.label(id), '小鲤鱼')
  assert.match(dialogs[1]!, /展示个人头像/)
  assert.equal(signer.label({ mode: 'anonymous' }), '小鲤鱼aB1234')
  assert.equal(signer.label({ mode: 'named', nickname_version: 1 }), '')
  assert.equal(signer.label({ mode: 'named', nickname_version: 2 }), '已过审昵称')
  await assert.rejects(signer.ready('wish', 8, true, 'task'), /资料已变化/)
})
test('长称呼根据实测宽度仅在溢出时省略，保留字素和原始值', async () => {
  const { pageScript } = await import('./support/page-runtime.ts')
  const profile = { value: '海👩‍🎓鲤愿池' }
  let capacity = 4
  const view = await loadRuntime(
    pageScript(new URL('../src/components/IdentityLabel.vue', import.meta.url)) +
      '\nexport{measure,clipped,probe,segments}',
    {
      defineProps: () => profile,
      getCurrentInstance: () => ({ proxy: {} }),
      onMounted: () => {},
      uni: {
        createSelectorQuery: () => ({
          in() {
            return this
          },
          select: () => ({ boundingClientRect() {} }),
          exec: (cb: (items: { width: number }[]) => void) =>
            cb([{ width: view.segments(view.probe.value).length }, { width: capacity }]),
        }),
      },
    },
  )
  await view.measure()
  assert.equal(view.clipped.value, '海👩‍🎓……')
  assert.equal(profile.value, '海👩‍🎓鲤愿池')
  capacity = 5
  await view.measure()
  assert.equal(view.clipped.value, '')
})
