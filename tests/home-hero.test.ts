import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { reactive } from 'vue'
import { loadRuntime, pageScript } from './support/page-runtime.ts'
import type { HomeHero } from '../src/api/events.ts'

const hero: HomeHero = {
  version: 7,
  image_url: '/api/v1/home/banner-assets/synthetic',
  kicker: '测试引导语',
  title: '测试主标题',
  subtitle: '测试副标题',
}

test('固定首图仅接收完整自定义版本，缺字段、旧接口和默认配置使用包内图文', async () => {
  let payload: unknown
  const api = await loadRuntime(
    readFileSync(new URL('../src/api/events.ts', import.meta.url), 'utf8'),
    {
      request: async (input: Record<string, unknown>) => {
        assert.deepEqual(input, { url: '/home/hero', publicRead: true, silent: true })
        return payload
      },
    },
  )
  payload = { ...hero, mode: 'custom' }
  assert.deepEqual(await api.getHomeHero(), hero)
  const crop = { x: 75, y: 25, scale: 2 }
  payload = { ...hero, mode: 'custom', crop }
  assert.deepEqual(await api.getHomeHero(), { ...hero, crop })
  payload = { ...hero, mode: 'custom', crop: { ...crop, scale: 4 } }
  assert.deepEqual(await api.getHomeHero(), hero)
  for (payload of [
    { ...hero, mode: 'default' },
    { ...hero, mode: 'custom', image_url: '/api/v1/admin/home/banner-asset-images/synthetic' },
    { ...hero, mode: 'custom', title: ' ' },
    { ...hero, mode: 'custom', version: 0 },
    null,
  ])
    assert.equal(await api.getHomeHero(), null)
})

test('固定首图只在本次图片就绪后切换图文，加载失败恢复默认并可重试同版本', async () => {
  const props = reactive<{ custom: (HomeHero & { loadId: number }) | null }>({
    custom: { ...hero, loadId: 1 },
  })
  const view = await loadRuntime(
    pageScript(new URL('../src/components/HomeHero.vue', import.meta.url)) +
      '\nexport { customVisible, ready, unavailable }',
    {
      defineProps: () => props,
      communityImageUrl: (url: string) => url,
      getCurrentInstance: () => null,
      onMounted: () => {},
      onUnmounted: () => {},
    },
  )
  const event = (loadId: number) => ({ currentTarget: { dataset: { loadId: String(loadId) } } })
  assert.equal(view.customVisible.value, false)
  view.ready(event(1))
  assert.equal(view.customVisible.value, true)
  props.custom = { ...hero, loadId: 2, version: 8 }
  view.ready(event(1))
  view.unavailable(event(1))
  assert.equal(view.customVisible.value, false)
  view.unavailable(event(2))
  view.ready(event(2))
  assert.equal(view.customVisible.value, false)
  props.custom = { ...hero, loadId: 3, version: 8 }
  view.ready(event(3))
  assert.equal(view.customVisible.value, true)
  props.custom = null
  assert.equal(view.customVisible.value, false)
})

test('取景以画框与原图尺寸计算，改变宽度后保留选定的焦点和缩放', async () => {
  const props = reactive({
    custom: { ...hero, loadId: 1, crop: { x: 75, y: 25, scale: 2 } },
  })
  let frame = { width: 320, height: 160 }
  let resize = () => {}
  const query = {
    in: () => query,
    select: () => query,
    boundingClientRect(callback: (box: typeof frame) => void) {
      return { exec: () => callback(frame) }
    },
  }
  const view = await loadRuntime(
    pageScript(new URL('../src/components/HomeHero.vue', import.meta.url)) +
      '\nexport { customImages, customVisible, ready }',
    {
      defineProps: () => props,
      communityImageUrl: (url: string) => url,
      getCurrentInstance: () => ({ proxy: {} }),
      onMounted: (mount: () => void) => mount(),
      onUnmounted: () => {},
      uni: {
        createSelectorQuery: () => query,
        onWindowResize: (measure: () => void) => (resize = measure),
      },
    },
  )
  view.ready({ currentTarget: { dataset: { loadId: 1 } }, detail: { width: 640, height: 320 } })
  assert.equal(view.customVisible.value, true)
  assert.equal(view.customImages.value[0].style, 'width:640px;height:320px;left:-240px;top:-40px')
  frame = { width: 390, height: 170 }
  resize()
  assert.equal(view.customImages.value[0].style, 'width:780px;height:390px;left:-292.5px;top:-55px')
})

test('运营轮播与固定首图独立失效，迟到响应不覆盖新图，跳转结束释放轮播', async () => {
  let bannerFailure = false
  let visitFailure = false
  let finishOldHero: (value: HomeHero) => void = () => {}
  let finishVisit: () => void = () => {}
  let request = 0
  const notices: unknown[] = []
  const route = { id: 'ok', version: 3, target: { kind: 'event', event_id: 'event' } }
  const view = await loadRuntime(
    pageScript(new URL('../src/components/HomeBanners.vue', import.meta.url)) +
      '\nexport { hero, activeRows, show, refresh, opening, visit }',
    {
      defineProps: () => ({ boxLayout: true }),
      config: { useMock: false },
      onUnmounted: () => {},
      RequestError: class extends Error {},
      session: { getEpoch: () => 1 },
      uni: { $emit: (...args: unknown[]) => notices.push(args) },
      communityImageUrl: (url: string) => (url.startsWith('/api/v1/') ? url : ''),
      getHomeBanners: async () => {
        if (bannerFailure) throw new Error('不可用')
        return {
          items: [
            { ...route, id: 'ok', image_url: hero.image_url },
            { ...route, id: 'invalid', image_url: 'invalid' },
          ],
        }
      },
      getHomeHero: async () => {
        request++
        if (request === 1) return new Promise<HomeHero>((resolve) => (finishOldHero = resolve))
        if (request === 3) throw new Error('旧服务没有首图配置')
        return { ...hero, version: 8 }
      },
      getHomeBanner: async () => route,
      openBannerTarget: async () => {
        if (visitFailure) throw new Error('无法打开活动')
        await new Promise<void>((resolve) => (finishVisit = resolve))
      },
    },
  )
  const old = view.show()
  bannerFailure = true
  await view.refresh()
  assert.equal(view.hero.value.version, 8)
  assert.deepEqual(view.activeRows.value, [])
  finishOldHero(hero)
  await old
  assert.equal(view.hero.value.version, 8)
  bannerFailure = false
  await view.refresh()
  assert.equal(view.hero.value, null)
  assert.equal(view.activeRows.value.length, 1)
  const visiting = view.visit(view.activeRows.value[0])
  await Promise.resolve()
  assert.equal(view.opening.value, true)
  finishVisit()
  await visiting
  assert.equal(view.opening.value, false)
  visitFailure = true
  await view.visit(view.activeRows.value[0])
  assert.equal(view.opening.value, false)
  assert.equal(notices.length, 1)
})

test('轮播所见版本和目标变化、下线或坏图时，旧卡只刷新并提示重选', async () => {
  const banner = {
    id: 'synthetic-banner',
    version: 2,
    target: { kind: 'event', event_id: 'synthetic-event' },
    image_url: hero.image_url,
  }
  class RequestError extends Error {
    statusCode = 404
  }
  let fresh: unknown
  let listed: unknown[] = [banner]
  let listReads = 0
  const notices: unknown[] = []
  const visits: unknown[] = []
  const view = await loadRuntime(
    pageScript(new URL('../src/components/HomeBanners.vue', import.meta.url)) +
      '\nexport { activeRows, show, opening, visit, failed }',
    {
      defineProps: () => ({ boxLayout: true }),
      config: { useMock: false },
      onUnmounted: () => {},
      RequestError,
      session: { getEpoch: () => 1 },
      uni: { $emit: (name: string, message: unknown) => notices.push({ name, message }) },
      communityImageUrl: (url: string) => url,
      getHomeBanners: async () => {
        listReads++
        return { items: listed }
      },
      getHomeHero: async () => null,
      getHomeBanner: async () => {
        if (fresh instanceof Error) throw fresh
        return fresh
      },
      openBannerTarget: async (target: unknown) => visits.push(target),
    },
  )
  for (fresh of [
    { ...banner, version: 3 },
    { ...banner, target: { kind: 'article', article_url: 'https://mp.weixin.qq.com/s/example' } },
    { ...banner, target: { kind: 'event', event_id: 'other-event' } },
    { ...banner, version: undefined },
    { ...banner, target: { kind: 'profile' } },
    new RequestError(),
  ]) {
    await view.show()
    const previous = listReads
    await view.visit(view.activeRows.value[0])
    assert.equal(listReads, previous + 1)
    assert.equal(view.opening.value, false)
  }
  assert.equal(notices.length, 6)
  assert.equal(visits.length, 0)
  const bad = view.activeRows.value[0]
  view.failed(bad)
  assert.equal(view.activeRows.value.length, 0)
  await view.visit(bad)
  assert.equal(visits.length, 0)
  listed = [{ ...banner, version: 3 }]
  fresh = listed[0]
  await view.show()
  view.failed(bad)
  await view.visit(view.activeRows.value[0])
  assert.deepEqual(visits, [banner.target])
})

test('首页隐藏后旧点击完成和拒绝均不跳转、不报错，也不释放新点击', async () => {
  const banner = {
    id: 'synthetic-banner',
    version: 1,
    target: { kind: 'profile', original_id: 'gh_synthetic' },
    image_url: hero.image_url,
  }
  const requests: { resolve: (value: unknown) => void; reject: (failure: Error) => void }[] = []
  const notices: unknown[] = []
  const visits: unknown[] = []
  const view = await loadRuntime(
    pageScript(new URL('../src/components/HomeBanners.vue', import.meta.url)) +
      '\nexport { activeRows, show, hide, opening, visit }',
    {
      defineProps: () => ({ boxLayout: true }),
      config: { useMock: false },
      onUnmounted: () => {},
      RequestError: class extends Error {},
      session: { getEpoch: () => 1 },
      uni: { $emit: (...args: unknown[]) => notices.push(args) },
      communityImageUrl: (url: string) => url,
      getHomeBanners: async () => ({ items: [banner] }),
      getHomeHero: async () => null,
      getHomeBanner: () => new Promise((resolve, reject) => requests.push({ resolve, reject })),
      openBannerTarget: async (target: unknown) => visits.push(target),
    },
  )
  for (const abandon of [
    () => requests.at(-2)!.resolve(banner),
    () => requests.at(-2)!.reject(new Error('旧请求失效')),
  ]) {
    await view.show()
    const prior = view.visit(view.activeRows.value[0])
    view.hide()
    assert.equal(view.opening.value, false)
    await view.show()
    const current = view.visit(view.activeRows.value[0])
    const previous = visits.length
    abandon()
    await prior
    assert.equal(view.opening.value, true)
    assert.equal(visits.length, previous)
    assert.equal(notices.length, 0)
    requests.at(-1)!.resolve(banner)
    await current
    assert.equal(view.opening.value, false)
    assert.equal(visits.length, previous + 1)
  }
})

test('列表一开始刷新就使旧点击失效，旧响应不解锁新点击或补发重选提示', async () => {
  const a = {
    id: 'synthetic-banner',
    version: 1,
    target: { kind: 'event', event_id: 'first-event' },
    image_url: hero.image_url,
  }
  const b = { ...a, version: 2, target: { ...a.target, event_id: 'second-event' } }
  type Deferred<T> = { resolve: (result: T) => void; reject: (reason: Error) => void }
  const lists: Deferred<{ items: (typeof a)[] }>[] = []
  const details: Deferred<typeof a>[] = []
  const notices: unknown[] = []
  const visits: unknown[] = []
  const view = await loadRuntime(
    pageScript(new URL('../src/components/HomeBanners.vue', import.meta.url)) +
      '\nexport { activeRows, show, refresh, opening, visit }',
    {
      defineProps: () => ({ boxLayout: true }),
      config: { useMock: false },
      onUnmounted: () => {},
      RequestError: class extends Error {},
      session: { getEpoch: () => 1 },
      uni: { $emit: (...args: unknown[]) => notices.push(args) },
      communityImageUrl: (url: string) => url,
      getHomeBanners: () => new Promise((resolve, reject) => lists.push({ resolve, reject })),
      getHomeHero: async () => null,
      getHomeBanner: () => new Promise((resolve, reject) => details.push({ resolve, reject })),
      openBannerTarget: async (target: unknown) => visits.push(target),
    },
  )
  const initial = view.show()
  lists.at(-1)!.resolve({ items: [a] })
  await initial
  const first = view.visit(view.activeRows.value[0])
  const newer = view.refresh()
  assert.equal(view.opening.value, false)
  await view.visit(view.activeRows.value[0])
  assert.equal(details.length, 1)
  details.at(-1)!.resolve(a)
  await first
  assert.deepEqual(visits, [])
  assert.deepEqual(notices, [])
  lists.at(-1)!.resolve({ items: [b] })
  await newer

  const stale = view.visit(view.activeRows.value[0])
  const staleDetail = details.at(-1)!
  const refreshed = view.refresh()
  lists.at(-1)!.resolve({ items: [b] })
  await refreshed
  const current = view.visit(view.activeRows.value[0])
  staleDetail.reject(new Error('旧请求失败'))
  await stale
  assert.equal(view.opening.value, true)
  assert.deepEqual(notices, [])
  details.at(-1)!.resolve(b)
  await current
  assert.deepEqual(visits, [b.target])

  const changed = view.visit(view.activeRows.value[0])
  details.at(-1)!.resolve(a)
  await Promise.resolve()
  const changedRead = lists.at(-1)!
  const latest = view.refresh()
  changedRead.resolve({ items: [a] })
  await changed
  assert.deepEqual(notices, [])
  lists.at(-1)!.reject(new Error('列表请求不可用'))
  await latest
  assert.deepEqual(view.activeRows.value, [])
  assert.equal(view.opening.value, false)
})
