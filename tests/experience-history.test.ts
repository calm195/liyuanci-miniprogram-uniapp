import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { ref } from 'vue'
import { loadRuntime, pageScript, settle } from './support/page-runtime.ts'
import { notificationDestination } from '../src/utils/chat.ts'
import { learningLink } from '../src/utils/learning.ts'
import type { HistoryRow } from '../src/api/comments.ts'

const id = (i: number) => 'dc000000-0000-4000-8000-' + String(i).padStart(12, '0')
const states = { wish: 'ok', whisper: 'ok', guide: 'ok', course: 'ok', offering: 'ok' }
const row = (n: number, source: HistoryRow['source'] = 'wish'): HistoryRow => ({
  id: id(n),
  source,
  kind: 'comment',
  submitted_at: '2026-12-17T01:00:00.001Z',
  version: 1,
  status: 'published',
  body: '本人合成发言',
  reason: '',
  target: {
    id: id(20),
    title: '数据结构',
    ...(['wish', 'whisper'].includes(source) ? { content_version: 1 } : {}),
    ...(source === 'offering'
      ? { offering_id: id(9), teacher_name: '林老师', college_name: '合成学院' }
      : {}),
  },
  allowed_actions: ['locate', 'withdraw'],
})
const fixture = [
  row(1, 'offering'),
  row(1, 'course'),
  row(2, 'guide'),
  row(3, 'whisper'),
  row(4, 'wish'),
  { ...row(5), kind: 'reply' },
  { ...row(6), kind: 'supplement' },
  { ...row(7, 'whisper'), kind: 'reply' },
]
const source = (path: string) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')
const page = (items: unknown[], next_cursor: string | null = null, sources = states) => ({
  items,
  next_cursor,
  sources,
})
const api = async (request: (input: { url: string }) => unknown) =>
  loadRuntime(source('api/comments.ts'), { request, RequestError: Error })
test('五源本人历史按原顺序读取同秒发言，游标不改写，拒绝缺字段、错误来源和循环游标', async () => {
  let batch = 0
  const r = await api(({ url }) => {
    assert.equal(
      url,
      '/me/comment-history?source=all&limit=3' + (batch ? '&cursor=abc%2B' + batch : ''),
    )
    return page(fixture.slice(batch * 3, batch * 3 + 3), ++batch < 3 ? 'abc+' + batch : null)
  })
  const records: HistoryRow[] = []
  let cursor: string | undefined
  do {
    const result = await r.getCommentHistory('all', cursor, 3)
    records.push(...result.items)
    cursor = result.next_cursor
  } while (cursor)
  assert.deepEqual(records, fixture)
  assert.equal(records.filter((r) => r.kind === 'supplement').length, 1)
  for (const bad of [
    { ...page([]), sources: { wish: 'ok' } },
    page([{ ...row(1), version: 0 }]),
    page([{ ...row(1), body: null }]),
    page([{ ...row(1), target: { id: id(1) } }]),
    page([row(1)], null, { ...states, wish: 'forbidden' }),
    page([], 'same'),
  ]) {
    const x = await api(() => bad)
    await assert.rejects(x.getCommentHistory('all', 'same'))
  }
})
async function historyPage(request: (input: { url: string }) => unknown, withdraw?: () => unknown) {
  const epoch = ref(1)
  const session = { getEpoch: () => epoch.value, getToken: () => 'synthetic' }
  const location = await loadRuntime(source('composables/use-comment-location.ts'), {
    request,
    session,
    RequestError: Error,
  })
  const hooks: Record<string, () => void> = {}
  const navigation: string[] = []
  const r = await loadRuntime(
    pageScript(new URL('../src/pages/comments/history.vue', import.meta.url)) +
      '\nexport {rows,load,change,open,sourceNotes,error,filter,cursor,loading,withdraw,pending,notice,historyStatuses}',
    {
      ...(await api(request)),
      ...location,
      session,
      RequestError: Error,
      learningLink,
      resourceCommandKey: () => 'review-key',
      withdrawWishComment: withdraw,
      withdrawGuideComment: withdraw,
      callWhisper: withdraw,
      uni: {
        showModal: async () => ({ confirm: true }),
        navigateTo: ({ url }: { url: string }) => navigation.push(url),
      },
      onReachBottom: () => {},
      onShow: (fn: () => void) => {
        hooks.show = fn
      },
      onHide: (fn: () => void) => {
        hooks.hide = fn
      },
    },
  )
  hooks.show()
  await settle()
  return { r, session, location, epoch, hooks, navigation }
}
test('本人历史保留扫描中暖评的正文和待审核状态，攻略随禁言收回及恢复撤回动作', async () => {
  const whisper = {
    ...row(1, 'whisper'),
    status: 'pending',
    body: '本人扫描中的暖评',
    allowed_actions: ['edit', 'withdraw'],
  }
  const guide = { ...row(2, 'guide'), status: 'pending', allowed_actions: [] as string[] }
  let withdrawals = 0
  const { r, navigation } = await historyPage(
    () => page([whisper, { ...guide }, row(3, 'course'), row(4, 'offering')]),
    () => withdrawals++,
  )
  const [pending, muted] = r.rows.value
  assert.equal(r.historyStatuses[pending.status], '待审核')
  assert.equal(pending.body, whisper.body)
  r.open(pending, 'locate')
  assert.equal(navigation.length, 0)
  r.open(pending, 'edit')
  assert.ok(navigation[0]?.includes('commentId=' + whisper.id))
  await r.withdraw(muted)
  assert.equal(withdrawals, 0)
  assert.equal(r.pending.value, null)
  guide.allowed_actions = ['withdraw']
  await r.load()
  await r.withdraw(muted)
  assert.equal(withdrawals, 0)
  await r.withdraw(r.rows.value[1])
  assert.equal(withdrawals, 1)
  assert.deepEqual(r.rows.value.slice(2), [row(3, 'course'), row(4, 'offering')])
})
test('心愿关评后本人历史仍可定位已公开评论但不能编辑或新增，下架后不再定位', async () => {
  const wish = row(1)
  const target = wish.target!.id
  const root = {
    id: wish.id,
    wish_id: target,
    content_version: wish.target!.content_version,
    parent_content_version: 3,
    body: wish.body,
    reply_count: 0,
  }
  const requests: string[] = []
  let removed = false
  const { r, session, location, navigation } = await historyPage(({ url }) => {
    if (url.startsWith('/me/comment-history'))
      return page([
        removed
          ? { ...wish, status: 'unavailable', body: '', target: null, allowed_actions: [] }
          : wish,
      ])
    requests.push(url)
    return {
      state: 'visible',
      section: 'comments',
      root_id: wish.id,
      target_id: wish.id,
      parent_content_version: 3,
      root,
      replies: [],
    }
  })
  const record = r.rows.value[0]
  r.open(record, 'edit')
  assert.deepEqual(navigation, [])
  r.open(record, 'locate')
  assert.deepEqual(navigation, ['/pages/wish-detail/index?id=' + target + '&section=comments'])
  const empty = async () => ({ items: [], next_cursor: null })
  const comments = await loadRuntime(
    pageScript(new URL('../src/components/WishComments.vue', import.meta.url)) +
      '\nexport {roots,highlighted,canWrite,canSubmit}',
    {
      ...location,
      session,
      defineProps: () => ({ wishId: target, contentVersion: 3, commentsOpen: false }),
      defineEmits: () => () => {},
      useUserStore: () => ({ isLoggedIn: true, user: { id: id(99) } }),
      listWishComments: empty,
      listOwnWishComments: empty,
    },
  )
  await settle()
  assert.equal(
    requests[0],
    '/me/comment-locations/wish/' + target + '/' + wish.id + '?expected_content_version=1',
  )
  assert.equal(comments.roots.value[0].body, wish.body)
  assert.equal(comments.highlighted.value, wish.id)
  assert.equal(comments.canWrite.value, false)
  assert.equal(comments.canSubmit.value, false)
  removed = true
  await r.load()
  assert.equal(r.rows.value[0].body, '')
  r.open(r.rows.value[0], 'locate')
  r.open(record, 'locate')
  assert.equal(navigation.length, 1)
})
test('来源失权仅清理对应旧项，其他来源能续读，刷新后恢复，定位指定任课', async () => {
  let batch = 0
  const { r, navigation, hooks } = await historyPage(
    () =>
      [
        page(fixture.slice(0, 3), 'next'),
        page([row(1, 'course'), row(4)], null, { ...states, guide: 'forbidden' }),
        page(fixture),
      ][batch++],
  )
  assert.equal(r.rows.value.length, 3)
  await r.load(true)
  assert.deepEqual(
    r.rows.value.map((item: HistoryRow) => item.source),
    ['offering', 'course', 'wish'],
  )
  assert.match(r.sourceNotes.value[0], /攻略.*权限/)
  r.open(r.rows.value[0], 'locate')
  assert.equal(
    navigation[0],
    '/pages/resources/course?id=' + id(20) + '&scope=offering&offering_id=' + id(9),
  )
  await r.load()
  assert.equal(r.sourceNotes.value.length, 0)
  assert.equal(r.rows.value.length, 8)
  hooks.hide()
  assert.deepEqual(r.rows.value, [])
})
test('跨账号和切换筛选均抛弃迟到历史回包，失败不能报空态', async () => {
  let finish!: (value: unknown) => void
  let calls = 0
  const { r, epoch } = await historyPage(() =>
    ++calls === 1
      ? new Promise((resolve) => {
          finish = resolve
        })
      : Promise.reject(new Error('不可用')),
  )
  epoch.value++
  finish(page([row(1)]))
  await settle()
  assert.equal(r.rows.value.length, 0)
  assert.equal(r.loading.value, false)
  r.change('whisper')
  await settle()
  assert.match(r.error.value, /无法读取/)
})
test('通知只使用本人评论引用选中发言，处罚和申诉分开定位', () => {
  const base = { id: 'n', version: 1, read: false, target_ref: id(2) }
  const comment = notificationDestination({
    ...base,
    kind: 'whisper_comment_rejected',
    comment_id: id(1),
  })
  assert.equal(comment?.url, '/pages/comments/history?source=whisper&id=' + id(1))
  assert.match(
    notificationDestination({ ...base, kind: 'appeal_result' })!.url,
    /tab=appeals&appealId=/,
  )
  assert.match(
    notificationDestination({ ...base, kind: 'penalty_notice' })!.url,
    /tab=appeals&penaltyId=/,
  )
  assert.equal(
    notificationDestination({ ...base, kind: 'penalty_notice', target_kind: 'wish' }),
    null,
  )
})
test('同名活动分组按 ID、凭据读取，组外稿件或缺失分组状态均拒绝', async () => {
  const group = {
    event_id: id(1),
    event_title_at_accept: '同名活动',
    accepted_at: '2026-12-17T02:00:00Z',
    status: 'accepted',
    count: 2,
    group_token: 'group +',
  }
  const groups = [group, { ...group, event_id: id(2), group_token: 'other', count: 1 }]
  const item = {
    id: id(3),
    event_id: id(1),
    event_title_at_accept: '同名活动',
    accepted_at: group.accepted_at,
    status: 'pending',
    title: '合成标题',
    body: '合成原稿',
    receipt_no: 'r1',
    version: 1,
  }
  let data: unknown = { items: groups }
  let url = ''
  const events = await loadRuntime(source('api/events.ts'), {
    request: async (input: { url: string }) => {
      url = input.url
      return data
    },
  })
  assert.equal((await events.listSubmissionGroups()).items.length, 2)
  data = { items: [item] }
  assert.equal((await events.listGroupSubmissions(group)).items.length, 1)
  assert.match(url, /group_token=group%20%2B/)
  await assert.rejects(events.listGroupSubmissions(groups[1]))
  data = { items: [{ ...group, status: undefined }] }
  await assert.rejects(events.listSubmissionGroups())
})
test('公共目录独立匿名读取，未配置、空目录、服务异常分别提示，支持重试恢复', async () => {
  let state = 'unconfigured'
  const directory = await loadRuntime(
    pageScript(new URL('../src/components/HelpDirectoryPanel.vue', import.meta.url)) +
      '\nexport {load,message,directory}',
    {
      onMounted: () => {},
      callWhisper: async (
        _name: string,
        _input: unknown,
        options: { anonymous: boolean; onDirectoryState: (s: string) => void },
      ) => {
        assert.equal(options.anonymous, true)
        options.onDirectoryState(state)
        return state === 'ready'
          ? { status: 'ready', items: [{ label: '合成说明' }] }
          : { status: 'unavailable', items: [] }
      },
    },
  )
  for (const [status, expected] of [
    ['unconfigured', '尚未配置'],
    ['empty', '暂无'],
    ['unavailable', '暂时无法读取'],
  ]) {
    state = status
    await directory.load()
    assert.ok(directory.message.value.includes(expected))
    assert.equal(directory.directory.value, null)
  }
  state = 'ready'
  await directory.load()
  assert.equal(directory.message.value, '')
  assert.equal(directory.directory.value.items.length, 1)
})

test('早期驳回记录可按原 ID 重提，换课程、换任课、无重提权限均拦截', async () => {
  const rejected = { ...row(4, 'offering'), status: 'rejected', allowed_actions: ['resubmit'] }
  const r = await api(({ url }) =>
    url.includes('cursor=next') ? page([rejected]) : page([row(3, 'offering')], 'next'),
  )
  assert.equal(
    (await r.rejectedLearningComment('offering', id(4), id(20), id(9), () => true)).id,
    id(4),
  )
  assert.equal(await r.rejectedLearningComment('offering', id(4), id(21), id(9), () => true), null)
  assert.equal(await r.rejectedLearningComment('offering', id(4), id(20), id(8), () => true), null)
  rejected.allowed_actions = []
  assert.equal(await r.rejectedLearningComment('offering', id(4), id(20), id(9), () => true), null)
})

test('扫码页签不请求本人活动，分组、稿件和返回位置独立，切号丢弃晚到原稿', async () => {
  const hooks: Record<string, () => void> = {}
  const epoch = ref(1)
  let groupReads = 0,
    slow = false
  let finish!: (input: unknown) => void
  let scroll!: (e: { scrollTop: number }) => void
  const positions: number[] = []
  const events = await loadRuntime(
    pageScript(new URL('../src/pages/events/mine.vue', import.meta.url)) +
      '\nexport {groups,items,enterGroup,leaveGroup,switchTab,current,load}',
    {
      onLoad: (fn: (query: unknown) => void) => fn({ tab: 'resources' }),
      onShow: (fn: () => void) => {
        hooks.show = fn
      },
      onHide: (fn: () => void) => {
        hooks.hide = fn
      },
      onPageScroll: (fn: typeof scroll) => {
        scroll = fn
      },
      session: {
        getEpoch: () => epoch.value,
        getToken: () => (epoch.value === 1 ? 'session' : ''),
      },
      uni: { pageScrollTo: (e: { scrollTop: number }) => positions.push(e.scrollTop) },
      useEventSubmissions: () => ({ drafts: {} }),
      listSubmissionGroups: async () => {
        groupReads++
        return { items: [{ event_id: id(1) }] }
      },
      listGroupSubmissions: async () =>
        slow
          ? new Promise((resolve) => {
              finish = resolve
            })
          : { items: [{ id: id(2), body: '本人旧稿' }] },
    },
  )
  hooks.show()
  await settle()
  assert.equal(groupReads, 0)
  events.switchTab(false)
  await settle()
  scroll({ scrollTop: 340 })
  await events.enterGroup(events.groups.value[0])
  assert.equal(events.items.value[0].body, '本人旧稿')
  events.leaveGroup()
  await settle()
  assert.equal(positions.at(-1), 340)
  slow = true
  const task = events.enterGroup(events.groups.value[0])
  epoch.value++
  finish({ items: [{ id: id(2), body: '另一个会话' }] })
  await task
  assert.equal(events.current.value, null)
  assert.deepEqual(events.groups.value, [])
  assert.deepEqual(events.items.value, [])
})

test('本人撤回受限记录，核验版本和动作后解除锁定，错误结果保留原请求', async () => {
  for (const source of ['wish', 'whisper'] as const) {
    const record = row(1, source)
    const result = {
      id: record.id,
      status: source === 'wish' ? 'privacy_hold' : 'isolated',
      version: 2,
      allowed_actions: [],
    }
    let response: unknown
    const { r } = await historyPage(
      () => page([record, row(2, source)]),
      () => response,
    )
    for (const invalid of [
      { ...result, version: 1 },
      { ...result, command_outcome: 'not_accepted' },
      { ...result, id: id(8) },
      { ...result, allowed_actions: ['withdraw'] },
      { ...result, status: 'published' },
    ]) {
      response = invalid
      await r.withdraw(r.pending.value ? undefined : r.rows.value[0])
      assert.ok(r.pending.value)
      assert.match(r.error.value, /尚未确认/)
    }
    response = result
    await r.withdraw()
    assert.equal(r.pending.value, null)
    assert.match(r.notice.value, /已撤回/)
    response = { ...result, id: id(2), status: 'withdrawn' }
    await r.withdraw(r.rows.value[1])
    assert.equal(r.pending.value, null)
    assert.match(r.notice.value, /已撤回/)
  }
})
