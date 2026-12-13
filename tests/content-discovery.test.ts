import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { loadRuntime } from './support/page-runtime.ts'
import { isPublicContent } from '../src/utils/story.ts'
import { matchesSchema } from '../src/utils/whispers-schema.ts'
import { setup, sample } from './support/whisper-pages-runtime.ts'

test('悄悄话关键词及排序绑定分页，切换排序重新请求首页', async () => {
  const page = await setup('index')
  const original = page.defaultTransport()
  page.transport(async (input) => {
    if (!input.url.startsWith('/whispers/posts?')) return original(input)
    const query = new URL(input.url, 'https://example.test').searchParams
    const keyword = query.get('keyword')
    if (!keyword || query.has('cursor'))
      return { items: [{ ...page.publicPost(), title: keyword || '新结果' }], next_cursor: null }
    return {
      items: Array.from({ length: 20 }, (_, index) => ({
        ...page.publicPost(),
        id: '6c500000-0000-4000-8000-' + String(index + 100).padStart(12, '0'),
        title: keyword,
      })),
      next_cursor: 'feed.cursor',
    }
  })
  await page.runtime.search('考研 & 自习', 'hot')
  const requests = () => page.calls.filter((call) => call.url.startsWith('/whispers/posts?'))
  let url = new URL(requests().at(-1)!.url, 'https://example.test')
  assert.equal(url.searchParams.get('keyword'), '考研 & 自习')
  assert.equal(url.searchParams.get('sort'), 'hot')
  assert.equal(url.searchParams.has('cursor'), false)

  await page.runtime.load(true)
  url = new URL(requests().at(-1)!.url, 'https://example.test')
  assert.equal(url.searchParams.get('cursor'), 'feed.cursor')
  assert.equal(url.searchParams.get('keyword'), '考研 & 自习')
  await page.runtime.search('', 'time')
  url = new URL(requests().at(-1)!.url, 'https://example.test')
  assert.equal(url.searchParams.get('sort'), 'time')
  assert.equal(url.searchParams.has('keyword'), false)
  assert.equal(url.searchParams.has('cursor'), false)
})

test('悄悄话换批与加载更多共用当前轮次，耗尽后同样保留搜索与排序', async () => {
  const s = await setup('index')
  const original = s.defaultTransport()
  const posts = Array.from({ length: 42 }, (_, index) => ({
    ...s.publicPost(),
    id: '6c500000-0000-4000-8000-' + String(100 + index).padStart(12, '0'),
    title: '同学自习',
  }))
  const reads: (string | null)[] = []
  s.transport(async (input) => {
    if (!input.url.startsWith('/whispers/posts?')) return original(input)
    const query = new URL(input.url, 'https://example.test').searchParams
    assert.equal(query.get('keyword'), '自习')
    assert.equal(query.get('sort'), 'hot')
    const cursor = query.get('cursor')
    reads.push(cursor)
    const start = Number(cursor ?? 0)
    const end = Math.min(start + 20, posts.length)
    return { items: posts.slice(start, end), next_cursor: end < posts.length ? String(end) : null }
  })
  const r = s.runtime
  await r.search('自习', 'hot')
  assert.equal(r.items.value.length, 20)
  await r.load(true)
  assert.equal(r.items.value.length, 40)
  await Promise.all([r.nextBatch(), r.nextBatch()])
  assert.deepEqual(
    r.items.value.map(({ id }: { id: string }) => id),
    posts.slice(40).map(({ id }) => id),
  )
  await r.nextBatch()
  assert.deepEqual(
    r.items.value.map(({ id }: { id: string }) => id),
    posts.slice(0, 20).map(({ id }) => id),
  )
  assert.equal(r.error.value, '')
  assert.deepEqual(reads, [null, '20', '40', null])
})

test('热点榜保持服务端顺序，映射详情路由并拒绝过量结果', async () => {
  const urls: string[] = []
  const wish = {
    id: 'wish-one',
    title: '公开心愿',
    body: '公开正文',
    content_version: 1,
    school_related: false,
  }
  let wishes = [wish, { ...wish, id: 'wish-two' }]
  const post: Record<string, unknown> = {
    ...sample('PublicPost'),
    school_related: true,
    notice_text: null,
    notice_codes: [],
    view_count: 12,
    favorited: false,
  }
  post.identity = { mode: 'semi', label: '五山校区', tags: { campus: 'wushan' }, is_author: true }
  const source = readFileSync(new URL('../src/api/hot-content.ts', import.meta.url), 'utf8')
  // 使用适配器实际引用的协议目录，防止测试注入新协议而掩盖旧目录误用。
  const catalogPath = source.match(/import \{ whisperSchemas \} from '@\/(.*?)'/)![1]
  const { whisperSchemas } = await import(new URL(`../src/${catalogPath}.ts`, import.meta.url).href)
  const { listHotContent } = await loadRuntime(source, {
    request: async (input: { url: string }) => {
      urls.push(input.url)
      return { items: input.url.endsWith('=wish') ? wishes : [post] }
    },
    isPublicContent,
    matchesSchema,
    whisperSchemas,
    RequestError: Error,
  })
  assert.deepEqual(
    (await listHotContent('wish')).map((entry: { url: string }) => entry.url),
    ['/pages/wish-detail/index?id=wish-one', '/pages/wish-detail/index?id=wish-two'],
  )
  assert.equal((await listHotContent('whisper'))[0].url, '/pages/whispers/detail?id=' + post.id)
  post.view_count = -1
  await assert.rejects(listHotContent('whisper'), /格式/)
  wishes = Array.from({ length: 11 }, () => wish)
  await assert.rejects(listHotContent('wish'), /格式/)
  assert.deepEqual(urls, [
    '/content/hot?kind=wish',
    '/content/hot?kind=whisper',
    '/content/hot?kind=whisper',
    '/content/hot?kind=wish',
  ])
})
