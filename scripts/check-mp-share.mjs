import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { log } from 'node:console'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { argv, env, execArgv, execPath } from 'node:process'
import { setImmediate } from 'node:timers/promises'
import { URL } from 'node:url'
import { baseParse } from '@vue/compiler-core'
import { weixinReleaseApi } from './weixin-release.mts'

const version = argv[2] ?? 'release'
const apiByVersion = new Map([
  ['release', weixinReleaseApi.release],
  ['trial', weixinReleaseApi.preview],
  ['develop', weixinReleaseApi.preview],
  ['unknown', ''],
  ['missing', ''],
  ['throws', ''],
])
assert.ok(apiByVersion.has(version), `未知的微信产物校验场景 ${version}`)
const apiBaseUrl = apiByVersion.get(version)
const build = createRequire(
  env.UNI_OUTPUT_DIR
    ? resolve(env.UNI_OUTPUT_DIR, 'app.js')
    : new URL('../dist/build/mp-weixin/app.js', import.meta.url),
)
const manifest = build('./app.json')
const project = build('./project.config.json')
assert.equal(project.setting.urlCheck, true, '微信制品必须校验合法域名')
const sourceManifest = JSON.parse(
  readFileSync(new URL('../src/manifest.json', import.meta.url), 'utf8'),
)
assert.equal(project.appid, sourceManifest['mp-weixin'].appid, '微信制品 AppID 与源码清单不一致')
function registeredRoutes(config, pathOf) {
  return [
    ...config.pages.map(pathOf),
    ...(config.subPackages ?? config.subpackages ?? []).flatMap(({ root, pages }) =>
      pages.map((page) => `${root}/${pathOf(page)}`),
    ),
  ]
}
const routes = registeredRoutes(manifest, (path) => path)
const sourcePages = JSON.parse(readFileSync(new URL('../src/pages.json', import.meta.url), 'utf8'))
assert.deepEqual(
  routes,
  registeredRoutes(sourcePages, (page) => page.path),
  '微信构建产物必须包含所有注册页面',
)
const card = { title: '鲤愿池 · 在校园里，遇见同路人', imageUrl: '/static/share-cover.png' }
const cover = readFileSync(build.resolve(`.${card.imageUrl}`))
assert.equal(cover.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', '分享封面必须是 PNG 图片')
assert.equal(cover.subarray(12, 16).toString(), 'IHDR')
assert.ok(cover.readUInt32BE(16) > 0 && cover.readUInt32BE(20) > 0, '分享封面宽高必须有效')
assert.equal(cover.subarray(-8, -4).toString(), 'IEND', '分享封面数据不完整')
assert.deepEqual(
  cover,
  readFileSync(new URL(`../src${card.imageUrl}`, import.meta.url)),
  '微信产物应保留原始封面',
)
assert.ok(routes.length > 0, '微信构建产物应包含页面')

// 仅模拟微信宿主。真实的 uni-app 运行时、应用混入、页面注册与分享回调均使用构建产物。
let app
let registration
let currentPage
let requests = 0
let pageTitle
let shareMenus
let whisperFeed
let guideDetail
let guideReadUrl
let guideReadHeaders
const sessionReads = []
const uploads = []
const downloads = []
const storedTokens = new Map([
  [`liyuanci:session:${weixinReleaseApi.release}`, 'local-release-session'],
  [`liyuanci:session:${weixinReleaseApi.preview}`, 'local-preview-session'],
])
const guideImageId = '01234567-89ab-cdef-0123-456789abcdef'
const runtimeErrors = []
globalThis.wx = {
  getLaunchOptionsSync: () => ({}),
  getSystemInfoSync: () => ({}),
  getAppBaseInfo: () => ({}),
  getAccountInfoSync() {
    if (version === 'throws') throw new Error('微信宿主暂不可用')
    return { miniProgram: { envVersion: version } }
  },
  getStorageSync(key) {
    if (key.startsWith('liyuanci:session:')) sessionReads.push(key)
    return storedTokens.get(key) ?? ''
  },
  setStorageSync() {},
  removeStorageSync() {},
  setStorage() {},
  setNavigationBarColor() {},
  showShareMenu({ menus }) {
    shareMenus = menus
  },
  setNavigationBarTitle({ title }) {
    pageTitle = title
  },
  request(options) {
    requests++
    if (whisperFeed && options.url === `${apiBaseUrl}/whispers/posts`) {
      options.success({
        statusCode: 200,
        data: { code: 0, request_id: 'local', data: whisperFeed },
      })
      return
    }
    if (guideDetail && options.url.endsWith(`/guides/${guideDetail.id}`)) {
      guideReadUrl = options.url
      guideReadHeaders = options.header
      options.success({
        statusCode: 200,
        data: { code: 0, request_id: 'local', data: guideDetail },
      })
      return
    }
    options.fail?.({ errMsg: '构建验收使用离线环境' })
  },
  uploadFile(options) {
    uploads.push({ url: options.url, authorization: options.header?.Authorization })
    options.success({
      statusCode: 200,
      data: JSON.stringify({ code: 0, request_id: 'local', data: { id: guideImageId } }),
    })
  },
  downloadFile(options) {
    downloads.push({ url: options.url, authorization: options.header?.Authorization })
    options.success({ statusCode: 200, tempFilePath: 'wxfile://route-check.jpg' })
  },
}
if (version === 'missing') delete globalThis.wx.getAccountInfoSync
globalThis.App = (options) => (app = options)
globalThis.Page = globalThis.Component = (options) => (registration = options)
globalThis.getApp = () => app
globalThis.getCurrentPages = () => (currentPage ? [currentPage] : [])

async function verifyReleaseRouting() {
  const { config } = build('./config/index.js')
  const { session } = build('./utils/session.js')
  const { getGuide, uploadGuideImage } = build('./api/guides.js')
  const { downloadGuideImage } = build('./utils/guide-images.js')
  const { sharePosterEnvironment } = build('./utils/share-poster.js')
  const key = `liyuanci:session:${apiBaseUrl}`
  const authorization = `Bearer ${storedTokens.get(key)}`
  assert.equal(config.apiBaseUrl, apiBaseUrl, `${version} 的 API 地址不正确`)
  assert.equal(config.isDev, false, '微信制品必须使用生产模式')
  assert.equal(config.useMock, false, '微信制品必须关闭合成模式')
  assert.deepEqual(sessionReads, [key], `${version} 只能恢复对应环境的会话`)
  assert.equal(sharePosterEnvironment(), version, '小程序码必须使用微信原始版本值')

  guideDetail = { id: guideImageId }
  await getGuide(guideDetail.id)
  assert.equal(guideReadUrl, `${apiBaseUrl}/guides/${guideDetail.id}`)
  assert.equal(guideReadHeaders.Authorization, authorization)
  assert.deepEqual(await uploadGuideImage('wxfile://local-guide.jpg', 'local-route-check'), {
    id: guideImageId,
  })
  const thumbnail = {
    id: guideImageId,
    thumbnail_url: `/api/v1/guide-images/${guideImageId}/thumbnail`,
  }
  assert.equal(
    await downloadGuideImage(thumbnail, 'thumbnail', { kind: 'owner' }, [guideImageId]),
    'wxfile://route-check.jpg',
  )
  assert.deepEqual(uploads, [{ url: `${apiBaseUrl}/guide-images`, authorization }])
  assert.deepEqual(downloads, [
    { url: `${apiBaseUrl}/guide-images/${guideImageId}/thumbnail`, authorization },
  ])
  guideDetail = guideReadUrl = guideReadHeaders = undefined
  session.clear()
}

function mountPage(route) {
  currentPage = {
    route,
    properties: {},
    data: {},
    setData(update, done) {
      Object.assign(this.data, update)
      done?.()
    },
    triggerEvent() {},
    selectAllComponents: () => [],
  }
  registration.lifetimes.attached.call(currentPage)
}

function verifyWxml(route) {
  const template = readFileSync(build.resolve(`./${route}.wxml`), 'utf8')
  if (
    [
      'pages/wish-detail/index',
      'pages/stories/index',
      'pages/whispers/detail',
      'pages/guides/detail',
    ].includes(route)
  ) {
    assert.doesNotMatch(template, /shared-content-navigation|查看评论/, '详情不再提供重复跳转')
  }
  const component = (name) => readFileSync(build.resolve('./components/' + name + '.wxml'), 'utf8')
  if (route === 'pages/wish-detail/index') {
    assert.match(template, /<button\b[^>]*\bshare-action\b[^>]*\bbindtap=/, '普通心愿保留分享工具')
    assert.match(template, /<task-box-article\b[^>]*\bbindshare=/, '任务盒接入心愿分享')
    const article = component('TaskBoxArticle')
    assert.match(article, /<task-box-summary\b[^>]*\bbindshare=/, '空盒引导连接分享')
    assert.match(
      component('TaskBoxSummary'),
      /role="button"[^>]*\bbindtap=[^>]*>[^<]*<view[^>]*>分享/,
    )
    assert.match(article, /<button\b[^>]*\btool share\b[^>]*\bbindtap=/, '任务盒保留分享工具')
    assert.match(template, /<share-actions\b/)
  }
  if (route === 'pages/stories/index') {
    assert.match(template, /<story-wall\b[^>]*\bbindshare=/)
    assert.match(template, /<story-wall\b[^>]*\bbindmore=/)
    assert.match(component('StoryWall'), /story-more[\s\S]*story-share/)
    assert.match(template, /举报此内容[\s\S]*屏蔽发布者/)
    assert.match(
      component('StoryWall'),
      /<button\b[^>]*\bstory-share\b[^>]*\bbindtap=[^>]*>\s*<app-icon\b[^>]*\/>\s*分享故事/,
    )
    assert.match(template, /<share-actions\b/)
  }
  if (route === 'pages/whispers/index') {
    assert.match(component('WhisperFeedCard'), /<button\b[^>]*open-type="share"[^>]*data-post-id=/)
  }
  if (route === 'pages/whispers/detail') {
    assert.match(template, /<share-panel\b/, '悄悄话应接入分享面板')
    assert.doesNotMatch(template, /朋友圈卡片|share-preview-image/, '悄悄话已移除独立朋友圈卡片')
  }
  if (route === 'pages/guides/detail') {
    assert.match(template, /<guide-share\b/, '攻略应接入分享组件')
    assert.match(
      readFileSync(build.resolve('./components/GuideShare.wxml'), 'utf8'),
      /<share-panel\b/,
    )
  }
  if (
    route === 'pages/share/index' ||
    route === 'pages/whispers/detail' ||
    route === 'pages/guides/detail'
  ) {
    const panel = readFileSync(build.resolve('./components/SharePanel.wxml'), 'utf8')
    assert.match(panel, /<button[^>]+open-type="share"/, '保留原生分享按钮')
    assert.match(panel, /生成分享海报/)
    assert.match(panel, /转发图片/)
  }
  if (route === 'pages/guides/detail') {
    assert.doesNotMatch(template, /热度|total_heat/, '攻略详情不应展示热度')
  }
  const views = baseParse(template).children
  const conditions = views.map(
    (view) => view.props?.find((prop) => prop.name === 'wx:if')?.value?.content,
  )
  assert.deepEqual(
    conditions,
    ["{{shareView === 'brand'}}", "{{shareView === 'page'}}"],
    `${route} 必须在微信模板上隔离品牌和业务视图`,
  )
  assert.deepEqual(
    views[0].children.map((child) => child.tag),
    ['brand-share-preview'],
    `${route} 品牌视图只应挂载品牌预览`,
  )
  assert.ok(views[1].children.length, `${route} 应保留原业务视图`)
}

function verifyBrandCard(methods, route) {
  const event = { from: 'menu' }
  assert.deepEqual(
    methods.onShareAppMessage.call(currentPage, event),
    { ...card, path: '/pages/index/index?fromShare=1' },
    `${route} 的默认好友卡片应使用品牌首页`,
  )
  assert.deepEqual(
    methods.onShareTimeline.call(currentPage, event),
    { ...card, query: 'brandShare=1' },
    `${route} 的默认朋友圈卡片应只带品牌预览参数`,
  )
}

async function verifyStoryShare(route) {
  const user = build('./stores/user.js').useUserStore()
  const story = {
    id: '01234567-89ab-cdef-0123-456789abcdef',
    title: '已经公开的还愿故事',
    content_version: 3,
  }
  const { session } = build('./utils/session.js')
  session.setToken('local-share-fixture')
  user.$patch({ validated: true, user: { id: 'reader', verification: 'unverified' } })
  mountPage(route)
  const { methods, lifetimes } = registration
  try {
    methods.onLoad.call(currentPage, { id: story.id })
    await setImmediate()
    // 通过编译后的原生事件绑定，将故事墙组件给出的公开投影传给实际页面。
    const wxml = readFileSync(build.resolve(`./${route}.wxml`), 'utf8')
    const binding = /<story-wall\b[^>]*\bbindshareContent="{{(\w+)}}"/.exec(wxml)
    assert.ok(binding, '故事墙应连接公开故事变更事件')
    const notify = currentPage[currentPage.data[binding[1]]]
    notify({ type: 'shareContent', detail: { __args__: [story] } })
    const query = `id=${story.id}&shared=1`
    const contentCard = { title: story.title, imageUrl: card.imageUrl }
    for (const verification of ['unverified', 'pending', 'rejected', 'verified']) {
      user.$patch({ user: { verification } })
      assert.deepEqual(
        methods.onShareAppMessage.call(currentPage, { from: 'button' }),
        {
          ...contentCard,
          path: `/${route}?${query}`,
        },
        '公开故事应覆盖默认好友卡片',
      )
      assert.deepEqual(
        methods.onShareTimeline.call(currentPage),
        { ...contentCard, query },
        '公开故事应覆盖默认朋友圈卡片',
      )
    }
    user.$patch({ user: { penalty_notice: '账号受限' } })
    verifyBrandCard(methods, route)
    user.$patch({ user: { penalty_notice: '' } })
    notify({ type: 'shareContent', detail: { __args__: [null] } })
    assert.equal(
      methods.onShareTimeline.call(currentPage).query,
      'brandShare=1',
      '公开资格消失后应恢复品牌卡片',
    )
  } finally {
    lifetimes.detached.call(currentPage)
    currentPage = undefined
    session.clear()
    user.$patch({ validated: false, user: null })
  }
}

async function verifyGuideShare(route) {
  const user = build('./stores/user.js').useUserStore()
  const { session } = build('./utils/session.js')
  guideDetail = {
    id: '01234567-89ab-cdef-0123-456789abcdef',
    title: '已经公开的攻略标题',
    body_blocks: [{ type: 'paragraph', spans: [{ text: '公开正文', bold: false }] }],
    image_ids: [],
    category: 'life',
    public_revision: 1,
    revision_pending: true,
    author: { label: '测试作者' },
    images: [],
    like_count: 3,
    favorite_count: 2,
    comment_count: 1,
    total_heat: 88,
  }
  const { methods, lifetimes } = registration
  try {
    mountPage(route)
    methods.onLoad.call(currentPage, { id: guideDetail.id })
    methods.onShow.call(currentPage)
    await setImmediate()
    const query = `id=${guideDetail.id}&shared=1`
    const contentCard = { title: guideDetail.title, imageUrl: card.imageUrl }
    assert.deepEqual(
      methods.onShareAppMessage.call(currentPage, { from: 'button' }),
      { ...contentCard, path: `/${route}?${query}` },
      '攻略改稿审核中应继续分享已公开版本',
    )
    assert.deepEqual(methods.onShareTimeline.call(currentPage), { ...contentCard, query })
    session.setToken('local-share-fixture')
    await setImmediate()
    for (const verification of ['unverified', 'pending', 'rejected', 'verified']) {
      user.$patch({ validated: true, user: { id: 'reader', verification } })
      assert.deepEqual(methods.onShareAppMessage.call(currentPage, { from: 'menu' }), {
        ...contentCard,
        path: '/' + route + '?' + query,
      })
      assert.deepEqual(methods.onShareTimeline.call(currentPage), { ...contentCard, query })
    }
    user.$patch({ user: { penalty_notice: '账号受限' } })
    verifyBrandCard(methods, route)
    user.$patch({ user: { penalty_notice: '' } })
    methods.onHide.call(currentPage)
    verifyBrandCard(methods, route)
    lifetimes.detached.call(currentPage)

    globalThis.wx.getApiCategory = () => 'browseOnly'
    guideReadHeaders = undefined
    mountPage(route)
    methods.onLoad.call(currentPage, { id: guideDetail.id, shared: '1' })
    methods.onShow.call(currentPage)
    await setImmediate()
    assert.ok(guideReadHeaders, '仅浏览入口应请求公开攻略')
    assert.ok(
      !Object.keys(guideReadHeaders).some((key) => key.toLowerCase() === 'authorization'),
      '仅浏览入口不应发送本机登录凭据',
    )
    verifyBrandCard(methods, route)
  } finally {
    lifetimes.detached.call(currentPage)
    currentPage = undefined
    delete globalThis.wx.getApiCategory
    session.clear()
    user.$patch({ validated: false, user: null })
    guideDetail = guideReadHeaders = undefined
  }
}

async function verifyWhisperTopics() {
  const fixtures = JSON.parse(
    readFileSync(new URL('../tests/fixtures/whispers.json', import.meta.url), 'utf8'),
  ).fixtures
  const post = fixtures.find(({ schema, valid }) => schema === 'PublicPost' && valid).body
  const titleTopics = ['＃校园', '#' + '𠮷'.repeat(20)]
  const { topicCharacters } = build('./utils/topic-characters.js')
  const unicodeProperty = /\\[pP]\{/u
  assert.doesNotMatch(
    topicCharacters,
    unicodeProperty,
    '微信制品必须展开话题字符的 Unicode 属性转义',
  )
  const { shareGlyphs } = build('./utils/share-characters.js')
  assert.doesNotMatch(
    shareGlyphs.source,
    unicodeProperty,
    '微信制品必须展开分享文案的 Unicode 属性转义',
  )
  assert.deepEqual('👩🏽‍🎓🇨🇳'.match(shareGlyphs), ['👩🏽‍🎓', '🇨🇳'])
  const { listWhisperPosts } = build('./api/whispers.js')
  const originalRegExp = globalThis.RegExp
  globalThis.RegExp = new Proxy(originalRegExp, {
    construct(target, args, newTarget) {
      if (unicodeProperty.test(String(args[0])))
        throw new SyntaxError('当前运行时不支持 Unicode 属性转义')
      return Reflect.construct(target, args, newTarget)
    },
  })
  try {
    whisperFeed = {
      items: [{ ...post, topics: [...titleTopics, '#AI_Ⅳ'], title_topics: titleTopics }],
      next_cursor: null,
    }
    assert.deepEqual(await listWhisperPosts({}, {}), whisperFeed)
    for (const topic of ['#', '#校园🚫', '#' + '𠮷'.repeat(21)]) {
      whisperFeed.items[0].topics = [topic]
      await assert.rejects(listWhisperPosts({}, {}), { code: -3 })
    }
  } finally {
    globalThis.RegExp = originalRegExp
    whisperFeed = undefined
  }
}

async function verifySharePages() {
  await verifyWhisperTopics()
  for (const route of routes) {
    registration = undefined
    build(`./${route}.js`)
    assert.ok(registration, `${route} 未注册为微信页面`)
    verifyWxml(route)
    const { lifetimes, methods } = registration
    assert.equal(typeof methods.onShareAppMessage, 'function', `${route} 未注册好友分享回调`)
    assert.equal(typeof methods.onShareTimeline, 'function', `${route} 未注册朋友圈分享回调`)
    mountPage(route)
    try {
      const previousRequests = requests
      const query = { brandShare: '1', id: 'private-canary' }
      shareMenus = undefined
      app.onShow({ path: route, query })
      methods.onLoad.call(currentPage, query)
      methods.onShow.call(currentPage)
      await setImmediate()
      assert.equal(currentPage.data.shareView, 'brand', `${route} 朋友圈打开应只渲染品牌预览`)
      assert.equal(requests, previousRequests, `${route} 品牌预览发起了业务请求`)
      assert.deepEqual(
        shareMenus,
        route === 'pages/whispers/detail'
          ? ['shareAppMessage']
          : ['shareAppMessage', 'shareTimeline'],
        `${route} 的原生分享菜单不符合该页面的设置`,
      )
      verifyBrandCard(methods, route)
    } finally {
      lifetimes.detached.call(currentPage)
      currentPage = undefined
    }
    mountPage(route)
    try {
      methods.onLoad.call(currentPage, { kind: 'whisper' })
      await setImmediate()
      if (route === 'pages/hot-content/index') {
        assert.equal(pageTitle, '悄悄话周榜', '普通页面必须在首次进入时收到业务参数')
      }
      assert.equal(currentPage.data.shareView, 'page', `${route} 普通入口应渲染原业务视图`)
      verifyBrandCard(methods, route)
    } finally {
      lifetimes.detached.call(currentPage)
      currentPage = undefined
    }
    if (route === 'pages/stories/index') await verifyStoryShare(route)
    if (route === 'pages/guides/detail') await verifyGuideShare(route)
    if (runtimeErrors.length)
      throw new AggregateError(runtimeErrors, `${route} 微信页面生命周期执行失败`)
  }
  log(`已验证 ${routes.length} 个微信页面的原生分享回调、品牌卡片和朋友圈预览隔离。`)
  log('已验证悄悄话列表在不支持 Unicode 属性转义的环境中读入有效话题并拒绝无效话题。')
  log('已验证攻略原生分享使用已公开版本，分享仅浏览入口不发送登录凭据。')
}

if (apiBaseUrl) {
  build('./app.js')
  app.$vm.$.appContext.config.errorHandler = (error) => runtimeErrors.push(error)
  app.onLaunch({})
  await verifyReleaseRouting()
} else {
  assert.throws(() => build('./app.js'), /微信未能识别当前版本/)
  assert.equal(app, undefined, '版本检测失败时不得注册应用')
  assert.deepEqual(sessionReads, [], '版本检测失败时不得恢复会话')
  assert.equal(requests + uploads.length + downloads.length, 0, '版本检测失败时不得联网')
}

if (version === 'release') {
  // 每次在新进程中冷启动同一制品，隔离模块缓存和启动时恢复的会话。
  for (const scenario of apiByVersion.keys()) {
    if (scenario !== version)
      execFileSync(execPath, [...execArgv, argv[1], scenario], { stdio: 'inherit' })
  }
  log('已验证同一微信制品三种版本的 API、会话、请求和媒体路径，以及版本检测失败时阻断启动。')
  await verifySharePages()
}
