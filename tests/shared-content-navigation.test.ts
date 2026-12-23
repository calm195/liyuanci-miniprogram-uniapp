import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { mainNavigation } from '../src/utils/navigation.ts'
import { nativeShareQuery, sharePage } from '../src/utils/share.ts'
import { loadRuntime } from './support/page-runtime.ts'

test('三类分享重建首页回退栈，连续分享打开最新目标，单页和同栈恢复跳过', async () => {
  const id = '01234567-89ab-cdef-0123-456789abcdef'
  const home = mainNavigation[0].url
  let pages = [{ route: 'pages/whispers/detail' }]
  let scene = 1007
  let category = ''
  let rejectHome = false
  let holdHome = false
  let failHome: (() => void) | undefined
  let rejectDetail = false
  let rejectList = false
  const calls: string[] = []
  const notices: string[] = []
  const scheduled: (() => void)[] = []
  let confirmRetry: ((options: { confirm: boolean }) => void) | undefined

  const runtime = await loadRuntime(
    readFileSync(new URL('../src/utils/shared-content-navigation.ts', import.meta.url), 'utf8'),
    {
      mainNavigation,
      nativeShareQuery,
      sharePage,
      openMainPage: async (path: string) => calls.push(path),
      getCurrentPages: () => pages,
      wx: { getApiCategory: () => category },
      setTimeout: (fn: () => void) => scheduled.push(fn),
      uni: {
        getEnterOptionsSync: () => ({ scene }),
        reLaunch: (opts: UniNamespace.ReLaunchOptions) => {
          calls.push(String(opts.url))
          if (holdHome) failHome = () => opts.fail?.({})
          else if (rejectHome) opts.fail?.({})
          else {
            pages = [{ route: home.slice(1) }]
            opts.success?.({})
          }
        },
        navigateTo: (opts: UniNamespace.NavigateToOptions) => {
          calls.push(String(opts.url))
          if (rejectDetail) opts.fail?.({ errMsg: '合成导航失败' })
          else pages.push({ route: String(opts.url).split('?')[0]!.slice(1) })
        },
        redirectTo: async ({ url }: { url: string }) => {
          if (rejectList) throw new Error('合成列表跳转失败')
          calls.push(url)
        },
        showModal: ({ success }: { success: typeof confirmRetry }) => (confirmRetry = success),
        $emit: (_event: string, notice: { message: string }) => notices.push(notice.message),
      },
    },
  )

  const wish = runtime.sharedContentPath('wish', id)
  const story = runtime.sharedContentPath('story', '', id)
  const whisper = runtime.sharedContentPath('whisper', id)
  assert.equal(wish, `/pages/wish-detail/index?${nativeShareQuery(id)}`)
  assert.equal(story, `/pages/stories/index?ref=${id}`)
  assert.equal(whisper, `/pages/whispers/detail?${nativeShareQuery(id)}`)
  assert.equal(runtime.sharedContentPath('story', '', ''), '/pages/stories/index?ref=invalid')

  for (const detail of [wish, story, whisper]) {
    pages = [{ route: 'pages/profile/index' }, { route: detail.split('?')[0].slice(1) }]
    assert.equal(await runtime.prepareSharedContentBackStack(detail), true)
    scheduled.shift()?.()
    assert.equal(await runtime.prepareSharedContentBackStack(detail), false)
    assert.deepEqual(calls.splice(0), [home, detail])
  }

  pages = [{ route: 'pages/whispers/detail' }]
  scene = 1154
  assert.equal(await runtime.prepareSharedContentBackStack(whisper), false)
  await runtime.openSharedContentDestination('home')
  assert.deepEqual(calls, [])
  category = 'browseOnly'
  scene = 1155
  assert.equal(await runtime.prepareSharedContentBackStack(story), false)
  category = 'default'
  assert.equal(await runtime.prepareSharedContentBackStack(story), true)
  assert.equal(await runtime.prepareSharedContentBackStack(whisper), true)
  scheduled.shift()?.()
  assert.deepEqual(calls.splice(0), [home, whisper])

  pages = [{ route: 'pages/whispers/detail' }]
  rejectHome = true
  assert.equal(await runtime.prepareSharedContentBackStack(whisper), false)
  assert.equal(scheduled.length, 0)
  assert.equal(notices.length, 1)
  assert.deepEqual(calls.splice(0), [home])

  rejectHome = false
  holdHome = true
  const first = runtime.prepareSharedContentBackStack(whisper)
  const second = runtime.prepareSharedContentBackStack(story)
  failHome?.()
  assert.deepEqual(await Promise.all([first, second]), [false, false])
  assert.deepEqual(calls.splice(0), [home])

  holdHome = false
  rejectDetail = true
  assert.equal(await runtime.prepareSharedContentBackStack(wish), true)
  scheduled.shift()?.()
  assert.deepEqual(calls.splice(0), [home, wish])
  rejectDetail = false
  confirmRetry?.({ confirm: true })
  assert.deepEqual(calls.splice(0), [wish])

  for (const destination of ['wish', 'story', 'whisper', 'home'])
    await runtime.openSharedContentDestination(destination)
  assert.deepEqual(calls, [
    '/pages/wishes/index',
    '/pages/stories/index',
    '/pages/whispers/index',
    home,
  ])
  rejectList = true
  await runtime.openSharedContentDestination('story')
  assert.equal(notices.at(-1), '页面跳转失败，请重试。')
})

test('旧期次筛选只在切换心愿池后消费一次，失败清除意图', async () => {
  let failed = false
  const router = await loadRuntime(
    readFileSync(new URL('../src/utils/navigation.ts', import.meta.url), 'utf8'),
    {
      uni: {
        switchTab: (input: { url: string; success: () => void; fail: () => void }) => {
          assert.equal(input.url, '/pages/wishes/index')
          if (failed) input.fail()
          else input.success()
        },
      },
    },
  )
  await router.openBoxPlaza('往期 #1')
  assert.deepEqual(router.takeMainQuery(), { category: 'task_box', event: '往期 #1' })
  assert.equal(router.takeMainQuery(), null)
  await router.openBoxPlaza()
  assert.deepEqual(router.takeMainQuery(), { category: 'task_box' })
  failed = true
  await assert.rejects(router.openBoxPlaza('无效'))
  assert.equal(router.takeMainQuery(), null)
})
