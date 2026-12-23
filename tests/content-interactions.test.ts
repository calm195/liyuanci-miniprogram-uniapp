import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { reactive } from 'vue'
import { loadRuntime, pageScript, settle } from './support/page-runtime.ts'
import * as identity from '../src/utils/whisper-content.ts'
import { campuses, genders } from '../src/types/wish.ts'
import { matchesSchema } from '../src/utils/whispers-schema.ts'
import { whisperSchemas } from '../src/utils/whispers-contract-extensions.ts'
import { emptyWish, validateWish } from '../src/utils/wish.ts'
const { identityFor, whisperTagsDraft } = identity

test('浏览事件每页面实例独立、并发不重报、失败使用同一个事件键', async () => {
  const calls: string[] = []
  let next = 0
  let fail = true
  const module = await loadRuntime(
    readFileSync(new URL('../src/composables/use-content-view.ts', import.meta.url), 'utf8'),
    {
      interactionKey: () => `event-${++next}`,
      recordContentView: async (_kind: string, _id: string, event: string) => {
        calls.push(event)
        if (fail) throw new Error('network')
      },
    },
  )
  const view = module.useContentView('wish')
  await Promise.all([view('target'), view('target')])
  assert.deepEqual(calls, ['event-1'])
  fail = false
  await view('target')
  await view('target')
  assert.deepEqual(calls, ['event-1', 'event-1'])
  await module.useContentView('wish')('target')
  assert.equal(calls.at(-1), 'event-2')
})

test('收藏未知结果保留目标与幂等键，重试成功后才显示已收藏', async () => {
  const props = reactive({ kind: 'wish', targetId: 'wish-a', favorited: false })
  const calls: unknown[][] = []
  let fail = true
  let dispose = () => {}
  const events: unknown[] = []
  Object.assign(globalThis, { uni: { $emit: (...args: unknown[]) => events.push(args) } })
  const runtime = await loadRuntime(
    pageScript(new URL('../src/components/FavoriteButton.vue', import.meta.url)) +
      '\nexport { toggle, active, pending, error }',
    {
      defineProps: () => props,
      defineEmits: () => () => {},
      onUnmounted: (fn: () => void) => {
        dispose = fn
      },
      interactionKey: () => 'stable-key',
      session: { getEpoch: () => 1, getToken: () => 'test-token' },
      setFavorite: async (...args: unknown[]) => {
        calls.push(args)
        if (fail) throw new Error('timeout')
        return { favorited: true }
      },
    },
  )
  await runtime.toggle()
  assert.equal(runtime.active.value, false)
  assert.equal(runtime.pending.value.key, 'stable-key')
  fail = false
  await runtime.toggle()
  assert.deepEqual(calls[0], calls[1])
  assert.equal(runtime.active.value, true)
  assert.equal(runtime.pending.value, null)
  assert.equal(events.length, 1)
  props.targetId = 'wish-b'
  await settle()
  assert.equal(runtime.active.value, false)
  dispose()
})

test('收藏遇到超时状态或限流时保留原始意图和键', async () => {
  for (const status of [408, 429]) {
    const props = reactive({ kind: 'wish', targetId: 'wish-a', favorited: false })
    const calls: unknown[][] = []
    let first = true
    const runtime = await loadRuntime(
      pageScript(new URL('../src/components/FavoriteButton.vue', import.meta.url)) +
        '\nexport { toggle, pending }',
      {
        defineProps: () => props,
        defineEmits: () => () => {},
        onUnmounted: () => {},
        interactionKey: () => 'stable-key',
        session: { getEpoch: () => 1, getToken: () => 'test-token' },
        setFavorite: async (...args: unknown[]) => {
          calls.push(args)
          if (first) {
            first = false
            throw Object.assign(new Error('合成失败'), { statusCode: status })
          }
          return { favorited: true }
        },
      },
    )
    await runtime.toggle()
    assert.ok(runtime.pending.value)
    await runtime.toggle()
    assert.deepEqual(calls[0], calls[1])
  }
})

test('点赞回执异常、超时或限流后保持原意图', async () => {
  for (const status of [200, 408, 429]) {
    const props = reactive({ wishId: 'wish-a', count: 0, supported: false })
    const calls: unknown[][] = []
    let first = true
    class RequestError extends Error {
      statusCode = status
    }
    const runtime = await loadRuntime(
      pageScript(new URL('../src/components/WishSupportButton.vue', import.meta.url)) +
        '\nexport { toggle, retry }',
      {
        defineProps: () => props,
        defineEmits: () => () => {},
        onBeforeUnmount: () => {},
        session: { getEpoch: () => 1, getToken: () => 'test-token' },
        RequestError,
        setWishSupport: async (...args: unknown[]) => {
          calls.push(args)
          if (first) {
            first = false
            throw new RequestError('合成失败')
          }
          return { supported: true, support_count: 1 }
        },
      },
    )
    await runtime.toggle()
    assert.equal(runtime.retry.value, true)
    props.supported = true
    await runtime.toggle()
    assert.deepEqual(calls[0], calls[1])
  }
})

test('点赞成功响应的正文损坏时不报告成功，保留原意图重试', async () => {
  for (const invalid of [
    {},
    { supported: true, support_count: -1 },
    { supported: false, support_count: 0 },
  ]) {
    const calls: unknown[][] = []
    let first = true
    class RequestError extends Error {}
    const runtime = await loadRuntime(
      pageScript(new URL('../src/components/WishSupportButton.vue', import.meta.url)) +
        '\nexport { toggle, retry }',
      {
        defineProps: () => reactive({ wishId: 'wish-a', count: 0, supported: false }),
        defineEmits: () => () => {},
        onBeforeUnmount: () => {},
        session: { getEpoch: () => 1, getToken: () => 'test-token' },
        RequestError,
        setWishSupport: async (...args: unknown[]) => {
          calls.push(args)
          if (first) {
            first = false
            return invalid
          }
          return { supported: true, support_count: 1 }
        },
      },
    )
    await runtime.toggle()
    assert.equal(runtime.retry.value, true)
    await runtime.toggle()
    assert.deepEqual(calls[0], calls[1])
  }
})

test('半匿名仅选校区会省略其他标签，空标签及未知标签拒绝', () => {
  const config = {
    enabled: true,
    semi_available: true,
    grade_dictionary: { version: 2, items: [{ code: 'undergraduate_5', label: '大五' }] },
  } as never
  assert.deepEqual(identityFor('semi', { campus: 'wushan', gender: '', grade: '' }, config, null), {
    mode: 'semi',
    tags: { campus: 'wushan' },
    dictionary_version: 2,
  })
  assert.throws(() => identityFor('semi', { campus: '', gender: '', grade: '' }, config, null))
  assert.equal(
    matchesSchema(whisperSchemas.Tags!, { campus: 'wushan', account_id: 'hidden' }, whisperSchemas),
    false,
  )
  assert.equal(
    validateWish({ ...emptyWish(), title: '测试', body: '测试', image_ids: ['a', 'b', 'c', 'd'] }),
    '最多选择三张不同的照片',
  )
  assert.equal(
    validateWish({ ...emptyWish(), title: '测试', body: '测试', image_ids: ['a', 'a'] }),
    '最多选择三张不同的照片',
  )
})

test('编辑楼内回复保留原回复目标，撤回未知结果保留原版本与幂等键', async () => {
  const updates: unknown[][] = []
  const withdrawals: unknown[][] = []
  let fail = true
  const props = reactive({
    wishId: 'wish-a',
    version: 4,
    contentVersion: 2,
    commentsEpoch: 1,
    commentsOpen: true,
    owner: false,
  })
  const empty = async () => ({ items: [], next_cursor: null })
  Object.assign(globalThis, { uni: { $emit: () => {} } })
  const runtime = await loadRuntime(
    pageScript(new URL('../src/components/WishComments.vue', import.meta.url)) +
      '\nexport { beginEdit, submit, withdraw, runControl, pendingControl, body, own }',
    {
      uni: { $emit: () => {}, showModal: async () => ({ confirm: true }) },
      defineProps: () => props,
      defineEmits: () => () => {},
      onUnmounted: () => {},
      useUserStore: () => ({ isLoggedIn: true, user: { id: 'viewer' } }),
      session: { getEpoch: () => 1, getToken: () => 'test-token' },
      interactionKey: () => 'stable-key',
      listWishComments: empty,
      listOwnWishComments: empty,
      updateWishComment: async (...args: unknown[]) => {
        updates.push(args)
        return { id: 'reply-a', wish_id: 'wish-a' }
      },
      withdrawWishComment: async (...args: unknown[]) => {
        withdrawals.push(args)
        if (fail) throw new Error('timeout')
      },
      createWishComment: async () => {},
      setWishComments: async () => {},
    },
  )
  await settle()
  const reply = {
    id: 'reply-a',
    version: 3,
    root_comment_id: 'root-a',
    reply_to_comment_id: 'reply-b',
    body: '楼内回复',
    kind: 'comment',
    allowed_actions: ['wishCommentUpdate', 'wishCommentWithdraw'],
  }
  runtime.beginEdit(reply)
  runtime.body.value = '补充回应'
  await runtime.submit()
  assert.equal((updates[0]![1] as { reply_to_comment_id: string }).reply_to_comment_id, 'reply-b')
  assert.equal((updates[0]![1] as { root_comment_id: string }).root_comment_id, 'root-a')
  runtime.own.value = [reply]
  await runtime.withdraw(reply)
  assert.equal(runtime.pendingControl.value.key, 'stable-key')
  reply.version = 99
  fail = false
  await runtime.runControl()
  assert.deepEqual(withdrawals[0], withdrawals[1])
  assert.equal((withdrawals[1]![0] as { version: number }).version, 3)
  assert.equal(runtime.pendingControl.value, null)
})

test('半匿名标签可从已选性别改为不公开，保留其他已选标签', async () => {
  const events: unknown[][] = []
  const runtime = await loadRuntime(
    pageScript(new URL('../src/components/WhisperIdentity.vue', import.meta.url)) +
      '\nexport { pick }',
    {
      useUserStore: () => ({ validated: false }),
      defineProps: () => ({
        mode: 'semi',
        tags: { campus: 'wushan', gender: 'female', grade: '' },
        config: null,
        nickname: null,
        disabled: false,
      }),
      defineEmits:
        () =>
        (...args: unknown[]) =>
          events.push(args),
      campuses: [{ value: 'wushan', label: '五山' }],
      genders: [{ value: 'female', label: '女' }],
      semiReady: () => true,
      whisperTagsDraft,
    },
  )
  runtime.pick('gender', { detail: { value: 0 } })
  assert.deepEqual(events, [['update:tags', { campus: 'wushan', gender: '', grade: '' }]])
})

test('许愿沿用两档身份，半匿名选标签仍显示本愿别名，隐藏不影响别名', async () => {
  const props = reactive({
    mode: 'named',
    tags: whisperTagsDraft(),
    config: {
      enabled: false,
      semi_available: true,
      grade_dictionary: { version: 2, items: [{ code: 'first', label: '大一' }] },
    },
    wish: { namedPreview: '小鲤鱼00370126', locked: false, alias: '' },
    profileDefaults: true,
    nickname: null,
  })
  const profile = reactive({
    verification: 'verified',
    identity_tags: { campus: 'wushan', gender: 'female', grade: 'retired' },
    hide_identity_tags: false,
  })
  const runtime = await loadRuntime(
    pageScript(new URL('../src/components/WhisperIdentity.vue', import.meta.url)) +
      '\nexport { availableModes, choose, toggleTag, candidate }',
    {
      ...identity,
      campuses,
      genders,
      useUserStore: () => ({ validated: true, user: profile }),
      defineProps: () => props,
      defineEmits: () => (event: string, value: never) => {
        if (event === 'update:tags') props.tags = value
        if (event === 'update:mode') props.mode = value
      },
    },
  )
  assert.deepEqual(
    runtime.availableModes.value.map((item: { value: string }) => item.value),
    ['named', 'semi'],
  )
  assert.equal(runtime.candidate('named'), '小鲤鱼00370126')
  runtime.choose('semi')
  assert.deepEqual(props.tags, { campus: 'wushan', gender: 'female', grade: '' })
  runtime.toggleTag('gender', { detail: { value: false } })
  assert.equal(runtime.candidate('semi'), '发布后生成')
  assert.deepEqual(identity.semiIdentityFor(props.tags, props.config as never), {
    mode: 'semi',
    tags: { campus: 'wushan' },
    dictionary_version: 2,
  })
  profile.hide_identity_tags = true
  props.wish.alias = '心愿同学-002'
  assert.equal(runtime.candidate('semi'), '心愿同学-002')
  props.wish.locked = true
  runtime.choose('named')
  assert.equal(props.mode, 'semi')
})

test('详情点赞和收藏在登录后复核同一目标并按首次选定的方向提交', async () => {
  for (const component of ['WishSupportButton', 'FavoriteButton']) {
    const calls: unknown[][] = []
    let token = ''
    let current = false
    let continueLogin: (() => void | Promise<void>) | undefined
    let browseNotice = ''
    const props = reactive({
      kind: 'wish',
      targetId: 'wish-a',
      wishId: 'wish-a',
      count: 0,
      supported: false,
      favorited: false,
      browseOnly: true,
      refreshTarget: async (id: string) => {
        assert.equal(id, 'wish-a')
        // 当前账号可能早已点赞或收藏。最初选中的是“点赞/收藏”，不能把它反转。
        props.supported = true
        props.favorited = true
        return current
      },
    })
    Object.assign(globalThis, {
      uni: {
        $emit: (_name: string, notice: { message: string }) => {
          browseNotice = notice.message
        },
      },
    })
    const runtime = await loadRuntime(
      pageScript(new URL(`../src/components/${component}.vue`, import.meta.url)) +
        '\nexport { toggle }',
      {
        defineProps: () => props,
        defineEmits: () => () => {},
        onBeforeUnmount: () => {},
        onUnmounted: () => {},
        session: { getEpoch: () => 1, getToken: () => token },
        useLogin: () => ({
          requestLogin: (fn: () => void | Promise<void>) => {
            continueLogin = fn
          },
        }),
        interactionKey: () => 'stable-key',
        setFavorite: async (...args: unknown[]) => {
          calls.push(args)
          return { favorited: true }
        },
        setWishSupport: async (...args: unknown[]) => {
          calls.push(args)
          return { supported: true, support_count: 1 }
        },
      },
    )
    await runtime.toggle()
    assert.match(browseNotice, /前往小程序/)
    assert.equal(continueLogin, undefined)
    props.browseOnly = false
    await runtime.toggle()
    assert.equal(calls.length, 0)
    token = 'test-token'
    assert.ok(continueLogin)
    await (continueLogin as () => void | Promise<void>)()
    assert.equal(calls.length, 0)
    token = ''
    props.supported = false
    props.favorited = false
    await settle()
    await runtime.toggle()
    token = 'test-token'
    current = true
    await (continueLogin as () => void | Promise<void>)()
    assert.deepEqual(calls, [
      component === 'WishSupportButton' ? ['wish-a', true] : ['wish', 'wish-a', true, 'stable-key'],
    ])
  }
})
