import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { compile, isVNode, proxyRefs, reactive, ref, type VNode } from 'vue'
import { parse } from 'vue/compiler-sfc'
import { articleTopics, distinctHashtags } from '../src/utils/hashtags.ts'
import { campuses, genders } from '../src/types/wish.ts'
import { publicWishBody, ownWishBody, wishContentNotice } from '../src/utils/wish.ts'
import { loadRuntime, pageScript } from './support/page-runtime.ts'

const component = (name: string) => new URL('../src/components/' + name + '.vue', import.meta.url)
const post = {
  id: 'sample',
  title: '聊聊 #AI',
  body: '周末读书。 ＃ＡＩ #阅读 #自习',
  identity: {},
}

async function withProps(
  name: string,
  props: object,
  bindings: string,
  dependencies: Record<string, unknown> = {},
) {
  return loadRuntime(pageScript(component(name)) + '\nexport { ' + bindings + ' };', {
    defineProps: () => props,
    defineEmits: () => () => {},
    distinctHashtags,
    articleTopics,
    publicWishBody,
    ownWishBody,
    wishContentNotice,
    ...dependencies,
  })
}

test('广场卡片从完整公开投影提取话题，首页、我的心愿、分享查看和详情保留原文', async () => {
  const wish = reactive({
    wish: {
      public: post,
      own_content: { ...post, body: '我的草稿 #私有' },
      current_state: 'published',
    },
    topicFeed: true,
    own: false,
  })
  const preview = await withProps('WishPreview', wish, 'topics, displayedBody')
  assert.deepEqual(
    preview.topics.value.map((tag: { text: string }) => tag.text),
    ['#AI', '#阅读', '#自习'],
  )
  assert.equal(preview.displayedBody.value, post.body)
  wish.topicFeed = false
  assert.deepEqual(preview.topics.value, [])
  assert.equal(preview.displayedBody.value, post.body)
  wish.topicFeed = true
  wish.own = true
  assert.deepEqual(preview.topics.value, [])
  assert.equal(preview.displayedBody.value, '我的草稿 #私有')

  const feed = await withProps('WhisperFeedCard', { post }, 'topics')
  assert.deepEqual(feed.topics.value, distinctHashtags(post.title, post.body))
  const whisper = reactive({ content: post, preview: true, feed: true })
  const text = await withProps('WhisperContent', whisper, 'displayedBody')
  assert.equal(text.displayedBody.value, post.body)
  whisper.feed = false
  assert.equal(text.displayedBody.value, post.body)
  whisper.preview = false
  assert.equal(text.displayedBody.value, post.body)

  const story = reactive({
    content: post,
    kind: 'story',
    compact: true,
    previewUrl: '/pages/stories/index?id=sample',
    readOnly: false,
  })
  const wall = await withProps('PublicContent', story, 'displayedBody, topics')
  assert.deepEqual(wall.topics.value, feed.topics.value)
  assert.equal(wall.displayedBody.value, post.body)
  story.readOnly = true
  assert.deepEqual(wall.topics.value, [])
  assert.equal(wall.displayedBody.value, post.body)
  story.readOnly = false
  story.compact = false
  assert.deepEqual(wall.topics.value, [])
  assert.equal(wall.displayedBody.value, post.body)
})

test('悄悄话列表仅显示一行身份，保留帖主标记并在没有标签时显示署名', async () => {
  const whisper = reactive({
    content: {
      ...post,
      viewer_is_author: true,
      identity: {
        label: '大学城大四男生',
        tags: { campus: 'university_town', grade: '4', gender: 'male' },
      },
    },
    preview: true,
    feed: true,
  })
  const tagProps = reactive({
    byline: true,
    get tags() {
      return whisper.content.identity.tags
    },
    get bylineFallback() {
      return whisper.content.identity.label
    },
  })
  const tags = await withProps('IdentityTags', tagProps, 'labels', {
    defineOptions: () => {},
    useUserStore: () => ({ user: { grade_options: [{ code: '4', label: '大四' }] } }),
    useWhispersStore: () => ({}),
    campuses,
    genders,
  })
  const compiled = (name: string): ((context: object, cache: unknown[]) => unknown) =>
    compile(parse(readFileSync(component(name), 'utf8')).descriptor.template!.content, {
      isCustomElement: () => true,
    })
  const identityView = compiled('IdentityTags')
  const contentView = compiled('WhisperContent')
  const content = await withProps('WhisperContent', whisper, 'article, displayedBody')
  function bylines(node: unknown): string[] {
    if (!isVNode(node)) return []
    if (node.type === 'IdentityTags')
      return bylines(identityView(proxyRefs({ ...tagProps, ...tags }), []))
    if (['identity-byline', 'whisper-byline'].includes(node.props?.class))
      return [String(node.children).trim()]
    return Array.isArray(node.children) ? node.children.flatMap(bylines) : []
  }
  const render = () => bylines(contentView(proxyRefs({ ...whisper, ...content }), []))
  assert.deepEqual(render(), ['帖主', '大学城 · 大四 · 男'])
  whisper.content.viewer_is_author = false
  assert.deepEqual(render(), ['大学城 · 大四 · 男'])
  whisper.content.identity = { label: '小鲤鱼ABC123', tags: { campus: '', grade: '', gender: '' } }
  assert.deepEqual(render(), ['小鲤鱼ABC123'])
  whisper.content.identity.label = '自定义昵称'
  assert.deepEqual(render(), ['自定义昵称'])
})

test('实际话题按钮按本卡展开，点按钮阻止冒泡并保留来源和已读范围', async () => {
  const file = component('HashtagChips')
  const props = {
    tags: distinctHashtags(post.title, post.body),
    origin: 'story',
    contentId: 'one',
    range: 42,
  }
  const originPage = {}
  let currentPage = originPage
  const epoch = ref(1)
  const { useHashtagCardExpansion } = await loadRuntime(
    readFileSync(new URL('../src/utils/hashtag-navigation.ts', import.meta.url), 'utf8'),
    { getCurrentPages: () => [currentPage], session: { getEpoch: () => epoch.value } },
  )
  const mount = (contentId: string, origin = 'story') =>
    withProps('HashtagChips', { ...props, contentId, origin }, 'expanded, visible', {
      useHashtagCardExpansion,
    })
  const entered: unknown[][] = []
  const openHashtag = (...args: unknown[]) => entered.push(args)
  const first = await mount('one')
  const second = await mount('two')
  const render: (context: object, cache: unknown[]) => unknown = compile(
    parse(readFileSync(file, 'utf8')).descriptor.template!.content,
    {
      isCustomElement: () => true,
    },
  )
  const model = proxyRefs({ ...props, ...first, openHashtag })
  function buttons(): VNode[] {
    const found: VNode[] = []
    function walk(node: unknown) {
      if (!isVNode(node)) return
      if (node.type === 'button') found.push(node)
      if (Array.isArray(node.children)) node.children.forEach(walk)
    }
    walk(render(model, []))
    return found
  }
  let stops = 0
  const event = {
    stopPropagation: () => {
      stops++
    },
  }
  assert.deepEqual(
    buttons().map((b) => b.props?.['aria-label']),
    ['查看话题 #AI', '查看话题 #阅读', '展开另外 1 个话题'],
  )
  buttons().at(-1)!.props!.onClick(event)
  assert.equal(first.visible.value.length, 3)
  assert.equal(second.visible.value.length, 2)
  assert.deepEqual(entered, [])
  buttons()[2]!.props!.onClick(event)
  assert.deepEqual(entered, [['自习', 'story', 42, 'one']])
  second.expanded.value = true
  currentPage = {}
  assert.equal((await mount('one')).expanded.value, false)
  currentPage = originPage
  const firstAfterReturn = await mount('one')
  assert.equal(firstAfterReturn.visible.value.length, 3)
  assert.equal((await mount('two')).expanded.value, true)
  assert.equal((await mount('three')).expanded.value, false)
  assert.equal((await mount('one', 'wish')).expanded.value, false)
  buttons().at(-1)!.props!.onClick(event)
  assert.equal(first.visible.value.length, 2)
  assert.equal(firstAfterReturn.expanded.value, false)
  epoch.value++
  assert.equal(second.expanded.value, false)
  assert.equal((await mount('two')).expanded.value, false)
  assert.equal(stops, 3)
})
