import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { ref } from 'vue'
import { loadRuntime } from './support/page-runtime.ts'
import { matchesResourceSchema, resourceId } from '../src/utils/resource-schema.ts'
import { findSafetyItem, acceptedSafety } from '../src/utils/safety.ts'
import { learningCommentStatuses } from '../src/types/learning-comments.ts'
import type { LearningCommentsPage, MyLearningComment } from '../src/types/learning-comments.ts'
import * as commentUtils from '../src/utils/learning-comments.ts'

const first = 'ac230000-0000-4000-8000-000000000002'
const second = 'ac230000-0000-4000-8000-000000000003'
const commentId = 'ac230000-0000-4000-8000-000000000004'
const mine: MyLearningComment = {
  id: commentId,
  body: '节奏适中',
  status: 'pending',
  reason: null,
  version: 1,
}
const page = (comment: MyLearningComment | null = null): LearningCommentsPage => ({
  items: [],
  total: 0,
  next_cursor: null,
  my_comment: comment,
  can_publish: !comment,
  can_withdraw: !!comment,
})
class RequestError extends Error {
  readonly statusCode: number
  readonly error_code?: string

  constructor(message: string, statusCode: number, errorCode?: string) {
    super(message)
    this.statusCode = statusCode
    this.error_code = errorCode
  }
}
async function api(request: (options: never) => unknown) {
  return loadRuntime(
    readFileSync(new URL('../src/api/learning-comments.ts', import.meta.url), 'utf8'),
    {
      request,
      RequestError,
      matchesResourceSchema,
      resourceId,
      learningCommentStatuses,
      ...commentUtils,
    },
  )
}
async function state(overrides: Record<string, unknown>, pageSize?: number, scope = 'offering') {
  const runtime = await loadRuntime(
    readFileSync(new URL('../src/composables/use-learning-comments.ts', import.meta.url), 'utf8'),
    {
      getLearningComments: async () => page(),
      findSafetyItem,
      acceptedSafety,
      RequestError,
      resourceCommandKey: () => 'learning-comment-1',
      ...commentUtils,
      ...overrides,
    },
  )
  const selected = ref(first)
  const subject = ref('student-a')
  const comments = runtime.useLearningComments(
    selected,
    () => () => true,
    () => subject.value,
    pageSize,
    () => scope,
  )
  return { comments, selected, subject }
}

test('授课评论按去首尾空白后的 Unicode 码点计数', () => {
  assert.equal(commentUtils.learningCommentLength('\u0085 课堂 🙂 \u3000'), 4)
  assert.equal(commentUtils.learningCommentLength('　🙂'.trim().repeat(500)), 500)
  assert.equal(commentUtils.learningCommentLength('\u0085\u00a0\n'), 0)
})

test('课程评论协议独立收取分页、本人回执，拒绝他人的作者标识', async () => {
  const calls: unknown[] = []
  const publicItem = {
    id: commentId,
    body: '复习建议',
    published_at: '2026-12-02T02:00:00Z',
    is_mine: false,
    can_report: true,
  }
  const runtime = await api((request: { url: string }) => {
    calls.push(request)
    if (request.url.includes('bad-cursor'))
      return { ...page(), total: 1, items: [{ ...publicItem, author_id: second }] }
    if (request.url.includes('?')) return { ...page(), total: 1, items: [publicItem] }
    return mine
  })
  assert.deepEqual((await runtime.getLearningComments(first)).items, [publicItem])
  await runtime.getLearningComments(first, undefined, 5)
  assert.match((calls.at(-1) as { url: string }).url, /\?limit=5$/)
  await runtime.getLearningComments(first, 'next page', 20)
  assert.match((calls.at(-1) as { url: string }).url, /\?limit=20&cursor=next%20page$/)
  await assert.rejects(runtime.getLearningComments(first, 'bad-cursor'))
  const receipt = await runtime.postLearningComment(first, ' 节奏适中　', 'key-1', second)
  assert.deepEqual(receipt, mine)
  assert.deepEqual(calls.at(-1), {
    url: `/learning/offerings/${first}/comments`,
    method: 'POST',
    silent: true,
    data: { body: '节奏适中', previous_comment_id: second },
    header: { 'Idempotency-Key': 'key-1' },
  })
})

test('完整评论列表续页失败后保留内容并重试同一游标，最终按评论 ID 去重', async () => {
  const calls: [string | undefined, number][] = []
  const item = {
    id: commentId,
    body: '第一条公开评论',
    published_at: '2026-12-02T02:00:00Z',
    is_mine: false,
    can_report: true,
  }
  const { comments } = await state(
    {
      getLearningComments: async (_id: string, cursor: string | undefined, limit: number) => {
        calls.push([cursor, limit])
        if (!cursor) return { ...page(), items: [item], total: 2, next_cursor: 'page-two' }
        if (calls.length === 2) throw new RequestError('网络故障', 0)
        return { ...page(), total: 2, items: [item, { ...item, id: second }] }
      },
    },
    20,
  )
  await comments.load()
  await comments.load(true)
  assert.equal(comments.next.value, 'page-two')
  assert.deepEqual(comments.rows.value, [item])
  await comments.retry()
  assert.deepEqual(calls, [
    [undefined, 20],
    ['page-two', 20],
    ['page-two', 20],
  ])
  assert.deepEqual(
    comments.rows.value.map((row: { id: string }) => row.id),
    [item.id, second],
  )
  assert.equal(comments.next.value, null)
})

test('教师切换确认保留原草稿，旧请求晚到和换号均不会回填', async () => {
  let release: (response: LearningCommentsPage) => void = () => {}
  const delayed = new Promise<LearningCommentsPage>((resolve) => {
    release = resolve
  })
  let slow = false
  const { comments, selected, subject } = await state({
    getLearningComments: (id: string) => (slow && id === first ? delayed : Promise.resolve(page())),
  })
  await comments.load()
  comments.compose()
  comments.draft.value = '原任课草稿'
  const cancelled = comments.guardDraft()
  comments.settleConfirmation(false)
  assert.equal(await cancelled, false)
  assert.equal(comments.draft.value, '原任课草稿')
  const confirmed = comments.guardDraft()
  comments.settleConfirmation(true)
  assert.equal(await confirmed, true)
  slow = true
  const inFlight = comments.load()
  selected.value = second
  await comments.load()
  release(page(mine))
  await inFlight
  assert.equal(comments.mine.value, null)
  comments.compose()
  comments.draft.value = '当前学生草稿'
  subject.value = 'student-b'
  assert.equal(comments.editor.value, null)
  assert.equal(comments.draft.value, '')
  assert.equal(comments.total.value, null)
})

test('评论结果未知时保留正文，核实使用原命令，待审不增加公开条数', async () => {
  const attempts: unknown[][] = []
  const { comments } = await state({
    getLearningComments: async () => page(attempts.length > 1 ? mine : null),
    postLearningComment: async (...args: unknown[]) => {
      attempts.push(args)
      if (attempts.length === 1) throw new RequestError('连接超时', 0)
      return mine
    },
  })
  await comments.load()
  comments.compose()
  comments.draft.value = '节奏适中'
  await comments.publish()
  assert.equal(comments.uncertain.value, true)
  assert.equal(comments.draft.value, '节奏适中')
  await comments.verify()
  assert.deepEqual(attempts[0], attempts[1])
  assert.equal(comments.editor.value, null)
  assert.deepEqual(comments.mine.value, mine)
  assert.equal(comments.total.value, 0)
})

test('举报按已选字典代码和公开评论提交，只反馈受理结果', async () => {
  const calls: unknown[][] = []
  const { comments } = await state({
    getLearningComments: async () => ({
      ...page(),
      total: 1,
      items: [
        {
          id: commentId,
          body: '体验评论',
          published_at: '2026-12-02T02:00:00Z',
          is_mine: false,
          can_report: true,
        },
      ],
    }),
    listReportTypes: async (cursor: unknown, silent: boolean, scope: string) => {
      assert.deepEqual([cursor, silent, scope], [undefined, true, 'learning_offering_comment'])
      return { items: [{ code: 'course_inaccurate', label: '内容不实' }], next_cursor: null }
    },
    submitReport: async (...args: unknown[]) => {
      calls.push(args)
      return { id: 'report-1', version: 1, status: 'pending' }
    },
  })
  await comments.load()
  await comments.showReport(commentId)
  comments.report.value.code = 'course_inaccurate'
  await comments.sendReport()
  assert.deepEqual(calls[0]?.[0], {
    target_kind: 'learning_offering_comment',
    id: commentId,
    type_code: 'course_inaccurate',
    reason_scope: 'learning_offering_comment',
  })
  assert.equal(comments.report.value, null)
  assert.equal(comments.total.value, 1)
})

test('撤回成功刷新断网时立即撤下公开行，保留本人回执和首屏重试', async () => {
  const published: MyLearningComment = { ...mine, status: 'published' }
  let reads = 0
  const { comments } = await state({
    getLearningComments: async () => {
      if (reads++) throw new RequestError('断网', 0)
      return {
        ...page(published),
        total: 1,
        items: [
          {
            id: mine.id,
            body: mine.body,
            is_mine: true,
            can_report: false,
            published_at: '2026-12-02T02:00:00Z',
          },
        ],
      }
    },
    withdrawLearningComment: async () => ({
      ...mine,
      status: 'withdrawn',
      version: mine.version + 1,
    }),
  })
  await comments.load()
  const result = comments.withdraw()
  comments.settleConfirmation(true)
  await result
  assert.equal(comments.total.value, 0)
  assert.deepEqual(comments.rows.value, [])
  assert.equal(comments.mine.value.status, 'withdrawn')
  assert.equal(comments.mayPublish.value, false)
  assert.equal(comments.transientRead.value, true)
  assert.equal(comments.retryAppend.value, false)
})

test('课程短评与任课接口路径独立，重提只带原驳回标识，撤回校验本人回执版本', async () => {
  const calls: { url: string; data: unknown }[] = []
  const r = await api((input: { url: string; data: unknown }) => {
    calls.push(input)
    if (input.url.includes('?')) return page()
    if (input.url.endsWith('/withdraw'))
      return { ...mine, status: 'withdrawn', body: '', version: 2 }
    return mine
  })
  await r.getLearningComments(first, undefined, 5, 'course')
  assert.equal(calls[0]?.url, '/learning/courses/' + first + '/comments?limit=5')
  for (const input of [' 　', '🙂'.repeat(501)])
    assert.throws(() => r.postLearningComment(first, input, 'key', second, 'course'))
  for (const input of ['🙂', '🙂'.repeat(500)]) {
    await r.postLearningComment(first, ' ' + input + '　', 'key', second, 'course')
    assert.equal(calls.at(-1)?.url, '/learning/courses/' + first + '/comments')
    assert.deepEqual(calls.at(-1)?.data, { body: input, previous_comment_id: second })
  }
  const result = await r.withdrawLearningComment(commentId, 1, 'withdraw-key', 'course')
  assert.equal(calls.at(-1)?.url, '/me/course-comments/' + commentId + '/withdraw')
  assert.equal(result.status, 'withdrawn')
  await assert.rejects(r.withdrawLearningComment(commentId, 2, 'withdraw-key', 'course'))
})
test('整课举报只读取短评专用字典，保留原有公开数量和首屏本人摘要', async () => {
  const calls: unknown[] = []
  const { comments } = await state(
    {
      getLearningComments: async (_id: string, cursor: string, _limit: number, scope: string) => {
        assert.equal(scope, 'course')
        return {
          ...page(cursor ? null : mine),
          total: 2,
          next_cursor: cursor ? null : 'second',
          items: [
            {
              id: cursor ? second : first,
              body: '合成短评',
              published_at: '2026-12-17T01:00:00Z',
              is_mine: false,
              can_report: true,
            },
          ],
        }
      },
      listReportTypes: async (_c: unknown, _s: boolean, kind: string) => {
        assert.equal(kind, 'learning_course_comment')
        return { items: [{ code: 'unrelated', label: '与课程无关' }], next_cursor: null }
      },
      submitReport: async (input: unknown) => {
        calls.push(input)
        return { id: 'report', version: 1, status: 'pending' }
      },
    },
    1,
    'course',
  )
  await comments.load()
  await comments.load(true)
  assert.deepEqual(comments.mine.value, mine)
  await comments.showReport(first)
  comments.report.value.code = 'unrelated'
  await comments.sendReport()
  assert.deepEqual(calls, [
    {
      id: first,
      type_code: 'unrelated',
      target_kind: 'learning_course_comment',
      reason_scope: 'learning_course_comment',
    },
  ])
  assert.equal(comments.total.value, 2)
})
