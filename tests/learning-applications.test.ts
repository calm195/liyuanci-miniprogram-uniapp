import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  applicationDraft,
  applicationInput,
  resubmissionDraft,
  publishedApplicationLink,
} from '../src/utils/learning-application.ts'
import type { LearningApplication, OfferingContext, Offering } from '../src/types/learning.ts'
import { session } from '../src/utils/session.ts'
import {
  learningEnvelope as envelope,
  resourcesRuntime,
  setupResourcePage,
} from './support/resources-runtime.ts'

const tid = 'ac230000-0000-4000-8000-000000000001',
  cid = 'ac230000-0000-4000-8000-000000000002',
  kid = 'ac230000-0000-4000-8000-000000000003',
  oid = 'ac230000-0000-4000-8000-000000000004'
const ctx: OfferingContext = {
  teacher: {
    id: tid,
    name: '苏禾',
    enabled: true,
    version: 1,
    college_id: kid,
    college_name: '计算机学院',
  },
  course: {
    id: cid,
    name: '数据结构',
    enabled: true,
    version: 1,
    type: 'professional_required',
    credits: 4,
    credit_category: null,
  },
  can_apply: true,
  my_pending_application_id: null,
  offering: null,
}
const offering: Offering = {
  id: oid,
  teacher_id: tid,
  teacher_name: '苏禾',
  course_id: cid,
  course_name: '数据结构',
  college_name: '计算机学院',
  college_id: kid,
  enabled: true,
  version: 7,
  grading: null,
  classroom_weeks: 12,
  lab_weeks: null,
  can_vote: true,
  my_style: 'balanced',
  my_style_version: 3,
  style_summary: { balanced: 1, strict: 0, relaxed: 0 },
}
const app: LearningApplication = {
  id: tid,
  type: 'offering',
  status: 'rejected',
  version: 2,
  submitted_at: '2026-12-01T01:00:00Z',
  facts: {
    teacher_id: tid,
    course_id: cid,
    classroom_weeks: 12,
    lab_weeks: 0,
    course_name: '数据结构',
    teacher_name: '苏禾',
  },
  note: '按校历核对',
  resubmits_id: null,
  decided_at: '2026-12-01T03:00:00Z',
  rejection_reason: '请核对',
  result: null,
  vote_choice: 'strict',
  vote_state: 'applied',
  vote_receipt: null,
}

test('新开课保留零实验和四项整组、本人选票，并使用无开课时的版本', () => {
  const d = {
    ...applicationDraft(),
    teacher_id: tid,
    course_id: cid,
    regular: '30',
    exam: '50',
    paper: '0',
    lab: '20',
    classroom_weeks: '12',
    lab_weeks: '0',
    vote: 'balanced' as const,
  }
  const body = applicationInput('offering', d, ctx, '')
  assert.equal(body.expected_offering_version, 0)
  assert.equal(body.expected_vote_version, undefined)
  assert.deepEqual(body.facts.grading, { regular: 30, exam: 50, paper: 0, lab: 20 })
  assert.equal(body.facts.lab_weeks, 0)
  for (const wrong of [
    { exam: '' },
    { exam: '40' },
    { lab_weeks: '-1' },
    { classroom_weeks: '1.5' },
    { lab_weeks: '2147483648' },
  ])
    assert.throws(() => applicationInput('offering', { ...d, ...wrong }, ctx, ''))
})
test('补齐只发送当前缺项，带票时绑定本人读到的票版本，重提默认不投', () => {
  const d = resubmissionDraft(app)
  assert.equal(d.vote, '')
  const copy = applicationInput('offering', d, { ...ctx, offering }, app.id)
  assert.equal(copy.resubmits_id, app.id)
  assert.equal(copy.facts.lab_weeks, 0)
  assert.equal(copy.facts.classroom_weeks, null)
  assert.equal(copy.vote_choice, undefined)
  const withVote = applicationInput('offering', { ...d, vote: 'strict' }, { ...ctx, offering }, '')
  assert.equal(withVote.expected_vote_version, 3)
  assert.equal(withVote.expected_offering_version, 7)
  assert.throws(() =>
    applicationInput('offering', { ...d, vote: 'strict', lab_weeks: '' }, { ...ctx, offering }, ''),
  )
  assert.throws(() =>
    applicationInput('offering', d, { ...ctx, my_pending_application_id: app.id }, ''),
  )
  const accepted = {
    ...app,
    status: 'approved' as const,
    result: {
      outcome: 'created' as const,
      target_id: oid,
      course_id: cid,
      teacher_id: tid,
      available: true,
      filled_fields: [],
    },
  }
  assert.equal(
    publishedApplicationLink(accepted),
    '/pages/resources/course?id=' + cid + '&offering_id=' + oid + '&teacher_id=' + tid + '&exact=1',
  )
  assert.equal(
    publishedApplicationLink({ ...accepted, result: { ...accepted.result, available: false } }),
    '',
  )
})
test('本人申请和提交使用真实路径、绑定原幂等键及上下文版本，拒绝跨组合投影', async () => {
  session.setToken('synthetic-learning-app')
  let posting = false
  const api = await resourcesRuntime(async (req) => {
    if (req.url.includes('offering-context'))
      return envelope({ ...ctx, course: { ...ctx.course, id: kid } })
    if (req.method === 'POST') {
      assert.ok(req.url.endsWith('/learning/applications'))
      assert.equal(req.header?.['Idempotency-Key'], 'same-command')
      posting = true
    }
    return envelope(req.method === 'POST' ? { ...app, vote_choice: null, vote_state: 'none' } : app)
  })
  try {
    assert.equal((await api.getLearningApplication(app.id)).id, app.id)
    await api.submitLearningApplication(
      applicationInput('offering', resubmissionDraft(app), ctx, ''),
      'same-command',
    )
    assert.equal(posting, true)
    await assert.rejects(api.getOfferingContext(tid, cid))
  } finally {
    session.clear()
  }
})

test('任课选择器跨页载入预选双方，超时后重开表单沿用原正文并接收回执', async () => {
  const s = await setupResourcePage('application-form', 'verified', {
    type: 'offering',
    teacher_id: tid,
    course_id: cid,
  })
  let tries = 0
  const firstPageTeacher = { ...ctx.teacher, id: kid, name: '第一位教师' }
  const firstPageCourse = { ...ctx.course, id: oid, name: '第一门课' }
  const verifiedReceipt = {
    ...app,
    status: 'pending',
    version: 1,
    decided_at: null,
    rejection_reason: null,
    resubmits_id: null,
    vote_state: 'deferred',
    vote_choice: 'balanced',
  }
  let release = () => {}
  const finish = new Promise<void>((resolve) => (release = resolve))
  s.transport(async (req) => {
    const url = new URL(req.url)
    if (url.pathname.endsWith('/offering-context')) return envelope(ctx)
    if (url.pathname.endsWith('/teachers') || url.pathname.endsWith('/courses')) {
      const t = url.pathname.endsWith('/teachers'),
        second = url.searchParams.get('cursor') === 'second'
      return envelope({
        items: [
          t ? (second ? ctx.teacher : firstPageTeacher) : second ? ctx.course : firstPageCourse,
        ],
        next_cursor: second ? null : 'second',
      })
    }
    if (req.method === 'POST') {
      if (++tries === 1) throw new Error('合成超时')
      await finish
      return envelope(verifiedReceipt, 201)
    }
    throw new Error('未预期的测试路由')
  })
  await s.show()
  assert.equal(s.runtime.ctx.value.teacher.id, tid)
  assert.ok(s.runtime.teacherOptions.value.some((x: { value: string }) => x.value === tid))
  assert.ok(s.runtime.courseOptions.value.some((x: { value: string }) => x.value === cid))
  Object.assign(s.runtime.draft, { vote: 'balanced', lab_weeks: '0', note: '按校历核对' })
  await s.runtime.send()
  assert.equal(s.runtime.pending.value.sending, false)
  assert.ok(s.runtime.fieldError.value.includes('原请求'))
  s.hide()
  const reopened = await s.mount()
  await s.show()
  assert.equal(reopened.draft.lab_weeks, '0')
  assert.equal(reopened.draft.vote, 'balanced')
  assert.equal(reopened.pending.value.key, s.runtime.pending.value.key)
  const response = s.runtime.send()
  release()
  await response
  assert.equal(reopened.confirmed.value.id, app.id)
  assert.equal(reopened.pending.value, undefined)
  const commands = s.api.calls.filter((v: { method: string }) => v.method === 'POST')
  assert.equal(commands.length, 2)
  assert.equal(commands[0].header['Idempotency-Key'], commands[1].header['Idempotency-Key'])
  assert.deepEqual(commands[0].data, commands[1].data)
  session.clear()
  assert.equal(reopened.confirmed.value, null)
  assert.equal(reopened.draft.note, '')
})

test('换号后到达的提交回执不能回填表单，也不能带出旧核对说明', async () => {
  const s = await setupResourcePage('application-form', 'verified', { type: 'course' })
  let release = () => {}
  const pending = new Promise<void>((resolve) => (release = resolve))
  s.transport(async (req) => {
    if (req.method === 'POST') {
      await pending
      return envelope({
        ...app,
        status: 'pending',
        decided_at: null,
        rejection_reason: null,
        type: 'course',
        facts: { name: '设计导论', type: 'general_elective' },
        vote_choice: null,
        vote_state: 'none',
      })
    }
    return envelope({ items: [], next_cursor: null })
  })
  await s.show()
  Object.assign(s.runtime.draft, { name: '设计导论', type: 'general_elective', note: '仅甲可见' })
  const response = s.runtime.send()
  session.setToken('synthetic-owner-b')
  if (s.user.user) s.user.user.id = 'synthetic-owner-b'
  release()
  await response
  assert.ok(!s.runtime.confirmed.value)
  assert.equal(s.runtime.pending.value, undefined)
  assert.equal(s.runtime.draft.note, '')
  session.clear()
})

test('旧教师页面和审核回执的开课已停用时，课程详情均不能回退到同课另一人', async () => {
  for (const extra of [{}, { exact: '1' }]) {
    const query = { id: cid, teacher_id: tid, offering_id: oid, ...extra }
    const s = await setupResourcePage('course', 'verified', query as Record<string, string>)
    s.transport(async () =>
      envelope({
        ...ctx.course,
        offerings: [{ ...offering, id: kid, teacher_id: kid, teacher_name: '其他教师' }],
      }),
    )
    await s.show()
    assert.equal(s.runtime.course.value, null)
    assert.equal(s.runtime.offering.value, undefined)
    assert.match(s.runtime.page.error.value, /当前不可查看/)
  }
  session.clear()
})

test('Go 可省略空教学事实、返回纳秒时间和空原因；审核回执关联错误时不打开其他开课', async () => {
  session.setToken('synthetic-learning-wire')
  const minimal = {
    teacher_id: tid,
    course_id: cid,
    teacher_name: '苏禾',
    course_name: '数据结构',
    course_type: 'professional_required',
    college_name: '计算机学院',
  }
  const wire = {
    ...app,
    facts: minimal,
    note: null,
    rejection_reason: null,
    submitted_at: '2026-12-01T01:02:03.123456789+08:00',
    decided_at: null,
    vote_choice: null,
    vote_state: 'none',
    status: 'pending',
  }
  const ok = await resourcesRuntime(async () => envelope({ items: [wire], next_cursor: null }))
  const page = await ok.listLearningApplications()
  assert.equal(page.items[0].facts.lab_weeks, undefined)
  const bad = await resourcesRuntime(async () =>
    envelope({
      ...wire,
      status: 'approved',
      result: {
        outcome: 'created',
        available: true,
        target_id: oid,
        teacher_id: kid,
        course_id: cid,
        filled_fields: [],
      },
    }),
  )
  await assert.rejects(bad.getLearningApplication(app.id))
  session.clear()
})

test('待确认命令明确返回冲突，重开的表单保留原字段并重新读取开课状态', async () => {
  const s = await setupResourcePage('application-form', 'verified', {
    type: 'offering',
    course_id: cid,
    teacher_id: tid,
  })
  let tries = 0
  s.transport(async (req) => {
    const url = new URL(req.url)
    if (url.pathname.endsWith('/offering-context'))
      return envelope({ ...ctx, offering: tries >= 2 ? offering : null })
    if (url.pathname.endsWith('/teachers'))
      return envelope({ items: [ctx.teacher], next_cursor: null })
    if (url.pathname.endsWith('/courses'))
      return envelope({ items: [ctx.course], next_cursor: null })
    if (++tries === 1) throw new Error('合成超时')
    return {
      statusCode: 409,
      data: {
        code: 409,
        error_code: 'VERSION_CONFLICT',
        request_id: 'synthetic-version',
        message: '版本已变化',
      },
    }
  })
  await s.show()
  Object.assign(s.runtime.draft, { vote: 'balanced', lab_weeks: '4', note: '甲的原说明' })
  await s.runtime.send()
  s.hide()
  const reopened = await s.mount()
  await s.show()
  await reopened.send()
  for (let i = 0; i < 100; i++) await Promise.resolve()
  assert.equal(reopened.pending.value, undefined)
  assert.equal(reopened.confirmed.value, null)
  assert.equal(reopened.ctx.value.offering.id, oid)
  assert.equal(reopened.draft.note, '甲的原说明')
  assert.equal(reopened.draft.lab_weeks, '4')
  assert.equal(reopened.stale.value, true)
  assert.match(reopened.fieldError.value, /重新确认/)
  session.clear()
})

test('学分申请区分未改、赋值和主动清空，专业课创建与重提使用当前正式档案', () => {
  const target = {
    ...ctx.course,
    type: 'general_elective' as const,
    credits: 2,
    credit_category: 'humanities' as const,
  }
  const d = {
    ...applicationDraft(),
    course_id: cid,
    credits: '3',
    credit_category: 'humanities' as const,
  }
  assert.deepEqual(applicationInput('course_credit', d, null, '', target), {
    type: 'course_credit',
    expected_course_version: 1,
    facts: { course_id: cid, changes: { credits: 3 } },
  })
  assert.deepEqual(
    applicationInput('course_credit', { ...d, credits: '2', credit_category: '' }, null, '', target)
      .facts.changes,
    { credit_category: null },
  )
  assert.deepEqual(
    applicationInput('course_credit', { ...d, credits: '' }, null, '', target).facts.changes,
    { credits: null },
  )
  assert.throws(
    () => applicationInput('course_credit', { ...d, credits: '2' }, null, '', target),
    /至少/,
  )
  for (const invalid of ['0', '-1', '1.5', '2147483648'])
    assert.throws(() =>
      applicationInput('course_credit', { ...d, credits: invalid }, null, '', target),
    )
  assert.deepEqual(
    applicationInput('course', { ...d, name: '算法', type: 'professional_required' }, null, '')
      .facts,
    { name: '算法', type: 'professional_required', credits: 3 },
  )
  assert.equal(
    applicationInput(
      'offering',
      { ...resubmissionDraft(app), lab_weeks: '0' },
      { ...ctx, offering },
      '',
    ).facts.offering_id,
    oid,
  )
})
test('按任课 ID 只读补充，加载与提交均核对原开课，不读取可选教师课程列表', async () => {
  const page = await setupResourcePage('application-form', 'verified', {
    type: 'offering',
    offering_id: oid,
  })
  page.transport(async (req) => {
    assert.match(req.url, new RegExp('offering-context\\?offering_id=' + oid + '$'))
    return envelope({ ...ctx, offering })
  })
  await page.show()
  assert.equal(page.runtime.ctx.value.offering.id, oid)
  assert.equal(page.runtime.draft.course_id, cid)
  page.runtime.choose('teacher_id', kid)
  assert.equal(page.runtime.draft.teacher_id, tid)
})
test('重新显示学分表单发现他人修改，重新确认仅保留学生已编辑的字段', async () => {
  const page = await setupResourcePage('application-form', 'verified', {
    type: 'course_credit',
    course_id: cid,
  })
  const c = {
    ...ctx.course,
    type: 'general_elective',
    credits: 18,
    credit_category: 'humanities',
    offerings: [],
  }
  page.transport(async () => envelope(structuredClone(c)))
  await page.show()
  assert.equal(page.runtime.draft.credits, '18')
  assert.deepEqual(page.runtime.courseCreditOptions.value, [
    { value: '', name: '清空学分' },
    ...Array.from({ length: 15 }, (_, i) => ({ value: String(i + 1), name: `${i + 1}学分` })),
    { value: '18', name: '18学分' },
  ])
  page.runtime.draft.credits = '3'
  page.hide()
  Object.assign(c, { version: 2, credit_category: 'science' })
  await page.show()
  assert.equal(page.runtime.stale.value, true)
  await page.runtime.refreshCredit()
  assert.equal(page.runtime.draft.credits, '3')
  assert.equal(page.runtime.courseCreditOptions.value.at(-1).value, '18')
  assert.equal(page.runtime.draft.credit_category, 'science')
})

test('原地重新登录后从路由恢复课程并重读正式学分，清除上一会话的输入', async () => {
  const s = await setupResourcePage('application-form', 'verified', {
    type: 'course_credit',
    course_id: cid,
  })
  let credits = 4
  s.transport(async (req) => {
    assert.ok(req.url.endsWith('/learning/courses/' + cid))
    return envelope({ ...ctx.course, credits, offerings: [] })
  })
  await s.show()
  s.runtime.draft.note = '上一会话的私人说明'
  s.runtime.draft.credits = '8'
  credits = 6
  session.setToken('synthetic-same-owner-reauthenticated')
  await s.loginReady()
  assert.equal(s.runtime.page.ready.value, true)
  assert.equal(s.runtime.draft.course_id, cid)
  assert.equal(s.runtime.draft.credits, '6')
  assert.equal(s.runtime.draft.note, '')
})

test('任课申请重新登录仅恢复来源课程；重提历史须由新会话重新读取', async () => {
  const s = await setupResourcePage('application-form', 'verified', {
    type: 'offering',
    course_id: cid,
  })
  s.transport(async (req) => {
    if (req.url.includes('/offering-context')) return envelope(ctx)
    return envelope({
      items: [req.url.includes('/teachers?') ? ctx.teacher : ctx.course],
      next_cursor: null,
    })
  })
  await s.show()
  await s.runtime.choose('teacher_id', tid)
  assert.equal(s.runtime.ctx.value.teacher.id, tid)
  session.setToken('synthetic-other-student')
  if (s.user.user) s.user.user.id = 'another-owner'
  await s.loginReady()
  assert.equal(s.runtime.draft.teacher_id, '')
  assert.equal(s.runtime.draft.course_id, cid)
  assert.equal(s.runtime.ctx.value, null)
  await s.runtime.choose('course_id', kid)
  assert.equal(s.runtime.draft.course_id, cid)

  const retry = await setupResourcePage('application-form', 'verified', {
    type: 'offering',
    resubmits_id: app.id,
  })
  let owner = true
  retry.transport(async (req) => {
    if (req.url.endsWith('/me/applications/' + app.id)) {
      return owner
        ? envelope({ ...app, facts: { ...app.facts, offering_id: oid } })
        : { statusCode: 404, data: { code: 404, error_code: 'NOT_FOUND' }, header: {} }
    }
    return envelope({ ...ctx, offering })
  })
  await retry.show()
  assert.equal(retry.runtime.draft.note, app.note)
  owner = false
  session.setToken('synthetic-another-session')
  if (retry.user.user) retry.user.user.id = 'another-owner'
  await retry.loginReady()
  assert.equal(retry.runtime.page.ready.value, false)
  assert.equal(retry.runtime.draft.note, '')
  assert.equal(retry.runtime.draft.course_id, '')
  assert.equal(retry.runtime.lockedOffering.value, '')
  assert.ok(retry.api.calls.at(-1)?.url.endsWith('/me/applications/' + app.id))
})

test('两类目录名称被明确拒绝后可改名重提，依赖故障保留原请求直至受理', async () => {
  for (const kind of ['teacher', 'course']) {
    const s = await setupResourcePage('application-form', 'verified', { type: kind })
    let attempts = 0
    s.transport(async (req) => {
      if (req.url.includes('/learning/colleges')) {
        return envelope({
          items: [{ id: kid, name: '计算机学院', enabled: true, version: 1 }],
          next_cursor: null,
        })
      }
      if (req.method !== 'POST') return envelope({ items: [], next_cursor: null })
      attempts++
      if (attempts <= 2) {
        const statusCode = attempts === 1 ? 409 : 503
        return {
          statusCode,
          header: {},
          data: {
            code: statusCode,
            error_code: statusCode === 409 ? 'STATE_CONFLICT' : 'DEPENDENCY_UNAVAILABLE',
            details: statusCode === 409 ? { reason: 'unsafe_text' } : undefined,
            request_id: 'synthetic-text-review',
          },
        }
      }
      return envelope(
        {
          ...app,
          type: kind,
          status: 'pending',
          facts: req.data?.facts,
          decided_at: null,
          rejection_reason: null,
          vote_choice: null,
          vote_state: 'none',
        },
        201,
      )
    })
    await s.show()
    Object.assign(s.runtime.draft, {
      name: '首次名称',
      type: 'professional_required',
      college_id: kid,
    })
    await s.runtime.send()
    assert.match(s.runtime.fieldError.value, /名称未通过内容检查/)
    assert.equal(s.runtime.pending.value, undefined)
    s.runtime.draft.name = '修改后名称'
    await s.runtime.send()
    assert.equal(s.runtime.pending.value.sending, false)
    await s.runtime.send()
    assert.equal(s.runtime.confirmed.value.status, 'pending')
    const [first, second, retry] = s.api.calls.filter(
      (req: { method: string }) => req.method === 'POST',
    )
    assert.notEqual(first.header['Idempotency-Key'], second.header['Idempotency-Key'])
    assert.equal(second.data.facts.name, '修改后名称')
    assert.deepEqual(retry, second)
  }
})

test('新申请需回显协议，原版结果未知的命令用原协议、同键同体恢复', async () => {
  session.setToken('synthetic-version-check')
  const original = {
    type: 'offering' as const,
    facts: { teacher_id: tid, course_id: cid },
    expected_offering_version: 0,
  }
  const receipt = { ...app, vote_choice: null }
  const api = await resourcesRuntime(async () => ({
    statusCode: 201,
    header: { 'Cache-Control': 'no-store' },
    data: { code: 0, message: '合成', data: receipt, request_id: 'version-fixture' },
  }))
  try {
    await assert.rejects(api.submitLearningApplication(original, 'original-key'), /接口返回格式/)
    assert.equal(api.calls[0].header['X-Learning-Version'], '2.2')
    assert.equal(
      (await api.submitLearningApplication(original, 'original-key', 'legacy')).id,
      receipt.id,
    )
    assert.equal(api.calls[1].header['X-Learning-Version'], undefined)
    assert.equal(api.calls[1].header['Idempotency-Key'], 'original-key')
    assert.deepEqual(api.calls[1].data, original)
  } finally {
    session.clear()
  }
})
