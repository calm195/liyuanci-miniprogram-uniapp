import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { compile, createSSRApp, ref } from 'vue'
import { parse } from 'vue/compiler-sfc'
import { renderToString } from 'vue/server-renderer'
import {
  hashtagDetail,
  hashtagKey,
  hashtagSources,
  type HashtagItem,
} from '../src/utils/hashtags.ts'
import { loadRuntime, pageScript } from './support/page-runtime.ts'

const page = new URL('../src/pages/hashtags/index.vue', import.meta.url)
const post = (kind: HashtagItem['kind']): HashtagItem => ({
  kind,
  id: 'c2f992cd-7801-4c16-97c4-65c702de1177',
  title: kind === 'story' ? '' : '原帖标题',
  summary: '公开摘要含 #校园联调 和截断的 #另',
  author_label: kind === 'wish' ? '' : '匿名同学',
  published_at: '2026-12-02T10:00:00Z',
})

test('导航显示话题，标签只作主标题，三类结果按服务端顺序整卡进入详情', async () => {
  const registry = JSON.parse(readFileSync(new URL('../src/pages.json', import.meta.url), 'utf8'))
  assert.equal(
    registry.pages.find((entry: { path: string }) => entry.path === 'pages/hashtags/index').style
      .navigationBarTitleText,
    '话题',
  )
  const items = [post('story'), post('wish'), post('whisper')]
  const source = readFileSync(page, 'utf8')
  const template = parse(source).descriptor.template!.content
  const html = await renderToString(
    createSSRApp({
      render: compile(template, { isCustomElement: () => true }),
      setup: () => ({
        name: '校园联调',
        items,
        ready: true,
        busy: false,
        error: '',
        cursor: null,
        hashtagKey,
        hashtagDetail,
        hashtagSources,
        displayTime: () => '12月2日',
      }),
    }),
  )
  assert.deepEqual(html.match(/role="heading"[^>]*>[^<]+/g), [
    'role="heading" aria-level="1">#校园联调',
  ])
  assert.ok(html.includes('按发布时间排序'))
  const cards = [...html.matchAll(/<navigator\b[^>]*url="([^"]+)"[^>]*>([\s\S]*?)<\/navigator>/g)]
  assert.deepEqual(
    cards.map((card) => card[1]),
    items.map(hashtagDetail),
  )
  items.forEach((item, i) => {
    const content = cards[i]![2]!
    assert.ok(content.includes(hashtagSources[item.kind]))
    assert.equal(content.includes('匿名同学'), Boolean(item.author_label))
    assert.equal(content.includes('原帖标题'), Boolean(item.title))
    assert.ok(content.includes(item.summary))
    assert.doesNotMatch(content, /<(?:button|navigator|a)\b|role="link"/)
  })
})

test('详情返回重读原游标深度，恢复滚动；隐藏或撤回的旧摘要退出时已清空', async () => {
  let start: (query: { tag: string }) => void = () => {}
  let scroll: (position: { scrollTop: number }) => void = () => {}
  const restored: number[] = []
  const reads: (string | undefined)[] = []
  let withdrawn = false
  const runtime = await loadRuntime(pageScript(page) + '\nexport {enter,leave,load,items};', {
    session: { getEpoch: () => 1 },
    useHiddenWishes: () => ({ hidden: ref(new Set<string>()) }),
    hashtagKey,
    onLoad: (fn: typeof start) => {
      start = fn
    },
    onPageScroll: (fn: typeof scroll) => {
      scroll = fn
    },
    uni: { pageScrollTo: ({ scrollTop }: { scrollTop: number }) => restored.push(scrollTop) },
    listHashtags: (_tag: string, cursor?: string) => {
      reads.push(cursor)
      return cursor
        ? { items: [post('whisper')], next_cursor: null }
        : {
            items: withdrawn ? [post('wish')] : [post('wish'), post('story')],
            next_cursor: 'same-time',
          }
    },
  })
  start({ tag: encodeURIComponent('校园联调') })
  await runtime.enter()
  await runtime.load(true)
  scroll({ scrollTop: 385 })
  runtime.leave()
  assert.deepEqual(runtime.items.value, [])
  withdrawn = true
  await runtime.enter()
  assert.deepEqual(reads, [undefined, 'same-time', undefined, 'same-time'])
  assert.deepEqual(runtime.items.value, [post('wish'), post('whisper')])
  assert.deepEqual(restored, [385])
})
