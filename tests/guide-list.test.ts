import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { ref } from 'vue'
import { loadRuntime, pageScript, settle } from './support/page-runtime.ts'

test('攻略标题检索保留分类和分页，丢弃较旧搜索条件的响应', async () => {
  type Page = { items: { id: string }[]; next_cursor: string | null }
  let respondToInitialRead: (page: Page) => void = () => {}
  const requests: URLSearchParams[] = []
  const api = await loadRuntime(
    readFileSync(new URL('../src/api/guides.ts', import.meta.url), 'utf8'),
    {
      request({ url }: { url: string }) {
        const query = new URL(url, 'https://example.test').searchParams
        requests.push(query)
        if (requests.length === 1)
          return new Promise<Page>((resolve) => {
            respondToInitialRead = resolve
          })
        return Promise.resolve({
          items: [{ id: query.get('cursor') ? 'next' : 'first' }],
          next_cursor: query.get('cursor') ? null : 'title cursor+/=',
        })
      },
    },
  )
  let show = () => {}
  const lists = await loadRuntime(
    readFileSync(new URL('../src/composables/use-guide-list.ts', import.meta.url), 'utf8'),
    {
      onShow: (action: () => void) => (show = action),
      session: { getEpoch: () => 1 },
      mergeLocated: (before: Page['items'], incoming: Page['items']) => [...before, ...incoming],
    },
  )
  const view = await loadRuntime(
    pageScript(new URL('../src/pages/guides/index.vue', import.meta.url)) +
      '\nexport { items, search, select, load }',
    { ...api, ...lists },
  )
  show()
  await view.search('  校园 & %  ')
  respondToInitialRead({ items: [{ id: 'stale' }], next_cursor: 'stale' })
  await settle()
  assert.deepEqual(view.items.value, [{ id: 'first' }])

  await view.select('life')
  await view.load(true)
  assert.deepEqual(
    requests.map((query) => [
      query.get('keyword'),
      query.get('category'),
      query.get('cursor'),
      query.get('limit'),
    ]),
    [
      [null, null, null, '20'],
      ['校园 & %', null, null, '20'],
      ['校园 & %', 'life', null, '20'],
      ['校园 & %', 'life', 'title cursor+/=', '20'],
    ],
  )
  assert.deepEqual(view.items.value, [{ id: 'first' }, { id: 'next' }])
})

test('慢分类和慢翻页都可被用户的新条件替代，过期会话仅回读一次首批', async () => {
  type Page = { items: { id: string }[]; next_cursor: string | null }
  const epoch = ref(0)
  let show = () => {}
  const calls: {
    category: string
    keyword: string
    cursor?: string
    resolve: (page: Page) => void
  }[] = []
  const useGuideList = (
    await loadRuntime(
      readFileSync(new URL('../src/composables/use-guide-list.ts', import.meta.url), 'utf8'),
      {
        onShow: (action: () => void) => (show = action),
        session: { getEpoch: () => epoch.value },
        mergeLocated: (before: Page['items'], more: Page['items']) => [...before, ...more],
      },
    )
  ).useGuideList
  const file = new URL('../src/pages/guides/index.vue', import.meta.url)
  const view = await loadRuntime(pageScript(file) + '\nexport { items, search, select, load }', {
    useGuideList,
    guideCategories: [],
    listGuides(category: string, cursor: string | undefined, keyword: string) {
      return new Promise<Page>((resolve) => calls.push({ category, cursor, keyword, resolve }))
    },
  })
  const template = readFileSync(file, 'utf8')
  assert.match(template, /@click="select\(item.value\)"/)
  assert.match(template, /@click="load\(!!cursor\)"/)
  show()
  const slowCategory = view.select('life')
  const search = view.search('图书馆')
  const finalCategory = view.select('food')
  calls[3]!.resolve({ items: [{ id: 'food-with-title' }], next_cursor: 'page2' })
  await finalCategory
  for (const call of calls.slice(0, 3))
    call.resolve({ items: [{ id: 'stale' }], next_cursor: null })
  await Promise.all([slowCategory, search])
  assert.deepEqual(view.items.value, [{ id: 'food-with-title' }])
  const pagination = view.load(true)
  const clear = view.search('')
  calls[5]!.resolve({ items: [{ id: 'food-no-title' }], next_cursor: 'page2-new' })
  await clear
  calls[4]!.resolve({ items: [{ id: 'stale-page' }], next_cursor: null })
  await pagination
  assert.deepEqual(view.items.value, [{ id: 'food-no-title' }])
  const expiredPage = view.load(true)
  epoch.value++
  epoch.value++
  await settle()
  assert.equal(calls.length, 8)
  assert.equal(calls[6]!.cursor, 'page2-new')
  assert.equal(calls[7]!.cursor, undefined)
  assert.equal(calls[7]!.category, 'food')
  calls[6]!.resolve({ items: [{ id: 'old-account' }], next_cursor: null })
  calls[7]!.resolve({ items: [{ id: 'guest' }], next_cursor: null })
  await expiredPage
  await settle()
  assert.deepEqual(view.items.value, [{ id: 'guest' }])
})
