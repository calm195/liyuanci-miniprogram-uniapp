import assert from 'node:assert/strict'
import { test } from 'node:test'
import { reactive } from 'vue'
import { loadRuntime, pageScript } from './support/page-runtime.ts'

test('公共评论操作栏分别遵守回复、展开和屏蔽权限，不能越过业务锁定', async () => {
  const props = reactive({
    canReply: false,
    replyDisabled: false,
    canExpand: false,
    expandDisabled: false,
    expanded: false,
    canBlock: false,
    blockDisabled: false,
    blockLoading: false,
  })
  const events: string[] = []
  const controls = await loadRuntime(
    pageScript(new URL('../src/components/CommentActionBar.vue', import.meta.url)) +
      '\nexport { reply, toggle, block }',
    { defineProps: () => props, defineEmits: () => (event: string) => events.push(event) },
  )
  controls.reply()
  controls.toggle()
  controls.block()
  assert.deepEqual(events, [])
  Object.assign(props, {
    canReply: true,
    canExpand: true,
    canBlock: true,
    replyDisabled: true,
    expandDisabled: true,
    blockDisabled: true,
  })
  controls.reply()
  controls.toggle()
  controls.block()
  assert.deepEqual(events, [])
  Object.assign(props, { replyDisabled: false, expandDisabled: false, blockDisabled: false })
  controls.reply()
  controls.toggle()
  props.blockLoading = true
  controls.block()
  props.blockLoading = false
  controls.block()
  assert.deepEqual(events, ['reply', 'toggle', 'block'])
  assert.equal(props.expanded, false, '展开状态仍由对应业务列表管理')
})

test('公共楼内分页仅在展开且可继续读取时发出事件，隐藏和读取中不重复触发', async () => {
  const props = reactive({ expanded: false, loading: false, hasMore: true, retry: false })
  const events: string[] = []
  const replies = await loadRuntime(
    pageScript(new URL('../src/components/CommentReplies.vue', import.meta.url)) +
      '\nexport { more }',
    { defineProps: () => props, defineEmits: () => (event: string) => events.push(event) },
  )
  replies.more()
  props.expanded = true
  props.loading = true
  replies.more()
  assert.deepEqual(events, [])
  props.loading = false
  replies.more()
  props.hasMore = false
  replies.more()
  assert.deepEqual(events, ['more'])
  props.retry = true
  replies.more()
  assert.deepEqual(events, ['more', 'more'])
  assert.equal(props.retry, true, '是否恢复成功仍由业务请求结果决定')
})

test('治理菜单按当前权限操作，切换目标或权限变化后不得沿用旧菜单', async () => {
  const calls: string[] = []
  let select: (index: number) => void = () => assert.fail('未打开评论操作菜单')
  const props = reactive({ canBlock: true, blockDisabled: false, reportUrl: '/synthetic' })
  const controls = await loadRuntime(
    pageScript(new URL('../src/components/CommentActionBar.vue', import.meta.url)) +
      '\nexport { showOptions }',
    {
      defineProps: () => props,
      defineEmits: () => (event: string) => calls.push(event),
      uni: {
        showActionSheet({
          itemList,
          success,
        }: {
          itemList: string[]
          success: (option: { tapIndex: number }) => void
        }) {
          assert.deepEqual(itemList, ['举报', '屏蔽发布者'])
          select = (index) => success({ tapIndex: index })
        },
        navigateTo({ url }: { url: string }) {
          calls.push(url)
        },
      },
    },
  )
  controls.showOptions()
  props.reportUrl = '/new'
  select(0)
  controls.showOptions()
  props.blockDisabled = true
  select(1)
  assert.deepEqual(calls, [])
  props.blockDisabled = false
  controls.showOptions()
  select(0)
  controls.showOptions()
  select(1)
  assert.deepEqual(calls, ['/new', 'block'])
})

test('反馈条只展示已经有结论的记录，进度变化保留原队列', async () => {
  const props = reactive({ items: [{ id: 'c', message: '审核中', available: false, done: false }] })
  const component = await loadRuntime(
    pageScript(new URL('../src/components/CommentFeedback.vue', import.meta.url)) +
      '\nexport { completed }',
    {
      defineProps: () => props,
      defineEmits: () => () => {},
    },
  )
  assert.deepEqual(component.completed.value, [])
  Object.assign(props.items[0]!, { message: '已发表', available: true, done: true })
  assert.deepEqual(component.completed.value, props.items)
})
