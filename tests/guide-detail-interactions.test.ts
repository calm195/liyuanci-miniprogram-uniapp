import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { reactive, ref } from 'vue'
import { createPinia, defineStore } from 'pinia'
import { loadRuntime, pageScript, settle } from './support/page-runtime.ts'

async function setup() {
  const page = new URL('../src/pages/guides/detail.vue', import.meta.url)
  const epoch = ref(0)
  const user = reactive({ user: null as { id: string } | null, validated: false })
  const session = { getEpoch: () => epoch.value, getToken: () => user.user?.id ?? '' }
  const calls: [string, string, boolean][] = []
  type Projection = { id: string; liked: boolean; favorited: boolean }
  let read = async (id: string): Promise<Projection> => ({ id, liked: false, favorited: false })
  let login: (() => Promise<void>) | undefined
  let show = async () => {}
  let leave = () => {}
  let open: (query: { id: string; shared?: string }) => void = () => {}
  const view = await loadRuntime(
    pageScript(page) +
      '\nexport { like, favoriteAfterLogin, favorite, entry, comments, commentAfterLogin }',
    {
      uni: { $emit() {} },
      session,
      useUserStore: () => user,
      useLogin: () => ({ requestLogin: (action: () => Promise<void>) => (login = action) }),
      useContentPublishingPolicyStore: () => ({ refresh() {} }),
      useCommentRecovery: () => ({ guides: {} }),
      isShareBrowseOnly: () => false,
      sharedContentPath: () => '/pages/guides/detail?id=guide-1&shared=1',
      prepareSharedContentBackStack: async () => false,
      onShow: (action: typeof show) => (show = action),
      onLoad: (action: typeof open) => (open = action),
      onHide: (action: typeof leave) => (leave = action),
      onShareAppMessage() {},
      onShareTimeline() {},
      RequestError: Error,
      interactionKey: () => 'stable-key',
      getGuide: (id: string) => read(id),
      setGuideLike: async (id: string, chosen: boolean) => {
        calls.push([user.user?.id ?? '', id, chosen])
        return { liked: chosen }
      },
    },
  )
  open({ id: 'guide-1' })
  await show()
  await settle()
  return {
    view,
    calls,
    setRead: (next: typeof read) => (read = next),
    signIn(id: string) {
      user.user = { id }
      user.validated = true
      epoch.value++
    },
    finishLogin: () => login?.(),
    leave: () => leave(),
    setGuide: (id: string) => open({ id }),
    template: readFileSync(page, 'utf8'),
  }
}

test('攻略点赞保留游客点击的方向，已赞不重写，未赞只点赞', async () => {
  for (const liked of [true, false]) {
    const app = await setup()
    await app.view.like()
    app.setRead(async (id) => ({ id, liked, favorited: false }))
    app.signIn('reader')
    await app.finishLogin()
    assert.deepEqual(app.calls, liked ? [] : [['reader', 'guide-1', true]])
  }
})

test('攻略登录后读失败、换号、离页和换目标均不续接点赞', async () => {
  for (const fail of ['read', 'account', 'page', 'guide']) {
    const app = await setup()
    await app.view.like()
    app.signIn('first')
    let resolve = () => {}
    let reject: (error: Error) => void = () => {}
    app.setRead(
      (id) =>
        new Promise((success, failure) => {
          resolve = () => success({ id, liked: false, favorited: false })
          reject = failure
        }),
    )
    const continuing = app.finishLogin()
    await settle()
    const complete = resolve
    if (fail === 'read') reject(new Error('读取失败'))
    if (fail === 'account') app.signIn('other')
    if (fail === 'page') app.leave()
    if (fail === 'guide') app.setGuide('guide-2')
    if (fail !== 'read') complete()
    await continuing
    assert.deepEqual(app.calls, [], fail)
  }
})

test('好友攻略链接仅隐藏引导，登录后使用重挂的收藏控件', async () => {
  for (const favorited of [true, false]) {
    const app = await setup()
    assert.match(app.template, /:hide-entry-prompts="browseOnly"\s+:hide-entry-guide="sharedEntry"/)
    const previous: boolean[] = []
    const current: boolean[] = []
    app.view.favorite.value = { toggle: async (chosen: boolean) => previous.push(chosen) }
    app.view.favoriteAfterLogin(true)
    app.setRead(async (id) => {
      app.view.favorite.value = { toggle: async (chosen: boolean) => current.push(chosen) }
      return { id, liked: false, favorited }
    })
    app.signIn('reader')
    await app.finishLogin()
    assert.deepEqual(previous, [])
    assert.deepEqual(current, favorited ? [] : [true])
  }
})

test('攻略登录后评论沿用编辑按钮，登录后打开重挂的当前评论输入', async () => {
  const app = await setup()
  const template = readFileSync(
    new URL('../src/components/GuideComments.vue', import.meta.url),
    'utf8',
  )
  assert.match(
    template,
    /<button[^>]+class="ce-link ce-write"[^>]+@click="openComposer"[^>]*>[\s\S]*?登录后评论/,
  )
  const composers: string[] = []
  app.view.comments.value = { compose: () => composers.push('旧入口') }
  app.view.commentAfterLogin()
  app.setRead(async (id) => {
    app.view.comments.value = { compose: () => composers.push(id) }
    return { id, liked: false, favorited: false }
  })
  app.signIn('reader')
  await app.finishLogin()
  assert.deepEqual(composers, ['guide-1'])
})

test('攻略评论响应丢失、下拉和重新挂载后都保留同一笔待核实评论', async () => {
  const calls: { id: string; key: string; body: string }[] = []
  const session = { getEpoch: () => 1 }
  const { useCommentRecovery } = await loadRuntime(
    readFileSync(new URL('../src/stores/comment-recovery.ts', import.meta.url), 'utf8'),
    { defineStore, session },
  )
  const store = useCommentRecovery(createPinia())
  class RequestError extends Error {
    error_code = 'REQUEST_TRANSPORT_FAILED'
  }
  async function mountComment() {
    const runtime = await loadRuntime(
      pageScript(new URL('../src/components/GuideComments.vue', import.meta.url)) +
        '\nexport { compose, commentBody, submit, load, pending, execute }',
      {
        session,
        RequestError,
        uni: { $emit() {}, hideKeyboard() {} },
        defineProps: () => ({ active: true, guideId: 'guide-1' }),
        defineEmits: () => () => {},
        useCommentRecovery: () => store,
        useUserStore: () => ({ isLoggedIn: true, user: { id: 'reader' } }),
        useContentPublishingPolicyStore: () => ({ requiresVerification: () => false }),
        useCommentLocation: () => ({
          highlighted: ref(''),
          stop() {},
          async locate() {},
          remember() {},
        }),
        listGuideComments: async () => ({ items: [] }),
        interactionKey: () => 'key-' + calls.length,
        async createGuideComment(id: string, data: { body: string }, key: string) {
          calls.push({ id, key, body: data.body })
          if (calls.length === 1) throw new RequestError('不能显示的内部信息')
          return { id: 'comment-1' }
        },
      },
    )
    await settle()
    return runtime
  }
  const before = await mountComment()
  before.compose()
  before.commentBody.value = '读者准备提交的评论'
  await before.submit()
  assert.match(before.pending.value.feedback, /发送评论时连接异常/)
  await before.load()
  assert.equal(before.pending.value.key, 'key-0')
  const after = await mountComment()
  assert.equal(after.pending.value.key, 'key-0')
  await after.execute()
  assert.deepEqual(calls, [
    { id: 'guide-1', key: 'key-0', body: '读者准备提交的评论' },
    { id: 'guide-1', key: 'key-0', body: '读者准备提交的评论' },
  ])
  assert.equal(after.pending.value, undefined)
  assert.deepEqual(store.guides, {})
})

test('攻略最后一条回复撤回后，完整空首屏清零计数并收起，重新读取后可展开新回复', async () => {
  let count = 0
  const r = await loadRuntime(
    pageScript(new URL('../src/components/GuideComments.vue', import.meta.url)) +
      '\nexport {rows,load,expanded,toggleReplies,replyPages}',
    {
      session: { getEpoch: () => 1, getToken: () => '' },
      RequestError: Error,
      defineProps: () => ({ active: true, guideId: 'guide-1' }),
      defineEmits: () => () => {},
      useCommentRecovery: () => ({ guides: {} }),
      useUserStore: () => ({ isLoggedIn: false }),
      useContentPublishingPolicyStore: () => ({ requiresVerification: () => false }),
      listGuideComments: async () => ({ items: [{ id: 'root', reply_count: 1 }] }),
      listGuideReplies: async () => ({ items: count++ ? [{ id: 'new' }] : [], next_cursor: null }),
    },
  )
  await settle()
  r.toggleReplies('root')
  await settle()
  assert.equal(r.rows.value[0].reply_count, 0)
  assert.ok(!r.expanded.value.root)
  assert.equal(r.replyPages.value.root, undefined)
  await r.load()
  r.toggleReplies('root')
  await settle()
  assert.equal(r.replyPages.value.root.items[0].id, 'new')
})
