import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { reactive } from 'vue'
import {
  brandFriendShare,
  brandTimelineShare,
  nativeShareQuery,
  ShareSourceChanged,
  sharePage,
  sharePath,
  shareReference,
  shareTitle,
} from '../src/utils/share.ts'
import { defaultShare, validShareConfig, shareDirectory } from '../src/utils/share-config.ts'
import { contentDrawing } from '../src/utils/share-content.ts'
import { isPublicContent, shareCard } from '../src/utils/story.ts'
import { loadRuntime, pageScript } from './support/page-runtime.ts'

const ref = '01234567-89ab-cdef-0123-456789abcdef'

test('小程序码 scene 限制为 32 位十六进制，分享路由只接受对应业务页', () => {
  assert.equal(shareReference({ scene: ref.replace(/-/g, '') }), ref)
  assert.equal(shareReference({ ref }), ref)
  assert.equal(shareReference({ scene: 'bad', ref }), '')
  assert.equal(shareReference({ id: ref }), undefined)
  const path = `/pages/stories/index?ref=${ref}`
  assert.equal(sharePath('story', { ref, miniapp_route: path }), path)
  assert.throws(() => sharePath('wish', { ref, miniapp_route: path }))
  assert.throws(() => sharePath('story', { ref, miniapp_route: path + '&body=extra' }))
})

test('好友和朋友圈分享只使用当前公开投影，失去公开内容或账号资格时立即回退品牌卡片', async () => {
  const account = reactive({
    validated: true,
    user: { id: 'reader', verification: 'verified', penalty_notice: '' },
  })
  const identity = reactive({ epoch: 1, token: 'synthetic' })
  const config = reactive({ useMock: false })
  const state = reactive({ target: { id: ref, title: '公开标题' } as object | null })
  const runtime = await loadRuntime(
    readFileSync(new URL('../src/composables/use-content-share.ts', import.meta.url), 'utf8'),
    {
      useUserStore: () => account,
      config,
      brandFriendShare,
      brandTimelineShare,
      nativeShareQuery,
      session: { getEpoch: () => identity.epoch, getToken: () => identity.token },
      sharePage,
      shareTitle,
    },
  )
  const share = runtime.useContentShare('wish', () => state.target)
  const imageUrl = '/static/share-cover.png'
  assert.deepEqual(share.friendShare(), {
    title: '公开标题',
    imageUrl,
    path: `/pages/wish-detail/index?id=${ref}&shared=1`,
  })
  assert.deepEqual(share.timelineShare(), {
    title: '公开标题',
    imageUrl,
    query: `id=${ref}&shared=1`,
  })
  const brandTitle = '鲤愿池 · 在校园里，遇见同路人'
  function expectBrandCard() {
    assert.equal(share.target.value, null)
    assert.deepEqual(share.friendShare(), {
      title: brandTitle,
      imageUrl,
      path: '/pages/index/index?fromShare=1',
    })
    assert.deepEqual(share.timelineShare(), { title: brandTitle, imageUrl, query: 'brandShare=1' })
  }
  state.target = null
  expectBrandCard()
  state.target = { id: ref, title: '刚刚失去资格的标题' }
  account.validated = false
  expectBrandCard()
  account.validated = true
  for (const state of ['unverified', 'pending', 'rejected', 'verified']) {
    account.user.verification = state
    assert.equal(share.friendShare().path, '/pages/wish-detail/index?id=' + ref + '&shared=1')
    assert.equal(share.timelineShare().query, nativeShareQuery(ref))
  }
  account.user.penalty_notice = '受限'
  expectBrandCard()
  account.user.penalty_notice = ''
  share.cover.value = '/first.png'
  identity.epoch++
  assert.equal(share.friendShare().imageUrl, imageUrl)
  identity.token = ''
  identity.epoch++
  expectBrandCard()
  identity.token = 'synthetic'
  identity.epoch++
  account.user.verification = 'verified'
  config.useMock = true
  expectBrandCard()
})

test('未认证会话复用引用，转发前复核原文、级别和配置', async () => {
  const content = {
    id: ref,
    title: '公开标题',
    body: '公开正文',
    school_related: false,
    content_version: 2,
  }
  let n = 0
  const page = await loadRuntime(
    pageScript(new URL('../src/components/ShareActions.vue', import.meta.url)) +
      '\nexport {getCode,validate,item,path}',
    {
      defineProps: () => ({ kind: 'story', content, open: true }),
      defineEmits: () => () => {},
      useUserStore: () => ({ validated: true, user: { verification: 'unverified' } }),
      session: { getToken: () => 'session', getEpoch: () => 1 },
      createShare: async () => {
        n++
        return { ref, miniapp_route: '/pages/stories/index?ref=' + ref }
      },
      resolveShare: async () => ({
        target_kind: 'story',
        target: { ...content, body: '公开正文' },
      }),
      checkSettings: async () => {},
      brandArt: { value: {} },
      shareSettings: { value: { revision: 6, excerpts: { story: true } } },
      ShareSourceChanged,
      sharePath,
      contentDrawing,
      isPublicContent,
      fetchPosterCode: async (url: string, v: number, c: number) => {
        assert.deepEqual([url, v, c], ['/share-links/' + ref + '/code', 6, 2])
        return 'code'
      },
    },
  )
  assert.equal(await page.getCode(), 'code')
  assert.equal(await page.getCode(), 'code')
  assert.equal(n, 1)
  assert.equal(page.path.value, '/pages/stories/index?ref=' + ref)
  assert.equal(page.item.value.excerpt, '公开正文')
  content.body = '过期投影'
  await assert.rejects(page.validate(), ShareSourceChanged)
})

test('任务盒分享只带公开题目和开盒时间，不带卡面、任务正文或本人定位', () => {
  const projection = {
    id: ref,
    title: '秋日计划',
    task_box_event_id: 'event',
    task_box_opens_at: '2026-12-31T16:00:00Z',
    task_box_phase: 'collecting',
    body: '保密的内容',
    card_kinds: ['学习'],
    author: { nickname: '测试昵称' },
  }
  const title = shareTitle('wish', projection as never)
  assert.equal(title, '来挂一张任务卡 · 秋日计划')
  assert.deepEqual(
    shareCard({ target_kind: 'wish', target: projection as never, grade_label: '年级' }).tags,
    ['任务盒'],
  )
  const current = { ...projection, task_box_category: ' 秋季运动会 ' }
  assert.deepEqual(shareCard({ target_kind: 'wish', target: current as never }).tags, [
    '秋季运动会',
  ])
  assert.equal(nativeShareQuery(ref), 'id=' + ref + '&shared=1')
})

test('公开配置严格限制栏目、图片标识和开关，隐藏栏目不展示', () => {
  assert.ok(validShareConfig(defaultShare))
  const copy = structuredClone(defaultShare)
  copy.sections.reverse()
  copy.sections[1]!.enabled = false
  delete copy.sections[1]!.description
  assert.ok(validShareConfig(copy))
  assert.equal(shareDirectory(copy).length, 3)
  assert.equal(shareDirectory(copy)[0]?.key, 'story')
  for (const id of ['koi', 'pavilion', 'home-hero-original', ref])
    assert.ok(validShareConfig({ ...copy, hero: { image_asset_id: id } }))
  for (const broken of [
    { hero: { image_asset_id: 'https://example.com/evil.png' } },
    { schema: 2 },
    { posters: { brand: true } },
    { sections: [...copy.sections, copy.sections[0]] },
    { native_title: '字'.repeat(33) },
  ])
    assert.equal(validShareConfig({ ...copy, ...broken }), false)
})
test('海报仅在允许的场景显示摘录，任务卡与作者资料永不入画', () => {
  const item = {
    id: ref,
    title: '试一试',
    content_version: 1,
    body: '公开正文',
    school_related: false,
    notice_codes: [],
    notice_text: '',
    reward_method: 'sincere_thanks' as const,
  }
  assert.equal(contentDrawing('wish', item, false).reward, '一句真诚感谢')
  assert.equal(contentDrawing('story', item, true).excerpt, item.body)
  assert.equal(contentDrawing('wish', item, false).excerpt, '')
  for (const task_box_phase of ['collecting', 'paused', 'open', 'closed'] as const) {
    const box = contentDrawing(
      'wish',
      {
        ...item,
        task_box_event_id: ref,
        task_box_phase,
        task_box_opens_at: '2026-12-31T16:00:00Z',
      },
      true,
    )
    assert.equal(box.kind, 'box')
    assert.equal(JSON.stringify(box).includes(item.body), false)
    assert.equal(
      box.invite,
      task_box_phase === 'collecting'
        ? '来挂一张任务卡'
        : task_box_phase === 'paused'
          ? '一起等开盒'
          : '来看看任务卡',
    )
  }
})
