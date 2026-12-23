import { ShareSourceChanged } from '../src/utils/share.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { defaultShare, validShareConfig, shareDirectory } from '../src/utils/share-config.ts'
import { loadRuntime, pageScript, settle } from './support/page-runtime.ts'

type Config = typeof defaultShare
const live: Config = { ...defaultShare, revision: 3, hero: { image_asset_id: 'koi' } }
const pond = '/static/illustrations/pond.jpg'

async function runtime(cached?: unknown) {
  const requests: {
    url: string
    header?: Record<string, string>
    publicRead?: boolean
    auth?: boolean
  }[] = []
  let data: unknown = live
  const saved: unknown[] = []
  const deleted: string[] = []
  let downloads = 0,
    paints = 0
  let readable = true
  let failure = false
  class RequestError extends Error {
    statusCode = 403
  }
  const api = await loadRuntime(
    readFileSync(new URL('../src/api/share.ts', import.meta.url), 'utf8'),
    {
      config: { apiBaseUrl: 'https://example.invalid/api/v1' },
      request: async (o: (typeof requests)[number]) => {
        requests.push(o)
        if (failure) throw new RequestError()
        return data
      },
      RequestError,
      ShareSourceChanged,
      defaultShare,
      validShareConfig,
      shareDirectory,
      setBrandCard: () => {},
      isAllowedApiBaseUrl: () => true,
      paintShareCover: async () => '/cover' + ++paints,
      removeShareImage: (path: string) => deleted.push(path),
      sharePosterEnvironment: () => 'trial',
      uni: {
        getAccountInfoSync: () => ({ miniProgram: { appId: 'fake', envVersion: 'trial' } }),
        getStorageSync: () => cached,
        setStorageSync: (_key: string, value: unknown) => saved.push(value),
        downloadFile: ({ success }: { success: (v: unknown) => void }) =>
          success({ statusCode: 200, tempFilePath: '/tmp/hero' + ++downloads }),
        getImageInfo: ({ success, fail }: { success: () => void; fail: () => void }) =>
          readable ? success() : fail(),
      },
    },
  )
  api.restoreBrand()
  return {
    api,
    requests,
    saved,
    deleted,
    counts: () => [downloads, paints],
    respond: (v: unknown) => {
      data = v
    },
    unreadable: () => {
      readable = false
    },
    forbid: () => {
      failure = true
    },
  }
}

test('品牌隔离预览不联网，拒绝损坏、过期、含身份或隐藏栏目信息的缓存', async () => {
  const now = Date.now()
  const valid = { ...live, hero: { builtin: 'pavilion' } }
  const sections = structuredClone(defaultShare.sections)
  sections[0]!.enabled = false
  for (const cached of [
    { at: now - 86400000, value: valid },
    { at: now, value: live },
    { at: now, value: { ...valid, requires_verification: true } },
    { at: now, value: { ...valid, sections } },
    { at: now, value: { ...valid, slogan: 'https://bad.cn' } },
    {
      at: now,
      value: { ...valid, sections: valid.sections.map((row) => ({ ...row, owner: '不应缓存' })) },
    },
  ]) {
    const t = await runtime(cached)
    assert.equal(t.api.shareSettings.value.revision, 0)
    assert.equal(t.requests.length, 0)
  }
  const t = await runtime({ at: now, value: valid })
  assert.equal(t.api.shareSettings.value.revision, 3)
  assert.equal(t.requests.length, 0)
})

test('主图仅在本次正常运行使用，同版复用，损坏时回退内置图并清理旧图', async () => {
  const t = await runtime()
  await t.api.refreshShareConfig()
  assert.equal(t.api.brandDrawing.value.hero, '/tmp/hero1')
  assert.equal(t.requests[0]?.auth, false)
  assert.deepEqual((t.saved[0] as { value: Config }).value.hero, { builtin: 'pond' })
  await t.api.refreshShareConfig()
  assert.deepEqual(t.counts(), [1, 1])
  t.unreadable()
  t.respond({ ...live, revision: 4 })
  await t.api.refreshShareConfig()
  assert.equal(t.api.brandDrawing.value.hero, pond)
  assert.ok(t.deleted.includes('/tmp/hero1'))
  assert.ok(t.deleted.includes('/tmp/hero2'))
})

test('缓存摘录与在线开关不符时禁止沿用缓存生成，即使发布版本一致', async () => {
  const t = await runtime({
    at: Date.now(),
    value: { ...live, hero: { builtin: 'pond' }, excerpts: { wish: true, story: true } },
  })
  await assert.rejects(t.api.checkSettings('wish', 3), /更新/)
  await settle()
  assert.equal(t.api.shareSettings.value.excerpts.wish, false)
  t.respond({ ...live, revision: 4, posters: { ...live.posters, box: false } })
  await assert.rejects(t.api.checkSettings('box', 3), /关闭/)
  await settle()
  assert.equal(t.api.shareSettings.value.posters.wish, true)
})

test('各取码路径携带当前版本，403 不改成游客重试或跳学生认证', async () => {
  const t = await runtime()
  for (const [path, version, guide] of [
    ['/brand/share-code', undefined, false],
    ['/guides/id/share-code', 7, true],
    ['/whispers/posts/id/share-code', 4, false],
    ['/share-links/ref/code', 9, false],
  ] as const) {
    const response = {
      revision: 3,
      image_base64: 'image',
      [guide ? 'public_revision' : 'content_version']: version,
    }
    t.respond(response)
    assert.equal(await t.api.fetchPosterCode(path, 3, version, guide), 'image')
    assert.deepEqual(t.requests.at(-1)?.header, {
      'X-Share-Config-Revision': '3',
      ...(version ? { 'X-Share-Content-Version': String(version) } : {}),
    })
    assert.equal(t.requests.at(-1)?.url, path + '?env_version=trial')
    assert.ok(!t.requests.at(-1)?.publicRead && t.requests.at(-1)?.auth !== false)
    t.respond({ ...response, revision: 2 })
    await assert.rejects(t.api.fetchPosterCode(path, 3, version, guide), /更新/)
  }
  t.forbid()
  const before = t.requests.length
  await assert.rejects(t.api.fetchPosterCode('/brand/share-code', 3), /当前无法分享/)
  assert.equal(t.requests.length, before + 1)
})

test('攻略允许游客和各种认证状态，撤回、换号和处罚时停止交付', async () => {
  const entry = { id: 'guide', title: '公开标题', category: 'life', public_revision: 2 }
  let epoch = 1
  let fresh = { ...entry }
  const account: { user: null | { verification: string; penalty_notice?: string } } = { user: null }
  const vm = await loadRuntime(
    pageScript(new URL('../src/components/GuideShare.vue', import.meta.url)) +
      '\nexport {getCode,validate}',
    {
      ShareSourceChanged,
      defineProps: () => ({ entry }),
      defineEmits: () => () => {},
      session: { getEpoch: () => epoch },
      useUserStore: () => account,
      shareSettings: { value: live },
      checkSettings: async () => {},
      getGuide: async () => fresh,
      fetchPosterCode: async () => 'code',
    },
  )
  for (const verification of ['', 'pending', 'rejected', 'unverified', 'verified']) {
    account.user = verification ? { verification } : null
    assert.equal(await vm.getCode(), 'code')
  }
  account.user = { verification: 'verified', penalty_notice: '交互受限' }
  await assert.rejects(vm.validate(), /受限/)
  account.user = null
  const validation = vm.validate()
  epoch++
  await assert.rejects(validation, /更新/)
  fresh = { ...entry, public_revision: 3 }
  await assert.rejects(vm.validate(), ShareSourceChanged)
})
