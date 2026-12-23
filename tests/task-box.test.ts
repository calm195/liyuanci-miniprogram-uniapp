import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { reactive } from 'vue'
import { createPinia, defineStore } from 'pinia'
import { loadRuntime, pageScript, settle } from './support/page-runtime.ts'
import { boxTag, emptyWish, validateWish } from '../src/utils/wish.ts'
import { canApplyToWish, canManageApplications } from '../src/utils/application.ts'
import { canWishAction } from '../src/utils/actions.ts'
import { notificationDestination } from '../src/utils/chat.ts'
import { createImageDownloadQueue } from '../src/utils/image-download-queue.ts'
import { boxDate, useBoxProgress } from '../src/utils/box-presentation.ts'
import { displayDate } from '../src/utils/time.ts'
import * as box from '../src/utils/task-box.ts'
import type { BoxEvent, BoxTask, BoxDetail, BoxHistory } from '../src/types/task-box.ts'
import type { WishInput, WishResult } from '../src/types/wish.ts'
import type { AppNotification } from '../src/types/chat.ts'
import type { UserInfo } from '../src/types/api.ts'

const event: BoxEvent = {
  id: 'winter',
  name: '冬日',
  category: '冬日任务盒',
  description: '测试活动',
  tag: '冬日',
  kinds: ['运动', '记录'],
  version: 3,
  enabled: true,
  phase: 'collecting',
  starts_at: '2026-12-01T00:00:00Z',
  opens_at: '2026-12-25T12:00:00Z',
  server_time: '2026-12-22T08:00:00Z',
}
const opened: BoxEvent = { ...event, phase: 'open', server_time: event.opens_at }
const task: BoxTask = {
  id: 'task-a',
  version: 1,
  status: 'approved',
  kind: '运动',
  body: '校园慢跑',
  created_at: event.server_time,
  mine: true,
  label: '小鱼',
  replies: [],
}
const page: BoxDetail = { event, items: [task], mine: [task], page: 1, page_size: 20, total: 1 }
const input: WishInput = {
  ...emptyWish(),
  title: '给周末出题',
  body: '大家出点主意',
  category: 'task_box',
  task_box_event_id: event.id,
  expected_task_box_event_version: event.version,
  task_box_tag: '手填标签',
  duration_days: 0,
}
type Transport = {
  url: string
  method?: string
  header?: Record<string, string>
  data?: Record<string, unknown>
  boxRead?: string
  publicRead?: boolean
}
const code = (file: string) => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8')
const api = (request: (opts: Transport) => unknown) =>
  loadRuntime(code('api/task-box.ts'), {
    ...box,
    request,
    createImageDownloadQueue,
    RequestError: Error,
  })
test('活动按期次读取，首页排除未开始和暂停期次，阶段时间不一致不能开放', async () => {
  const result = await api((opts) => {
    assert.match(opts.url, /task-box-events\?page=1&page_size=20/)
    return {
      items: [event, { ...event, enabled: false, phase: 'paused' }, { ...opened, id: 'old' }],
      total: 3,
      page_size: 20,
      page: 1,
    }
  })
  assert.deepEqual(
    (await result.boxEvents()).map((e: BoxEvent) => e.id),
    ['winter', 'old'],
  )
  assert.throws(() => box.boxEvent({ ...event, phase: 'open' }))
  assert.throws(() => box.boxEvent({ ...event, server_time: event.opens_at }))
  assert.throws(() => box.boxEvent({ ...event, kinds: [] }))
  assert.equal(box.collecting({ ...event, enabled: false }), false)
  assert.equal(box.revealed('closed'), true)
})
test('游客按页读取往期，直接访问已关闭期次时仍校验期次归属与状态', async () => {
  const closed = { ...opened, id: 'last/term', phase: 'closed', enabled: false }
  const route = '/task-box-events/'
  const visited: string[] = []
  const client = await api(({ url, publicRead }) => {
    visited.push(url)
    assert.equal(publicRead, true)
    if (url.endsWith('/missing'))
      throw Object.assign(new Error('内容已不可用'), { statusCode: 404, error_code: 'NOT_FOUND' })
    if (url.endsWith('/last%2Fterm')) return closed
    if (url.endsWith('/wrong-term')) return closed
    const next = url.includes('page=2')
    return { page: next ? 2 : 1, page_size: 20, total: 21, items: next ? [event] : [closed] }
  })
  assert.equal((await client.boxEventHistory(1)).items[0].id, closed.id)
  assert.deepEqual(await client.readBoxEvent(closed.id), closed)
  assert.equal(await client.readBoxEvent('missing'), undefined)
  await assert.rejects(() => client.readBoxEvent('wrong-term'))
  await assert.rejects(() => client.boxEventHistory(2))
  assert.deepEqual(visited, [
    route + 'history?page=1&page_size=20',
    route + 'last%2Fterm',
    route + 'missing',
    route + 'wrong-term',
    route + 'history?page=2&page_size=20',
  ])
})
test('旧往期链接只转全部任务盒，失败留下重试提示', async () => {
  let failed = true
  const visits: string[] = []
  const logic = await loadRuntime(
    pageScript(new URL('../src/pages/task-box/history.vue', import.meta.url)) +
      '\nexport { load,error }',
    {
      onLoad: () => {},
      onPullDownRefresh: () => {},
      openBoxPlaza: async (id?: string) => {
        visits.push(id || 'all')
        if (failed) throw Error()
      },
    },
  )
  await logic.load()
  assert.ok(logic.error.value)
  failed = false
  await logic.load()
  assert.equal(logic.error.value, '')
  assert.deepEqual(visits, ['all', 'all'])
})
test('倒计时用服务端时刻向上取整，归零后停在待更新而非已开盒', () => {
  const oneDay = 86_400_000
  const snapshot = {
    ...event,
    opens_at: new Date(Date.parse(event.server_time) + oneDay + 1).toISOString(),
  }
  assert.deepEqual(box.boxCountdown(snapshot, 0), { days: 2, nextIn: 1 })
  assert.deepEqual(box.boxCountdown(snapshot, 1), { days: 1, nextIn: oneDay })
  assert.deepEqual(box.boxCountdown(snapshot, oneDay - 999), { days: 1, nextIn: 1000 })
  assert.deepEqual(box.boxCountdown(snapshot, oneDay + 1), { days: 0, nextIn: 0 })
  assert.equal(box.boxCountdown(opened, 0), undefined)
  assert.equal(box.boxCountdown({ ...event, phase: 'paused', enabled: false }, 0), undefined)
})

test('首页各期倒计时独立，到点重读并等回包确认，离页和换号清除旧结果', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const epoch = reactive({ value: 1 })
  const hooks: Record<string, () => void> = {}
  const scope = await loadRuntime(code('composables/use-box-scope.ts'), {
    onMounted: (callback: () => void) => (hooks.mount = callback),
    onUnmounted: (callback: () => void) => (hooks.unmount = callback),
    onShow: (callback: () => void) => (hooks.show = callback),
    onHide: (callback: () => void) => (hooks.hide = callback),
    session: { getEpoch: () => epoch.value },
  })
  const oneDay = 86_400_000
  const start = Date.parse(event.server_time)
  const at = (ms: number) => new Date(start + ms).toISOString()
  const closing = { ...event, opens_at: at(2000) }
  const later = { ...event, id: 'same-name', opens_at: at(oneDay + 1000) }
  const openedFirst: BoxEvent = { ...closing, phase: 'open', server_time: at(2000) }
  let release: (events: BoxEvent[]) => void = () => {}
  let calls = 0
  const logic = await loadRuntime(
    pageScript(new URL('../src/components/TaskBoxEntries.vue', import.meta.url)) +
      '\nexport { entries, failed, refresh }',
    {
      ...box,
      boxDate,
      ...scope,
      session: { getToken: () => '' },
      useUserStore: () => ({}),
      boxEvents: async () => {
        calls++
        if (calls === 1) return [closing, later, { ...opened, id: 'old' }]
        if (calls === 2 || calls === 4)
          return new Promise<BoxEvent[]>((resolve) => (release = resolve))
        if (calls === 3) throw new Error('离线')
        return [{ ...openedFirst, id: 'current' }]
      },
    },
  )
  const cards = () =>
    logic.entries.value.map(
      ({ event: { id, phase }, countdown }: { event: BoxEvent; countdown?: { days: number } }) => [
        id,
        phase,
        countdown?.days,
      ],
    )
  hooks.mount!()
  await settle()
  assert.deepEqual(cards(), [
    ['winter', 'collecting', 1],
    ['same-name', 'collecting', 2],
    ['old', 'open', undefined],
  ])
  t.mock.timers.tick(1000)
  assert.equal(calls, 1)
  assert.deepEqual(cards()[1], ['same-name', 'collecting', 1])
  t.mock.timers.tick(1000)
  assert.equal(calls, 2)
  assert.deepEqual(cards()[0], ['winter', 'collecting', 0])
  release([openedFirst])
  await settle()
  assert.deepEqual(cards(), [['winter', 'open', undefined]])
  hooks.hide!()
  t.mock.timers.tick(oneDay)
  assert.deepEqual(cards(), [])
  assert.equal(calls, 2)
  hooks.show!()
  await settle()
  assert.equal(logic.failed.value, true)
  const retry = logic.refresh()
  assert.equal(calls, 4)
  epoch.value++
  await settle()
  release([openedFirst])
  await retry
  assert.deepEqual(cards(), [['current', 'open', undefined]])
  assert.equal(logic.failed.value, false)
  hooks.unmount!()
})

test('首页按实际两行高度截断内容并按开盒阶段展示入口文案', async () => {
  const props = reactive<{ compact: boolean; event: BoxEvent; days?: number }>({
    compact: true,
    event: { ...event, description: '简短介绍' },
    days: 3,
  })
  let width = 6
  const logic = await loadRuntime(
    pageScript(new URL('../src/components/TaskBoxBanner.vue', import.meta.url)) +
      '\nexport { clipped, probe, description, entryLabel, measureDescription }',
    {
      ...box,
      boxTag,
      defineProps: () => props,
      getCurrentInstance: () => ({ proxy: {} }),
      onMounted: () => {},
      uni: {
        createSelectorQuery: () => ({
          in() {
            return this
          },
          select: () => ({ boundingClientRect() {} }),
          exec: (render: (rects: { height: number }[]) => void) =>
            render([
              { height: Math.ceil(Array.from(logic.probe.value).length / width) * 20 },
              { height: 40 },
            ]),
        }),
      },
    },
  )
  assert.equal(logic.entryLabel.value, '距开启3天')
  props.days = undefined
  assert.equal(logic.entryLabel.value, '正在更新…')
  await logic.measureDescription()
  assert.equal(logic.clipped.value, '')
  props.event.description = '路过校园时看一眼落叶，再拍一张照片'
  await settle()
  assert.equal(logic.clipped.value, '路过校园时看一眼落叶……')
  width = 12
  await logic.measureDescription()
  assert.equal(logic.clipped.value, '')
  props.event.description = '   '
  await logic.measureDescription()
  assert.equal(logic.description.value, '')
  props.event.phase = 'open'
  assert.equal(logic.entryLabel.value, '任务卡已揭晓')
  props.compact = false
  props.event.description = '列表头图下方没有活动介绍'
  await logic.measureDescription()
  assert.equal(logic.description.value, '')
})

test('永久心愿只传期次和版本，普通心愿保留期限，标签文本不构成活动', async () => {
  assert.equal(validateWish(input), '')
  assert.equal(validateWish({ ...input, reward_method: 'custom' }), '')
  assert.equal(boxTag('#冬日'), '#冬日')
  assert.equal(boxTag('冬日'), '#冬日')
  assert.notEqual(validateWish({ ...input, expected_task_box_event_version: 0 }), '')
  assert.equal(validateWish({ ...input, category: 'help' }), '有效期须为 1 至 90 天的整数')
  const request = box.wishPayload(input)
  assert.equal(request.category, 'task_box')
  for (const key of ['duration_days', 'reward_method', 'task_box_tag', 'refresh_expiry'])
    assert.equal(key in request, false)
  assert.throws(() => box.wishPayload({ ...input, task_box_event_id: '' }))
  const calls: Transport[] = []
  const wishes = await loadRuntime(code('api/wishes.ts'), {
    wishPayload: box.wishPayload,
    request: (o: Transport) => {
      calls.push(o)
      return { items: [], next_cursor: null }
    },
  })
  await wishes.createWish(input, 'same-key')
  await wishes.updateWish({ id: 'wish', version: 5 }, input, true, 'next-key')
  await wishes.listWishes(false, { task_box_event_id: 'winter', campus: 'wushan' })
  assert.deepEqual(calls[0]?.data, request)
  assert.deepEqual(calls[1]?.data, { ...request, expected_version: 5 })
  assert.equal(calls[2]?.url, '/wishes?task_box_event_id=winter&campus=wushan')
  const ordinary = { ...emptyWish(), topics: ['#冬日'] }
  assert.deepEqual(box.wishPayload(ordinary), ordinary)
})
test('从旧分享进入也不能对任务盒应愿、配对、还愿或修改题面', () => {
  const user = { id: 'visitor', verification: 'verified' } as UserInfo
  const wish: WishResult = {
    id: 'wish',
    version: 5,
    current_state: 'published',
    content_version: 2,
    task_box_event_id: event.id,
    task_box_phase: 'open',
    public: {
      ...input,
      id: 'wish',
      content_version: 2,
      school_related: true,
      notice_codes: [],
      notice_text: '',
    },
    allowed_actions: [
      'postWishesIdApplications',
      'postWishesIdComplete',
      'putWishesIdContent',
      'postWishesIdStories',
      'postWishesIdWithdraw',
    ],
  }
  assert.equal(canApplyToWish(user, true, wish), false)
  assert.equal(canManageApplications(user, true, { ...wish, own_content: input }), false)
  for (const operation of ['postWishesIdComplete', 'postWishesIdStories', 'putWishesIdContent'])
    assert.equal(canWishAction(user, true, wish, wish.id, operation), false)
  assert.equal(canWishAction(user, true, wish, wish.id, 'postWishesIdWithdraw'), true)
  assert.equal(
    canApplyToWish(user, true, {
      ...wish,
      task_box_event_id: undefined,
      public: { ...wish.public!, category: 'help', task_box_event_id: undefined },
    }),
    true,
  )
})
test('开盒前本人和历史只保留提交状态，不接受旧版公开正文和身份回填', () => {
  const sealed = box.boxDetail(page, event.id, 1, false)
  assert.equal(sealed.total, 0)
  assert.deepEqual(sealed.mine, [{ id: task.id, status: 'approved', version: 1 }])
  assert.deepEqual(sealed.items, [])
  assert.throws(() => box.boxDetail(page, 'different', 1, false))
  const history: BoxHistory = {
    ...task,
    task,
    event_id: event.id,
    event_name: event.name,
    phase: 'paused',
    title: '周末',
    opens_at: event.opens_at,
    wish_id: 'wish',
  }
  const row = box.historyRow(history, false)
  assert.equal(row.task, undefined)
  assert.doesNotMatch(JSON.stringify(row), /校园慢跑|小鱼|运动/)
  assert.equal(box.historyRow({ ...history, phase: 'closed' }, false).task?.id, task.id)
})
test('同文主动投两次，身份和目标版本随投递发送，核实时没有正文', async () => {
  const calls: Transport[] = []
  const service = await api((o) => {
    calls.push(o)
    return { id: task.id, status: 'submitted', version: 1, body: '不可回显' }
  })
  for (const key of ['first', 'second']) {
    const receipt = await service.sendTask(
      'wish',
      event,
      7,
      task.kind,
      task.body,
      { mode: 'anonymous' },
      9,
      key,
    )
    assert.equal('body' in receipt, false)
  }
  await service.resolveTask('wish', 'second')
  assert.deepEqual(
    calls.map((o) => o.header?.['Idempotency-Key']),
    ['first', 'second', undefined],
  )
  assert.deepEqual(calls[0]?.data, {
    body: task.body,
    kind: task.kind,
    sealed_preview_version: 1,
    expected_post_version: 7,
    expected_task_box_event_version: 3,
    identity: { mode: 'anonymous' },
    expected_profile_version: 9,
  })
  assert.deepEqual(calls[2]?.data, { wish_id: 'wish', key: 'second' })
  assert.equal(calls[2]?.url, '/me/task-box-receipts/resolve')
  assert.equal(
    await (
      await api(() => ({ id: 'seal', version: 1, status: 'not_accepted' }))
    ).resolveTask('wish', 'x'),
    null,
  )
  for (const invalid of [
    { status: 'not_accepted' },
    { id: 'seal', version: 1, status: 'unknown' },
  ]) {
    const bad = await api(() => invalid)
    await assert.rejects(bad.resolveTask('wish', 'x'), /信息不完整/)
  }
  assert.equal(box.validBoxBody('  '), false)
  assert.equal(box.validBoxBody('🐟'.repeat(500)), true)
  assert.equal(box.validBoxBody('🐟'.repeat(501)), false)
})
test('投递窗口连点、丢包、跨开盒后重建页面，再用本人凭证核实', async () => {
  const records = new Map<string, string>()
  const calls: Transport[] = []
  const service = await api((o) => {
    calls.push(o)
    if (o.url.endsWith('/resolve')) return { id: 'one', version: 1, status: 'submitted' }
    throw Error('模拟断网')
  })
  const user = reactive({ validated: true, user: { id: 'sender' } })
  const source = pageScript(new URL('../src/components/TaskBoxSubmission.vue', import.meta.url))
  const load = async (activity: BoxEvent, owner = false) => {
    const logic = await loadRuntime(
      source + '\nexport {begin,restore,visible,kind,body,pending,confirm,resolve,error,review}',
      {
        ...box,
        ...service,
        config: { apiBaseUrl: 'test' },
        defineProps: () => ({
          wishId: 'wish',
          title: input.title,
          event: activity,
          remaining: 2,
          version: 5,
          owner,
        }),
        defineEmits: () => () => {},
        useUserStore: () => user,
        useBoxScope: () => ({ visible: () => true, active: () => () => true }),
        useLogin: () => ({ requestLogin: (f: () => void) => f() }),
        useCommentIdentity: () => ({
          refresh: async () => {},
          issue: () => '',
          candidates: { profile_version: 7 },
          label: () => '小鲤鱼aB1234',
          preference: { mode: 'anonymous' },
          ready: async () => true,
        }),
        useContentPublishingPolicyStore: () => ({ requiresVerification: () => false }),
        session: { getToken: () => true },
        storage: {
          get: (name: string) => records.get(name),
          set: (name: string, key: string) => records.set(name, key),
          remove: (name: string) => records.delete(name),
        },
        interactionKey: () => 'original-key',
        displayTime: () => '开盒时间',
        uni: { $emit: () => {}, showModal: async () => ({ confirm: true }) },
      },
    )
    logic.restore()
    return logic
  }
  const own = await load(event, true)
  own.begin()
  assert.equal(own.visible.value, false)
  const first = await load(event)
  first.begin()
  await settle()
  assert.equal(first.visible.value, true)
  first.body.value = '校园慢跑'
  await first.confirm()
  assert.equal(calls.length, 0)
  first.kind.value = '运动'
  await first.confirm()
  assert.equal(calls.length, 0)
  assert.equal(first.review.value.label, '小鲤鱼aB1234')
  assert.equal(first.review.value.kind, '运动')
  await Promise.all([first.confirm(), first.confirm()])
  assert.equal(calls.length, 1)
  assert.equal(first.body.value, '')
  assert.equal(first.kind.value, '')
  assert.equal(first.visible.value, false)
  assert.deepEqual([...records.values()], ['original-key'])
  user.user.id = 'other'
  assert.equal(first.pending.value, '')
  user.user.id = 'sender'
  const next = await load(opened)
  assert.equal(next.pending.value, 'original-key')
  assert.equal(next.body.value, '')
  await next.resolve()
  assert.equal(next.pending.value, '')
  assert.equal(records.size, 0)
  assert.deepEqual(calls[1]?.data, { wish_id: 'wish', key: 'original-key' })
})
test('任务晚审、同秒分页和逐条完成。非愿主不显示待审反馈', () => {
  const feedback = {
    id: 'feedback',
    body: '已完成',
    status: 'pending',
    image_ids: ['one', 'two', 'three'],
    version: 2,
  }
  const second = { ...task, id: 'task-b', feedback }
  const source = { ...page, event: opened, total: 2, items: [task, second] }
  const owner = box.boxDetail(source, event.id, 1, true)
  assert.equal(owner.items[1]?.feedback?.status, 'pending')
  const guest = box.boxDetail(source, event.id, 1, false)
  assert.equal(guest.items[1]?.feedback, undefined)
  const fresh = box.boxDetail(
    { ...source, items: [{ ...second, feedback: { ...feedback, status: 'approved' } }] },
    event.id,
    1,
    false,
  )
  assert.deepEqual(
    box.combineRows(guest.items, fresh.items).map((x) => x.feedback?.status),
    [undefined, 'approved'],
  )
  assert.throws(() =>
    box.boxDetail(
      { ...page, event: opened, items: [{ ...task, status: 'rejected' }] },
      event.id,
      1,
      false,
    ),
  )
})
test('逐条操作固定目标与版本，文字必填，允许 0–3 张不同图片。拒绝错发回执', async () => {
  const service = await api(() => ({ id: 'wrong', version: 1, status: 'withdrawn' }))
  for (const ids of [[], ['1', '2', '3']]) {
    const cmd = service.taskCommand('feedback', task, 'key', '感言', ids)
    assert.equal(cmd.url, '/task-box-tasks/task-a/feedback')
    assert.deepEqual(cmd.data, { expected_version: 1, body: '感言', image_ids: ids })
  }
  assert.throws(() => service.taskCommand('feedback', task, 'key', ' ', ['image']))
  assert.throws(() => service.taskCommand('feedback', task, 'key', '感言', ['1', '2', '3', '4']))
  assert.throws(() => service.taskCommand('feedback', task, 'key', '感言', ['1', '1']))
  assert.equal(
    service.taskCommand('reply', task, 'key', '完成了').url,
    '/task-box-tasks/task-a/replies',
  )
  assert.equal(service.taskCommand('edit', task, 'key', '改稿').method, 'PUT')
  assert.deepEqual(service.taskCommand('report', task, 'key', '举报原因').data, {
    expected_version: 1,
    reason: '举报原因',
  })
  await assert.rejects(
    service.runBoxCommand(service.taskCommand('withdraw', task, 'key')),
    /信息不完整/,
  )
})
test('反馈断网核实只保存同一会话下的原请求，换号立即清空。提醒回到对应任务', async () => {
  const user = reactive({ user: { id: 'a' }, validated: true })
  const store = await loadRuntime(code('stores/task-box-commands.ts'), {
    defineStore,
    useUserStore: () => user,
    session: { getEpoch: () => 1, getToken: () => true },
  })
  const commands = store.useTaskBoxCommands(createPinia())
  const service = await api(() => null)
  const cmd = service.taskCommand('feedback', task, 'key', '感言')
  assert.equal(commands.save('wish', cmd), true)
  assert.equal(commands.save('wish', { ...cmd, key: 'other' }), false)
  commands.forget('wish', 'other')
  assert.deepEqual(commands.pending.wish, cmd)
  user.user.id = 'b'
  assert.equal(commands.pending.wish, undefined)
  const destination = notificationDestination({
    id: 'a',
    version: 1,
    kind: 'task_box_opened',
    read: false,
    target_kind: 'wish',
    target_ref: 'wish',
    task_box_entry_id: 'task-a',
  })
  assert.equal(destination?.url, '/pages/wish-detail/index?id=wish&task=task-a')
})

test('已撤回原楼仅保留合规回复，不能恢复任务类别、署名与反馈', () => {
  const reply = { ...task, id: 'reply', label: '同学', body: '看到了' }
  const deleted = {
    ...task,
    status: 'withdrawn',
    feedback: { id: 'ok', version: 1, status: 'approved', body: '完成了', image_ids: ['pic'] },
    replies: [reply],
  }
  const view = box.boxDetail({ ...page, event: opened, items: [deleted] }, event.id, 1, false)
  assert.equal(view.items[0]?.status, 'withdrawn')
  assert.equal(view.items[0]?.replies[0]?.body, reply.body)
  assert.doesNotMatch(JSON.stringify(view.items), /校园慢跑|小鱼|完成了|pic|运动/)
  assert.throws(() =>
    box.boxDetail(
      { ...page, event: opened, items: [{ ...deleted, replies: [] }] },
      event.id,
      1,
      false,
    ),
  )
})
const alwaysVisible = () => ({ visible: () => true, active: () => () => true })
test('我的投递按服务端本人序号定位，封存记录没有正文，开盒定位同一公开楼', async () => {
  const record = {
    ...task,
    wish_id: 'wish',
    event_id: event.id,
    event_name: event.name,
    opens_at: event.opens_at,
    title: '冬日',
    task,
    ordinal: 31,
  }
  const calls: string[] = []
  const service = await api((o) => {
    calls.push(o.url)
    const more = o.url.includes('page=2')
    return {
      items: [{ ...record, phase: more ? 'open' : 'collecting' }],
      page: more ? 2 : 1,
      page_size: 1,
      total: 2,
    }
  })
  const source = pageScript(new URL('../src/components/TaskBoxHistory.vue', import.meta.url))
  const logic = await loadRuntime(source + '\nexport {link,status}', {
    ...box,
    defineProps: () => ({ role: 'sender' }),
    defineEmits: () => () => {},
  })
  const sealed = (await service.myBoxes('sender', event.id, 1)).items[0]
  assert.equal(sealed.task, undefined)
  assert.equal(sealed.ordinal, 31)
  assert.equal(logic.status(sealed), '已提交')
  assert.equal(logic.link(sealed), '/pages/wish-detail/index?id=wish&submission=task-a')
  const open = (await service.myBoxes('sender', event.id, 2)).items[0]
  assert.equal(logic.link(open), '/pages/wish-detail/index?id=wish&task=task-a')
  assert.equal(calls.length, 2)
  assert.match(calls[0]!, /role=sender/)
  assert.throws(() =>
    box.historyRow({ ...record, phase: 'open', task: { ...task, mine: false } }, false),
  )
})
test('我的评论共用分页，只接收已公开任务，禁止伪造编辑或撤回操作', async () => {
  const id = '10000000-0000-4000-8000-000000000001'
  const entry = '20000000-0000-4000-8000-000000000002'
  const reply = '30000000-0000-4000-8000-000000000003'
  const row = {
    source: 'wish',
    kind: 'comment',
    status: 'published',
    id: entry,
    version: 2,
    submitted_at: event.server_time,
    reason: '',
    body: task.body,
    allowed_actions: ['locate'],
    target: { id, title: '周末', task_box_entry_id: entry },
  }
  const data = { items: [row, { ...row, id: reply }], sources: { wish: 'ok' }, next_cursor: null }
  const service = await loadRuntime(code('api/comments.ts'), {
    request: async () => data,
    RequestError: Error,
  })
  assert.equal((await service.getCommentHistory('wish')).items.length, 2)
  const routes: string[] = []
  const history = await loadRuntime(
    pageScript(new URL('../src/pages/comments/history.vue', import.meta.url)) +
      '\nexport {open,rows}',
    {
      ...service,
      session: { getEpoch: () => 1, getToken: () => '会话' },
      onReachBottom: () => {},
      locateFromHistory: () => assert.fail('不应定位普通评论'),
      uni: { navigateTo: ({ url }: { url: string }) => routes.push(url) },
    },
  )
  history.rows.value = data.items
  for (const item of history.rows.value) history.open(item, 'locate')
  assert.deepEqual(routes, [
    '/pages/wish-detail/index?id=' + id + '&task=' + entry,
    '/pages/wish-detail/index?id=' + id + '&task=' + entry + '&taskReply=' + reply,
  ])
  row.status = 'pending'
  await assert.rejects(service.getCommentHistory('wish'))
  row.status = 'published'
  row.allowed_actions.push('edit')
  await assert.rejects(service.getCommentHistory('wish'))
})
test('详情跨打开时刻重读首屏和目标楼，封存期迟到回包不能覆盖已公开结果', async () => {
  let release: (result: BoxDetail) => void = () => {}
  const calls: string[] = []
  const source = pageScript(new URL('../src/components/TaskBoxPanel.vue', import.meta.url))
  const second = { ...task, id: 'task-b' }
  const service = await api((o) => {
    calls.push(o.url)
    if (calls.length === 1)
      return new Promise<BoxDetail>((resolve) => {
        release = resolve
      })
    const more = o.url.includes('page=2')
    return {
      ...page,
      event: opened,
      items: [more ? second : task],
      page_size: 1,
      page: more ? 2 : 1,
      total: 2,
    }
  })
  const logic = await loadRuntime(source + '\nexport {result,refresh,opened,hasMore}', {
    ...service,
    ...box,
    useBoxScope: alwaysVisible,
    useTaskBoxCommands: () => ({ pending: {} }),
    useContentPublishingPolicyStore: () => ({}),
    useUserStore: () => ({ validated: true }),
    defineProps: () => ({
      wishId: 'wish',
      eventId: event.id,
      owner: false,
      focus: 'task-b',
      anonymous: false,
    }),
    defineEmits: () => () => {},
  })
  const stale = logic.refresh()
  await logic.refresh()
  release(page)
  await stale
  assert.equal(calls.length, 3)
  assert.equal(logic.opened.value, true)
  assert.equal(logic.hasMore.value, false)
  assert.deepEqual(
    logic.result.value.items.map((t: BoxTask) => t.id),
    ['task-a', 'task-b'],
  )
})
test('旧单期链接核对原期次，失效不跳当前期，丢弃迟到结果', async () => {
  let finish: (value: unknown) => void = () => {}
  let run = 0
  const ids: string[] = []
  const logic = await loadRuntime(
    pageScript(new URL('../src/pages/task-box/index.vue', import.meta.url)) +
      '\nexport {id,load,error}',
    {
      onLoad: () => {},
      onPullDownRefresh: () => {},
      useBoxScope: alwaysVisible,
      boxFailure: () => '请求失败',
      readBoxEvent: async () =>
        ++run === 1
          ? new Promise((resolve) => {
              finish = resolve
            })
          : run === 2
            ? event
            : undefined,
      openBoxPlaza: async (id: string) => {
        ids.push(id)
      },
    },
  )
  logic.id.value = event.id
  const stale = logic.load()
  await logic.load()
  finish(event)
  await stale
  assert.deepEqual(ids, [event.id])
  await logic.load()
  assert.match(logic.error.value, /暂不可用/)
  assert.equal(ids.length, 1)
})
test('广场单期、跨期同名类别、普通分类互斥，关键词与翻页游标原样传递', async () => {
  const urls: string[] = []
  const service = await loadRuntime(code('api/wishes.ts'), {
    request: async (o: Transport) => {
      assert.equal(o.boxRead, 'required')
      urls.push(decodeURIComponent(o.url))
      return { items: [], next_cursor: null }
    },
  })
  await service.listWishes(false, {
    task_box_event_id: event.id,
    keyword: '周末',
    campus: 'wushan',
    sort: 'time',
    cursor: 'abc',
  })
  await service.listWishes(false, { category: 'task_box', task_box_category: '求助' })
  assert.deepEqual(urls, [
    '/wishes?task_box_event_id=winter&keyword=周末&sort=time&campus=wushan&cursor=abc',
    '/wishes?category=task_box&task_box_category=求助',
  ])
  await assert.rejects(service.listWishes(false, { category: 'help', task_box_category: '求助' }))
  await assert.rejects(
    service.listWishes(false, { category: 'task_box', task_box_event_id: event.id }),
  )
})
test('图片待审时保留原图和键，重试只续传未完成图片，成功前不发反馈命令', async () => {
  const source = pageScript(new URL('../src/components/TaskBoxAction.vue', import.meta.url))
  const service = await api(() => null)
  const calls: string[] = []
  const requests: { data: { expected_version: number; image_ids: string[] } }[] = []
  let key = 0
  const logic = await loadRuntime(
    source + '\nexport {choose,submit,photos,body,pendingPhoto,issue}',
    {
      ...box,
      ...service,
      defineProps: () => ({ action: 'feedback', target: task, initial: '', busy: false }),
      defineEmits: () => (event: string, result: (typeof requests)[number]) => {
        if (event === 'submit') requests.push(result)
      },
      useBoxScope: alwaysVisible,
      interactionKey: () => String(++key),
      uni: {
        chooseImage: async () => ({ tempFilePaths: ['first', 'second', 'third'] }),
        getFileInfo: async () => ({ size: 2500 }),
      },
      uploadFeedback: async (
        path: string,
        target: BoxTask,
        k: string,
        context: { recovery: { pending?: object } },
      ) => {
        calls.push(path + ':' + target.id + ':' + target.version + ':' + k)
        if (path === 'second' && !context.recovery.pending) {
          context.recovery.pending = { kind: 'server' }
          throw Object.assign(new Error(), { error_code: 'MEDIA_REVIEW_PENDING', statusCode: 409 })
        }
        delete context.recovery.pending
        return { id: path }
      },
    },
  )
  await logic.choose()
  assert.equal(logic.photos.value.length, 3)
  await logic.submit()
  assert.deepEqual(calls, [])
  logic.body.value = '已完成'
  await Promise.all([logic.submit(), logic.submit()])
  assert.equal(logic.pendingPhoto.value, true)
  assert.match(logic.issue.value, /原图重试/)
  assert.equal(requests.length, 0)
  await logic.submit()
  assert.deepEqual(calls, [
    'first:task-a:1:1',
    'second:task-a:1:2',
    'second:task-a:1:2',
    'third:task-a:1:3',
  ])
  assert.equal(requests.length, 1)
  assert.deepEqual(requests[0]?.data, {
    expected_version: 1,
    image_ids: ['first', 'second', 'third'],
    body: '已完成',
  })
})
test('页面隐藏、重新显示和会话变更会隔离旧回包，选择图片时保留当前页面', async () => {
  const epoch = reactive({ value: 1 })
  const hooks: Record<string, () => void> = {}
  const changes: string[] = []
  const runtime = await loadRuntime(code('composables/use-box-scope.ts'), {
    onMounted: (f: () => void) => {
      hooks.mount = f
    },
    onUnmounted: (f: () => void) => {
      hooks.unmount = f
    },
    onShow: (f: () => void) => {
      hooks.show = f
    },
    onHide: (f: () => void) => {
      hooks.hide = f
    },
    session: { getEpoch: () => epoch.value },
  })
  let picking = false
  const scope = runtime.useBoxScope(
    () => changes.push('show'),
    () => changes.push('clear'),
    () => picking,
  )
  hooks.show!()
  hooks.mount!()
  const previous = scope.active()
  picking = true
  hooks.hide!()
  hooks.show!()
  assert.equal(previous(), true)
  picking = false
  hooks.hide!()
  hooks.show!()
  assert.equal(previous(), false)
  const current = scope.active()
  epoch.value++
  assert.equal(current(), false)
  picking = true
  hooks.hide!()
  epoch.value++
  assert.equal(scope.visible(), false)
  hooks.show!()
  hooks.unmount!()
  hooks.show!()
  assert.equal(scope.visible(), false)
  assert.deepEqual(changes, ['show', 'clear', 'show', 'clear', 'show', 'clear', 'show', 'clear'])
})

test('开盒通知只在已定位正确任务后标为已读', async () => {
  const user = reactive({ validated: true, user: { id: '本人' }, refresh: async () => {} })
  const notice: AppNotification = {
    id: '通知',
    version: 3,
    kind: 'task_box_opened',
    target_kind: 'wish',
    task_box_entry_id: '目标任务',
    target_ref: '心愿',
    read: false,
  }
  const reads: { id: string; version: number }[] = []
  let show = () => {}
  let viewed: ((id: string) => void) | undefined
  const runtime = await loadRuntime(
    pageScript(new URL('../src/pages/inbox/index.vue', import.meta.url)) +
      '\nexport {notificationRows, openNotification, markRead}',
    {
      useUserStore: () => user,
      session: { getToken: () => '合成会话', getEpoch: () => 1 },
      config: { useMock: false },
      notificationDestination,
      RequestError: Error,
      onShow: (callback: () => void) => {
        show = callback
      },
      listNotifications: async () => ({ items: [notice], next_cursor: null }),
      readNotification: async (input: { id: string; version: number }) => {
        reads.push(input)
        return { ...notice, read: true, version: 4 }
      },
      uni: {
        navigateTo(options: {
          events: { taskBoxViewed: (id: string) => void }
          success: () => void
        }) {
          viewed = options.events.taskBoxViewed
          options.success()
        },
      },
    },
  )
  show()
  await settle()
  const item = runtime.notificationRows.value[0]
  assert.equal(notificationDestination({ ...notice, task_box_entry_id: undefined }), null)
  await runtime.openNotification(item)
  assert.deepEqual(reads, [])
  viewed?.('另一项任务')
  assert.deepEqual(reads, [])
  viewed?.(notice.task_box_entry_id!)
  await settle()
  assert.deepEqual(reads, [{ id: notice.id, version: 3 }])
  assert.equal(runtime.notificationRows.value[0].read, true)
})

test('开盒前保留有效任务数、过滤完成数，开盒后计数排除撤回占位。驳回理由只供愿主查阅', () => {
  const counts = { task_count: 2, completed_count: 1 }
  const sealed = box.boxDetail({ ...page, ...counts }, event.id, 1, true)
  assert.equal(sealed.task_count, 2)
  assert.equal('completed_count' in sealed, false)
  const feedback = {
    id: 'feedback',
    body: '已完成',
    version: 2,
    status: 'rejected',
    reason: '补充说明',
    image_ids: ['a'],
  }
  const row = { ...page, event: opened, total: 3, ...counts, items: [{ ...task, feedback }] }
  const valid = box.boxDetail(row, event.id, 1, true)
  assert.equal(valid.task_count, 2)
  assert.equal(valid.completed_count, 1)
  assert.equal(valid.items[0]?.feedback?.reason, '补充说明')
  assert.equal(box.boxDetail(row, event.id, 1, false).items[0]?.feedback, undefined)
  assert.throws(() => box.boxDetail({ ...row, completed_count: 3 }, event.id, 1, true))
  feedback.status = 'withdrawn'
  assert.equal(box.boxDetail(row, event.id, 1, true).items[0]?.feedback, undefined)
})

test('回复沿用评论署名及资料版本，愿主默认身份。撤回只针对本人的该条回复', async () => {
  const service = await api(() => null)
  for (const owner of [false, true]) {
    const calls: Transport[] = []
    const signer = { identity: { mode: 'anonymous' }, expected_profile_version: 7 }
    const logic = await loadRuntime(
      pageScript(new URL('../src/components/TaskBoxAction.vue', import.meta.url)) +
        '\nexport {submit,prepareIdentity,signReply}',
      {
        ...service,
        ...box,
        defineProps: () => ({ action: 'reply', owner, target: task, initial: '收到', busy: false }),
        defineEmits: () => (event: string, result: Transport) => {
          if (event === 'submit') calls.push(result)
        },
        useBoxScope: alwaysVisible,
        interactionKey: () => 'key',
        useCommentIdentity: () => ({
          refresh: async () => {},
          issue: () => '',
          preference: signer.identity,
          candidates: { profile_version: 7 },
          label: () => '小鲤鱼aB1234',
          ready: async (domain: string, version: number) => domain === 'wish' && version === 7,
        }),
      },
    )
    assert.equal(logic.signReply, !owner)
    if (!owner) await logic.prepareIdentity()
    await logic.submit()
    assert.deepEqual(calls[0]?.data, {
      expected_version: 1,
      body: '收到',
      ...(owner ? {} : signer),
    })
  }
  const result = service.taskCommand('withdrawReply', { ...task, id: 'reply', version: 5 }, 'key')
  assert.equal(result.url, '/task-box-tasks/reply/withdraw')
  assert.deepEqual(result.data, { expected_version: 5 })
})

test('选择同一反馈图的不同临时路径只保留一张，移除后释放临时文件', async () => {
  const released: string[] = []
  const logic = await loadRuntime(
    pageScript(new URL('../src/components/TaskBoxAction.vue', import.meta.url)) +
      '\nexport {choose,removePhoto,photos,issue}',
    {
      defineProps: () => ({
        action: 'feedback',
        owner: true,
        target: task,
        initial: '',
        busy: false,
      }),
      defineEmits: () => () => {},
      useBoxScope: alwaysVisible,
      interactionKey: () => 'key',
      releaseBoxImage: (path: string) => released.push(path),
      uni: {
        chooseImage: async () => ({ tempFilePaths: ['first', 'duplicate'] }),
        getFileInfo: async () => ({ size: 4000, digest: 'same' }),
      },
    },
  )
  await logic.choose()
  assert.equal(logic.photos.value.length, 1)
  assert.match(logic.issue.value, /重复/)
  logic.removePhoto(0)
  assert.deepEqual(released, ['duplicate', 'first'])
})

test('首页未知、无活动、受限占位和可创建分离，禁止用他人内容覆盖隐私占位', () => {
  const base = { event, server_time: event.server_time, can_create: false, box: null }
  assert.equal(box.boxHome({ ...base, event: null }).event, null)
  assert.throws(() => box.boxHome({ ...base, event: null, can_create: true }))
  assert.equal(box.boxHome({ ...base, can_create: true }).can_create, true)
  const hidden = { current_state: 'unavailable', title: '不应出现', wish_id: 'hidden' }
  assert.deepEqual(box.boxHome({ ...base, box: hidden }).box, { current_state: 'unavailable' })
  assert.throws(() => box.boxHome({ ...base, can_create: true, box: hidden }))
  assert.throws(() => box.boxHome({ ...base, event: opened, can_create: true }))
})
test('已挂卡面白名单、同名重复与旧卡差额。额度按有效及待审总数，屏蔽不会腾位置', () => {
  const card = {
    kind: '运动',
    label: '小鲤鱼',
    body: '内文',
    id: '敏感字段',
    avatar_url: '测试头像',
  }
  const raw = {
    ...page,
    task_count: 3,
    completed_count: 3,
    quota: { limit: 2, used: 3, remaining: 0 },
    sealed_cards: [card, card],
    legacy_sealed_count: 1,
    has_more: false,
    list_version: 'snapshot',
    mine: [{ ...task, status: 'submitted', sealed_preview_version: 1 as const }],
  }
  const result = box.boxDetail(raw, event.id, 1, false)
  assert.equal(result.task_count, 3)
  assert.equal(result.completed_count, undefined)
  assert.equal(result.legacy_sealed_count, 1)
  assert.equal(result.mine[0]?.sealed_preview_version, 1)
  assert.deepEqual(result.sealed_cards, [
    { kind: '运动', label: '小鲤鱼' },
    { kind: '运动', label: '小鲤鱼' },
  ])
  assert.doesNotMatch(JSON.stringify(result), /内文|敏感字段|测试头像|校园慢跑/)
  assert.equal(result.quota?.remaining, 0)
  assert.equal(box.boxDetail(raw, event.id, 1, true).quota, undefined)
  assert.throws(() =>
    box.boxDetail({ ...raw, quota: { limit: 2, used: 2, remaining: 1 } }, event.id, 1, false),
  )
  assert.throws(() => box.boxDetail({ ...raw, list_version: '' }, event.id, 1, false))
  assert.equal(box.cardColor('好好照顾自己'), '#6f9d73')
  assert.equal(box.cardColor('试一次没试过的'), '#8b7ac2')
  assert.equal(box.cardColor('去看点新的!'), '#788984')
})
test('私改绑定原卡、期次及正文代次，缺权限或跨期拒绝，核实不带正文', async () => {
  const row = {
    id: task.id,
    event,
    wish_id: 'wish',
    kind: '运动',
    body: '原稿',
    label: '小鲤鱼',
    revision: 4,
    allowed_actions: ['edit', 'withdraw'] as ('edit' | 'withdraw')[],
  }
  const calls: Transport[] = []
  const service = await api((o) => {
    calls.push(o)
    return !o.method
      ? row
      : {
          id: row.id,
          status: o.url.endsWith('/resolve') ? 'not_accepted' : 'submitted',
          version: 5,
          body: '不得回填',
        }
  })
  const draft = await service.myBoxCard(task.id, 'wish', event.id)
  assert.equal(calls[0]!.boxRead, 'required')
  assert.throws(() => box.privateCard(row, task.id, 'another', event.id))
  assert.throws(() => box.privateCard({ ...row, event: opened }, task.id, 'wish', event.id))
  await assert.rejects(
    service.editMyCard({ ...draft, allowed_actions: ['withdraw'] }, '改稿', 'key'),
  )
  await assert.rejects(
    service.editMyCard(
      { ...draft, event: { ...event, phase: 'paused', enabled: false } },
      '改稿',
      'key',
    ),
  )
  const saved = await service.editMyCard(draft, '改稿', 'key')
  assert.deepEqual(saved, { id: task.id, status: 'submitted', version: 5 })
  assert.deepEqual(calls[1]?.data, {
    expected_revision: 4,
    expected_task_box_event_version: 3,
    body: '改稿',
  })
  assert.equal(calls[1]?.header?.['Idempotency-Key'], 'key')
  assert.equal(await service.resolveCardEdit(task.id, 'key'), null)
  assert.deepEqual(calls[2]?.data, { key: 'key' })
  assert.equal(calls[2]?.url, '/me/task-box-tasks/task-a/resolve')
  assert.equal(calls[2]?.header, undefined)
})
test('私稿仅主动打开，旧卡不读，断网只留目标和键，跨页核实及离页清稿', async () => {
  const source = pageScript(new URL('../src/components/TaskBoxPrivateCard.vue', import.meta.url))
  const user = reactive({ validated: true, user: { id: 'owner' } })
  const map = new Map<string, unknown>()
  const record = { id: 'one', version: 3, status: 'submitted', sealed_preview_version: 1 }
  let reads = 0
  let resolveCalls = 0
  const load = async () => {
    const editor = await loadRuntime(
      source + '\nexport {open,close,card,editing,text,startEdit,save,restore,resolve,unresolved}',
      {
        ...box,
        config: { apiBaseUrl: 'test' },
        interactionKey: () => 'original',
        useUserStore: () => user,
        useBoxScope: alwaysVisible,
        defineProps: () => ({ event, wishId: 'wish', locked: false }),
        defineEmits: () => () => {},
        storage: {
          get: (k: string) => map.get(k),
          set: (k: string, v: unknown) => map.set(k, v),
          remove: (k: string) => map.delete(k),
        },
        uni: { showModal: async () => ({ confirm: true }), $emit: () => {} },
        myBoxCard: async () => {
          reads++
          return {
            id: 'one',
            revision: 3,
            event,
            label: '我的称呼',
            body: '本人原稿',
            kind: '运动',
            allowed_actions: ['edit', 'withdraw'],
          }
        },
        editMyCard: async () => {
          throw Error()
        },
        refused: () => false,
        resolveCardEdit: async (id: string, key: string) => {
          resolveCalls++
          assert.equal(id, 'one')
          assert.equal(key, 'original')
          return { status: 'submitted' }
        },
      },
    )
    editor.restore()
    return editor
  }
  const first = await load()
  await first.open({ ...record, sealed_preview_version: undefined })
  assert.equal(reads, 0)
  await first.open(record)
  first.startEdit()
  assert.equal(first.text.value, '本人原稿')
  first.text.value = '改完的内容'
  await first.save()
  assert.equal(first.card.value, undefined)
  assert.equal(first.text.value, '')
  assert.deepEqual([...map.values()], [{ id: 'one', key: 'original' }])
  user.user.id = 'other'
  assert.equal(first.unresolved.value, undefined)
  user.user.id = 'owner'
  const next = await load()
  await next.resolve()
  assert.equal(resolveCalls, 1)
  assert.equal(map.size, 0)
  await next.open(record)
  next.startEdit()
  user.user.id = 'changed'
  assert.equal(next.text.value, '')
  assert.equal(next.card.value, undefined)
})
test('进度按实际展示的类别卡数显示差额，真零和缺数分离', async () => {
  const props = reactive<{
    data: { task_count?: number; completed_count?: number; card_kinds?: string[] }
    opened: boolean
    compact: boolean
  }>({ data: {}, opened: false, compact: false })
  const ui = await loadRuntime(
    pageScript(new URL('../src/components/TaskBoxProgress.vue', import.meta.url)) +
      '\nexport {kinds,progress}',
    { defineProps: () => props, useBoxProgress },
  )
  assert.match(ui.progress.value, /待核实/)
  props.data = { task_count: 0 }
  assert.equal(ui.progress.value, '已挂 0 张卡')
  props.opened = true
  assert.equal(ui.progress.value, '已开盒 · 暂无任务卡')
  props.data = { task_count: 6, completed_count: 1, card_kinds: Array(5).fill('运动') }
  assert.equal(ui.progress.value, '已完成 1 / 6')
  assert.equal(ui.kinds.value.length, 5)
  props.compact = true
  assert.equal(ui.kinds.value.length, 4)
})

test('首页快捷区下只显示一张本人进度卡，封存时显示北京时间、五张彩卡与余数', async () => {
  const url = new URL('../src/components/TaskBoxEntries.vue', import.meta.url)
  const source = readFileSync(url, 'utf8')
  assert.doesNotMatch(
    source,
    /openBoxPlaza|本期广场|本期列表|全部任务盒|box-heading|TaskBoxBanner|>任务盒</,
  )
  assert.match(source, /@enter="enter\(cover.event\)"/)
  const logic = await loadRuntime(pageScript(url) + '\nexport { home, events, cover }', {
    ...box,
    boxDate,
    displayDate,
    useBoxScope: () => ({ visible: () => true, active: () => () => true }),
    useUserStore: () => ({}),
  })
  const winter = {
    ...event,
    category: '新年限定',
    opens_at: '2026-12-31T16:00:00Z',
    server_time: '2026-12-20T16:00:00Z',
  }
  const record = {
    current_state: 'published',
    title: '我的 2027 任务盒',
    task_count: 6,
    card_kinds: ['去看点新的', '好好照顾自己', '给你一点好运', '学点新东西', '试一次没试过的'],
  }
  const summer = {
    ...winter,
    id: 'summer',
    name: '晚风书会 📚',
    description: '把你最喜欢的一本书留给下一位。',
    starts_at: '2028-06-01T17:00:00Z',
    opens_at: '2028-06-30T16:30:00Z',
  }
  logic.events.value = [summer]
  assert.equal(logic.cover.value.title, '发起晚风书会 📚')
  assert.equal(logic.cover.value.copy, summer.description)
  assert.equal(logic.cover.value.badge, '6.2 - 7.1')
  logic.events.value = [{ ...summer, description: '' }]
  assert.match(logic.cover.value.copy, /2028\.07\.01/)
  logic.events.value = [winter, opened]
  const cover = () => logic.cover.value
  assert.equal(cover().title, '发起' + winter.name)
  assert.equal(cover().copy, winter.description)
  assert.equal(cover().action, '去发起')
  assert.equal(cover().slots, true)
  logic.home.value = { event: winter, box: record }
  assert.equal(cover().title, winter.name)
  assert.equal(cover().badge, '封存中')
  assert.equal(cover().action, '距开启 11 天')
  assert.equal(cover().copy, '已经挂上 6 张卡，写了什么要等到 2027.01.01 才能看到')
  assert.deepEqual(cover().colors, record.card_kinds.map(box.cardColor))
  assert.equal(cover().extra, 1)
  assert.match(cover().footer, /内容对你也是保密的.*我发起的任务盒/)
  logic.home.value.box = { ...record, card_kinds: [] }
  assert.equal(cover().colors.length, 0)
  assert.equal(cover().extra, 6)
  logic.home.value.box.task_count = 0
  assert.equal(cover().slots, true)
  logic.events.value = [opened]
  logic.home.value.box = { ...record, completed_count: 2 }
  assert.equal(cover().copy, '已完成 2 / 6 张任务卡')
  assert.equal(cover().sealed, false)
  logic.events.value = []
  assert.equal(cover(), undefined)
})
