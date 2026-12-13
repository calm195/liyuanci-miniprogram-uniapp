import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { reactive, ref } from 'vue'
import { loadRuntime, pageScript, settle } from './support/page-runtime.ts'
import {
  mainNavigation,
  switchMainTab,
  openMainPage,
  takeMainQuery,
} from '../src/utils/navigation.ts'
test('首页下拉仅重读热点、推荐和轮播', async () => {
  const source = readFileSync(new URL('../src/pages/index/index.vue', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /useHomeWishes|useWhisperFeed|新鲜心愿|去听一听/)
  assert.match(source, /<HotContentList[\s\S]*?hotWishes\.slice\(0, 3\)/)
  assert.match(source, /<HotContentList[\s\S]*?hotWhispers\.slice\(0, 3\)/)
  const hooks: { show?: () => void; refresh?: () => Promise<void> } = {}
  const calls: string[] = []
  await loadRuntime(pageScript(new URL('../src/pages/index/index.vue', import.meta.url)), {
    config: { useMock: false },
    useUserStore: () => ({}),
    session: { getEpoch: () => 1 },
    useHotContent: () => ({ load: (kind: string) => calls.push(kind) }),
    recommendedGuides: async () => {
      calls.push('guide')
      return { items: [] }
    },
    onShow: (fn: () => void) => {
      hooks.show = fn
    },
    onPullDownRefresh: (fn: () => Promise<void>) => {
      hooks.refresh = fn
    },
    uni: {
      stopPullDownRefresh: () => {
        calls.push('stopped')
      },
    },
  })
  hooks.show!()
  await settle()
  assert.deepEqual(calls, ['wish', 'whisper', 'guide'])
  await hooks.refresh!()
  assert.deepEqual(calls, ['wish', 'whisper', 'guide', 'wish', 'whisper', 'guide', 'stopped'])
})

test('五个主入口都注册为页面，重复点击当前栏不入栈，换栏使用原生缓存页面', async () => {
  const pages = JSON.parse(
    readFileSync(new URL('../src/pages.json', import.meta.url), 'utf8'),
  ).pages.map((p: { path: string }) => '/' + p.path)
  const calls: string[] = []
  Object.assign(globalThis, {
    uni: {
      switchTab: ({ url, success }: { url: string; success: () => void }) => {
        calls.push(url)
        success()
      },
    },
  })
  for (const item of mainNavigation) {
    assert.ok(pages.includes(item.url))
    switchMainTab(item.key, item.key)
  }
  assert.equal(calls.length, 0)
  await switchMainTab('resources', 'home')
  await switchMainTab('whispers', 'resources')
  assert.deepEqual(calls, ['/pages/resources/index', '/pages/whispers/index'])
})

test('缓存心愿页的编辑与筛选意图只消费一次，切换失败清除意图', async () => {
  let fail = false
  Object.assign(globalThis, {
    uni: {
      switchTab(options: { success: () => void; fail: () => void }) {
        if (fail) options.fail()
        else options.success()
      },
    },
  })
  await openMainPage('/pages/wishes/index?own=1&edit=synthetic%2Did')
  assert.deepEqual(takeMainQuery(), { own: '1', edit: 'synthetic-id' })
  assert.equal(takeMainQuery(), null)
  await openMainPage('/pages/wishes/index')
  assert.equal(takeMainQuery(), null)
  fail = true
  await assert.rejects(openMainPage('/pages/wishes/index?compose=1'), /切换失败/)
  assert.equal(takeMainQuery(), null)
})

test('快速跨栏点击只发起一次原生切换，失败后允许再次切换', async () => {
  const calls: { url: string; success: () => void; fail: () => void }[] = []
  Object.assign(globalThis, {
    uni: {
      switchTab(options: (typeof calls)[number]) {
        calls.push(options)
      },
    },
  })
  const first = switchMainTab('pond', 'home')
  await switchMainTab('whispers', 'home')
  assert.deepEqual(
    calls.map((item) => item.url),
    ['/pages/wishes/index'],
  )
  calls[0]!.fail()
  await assert.rejects(first!, /切换失败/)
  const next = switchMainTab('whispers', 'home')
  assert.equal(calls[1]!.url, '/pages/whispers/index')
  calls[1]!.success()
  await next
})

test('热点隐藏与会话变化不会恢复过期内容', async () => {
  const hooks: { show?: () => void; hide?: () => void } = {}
  const epoch = ref(1)
  const hidden = ref(new Set<string>())
  const requests: ((entries: { id: string }[]) => void)[] = []
  const { useHotContent } = await loadRuntime(
    readFileSync(new URL('../src/composables/use-hot-content.ts', import.meta.url), 'utf8'),
    {
      config: { useMock: false },
      session: { getEpoch: () => epoch.value },
      useHiddenWishes: () => ({ hidden }),
      listHotContent: () => new Promise((resolve) => requests.push(resolve)),
      onShow: (fn: () => void) => {
        hooks.show = fn
      },
      onHide: (fn: () => void) => {
        hooks.hide = fn
      },
    },
  )
  const feed = useHotContent()
  hooks.show!()
  void feed.load('wish')
  requests[0]!([{ id: 'first' }])
  await settle()
  assert.equal(feed.wish.value[0].id, 'first')
  hidden.value = new Set(['first'])
  assert.deepEqual(feed.wish.value, [])
  void feed.load('wish')
  epoch.value++
  requests[1]!([{ id: 'late' }])
  await settle()
  assert.deepEqual(feed.wish.value, [])
  hooks.hide!()
  requests[2]!([{ id: 'after-leave' }])
  await settle()
  assert.deepEqual(feed.wish.value, [])
})

test('个人页心愿状态进入对应筛选，游客先登录且不遗留筛选意图', async () => {
  let continueLogin: (() => void | Promise<void>) | undefined
  const user = reactive({ isLoggedIn: true, user: { id: 'synthetic-owner' } })
  const calls: string[] = []
  Object.assign(globalThis, {
    uni: {
      switchTab: ({ url, success }: { url: string; success: () => void }) => {
        calls.push(url)
        success()
      },
      navigateTo: ({ url }: { url: string }) => calls.push(url),
    },
  })
  const page = await loadRuntime(
    pageScript(new URL('../src/pages/profile/index.vue', import.meta.url)) +
      '\nexport { openOwnWishes, wishStates }',
    {
      openMainPage,
      useLogin: () => ({
        requestLogin: (after: () => void | Promise<void>) => {
          continueLogin = after
        },
      }),
      useUserStore: () => user,
      useThemeStore: () => ({ preference: 'system' }),
      useEntryStore: () => ({}),
      config: { useMock: false },
    },
  )
  for (const { state } of page.wishStates) {
    await page.openOwnWishes(state)
    assert.equal(calls.at(-1), '/pages/wishes/index')
    assert.deepEqual(takeMainQuery(), { own: '1', state })
  }
  await page.openOwnWishes()
  assert.deepEqual(takeMainQuery(), { own: '1' })
  user.isLoggedIn = false
  await page.openOwnWishes('matching')
  assert.ok(continueLogin)
  assert.equal(takeMainQuery(), null)
  user.isLoggedIn = true
  await continueLogin!()
  assert.equal(calls.at(-1), '/pages/wishes/index')
  assert.deepEqual(takeMainQuery(), { own: '1', state: 'matching' })
})
