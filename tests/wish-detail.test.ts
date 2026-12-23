import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { reactive, watchEffect } from 'vue'
import { createPinia, defineStore } from 'pinia'
import ts from 'typescript'
import { canWishAction } from '../src/utils/actions.ts'
import { canApplyToWish } from '../src/utils/application.ts'
import { categories, campuses, rewards } from '../src/types/wish.ts'
import type { UserInfo } from '../src/types/api.ts'
import type { WishPublicContent, WishResult } from '../src/types/wish.ts'
import { shareReference } from '../src/utils/share.ts'
import { isPublicContent } from '../src/utils/story.ts'
import { emptyWish, wishStateLabels, wishContentNotice } from '../src/utils/wish.ts'
import { actionRecoveryStore, loadRuntime, pageScript, settle } from './support/page-runtime.ts'

const sample: WishResult = {
  id: 'synthetic-wish',
  version: 7,
  current_state: 'matching',
  allowed_actions: ['postWishesIdRollback', 'postWishesIdComplete'],
  own_content: { ...emptyWish(), body: '合成心愿正文' },
}
async function moduleFrom(source: string) {
  const compiled = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
  }).outputText
  return import(
    `data:text/javascript;base64,${Buffer.from(compiled + `\n// ${Math.random()}`).toString('base64')}`
  )
}
const strip = (source: string) =>
  source.replace(/^import\s[\s\S]*?from\s+'([^']+)'\n/gm, (_all, name) =>
    name === 'vue'
      ? `import { computed, getCurrentInstance, nextTick, ref, watch } from '${import.meta.resolve('vue')}'\n`
      : '',
  )
const shareRef = '01234567-89ab-cdef-0123-456789abcdef'
const publicWish = {
  id: sample.id,
  title: '公开标题',
  category: 'help',
  campus: 'wushan',
  reward_method: 'sincere_thanks',
  author: { id: 'synthetic-author', nickname: '公开昵称' },
  body: '公开正文',
  content_version: 1,
  school_related: false,
  notice_codes: [],
  notice_text: '',
} satisfies WishPublicContent

async function setup(
  query: Record<string, string> = { id: sample.id },
  initial = sample,
  existingRecovery?: Awaited<ReturnType<typeof actionRecoveryStore>>,
  browseOnly = false,
) {
  const hooks: Record<string, (query?: Record<string, string>) => void> = {}
  const shareHooks: Record<string, () => WishPublicContent | null> = {}
  const user = reactive({
    user: {
      id: 'synthetic-owner',
      version: 1,
      verification: 'verified',
      allowed_actions: [],
    } as UserInfo,
    validated: true,
    refresh: async () => {},
  })
  let epoch = 1
  let token = 'synthetic-token'
  const session = { getEpoch: () => epoch, getToken: () => token }
  const recovery = existingRecovery ?? (await actionRecoveryStore(user, session))
  const commandModule = await loadRuntime(
    readFileSync(new URL('../src/stores/wish-comment-commands.ts', import.meta.url), 'utf8'),
    { defineStore, useUserStore: () => user, session },
  )
  const commentRecovery = commandModule.useWishCommentCommands(createPinia())
  const locations = await loadRuntime(
    readFileSync(new URL('../src/composables/use-comment-location.ts', import.meta.url), 'utf8'),
    { session },
  )
  let row = structuredClone(initial)
  const pages: string[] = []
  let continueLogin: (() => void | Promise<void>) | undefined
  const scrolls: { selector: string; fail: () => void }[] = []
  const restoredScrolls: number[] = []
  let scrollListener: ((event: { scrollTop: number }) => void) | undefined
  const gates: {
    kind: string
    ready: (receipt: { owner: string; epoch: number }) => void
  }[] = []
  let confirm = (fn: (result: { confirm: boolean }) => void) => fn({ confirm: true })
  const calls: {
    url: string
    method?: string
    auth?: boolean
    data?: Record<string, unknown>
    header?: Record<string, string>
  }[] = []
  class RequestError extends Error {
    statusCode = 409
    error_code = 'VERSION_CONFLICT'
  }
  let command = async () => structuredClone(row)
  let scopedFailure: Error | undefined
  let publicFailure: Error | undefined
  const config = { useMock: false, wishWritesReady: true, apiBaseUrl: 'https://example.invalid' }
  const storage = new Map<string, unknown>()
  Object.assign(globalThis, {
    uni: {
      stopPullDownRefresh: () => {},
      pageScrollTo: (options: (typeof scrolls)[number] | { scrollTop: number }) =>
        'scrollTop' in options ? restoredScrolls.push(options.scrollTop) : scrolls.push(options),
      getStorageSync: (key: string) => storage.get(key),
      setStorageSync: (key: string, value: unknown) => storage.set(key, value),
      navigateTo: (options: { url: string; success: () => void }) => {
        pages.push(options.url)
        options.success()
      },
      showModal: (options: { success: (result: { confirm: boolean }) => void }) =>
        confirm(options.success),
    },
    __detailRequest: async (options: (typeof calls)[number]) => {
      calls.push(options)
      if (!options.method && options.auth !== false && scopedFailure) throw scopedFailure
      if (!options.method && options.auth === false && publicFailure) throw publicFailure
      return options.method
        ? command()
        : options.auth === false
          ? {
              id: row.id,
              version: row.version,
              current_state: row.current_state,
              content_version: row.content_version,
              expires_at: '2099-01-01T12:00:00Z',
              public:
                row.current_state === 'published'
                  ? structuredClone(row.public ?? publicWish)
                  : undefined,
              privacy_review_required: row.privacy_review_required,
              application_requires_owner_verification: row.application_requires_owner_verification,
            }
          : structuredClone(row)
    },
  })
  const api = await moduleFrom(
    `const request = globalThis.__detailRequest;\n${strip(readFileSync(new URL('../src/api/wishes.ts', import.meta.url), 'utf8'))}`,
  )
  const { useHiddenWishes } = await loadRuntime(
    readFileSync(new URL('../src/composables/use-hidden-wishes.ts', import.meta.url), 'utf8'),
    { config, useUserStore: () => user },
  )
  Object.assign(globalThis, {
    __detail: {
      ...api,
      useWishCommentCommands: () => commentRecovery,
      discardCommentLocation: locations.discardCommentLocation,
      useLogin: () => ({
        requestLogin: (after: () => void | Promise<void>) => {
          continueLogin = after
        },
      }),
      useContentView: () => async () => {},
      useContentShare: (_kind: string, content: () => WishPublicContent | null) => {
        const target = () => (user.validated && user.user ? content() : null)
        return {
          friendShare: target,
          timelineShare: target,
          target: {
            get value() {
              return target()
            },
          },
        }
      },
      onShareAppMessage: (fn: () => WishPublicContent | null) => {
        shareHooks.friend = fn
      },
      onShareTimeline: (fn: () => WishPublicContent | null) => {
        shareHooks.timeline = fn
      },
      shareReference,
      isPublicContent,
      resolveShare: async (ref: string) => {
        calls.push({ url: `/share-links/${ref}` })
        return { target_kind: 'wish', target: { ...publicWish } }
      },
      user,
      useUserStore: () => user,
      useContentPublishingPolicyStore: () => ({
        current: null,
        requiresVerification: (kind: string) => kind !== 'comment',
        refresh: async () => {},
      }),
      useWishStore: () => ({}),
      useActionRecoveryStore: () => recovery,
      useHiddenWishes,
      config,
      canWishAction,
      canApplyToWish,
      isShareBrowseOnly: () => browseOnly,
      prepareSharedContentBackStack: async () => false,
      sharedContentPath: () => '/pages/wish-detail/index',
      openWishActionGate: async (kind: string, ready: (typeof gates)[number]['ready']) => {
        gates.push({ kind, ready })
      },
      RequestError,
      session,
      categories,
      campuses,
      rewards,
      wishStateLabels,
      wishContentNotice,
      onPullDownRefresh: (fn: () => Promise<void>) => {
        hooks.pull = fn
      },
      onPageScroll: (fn: NonNullable<typeof scrollListener>) => {
        scrollListener = fn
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
  })
  const file = readFileSync(new URL('../src/pages/wish-detail/index.vue', import.meta.url), 'utf8')
  const commentsRef = /<WishComments\b[^>]*\bref="(\w+)"/u.exec(file)?.[1]
  const source = file.split('<script setup lang="ts">')[1]!.split('</script>')[0]!
  const page = await moduleFrom(
    `const { useLogin, useContentView, useUserStore, useContentPublishingPolicyStore, useWishStore, useActionRecoveryStore, useHiddenWishes, useWishCommentCommands, discardCommentLocation, config, canWishAction, canApplyToWish, isShareBrowseOnly, prepareSharedContentBackStack, sharedContentPath, openWishActionGate, RequestError, session, categories, campuses, rewards, wishStateLabels, wishContentNotice, getWish, getPublicWish, changeWishState, useContentShare, shareReference, resolveShare, isPublicContent, onShareAppMessage, onShareTimeline, onPullDownRefresh, onPageScroll, onLoad, onShow, onHide, onUnload } = globalThis.__detail;\n${strip(source)}\nexport { act, retryAction, pendingAction, load, wish, content, publicContent, currentWish, notice, error, actionError, writing, refreshExpiry, allowed, openSharedAction, sharedActions, applicationInProgress, toggleContentVisibility, contentHidden, openComments, commentsAvailable, shareOpen, menuOpen, toggleMoreActions, isOwner, detailImages, favorited, supportState, stats, isBox };` +
      `\nexport function mountComments(component) { ${commentsRef ? commentsRef + '.value = component' : ''} }` +
      '\nexport function mountTaskPanel(component) { taskPanel.value = component }',
  )
  hooks.load!(query)
  hooks.show!()
  for (let i = 0; i < 22; i++) await Promise.resolve()
  return {
    page,
    hooks,
    shareHooks,
    calls,
    pages,
    scrolls,
    restoredScrolls,
    setScrollTop: (scrollTop: number) => scrollListener?.({ scrollTop }),
    gates,
    resumeLogin: async () => {
      const after = continueLogin
      continueLogin = undefined
      await after?.()
    },
    loginPending: () => !!continueLogin,
    user,
    session,
    setPublicFailure: (status: number) => {
      publicFailure = Object.assign(new RequestError('合成公开读取失败'), { statusCode: status })
    },
    setScopedFailure: (status: number) => {
      scopedFailure = Object.assign(new RequestError('合成读取失败'), { statusCode: status })
    },
    recovery,
    RequestError,
    storage,
    setRow: (value: WishResult) => {
      row = value
    },
    setCommand: (value: typeof command) => {
      command = value
    },
    setConfirm: (value: typeof confirm) => {
      confirm = value
    },
    changeSession: () => {
      epoch++
    },
    setToken: (value: string) => {
      token = value
    },
  }
}

test('未认证作者的已公开心愿可浏览和评论，暂不接受应愿', async () => {
  const row: WishResult = {
    id: sample.id,
    version: 3,
    current_state: 'published',
    content_version: publicWish.content_version,
    public: publicWish,
    allowed_actions: ['wishCommentCreate'],
    application_requires_owner_verification: true,
  }
  const s = await setup({ id: row.id }, row)
  assert.equal(s.page.content.value.body, publicWish.body)
  assert.equal(s.page.commentsAvailable.value, true)
  assert.equal(s.page.sharedActions.value, false)
  await s.page.openSharedAction('apply')
  assert.deepEqual(s.pages, [])

  s.setRow({ ...row, application_requires_owner_verification: false })
  await s.page.load()
  assert.equal(s.page.sharedActions.value, true)
})
test('心愿详情统一使用新浏览入口，旧详情view参数不再发送', async () => {
  const { page, hooks, calls } = await setup()
  assert.equal(calls[0]?.url, '/wishes/synthetic-wish')
  await page.load()
  hooks.hide!()
  hooks.show!()
  for (let i = 0; i < 22; i++) await Promise.resolve()
  assert.deepEqual(
    calls.slice(1).map((call) => call.url),
    ['/wishes/synthetic-wish', '/wishes/synthetic-wish'],
  )
  hooks.load!({ id: sample.id })
  hooks.show!()
  for (let i = 0; i < 22; i++) await Promise.resolve()
  assert.equal(calls.at(-1)?.url, '/wishes/synthetic-wish')
})
test('REQ-004/005：回退绑定目标版本与幂等键，刷新期限由服务端决定，不本地伪造上架', async () => {
  const { page, calls } = await setup()
  page.refreshExpiry.value = true
  await page.act('rollback', 'published')
  const writes = calls.filter((call) => call.method)
  assert.equal(writes.length, 1)
  assert.equal(writes[0]!.url, '/wishes/synthetic-wish/rollback')
  assert.deepEqual(writes[0]!.data, {
    expected_version: 7,
    target: 'published',
    refresh_expiry: true,
  })
  assert.ok(writes[0]!.header?.['Idempotency-Key'])
  assert.equal(page.currentWish.value.current_state, 'matching')
})
test('心愿状态变更结果未知时只允许用原版本、目标和幂等键重试', async () => {
  for (const status of [0, 408, 429, 200]) {
    const s = await setup()
    let first = true
    s.setCommand(async () => {
      if (first) {
        first = false
        const failure = new s.RequestError('合成失败')
        failure.statusCode = status
        throw failure
      }
      return structuredClone(sample)
    })
    s.page.refreshExpiry.value = true
    await s.page.act('rollback', 'published')
    assert.ok(s.page.pendingAction.value)
    assert.equal(s.page.allowed('complete'), false)
    s.page.refreshExpiry.value = false
    await s.page.act('complete')
    await s.page.retryAction()
    const writes = s.calls.filter((call) => call.method)
    assert.equal(writes.length, 2)
    assert.deepEqual(writes[0], writes[1])
    assert.equal(s.page.pendingAction.value, null)
  }
})
test('心愿详情卸载重建后恢复同一请求；清空投影后换账号也清理待确认状态', async () => {
  const first = await setup()
  first.setCommand(async () => {
    throw new Error('合成断网')
  })
  await first.page.act('rollback', 'published')
  const original = first.calls.find((call) => call.method)
  first.hooks.unload!()
  const next = await setup({ id: sample.id }, sample, first.recovery)
  assert.ok(next.page.pendingAction.value)
  await next.page.retryAction()
  assert.deepEqual(
    next.calls.find((call) => call.method),
    original,
  )
  assert.equal(next.page.pendingAction.value, null)

  next.setCommand(async () => {
    throw new Error('合成断网')
  })
  await next.page.act('complete')
  next.page.wish.value = null
  next.user.user = { ...next.user.user, id: 'synthetic-other' }
  assert.equal(next.page.pendingAction.value, null)
})
test('REQ-018：确认期间离开和会话变化不能提交旧动作，隐私屏障不回显正文', async () => {
  const s = await setup()
  let resolve: ((value: { confirm: boolean }) => void) | undefined
  s.setConfirm((fn) => {
    resolve = fn
  })
  const pending = s.page.act('complete')
  s.hooks.hide!()
  s.changeSession()
  resolve!({ confirm: true })
  await pending
  assert.equal(s.calls.filter((call) => call.method).length, 0)
  assert.equal(s.page.wish.value, null)
  s.setRow({ ...sample, privacy_review_required: true })
  s.hooks.show!()
  await s.page.load()
  assert.equal(s.page.content.value, null)
})
test('REQ-004：409仅重读不自动重写；切换账号不保留原正文', async () => {
  const s = await setup()
  s.setCommand(async () => {
    throw new s.RequestError('合成冲突')
  })
  await s.page.act('complete')
  assert.equal(s.calls.filter((call) => call.method).length, 1)
  assert.match(s.page.notice.value, /手动操作/)
  s.user.user = { ...s.user.user, id: 'synthetic-other' }
  assert.equal(s.page.wish.value, null)
  assert.equal(s.page.currentWish.value, null)
})

test('微信卡片和扫码回流只读取公开投影，非法扫码参数不降级为普通详情', async () => {
  const friend = await setup({ id: sample.id, shared: '1' }, actionableWish)
  assert.equal(friend.calls[0]?.auth, false)
  assert.deepEqual(friend.page.content.value, publicWish)
  assert.equal(friend.page.currentWish.value.current_state, 'published')
  assert.equal(friend.page.currentWish.value.expires_at, '2099-01-01T12:00:00Z')
  assert.equal(friend.page.currentWish.value.own_content, undefined)
  assert.deepEqual(friend.page.currentWish.value.allowed_actions, [])
  assert.equal(friend.page.allowed('withdraw'), false)
  assert.equal(friend.shareHooks.friend!()?.id, sample.id)
  assert.equal(friend.shareHooks.timeline!()?.id, sample.id)

  const scan = await setup({ scene: shareRef.replace(/-/g, ''), id: 'other' }, actionableWish)
  assert.deepEqual(
    scan.calls.map((call) => call.url),
    [`/share-links/${shareRef}`, friend.calls[0]?.url, friend.calls[1]?.url],
  )
  assert.deepEqual(scan.calls[1], friend.calls[0])
  assert.deepEqual(scan.page.currentWish.value, friend.page.currentWish.value)
  scan.hooks.hide!()
  assert.equal(scan.page.currentWish.value, null)
  await scan.page.load()
  assert.equal(scan.page.currentWish.value, null)

  const invalid = await setup({ scene: 'wrong', id: sample.id })
  assert.equal(invalid.calls.length, 0)
  assert.match(invalid.page.error.value, /内容暂时不可见/)
})

const actionableWish: WishResult = {
  id: sample.id,
  version: 7,
  current_state: 'published',
  content_version: 1,
  public: publicWish,
  allowed_actions: ['postWishesIdApplications'],
}

test('分享心愿二次读取被拒绝时收起已展示的正文、应愿和原生分享', async () => {
  for (const status of [401, 403, 404, 410]) {
    const s = await setup({ id: sample.id, shared: '1' }, actionableWish)
    await s.page.openSharedAction('share')
    assert.equal(s.page.shareOpen.value, true)
    s.setScopedFailure(status)
    await s.hooks.pull!()
    assert.equal(s.page.currentWish.value, null)
    assert.equal(s.page.content.value, null)
    assert.equal(s.page.commentsAvailable.value, false)
    assert.equal(s.page.sharedActions.value, false)
    assert.equal(s.page.shareOpen.value, false)
    assert.equal(s.shareHooks.friend!(), null)
    assert.match(s.page.error.value, /内容暂时不可见/)
  }
})

test('分享心愿个性化读取短暂失败仍可阅读本轮公开正文，清除旧的申请状态', async () => {
  const s = await setup(
    { id: sample.id, shared: '1' },
    { ...actionableWish, application_in_progress: true },
  )
  assert.equal(s.page.applicationInProgress.value, true)
  s.setScopedFailure(503)
  await s.hooks.pull!()
  assert.equal(s.page.content.value.body, publicWish.body)
  assert.equal(s.page.applicationInProgress.value, false)
})

test('详情工具栏依次提供更多、收藏和分享，两处菜单互斥且评论仍能定位', async () => {
  const file = readFileSync(new URL('../src/pages/wish-detail/index.vue', import.meta.url), 'utf8')
  const toolbar = file.slice(file.indexOf('class="article-tools"'), file.indexOf('<ShareActions'))
  assert.match(toolbar, /更多操作[\s\S]*<FavoriteButton\b[\s\S]*分享心愿/)
  assert.doesNotMatch(file, /class="article-secondary"|wish-open-comments/)
  const { page, scrolls } = await setup({ id: sample.id, section: 'comments' }, actionableWish)
  assert.equal(scrolls[0]?.selector, '#wish-comments')
  await page.openSharedAction('share')
  assert.equal(page.shareOpen.value, true)
  page.toggleMoreActions()
  assert.equal(page.shareOpen.value, false)
  assert.equal(page.menuOpen.value, true)
  await page.openSharedAction('share')
  assert.equal(page.menuOpen.value, false)
  assert.equal(page.shareOpen.value, true)
})

async function mountComments(s: Awaited<ReturnType<typeof setup>>, browseOnly: boolean) {
  const props = reactive({
    wishId: sample.id,
    version: actionableWish.version,
    contentVersion: 1,
    commentsEpoch: 1,
    commentsOpen: true,
    taskBox: false,
    commentCount: undefined as number | undefined,
    browseOnly,
  })
  // 模拟父模板对子组件标量 props 的更新，并让 Vue 按实际调度次序运行其侦听器。
  watchEffect(() => {
    const wish = s.page.currentWish.value
    const publicContent = s.page.publicContent.value
    if (wish) {
      props.taskBox = s.page.isBox.value
      props.commentCount = s.page.stats.value.comments
      props.contentVersion = wish.content_version ?? publicContent?.content_version
      props.commentsEpoch = wish.comments_epoch ?? publicContent?.comments_epoch
    }
  })
  const listing = {
    first: ['old'],
    more: ['old', 'second'],
    pause: undefined as Promise<void> | undefined,
  }
  const calls: { cursor?: string; anonymous: boolean }[] = []
  let ownReads = 0
  let supplementReads = 0
  const comments = await loadRuntime(
    pageScript(new URL('../src/components/WishComments.vue', import.meta.url)) +
      '\nexport { roots, more, body, composerOpen, toggleComposer, discussion }',
    {
      defineProps: () => props,
      defineEmits: () => () => {},
      defineExpose: (surface: unknown) => s.page.mountComments(surface),
      onUnmounted: () => {},
      useUserStore: () => ({
        get user() {
          return s.user.validated ? s.user.user : null
        },
        get isLoggedIn() {
          return !!s.session.getToken()
        },
      }),
      session: s.session,
      listOwnWishComments: async () => {
        ownReads++
        return { items: [], next_cursor: null }
      },
      listWishComments: async (
        _id: string,
        options: { kind?: string; cursor?: string } | undefined,
        anonymous: boolean,
      ) => {
        if (options?.kind === 'author_supplement') {
          supplementReads++
          return { items: [], next_cursor: null }
        }
        calls.push({ cursor: options?.cursor, anonymous })
        if (listing.pause) await listing.pause
        const ids = options?.cursor ? listing.more : listing.first
        return {
          items: ids.map((id) => ({ id, body: id })),
          next_cursor: options?.cursor ? null : 'page-two',
        }
      },
    },
  )
  await settle()
  const ids = () => comments.roots.value.map((row: { id: string }) => row.id)
  return {
    comments,
    props,
    ids,
    listing,
    calls,
    ownReads: () => ownReads,
    supplementReads: () => supplementReads,
  }
}

test('开盒只有一条任务时页头保留总数，空的普通讨论区不重复显示该总数', async () => {
  for (const phase of ['open', 'closed'] as const) {
    const s = await setup(
      { id: sample.id },
      {
        ...actionableWish,
        public: {
          ...publicWish,
          category: 'task_box',
          task_box_event_id: 'winter',
          task_box_phase: phase,
          comment_count: 1,
        },
      },
    )
    const list = await mountComments(s, false)
    list.listing.first = []
    await s.hooks.pull!()
    assert.equal(s.page.stats.value.comments, 1)
    assert.deepEqual(list.ids(), [])
    assert.deepEqual(list.comments.discussion.value, {
      title: '普通讨论',
      count: undefined,
      empty: '暂无公开的普通评论',
    })
  }
  const normal = await setup(
    { id: sample.id },
    { ...actionableWish, public: { ...publicWish, comment_count: 0 } },
  )
  const list = await mountComments(normal, false)
  assert.deepEqual(list.comments.discussion.value, {
    title: '评论',
    count: 0,
    empty: '还没有公开评论',
  })
})

test('游客和朋友圈只读详情下拉同步评论数和楼层，后续分页去重且不读取本人记录', async () => {
  for (const browseOnly of [false, true]) {
    const s = await setup(
      browseOnly ? { id: sample.id, shared: '1' } : { id: sample.id },
      { ...actionableWish, public: { ...publicWish, comment_count: 2 } },
      undefined,
      browseOnly,
    )
    if (!browseOnly) {
      s.setToken('')
      s.user.validated = false
    }
    const list = await mountComments(s, browseOnly)
    await list.comments.more('comment')
    assert.deepEqual(list.ids(), ['old', 'second'])
    assert.equal(s.page.stats.value.comments, 2)
    s.setRow({ ...actionableWish, public: { ...publicWish, comment_count: 3 } })
    list.listing.first = ['fresh']
    list.listing.more = ['fresh', 'last', 'third']
    await s.hooks.pull!()
    assert.equal(s.page.stats.value.comments, 3)
    assert.deepEqual(list.ids(), ['fresh'])
    await list.comments.more('comment')
    assert.deepEqual(list.ids(), ['fresh', 'last', 'third'])
    assert.equal(
      list.calls.every((call) => call.anonymous === browseOnly),
      true,
    )
    assert.equal(list.ownReads(), 0)
  }
})

test('同账号资格复核和手动刷新保留评论草稿，换号或切换正文版本时清理', async () => {
  const s = await setup({ id: sample.id }, actionableWish)
  const { comments, props, calls } = await mountComments(s, false)
  await comments.toggleComposer()
  comments.body.value = '合成草稿'
  s.user.refresh = async () => {
    s.user.user = { ...s.user.user }
  }
  await s.page.openSharedAction('share')
  assert.equal(comments.body.value, '合成草稿')
  assert.equal(comments.composerOpen.value, true)
  assert.equal(calls.length, 1)
  await s.hooks.pull!()
  assert.equal(calls.length, 2)
  assert.equal(comments.body.value, '合成草稿')
  s.user.user = { ...s.user.user, id: 'other' }
  assert.equal(comments.body.value, '')
  assert.equal(comments.composerOpen.value, false)
  await comments.toggleComposer()
  comments.body.value = '另一份草稿'
  props.contentVersion = 2
  assert.equal(comments.body.value, '')
  assert.equal(comments.composerOpen.value, false)
})

test('下拉遇正文版本、评论设置或两者一起变化时等待同一组评论读取', async () => {
  for (const [contentVersion, epoch] of [
    [2, 1],
    [1, 2],
    [2, 2],
  ] as const) {
    const row = { ...actionableWish, comments_epoch: 1 }
    const s = await setup({ id: sample.id }, row)
    const list = await mountComments(s, false)
    await list.comments.toggleComposer()
    list.comments.body.value = '旧上下文草稿'

    s.setRow({
      ...row,
      content_version: contentVersion,
      comments_epoch: epoch,
      public: { ...publicWish, content_version: contentVersion, comment_count: 1 },
    })
    list.listing.first = ['updated']
    let release!: () => void
    list.listing.pause = new Promise<void>((resolve) => {
      release = resolve
    })
    let finished = false
    const pull = Promise.resolve(s.hooks.pull!()).then(() => {
      finished = true
    })
    await settle()
    assert.equal(finished, false)
    release()
    await pull
    assert.deepEqual(list.ids(), ['updated'])
    assert.equal(s.page.stats.value.comments, 1)
    assert.equal(list.comments.body.value, '')
    assert.equal(list.comments.composerOpen.value, false)
    assert.deepEqual([list.calls.length, list.supplementReads(), list.ownReads()], [2, 2, 2])
  }
})

test('同一心愿的不看此内容可切换，换账号后不继承原账号状态', async () => {
  const s = await setup({ id: sample.id, shared: '1' }, actionableWish)
  s.page.toggleContentVisibility()
  assert.equal(s.page.contentHidden.value, true)
  assert.deepEqual([...s.storage.values()], [[sample.id]])
  assert.equal(s.page.currentWish.value.id, sample.id)
  s.user.user.id = 'synthetic-other'
  assert.equal(s.page.contentHidden.value, false)
  s.user.user.id = 'synthetic-owner'
  assert.equal(s.page.contentHidden.value, true)
  s.page.toggleContentVisibility()
  assert.equal(s.page.contentHidden.value, false)
  assert.equal(
    s.calls.some((call) => call.method),
    false,
  )
})

test('分享与普通详情保留申请中，分享投影不包含账号申请状态', async () => {
  const target = { ...actionableWish, application_in_progress: true, allowed_actions: [] }
  const regular = await setup({ id: sample.id }, target)
  assert.equal(regular.page.applicationInProgress.value, true)
  const shared = await setup({ id: sample.id, shared: '1' }, target)
  assert.equal(shared.page.applicationInProgress.value, true)
  assert.equal(shared.page.currentWish.value.application_in_progress, undefined)
  await shared.page.openSharedAction('apply')
  assert.deepEqual(shared.pages, [])
  shared.user.user.id = 'synthetic-other'
  assert.equal(shared.page.applicationInProgress.value, false)
})

test('扫码、好友与朋友圈使用同一操作目标，已认证后进入既有流程', async () => {
  const queries: Record<string, string>[] = [
    { scene: shareRef.replace(/-/g, '') },
    { id: sample.id, shared: '1' },
    // 朋友圈在点击微信「前往小程序」后传入与好友相同的查询。
    { id: sample.id, shared: '1' },
  ]
  for (const query of queries) {
    const s = await setup(query, actionableWish)
    s.user.user.allowed_actions.push('postReports', 'getReportTypes')
    assert.equal(s.page.sharedActions.value, true)
    await s.page.openSharedAction('apply')
    await s.page.openSharedAction('report')
    await s.page.openSharedAction('block')
    assert.deepEqual(s.pages, [
      '/pages/applications/index?wishId=synthetic-wish',
      '/pages/report/index?kind=wish&id=synthetic-wish',
      '/pages/blacklist/index?targetId=synthetic-author&sourceId=synthetic-wish&sourceKind=wish',
    ])
    assert.equal(s.gates.length, 0)
    assert.equal(
      s.calls.some((call) => call.method),
      false,
    )
    s.user.user.id = publicWish.author.id
    assert.equal(s.page.sharedActions.value, false)
  }
})

test('登录后继续认证，审核未完成或取消时不打开操作，完成后只恢复一次', async () => {
  const s = await setup({ scene: shareRef.replace(/-/g, '') }, actionableWish)
  s.setToken('')
  s.user.validated = false
  await s.page.openSharedAction('apply')
  assert.equal(s.loginPending(), true)
  assert.deepEqual(s.pages, [])
  const returnToDetail = async () => {
    s.hooks.show!()
    for (let i = 0; i < 20; i++) await Promise.resolve()
  }
  s.setScrollTop(220)
  s.setToken('synthetic-token')
  s.changeSession()
  s.user.user.verification = 'unverified'
  s.user.validated = true
  await s.resumeLogin()
  assert.equal(s.gates[0]?.kind, 'verification')
  s.hooks.hide!()
  await returnToDetail()
  assert.deepEqual(s.pages, [])
  assert.deepEqual(s.restoredScrolls, [220])

  await s.page.openSharedAction('apply')
  s.hooks.hide!()
  s.user.user.verification = 'verified'
  s.gates[1]!.ready({ owner: s.user.user.id, epoch: 2 })
  await returnToDetail()
  assert.deepEqual(s.pages, ['/pages/applications/index?wishId=synthetic-wish'])
  s.hooks.hide!()
  await returnToDetail()
  assert.equal(s.pages.length, 1)
})

test('认证回跳后复核心愿权限，下架时不进入应愿流程', async () => {
  const s = await setup({ id: sample.id, shared: '1' }, actionableWish)
  s.setRow(actionableWish)
  s.user.user.verification = 'unverified'
  await s.page.openSharedAction('apply')
  s.hooks.hide!()
  s.user.user.verification = 'verified'
  s.setRow({ ...actionableWish, current_state: 'withdrawn', allowed_actions: [] })
  s.gates[0]!.ready({ owner: s.user.user.id, epoch: 1 })
  s.hooks.show!()
  for (let i = 0; i < 20; i++) await Promise.resolve()
  assert.deepEqual(s.pages, [])
  assert.match(s.page.error.value, /内容暂时不可见/)
})

test('认证期间切换账号时丢弃原账号的操作意图', async () => {
  const s = await setup({ id: sample.id, shared: '1' }, actionableWish)
  s.setRow(actionableWish)
  s.user.user.verification = 'unverified'
  await s.page.openSharedAction('apply')
  s.hooks.hide!()
  s.changeSession()
  s.user.user = { ...s.user.user, id: 'synthetic-other', verification: 'verified' }
  s.gates[0]!.ready({ owner: s.user.user.id, epoch: 2 })
  s.hooks.show!()
  for (let i = 0; i < 20; i++) await Promise.resolve()
  assert.deepEqual(s.pages, [])
})

test('半匿名心愿用内容来源进入屏蔽流程，不要求公开作者账号', async () => {
  const target: WishResult = {
    ...actionableWish,
    public: { ...publicWish, author: { id: '', nickname: '匿名同学', profile_available: false } },
  }
  const current = await setup({ id: sample.id }, target)
  await current.page.openSharedAction('block')
  assert.deepEqual(current.pages, [
    '/pages/blacklist/index?targetId=&sourceId=synthetic-wish&sourceKind=wish',
  ])
})

test('帖主本人详情也采用已校验的公开作者投影，隐私屏障仍优先', async () => {
  const current = await setup(
    { id: sample.id },
    { ...sample, current_state: 'published', content_version: publicWish.content_version },
  )
  assert.equal(current.page.content.value.body, '公开正文')
  assert.equal(current.page.publicContent.value.author.nickname, '公开昵称')
  assert.equal(current.shareHooks.friend!()?.title, publicWish.title)
  assert.equal(current.shareHooks.timeline!()?.title, publicWish.title)
  current.page.wish.value.content_version++
  assert.equal(current.shareHooks.friend!(), null)
  current.page.wish.value.content_version = publicWish.content_version
  current.page.wish.value.expires_at = '2000-01-01T00:00:00Z'
  assert.equal(current.shareHooks.timeline!(), null)
  current.page.wish.value.expires_at = null
  current.page.wish.value.privacy_review_required = true
  assert.equal(current.page.publicContent.value, null)
  assert.equal(current.shareHooks.friend!(), null)
})

test('评论入口在公开详情加载后定位一次，刷新不打断阅读，离页不滚动', async () => {
  const published: WishResult = {
    ...sample,
    current_state: 'published',
    own_content: undefined,
    public: publicWish,
  }
  const s = await setup({ id: sample.id, section: 'comments' }, published)
  for (let i = 0; i < 25; i++) await Promise.resolve()
  assert.equal(s.page.commentsAvailable.value, true)
  assert.equal(s.scrolls.length, 1)
  assert.equal(s.scrolls[0]!.selector, '#wish-comments')
  await s.page.load()
  assert.equal(s.scrolls.length, 1)
  await s.page.openComments()
  assert.equal(s.scrolls.length, 2)
  s.scrolls[1]!.fail()
  assert.match(s.page.actionError.value, /向下滑动/)
  s.hooks.hide!()
  await s.page.openComments()
  assert.equal(s.scrolls.length, 2)
  s.scrolls[0]!.fail()
  assert.equal(s.page.actionError.value, '')
})

test('任务盒的普通评论深链等待展开任务列表后定位一次', async () => {
  const published: WishResult = {
    ...sample,
    current_state: 'published',
    own_content: undefined,
    public: {
      ...publicWish,
      category: 'task_box',
      task_box_event_id: 'synthetic-event',
      task_box_phase: 'open',
    },
  }
  const current = await setup({ id: sample.id, section: 'comments' }, published)
  const panel = reactive({ settled: false, refresh: async () => {} })
  current.page.mountTaskPanel(panel)
  for (let i = 0; i < 25; i++) await Promise.resolve()
  assert.equal(current.page.commentsAvailable.value, true)
  assert.equal(current.scrolls.length, 0)
  panel.settled = true
  await settle()
  assert.deepEqual(
    current.scrolls.map((scroll) => scroll.selector),
    ['#wish-comments'],
  )
  panel.settled = false
  await settle()
  panel.settled = true
  await settle()
  assert.equal(current.scrolls.length, 1)
})

test('评论定位遵循当前状态和隐私屏障，不向不可展示的内容滚动', async () => {
  for (const row of [
    sample,
    { ...sample, current_state: 'published' as const, privacy_review_required: true },
  ]) {
    const s = await setup({ id: sample.id, section: 'comments' }, row)
    await s.page.openComments()
    assert.equal(s.page.commentsAvailable.value, false)
    assert.equal(s.scrolls.length, 0)
    s.hooks.hide!()
  }
})

test('普通详情与分享都用同一公开投影，半匿名本人私有字段只用来判断动作', async () => {
  const image = { id: 'private-image', url: 'https://example.invalid/private.jpg' }
  const author = { id: '', nickname: '匿名同学', profile_available: false }
  const publicRow = { ...publicWish, author }
  const row = {
    ...actionableWish,
    is_owner: true,
    own_content: sample.own_content,
    public: publicRow,
    images: [image],
    favorited: true,
    support: { support_count: 5, supported: true },
  }
  const entries: Record<string, string>[] = [{ id: sample.id }, { id: sample.id, shared: '1' }]
  for (const query of entries) {
    const s = await setup(query, row)
    assert.equal(s.page.content.value.body, publicWish.body)
    assert.equal(s.page.publicContent.value.author.nickname, '匿名同学')
    assert.deepEqual(s.page.detailImages.value, [])
    assert.equal(s.page.isOwner.value, true)
    assert.equal(s.page.favorited.value, true)
    assert.deepEqual(s.page.supportState.value, { support_count: 5, supported: true })
    assert.equal(s.page.sharedActions.value, false)
    await s.page.openSharedAction('apply')
    assert.deepEqual(s.pages, [])
    await s.page.openSharedAction('share')
    assert.equal(s.page.shareOpen.value, true)
    assert.equal(s.shareHooks.friend!()?.id, sample.id)
  }
})

test('朋友圈单页保留详情与评论定位，交互提示先前往小程序', async () => {
  const s = await setup({ id: sample.id, shared: '1' }, actionableWish, undefined, true)
  assert.equal(s.page.sharedActions.value, true)
  assert.equal(s.page.commentsAvailable.value, true)
  await s.page.openComments()
  assert.equal(s.scrolls[0]?.selector, '#wish-comments')
  await s.page.openSharedAction('apply')
  await s.page.openSharedAction('share')
  assert.match(s.page.actionError.value, /前往小程序/)
  assert.equal(s.loginPending(), false)
  assert.equal(s.shareHooks.friend!(), null)
  assert.deepEqual(s.pages, [])
  assert.equal(s.calls.length, 1)
})

test('任务盒正文操作与评论统计按开盒阶段切换，预告卡不增加评论数', async () => {
  const row: WishResult = {
    ...actionableWish,
    public: {
      ...publicWish,
      category: 'task_box',
      task_box_phase: 'collecting',
      task_box_event_id: 'winter',
      task_count: 2,
      comment_count: 0,
    },
  }
  const s = await setup({ id: row.id }, row)
  assert.equal(s.page.stats.value.comments, undefined)
  assert.equal(s.page.commentsAvailable.value, false)
  s.page.toggleMoreActions()
  await s.page.openSharedAction('share')
  assert.equal(s.page.menuOpen.value, false)
  assert.equal(s.page.shareOpen.value, true)
  s.setRow({ ...row, public: { ...row.public!, task_box_phase: 'open', comment_count: 4 } })
  await s.page.load()
  assert.equal(s.page.stats.value.comments, 4)
  assert.equal(s.page.commentsAvailable.value, true)
})

test('四种认证状态都能直接打开分享面板，不触发认证或登录', async () => {
  for (const state of ['unverified', 'pending', 'rejected', 'verified'] as const) {
    const s = await setup({ id: sample.id, shared: '1' }, actionableWish)
    s.user.user.verification = state
    await s.page.openSharedAction('share')
    assert.equal(s.page.shareOpen.value, true)
    assert.equal(s.gates.length, 0)
    assert.equal(s.loginPending(), false)
    assert.equal(s.shareHooks.friend!()?.id, sample.id)
  }
})

test('游客登录只续接原版本心愿分享，账号受限立即收起且不引导认证', async () => {
  for (const changed of [true, false]) {
    const s = await setup({ id: sample.id, shared: '1' }, actionableWish)
    s.user.validated = false
    s.setToken('')
    await s.page.openSharedAction('share')
    assert.ok(s.loginPending())
    if (changed)
      s.setRow({
        ...actionableWish,
        content_version: 2,
        public: { ...publicWish, content_version: 2 },
      })
    s.setToken('synthetic-login')
    s.changeSession()
    s.user.user.verification = 'pending'
    s.user.validated = true
    await s.resumeLogin()
    assert.equal(s.page.shareOpen.value, !changed)
    s.user.user.penalty_notice = '受限'
    assert.equal(s.page.shareOpen.value, false)
    await s.page.openSharedAction('share')
    assert.equal(s.page.shareOpen.value, false)
    assert.deepEqual(s.gates, [])
  }
})

test('审核中可以分享任务盒，开盒阶段变化时要求重新核对', async () => {
  const box: WishPublicContent = {
    ...publicWish,
    category: 'task_box',
    task_box_event_id: 'winter',
    task_box_phase: 'collecting',
  }
  const s = await setup({ id: sample.id }, { ...actionableWish, public: box })
  s.user.user.verification = 'pending'
  await s.page.openSharedAction('share')
  assert.equal(s.page.shareOpen.value, true)
  await s.page.openSharedAction('share')
  s.setRow({ ...actionableWish, public: { ...box, task_box_phase: 'paused' } })
  await s.page.openSharedAction('share')
  assert.equal(s.page.shareOpen.value, false)
  assert.match(s.page.actionError.value, /变化/)
  assert.deepEqual(s.gates, [])
})

test('心愿分享复核明确撤权或下架后，普通入口与分享入口均撤销原生分享选项', async () => {
  for (const shared of ['0', '1'])
    for (const status of [403, 404, 410]) {
      const s = await setup({ id: sample.id, shared }, actionableWish)
      assert.equal(s.shareHooks.friend!()?.id, sample.id)
      s.setPublicFailure(status)
      await s.page.openSharedAction('share')
      assert.equal(s.page.shareOpen.value, false)
      assert.equal(s.shareHooks.friend!(), null)
      assert.equal(s.shareHooks.timeline!(), null)
      assert.match(s.page.error.value, /内容暂时不可见/)
    }
})

test('撤回海报时重查公开正文，不用登录态旧详情重新激活分享', async () => {
  const s = await setup({ id: sample.id }, actionableWish)
  await s.page.openSharedAction('share')
  assert(s.page.shareOpen.value)
  s.setPublicFailure(410)
  await s.page.load(true, true)
  assert.equal(s.page.shareOpen.value, false)
  assert.equal(s.shareHooks.friend!(), null)
  assert.equal(s.shareHooks.timeline!(), null)
})
