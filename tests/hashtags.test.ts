import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { ref } from 'vue'
import {
  articleTopics,
  distinctHashtags,
  hashtagDetail,
  hashtagKey,
  hashtagListSummary,
  hashtagParts,
  type HashtagItem,
} from '../src/utils/hashtags.ts'
import { matchesResourceSchema } from '../src/utils/resource-schema.ts'
import { loadRuntime, pageScript, settle } from './support/page-runtime.ts'

const id = 'c2f992cd-7801-4c16-97c4-65c702de1177'
const item = (kind: HashtagItem['kind']): HashtagItem => ({
  kind,
  id,
  title: '合成内容',
  summary: '#考研',
  author_label: '匿名同学',
  published_at: '2026-12-02T10:00:00Z',
})
class RequestError extends Error {
  code: number
  statusCode: number
  constructor(message: string, code: number, statusCode = 0) {
    super(message)
    this.code = code
    this.statusCode = statusCode
  }
}

test('半角全角及 Unicode 标签保留原文、规范键，超长标签整体保留为文字', () => {
  const long = '字'.repeat(21)
  const original = '无井号考研，＃Ａb１_ #考研资料 / #考研。#' + long + '#𠮷'
  const parts = hashtagParts(original)
  assert.equal(parts.map((part) => part.text).join(''), original)
  assert.deepEqual(
    parts.flatMap((part) => (part.name ? [hashtagKey(part.name)] : [])),
    ['ab1_', '考研资料', '考研', '𠮷'],
  )
  assert.equal(hashtagKey('𠮷'.repeat(20)), '𠮷'.repeat(20))
  assert.equal(hashtagKey(long), '')
  assert.equal(hashtagKey('非法/标签'), '')
  assert.equal(hashtagDetail(item('story')), '/pages/stories/index?id=' + id)
})

test('话题行从完整标题和正文取首次写法；窄屏折叠不影响末尾话题', () => {
  const body = '长文'.repeat(80) + '，#ai #图书馆 #𠮷'
  assert.deepEqual(distinctHashtags('笔记 ＃ＡＩ', body, '#图书馆'), [
    { text: '＃ＡＩ', name: 'ＡＩ' },
    { text: '#图书馆', name: '图书馆' },
    { text: '#𠮷', name: '𠮷' },
  ])
  assert.deepEqual(distinctHashtags('＃', '#' + '𠮷'.repeat(21)), [])
})

test('列表摘要只收起独立尾标，保留句内标签、标点和无法识别的后缀', () => {
  for (const [original, expected] of [
    ['在 #图书馆 见。＃校园联调  #自习  ', '在 #图书馆 见。'],
    ['  #AI\n＃ＡＩ', ''],
    ['聊聊#图书馆', '聊聊#图书馆'],
    ['自习。#校园#图书馆', '自习。'],
    ['聊聊#校园#图书馆', '聊聊#校园#图书馆'],
    ['约好 #图书馆。', '约好 #图书馆。'],
    ['普通文字  ', '普通文字  '],
    ['#有效 #' + '字'.repeat(21), '#有效 #' + '字'.repeat(21)],
  ] as const) {
    assert.equal(hashtagListSummary(original), expected)
  }
})

test('聚合端公开 GET 编码查询，拒绝携带私有字段或未知来源的投影', async () => {
  const calls: { url: string; publicRead: boolean }[] = []
  let next: unknown = { items: [item('wish')], next_cursor: null }
  const runtime = await loadRuntime(
    readFileSync(new URL('../src/api/hashtags.ts', import.meta.url), 'utf8'),
    {
      request: (request: { url: string; publicRead: boolean }) => {
        calls.push(request)
        return next
      },
      matchesResourceSchema,
      RequestError,
    },
  )
  assert.equal((await runtime.listHashtags('考研', 'a+b&c')).items[0].kind, 'wish')
  assert.deepEqual(calls[0], {
    url: '/content/hashtags?tag=' + encodeURIComponent('考研') + '&limit=20&cursor=a%2Bb%26c',
    silent: true,
    publicRead: true,
  })
  for (const extra of [{ actor_id: id }, { kind: 'capsule' }, { published_at: 'invalid' }]) {
    next = { items: [{ ...item('whisper'), ...extra }], next_cursor: null }
    await assert.rejects(runtime.listHashtags('考研'), RequestError)
  }
})

test('本机隐藏筛选后接续原游标、同 ID 不同来源均保留、返回重读并屏蔽换号迟到响应', async () => {
  const epoch = ref(1)
  const hooks: Record<string, (...args: unknown[]) => unknown> = {}
  const calls: (string | undefined)[] = []
  let fail = false
  let invalid = false
  let slowResolve: ((v: unknown) => void) | undefined
  let slow = false
  const listHashtags = async (_tag: string, cursor?: string) => {
    calls.push(cursor)
    if (slow) {
      slow = false
      return new Promise((resolve) => {
        slowResolve = resolve
      })
    }
    if (fail) {
      fail = false
      throw new RequestError('网络超时', -1)
    }
    if (invalid) {
      invalid = false
      throw new RequestError('游标失效', 1, 400)
    }
    if (!cursor) return { items: [item('wish')], next_cursor: 'page-2' }
    if (cursor === 'page-2') return { items: [item('story')], next_cursor: 'page-3' }
    return { items: [item('story'), item('whisper')], next_cursor: null }
  }
  const runtime = await loadRuntime(
    pageScript(new URL('../src/pages/hashtags/index.vue', import.meta.url)) +
      '\nexport {load,items,cursor,retryMore,ready,error,enter};',
    {
      session: { getEpoch: () => epoch.value },
      useHiddenWishes: () => ({ hidden: ref(new Set([id])) }),
      hashtagKey,
      listHashtags,
      RequestError,
      onLoad: (callback: () => void) => {
        hooks.start = callback
      },
      onShow: (callback: () => void) => {
        hooks.show = callback
      },
      onHide: (callback: () => void) => {
        hooks.hide = callback
      },
      onPageScroll: () => {},
      uni: { setNavigationBarTitle() {}, pageScrollTo() {} },
    },
  )
  hooks.start!({ tag: encodeURIComponent('考研') })
  await runtime.enter()
  assert.deepEqual(calls, [undefined, 'page-2'])
  assert.deepEqual(runtime.items.value, [item('story')])
  fail = true
  await runtime.load(true)
  assert.ok(runtime.retryMore)
  assert.deepEqual(runtime.items.value, [item('story')])
  invalid = true
  await runtime.load(true)
  assert.equal(runtime.retryMore, false)
  await runtime.load()
  await runtime.load(true)
  assert.deepEqual(runtime.items.value, [item('story'), item('whisper')])
  hooks.hide!()
  assert.equal(runtime.items.value.length, 0)
  calls.length = 0
  await runtime.enter()
  assert.deepEqual(calls, [undefined, 'page-2', 'page-3'])
  slow = true
  const previous = runtime.load()
  epoch.value++
  await settle()
  slowResolve!({ items: [{ ...item('whisper'), title: '旧账号的内容' }], next_cursor: null })
  await previous
  assert.deepEqual(runtime.items.value, [item('story')])
})

test('源广场凭原生页面实例恢复已读范围及滚动，同账号不同页面与切换账号不接续', async () => {
  let current: object = { id: '原广场' }
  const source = current
  let epoch = 1
  let top = 0
  let target: string | undefined
  const visited: string[] = []
  const runtime = await loadRuntime(
    readFileSync(new URL('../src/utils/hashtag-navigation.ts', import.meta.url), 'utf8'),
    {
      getCurrentPages: () => [current],
      session: { getEpoch: () => epoch },
      hashtagUrl: (name: string) => '/pages/hashtags/index?tag=' + encodeURIComponent(name),
      uni: {
        createSelectorQuery: () => ({
          selectViewport: () => ({
            scrollOffset: (callback: (pos: { scrollTop: number }) => void) => ({
              exec: () => callback({ scrollTop: 568 }),
            }),
          }),
        }),
        navigateTo: ({ url, success }: { url: string; success: () => void }) => {
          visited.push(url)
          success()
        },
        pageScrollTo: ({ scrollTop, selector }: { scrollTop: number; selector?: string }) => {
          top = scrollTop
          target = selector
        },
      },
    },
  )
  let count = 20
  const restore = () =>
    runtime.restoreHashtagOrigin(
      'story',
      () => count,
      () => (count < 60 ? String(count) : null),
      async () => {
        count += 20
      },
    )
  await runtime.openHashtag('考研', 'story', 51)
  assert.equal(visited.length, 1)
  current = {}
  await restore()
  assert.equal(count, 20)
  current = source
  await restore()
  assert.equal(count, 60)
  assert.equal(top, 568)
  await runtime.openHashtag('考研', 'story', 51)
  epoch++
  count = 20
  top = 0
  await restore()
  assert.equal(count, 20)
  assert.equal(top, 0)
  for (const kind of ['wish', 'whisper']) {
    const before = ['first', 'middle', 'last']
    await runtime.openHashtag('考研', kind, before.length, 'middle')
    await runtime.restoreFeedHashtagOrigin(kind, before, ['first', 'last'], () => true)
    assert.equal(target, '#' + kind + '-feed-last')
    await runtime.openHashtag('考研', kind, before.length, 'middle')
    await runtime.restoreFeedHashtagOrigin(kind, before, ['middle', 'last'], () => true)
    assert.equal(target, '#' + kind + '-feed-middle')
    await runtime.openHashtag('考研', kind, before.length, 'middle')
    await runtime.restoreFeedHashtagOrigin(kind, before, before, () => true)
    assert.equal(target, undefined)
    assert.equal(top, 568)
  }
})

test('历史原文保留句中词义，独立标签进入详情行，显式清空与只读继承互相独立', () => {
  assert.deepEqual(articleTopics('约人', '#测试\n相约#图书馆 自习。 #读书'), {
    title: '约人',
    body: '#测试\n相约#图书馆 自习。 #读书',
    tags: distinctHashtags('#测试 #图书馆 #读书'),
  })
  assert.deepEqual(articleTopics('约人', '原样 #AI', ['#AI']), {
    title: '约人',
    body: '原样 #AI',
    tags: distinctHashtags('#AI'),
  })
  assert.deepEqual(articleTopics('约人', '原样 #AI', []), {
    title: '约人',
    body: '原样 #AI',
    tags: [],
  })
  assert.deepEqual(
    articleTopics('活动', '正文', ['＃ＡＩ', '#晚自习'], ['#AI']).tags,
    distinctHashtags('#AI #晚自习'),
  )
})

test('历史故事只派生本故事正文的话题，父标题显式清空优先于原文', () => {
  const article = articleTopics('相约 #旧话题', '来读书。 #阅读', undefined, [])
  assert.equal(article.title, '相约 #旧话题')
  assert.equal(article.body, '来读书。 #阅读')
  assert.deepEqual(article.tags, distinctHashtags('#阅读'))
  assert.deepEqual(articleTopics('相约 #书单', '其他原文 #书单', [], ['#书单']), {
    title: '相约',
    body: '其他原文 #书单',
    tags: distinctHashtags('#书单'),
  })
})
