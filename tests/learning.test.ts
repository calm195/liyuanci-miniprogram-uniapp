import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { learningLink, resourceContext } from '../src/utils/learning.ts'
import {
  resourcesRuntime,
  setupResourcePage,
  resourceId,
  categoryId,
  learningEnvelope as envelope,
  feedbackReceipt,
  sample,
} from './support/resources-runtime.ts'
import { settle } from './support/page-runtime.ts'
import { session } from '../src/utils/session.ts'
import type { Input } from './support/resources-runtime.ts'
import type { TeachingStyle } from '../src/types/learning.ts'
const first = categoryId,
  second = 'ac230000-0000-4000-8000-000000000003',
  college = 'ac230000-0000-4000-8000-000000000004'
function offering(id: string) {
  return {
    id,
    course_id: resourceId,
    course_name: '数据结构',
    teacher_id: id,
    teacher_name: id === first ? '林澄' : '周宁',
    college_id: college,
    college_name: '信息工程学院',
    enabled: true,
    version: 1,
    classroom_weeks: 16,
    lab_weeks: 0,
    grading: null,
    can_vote: true,
    my_style: null as TeachingStyle | null,
    my_style_version: 0,
    style_summary: { strict: 2, balanced: 1, relaxed: 0 },
  }
}
const course = {
  id: resourceId,
  name: '数据结构',
  type: 'professional_required',
  credits: 4,
  credit_category: null,
  enabled: true,
  version: 1,
}
const empty = { items: [], next_cursor: null }
function latch() {
  let release = () => {}
  const promise = new Promise<void>((resolve) => {
    release = resolve
  })
  return { promise, release }
}
function entryUnavailable() {
  return {
    statusCode: 404,
    data: { code: 404, error_code: 'NOT_FOUND', message: '入口不再可用', request_id: 'synthetic' },
    header: { 'Cache-Control': 'no-store' },
  }
}
test('课程结果路由只传稳定标识，列表保留单资料有效数，详情直接确认点评', () => {
  assert.equal(
    learningLink('results', { course_id: resourceId, offering_id: first, kind: undefined }),
    `/pages/resources/results?course_id=${resourceId}&offering_id=${first}`,
  )
  assert.equal(
    resourceContext({
      category: { id: categoryId, name: '课程', is_course: true },
      course_name: '数据结构',
      offering_id: first,
      teacher_name: '林澄',
      college_name: '信息工程学院',
      kind: 'final_exam',
    }),
    '数据结构 · 林澄老师专属 · 信息工程学院 · 期末试卷',
  )
  for (const file of [
    'pages/resources/index',
    'pages/resources/teacher',
    'pages/resources/results',
    'components/LearningMaterials',
  ]) {
    const template = readFileSync(
      new URL('../src/' + file + '.vue', import.meta.url),
      'utf8',
    ).split('<template>')[1]!
    assert.doesNotMatch(template, /\}\}\s*(门|份)|(?:课程目录|资料列表|快捷分区|查找资料)<\/text/)
  }
  const detail = readFileSync(new URL('../src/pages/resources/detail.vue', import.meta.url), 'utf8')
  assert.doesNotMatch(detail, /提交反馈<|dictionaryItems|feedback-options-refresh/)
  const teacher = readFileSync(
    new URL('../src/pages/resources/teacher.vue', import.meta.url),
    'utf8',
  )
  assert.match(
    teacher,
    /:title="c\.name"\s+:subtitle="courseTypes\[c\.type\]"\s+:badge="creditLabel\(c\)"/,
  )
})
test('课程与开课校验、试卷归属及重放后当前选择', async () => {
  session.setToken('synthetic-learning-test')
  const target = offering(first),
    api = await resourcesRuntime(async (input) => {
      if (input.url.includes('style-vote'))
        return envelope({
          offering_id: first,
          my_style: 'relaxed',
          my_style_version: 4,
          can_vote: true,
          style_summary: { strict: 1, balanced: 2, relaxed: 4 },
        })
      if (input.url.includes('/feedback')) return envelope(feedbackReceipt('outdated', 4))
      if (input.url.includes('/learning/courses/'))
        return envelope({ ...course, offerings: [target] })
      return envelope({ items: [], next_cursor: null })
    })
  const d = await api.getCourse(resourceId)
  assert.equal(d.offerings[0].lab_weeks, 0)
  assert.equal(d.offerings[0].grading, null)
  target.course_id = second
  await assert.rejects(api.getCourse(resourceId))
  const v = await api.putStyle(first, 'strict', 1, 'same-key')
  assert.equal(v.my_style, 'relaxed')
  assert.equal(v.my_style_version, 4)
  const f = await api.putResourceFeedback(
    resourceId,
    { kind: null, expected_content_version: 2, expected_feedback_version: 1 },
    'same-feedback',
  )
  assert.equal(f.my_feedback.kind, 'outdated')
  await api.listResources({ course_id: resourceId, kind: 'final_exam' })
  assert.ok(api.calls.at(-1)!.url.includes('kind=final_exam'))
  await assert.rejects(async () => api.listResources({ scope: 'common', offering_id: first }))
})
test('开课评价改选、取消、未知重放与切换教师后的晚到响应按开课隔离', async () => {
  const s = await setupResourcePage('course')
  const a = offering(first),
    b = offering(second)
  let slow = false
  let done: () => void = () => {}
  s.transport(async (input) => {
    if (input.method === 'GET') return envelope({ ...course, offerings: [a, b] })
    const current = input.url.includes(first) ? a : b
    const choice = input.data?.style as TeachingStyle | null
    if (slow)
      await new Promise<void>((resolve) => {
        done = resolve
      })
    const previous = current.my_style
    if (previous) current.style_summary[previous]--
    if (choice) current.style_summary[choice]++
    current.my_style = choice
    current.my_style_version++
    return envelope({
      offering_id: current.id,
      my_style: choice,
      my_style_version: current.my_style_version,
      style_summary: current.style_summary,
      can_vote: true,
    })
  })
  await s.runtime.page.reload()
  assert.equal(s.runtime.selected.value, first)
  await s.runtime.vote('strict')
  assert.equal(s.runtime.offering.value.style_summary.strict, 3)
  await s.runtime.vote('balanced')
  assert.deepEqual(s.runtime.offering.value.style_summary, { strict: 2, balanced: 2, relaxed: 0 })
  await s.runtime.vote('balanced')
  assert.equal(s.runtime.offering.value.my_style, null)
  assert.equal(s.api.calls.at(-1)!.data?.style, null)
  slow = true
  const request = s.runtime.vote('relaxed')
  s.runtime.choose(second)
  done()
  await request
  assert.equal(s.runtime.offering.value.my_style, null)
  s.runtime.choose(first)
  assert.equal(s.runtime.offering.value.my_style, 'relaxed')
  s.transport(async () => {
    throw new Error('模拟超时')
  })
  await s.runtime.vote('strict')
  const original = s.api.calls.at(-1)!
  assert.ok(s.runtime.pending.value)
  s.transport(async () =>
    envelope({
      offering_id: first,
      my_style: 'balanced',
      my_style_version: 9,
      style_summary: { strict: 1, balanced: 2, relaxed: 3 },
      can_vote: true,
    }),
  )
  await s.runtime.vote()
  assert.deepEqual(s.api.calls.at(-1), original)
  assert.equal(s.runtime.offering.value.my_style, 'balanced')
  assert.equal(s.runtime.pending.value, undefined)
})

test('普通课程入口遇到开课停用时继续显示课程，指定开课的链接保留定位约束', async () => {
  for (const fixed of [false, true]) {
    const query: Record<string, string> = { id: resourceId }
    if (fixed) query.offering_id = first
    const s = await setupResourcePage('course', 'verified', query)
    const available = [offering(first), offering(second)]
    s.transport(async () => envelope({ ...course, offerings: available }))
    await s.show()
    assert.equal(s.runtime.selected.value, first)
    available.shift()
    await s.pullDown()
    if (fixed) {
      assert.equal(s.runtime.page.ready.value, false)
      assert.match(s.runtime.page.error.value, /任课记录当前不可查看/)
      assert.equal(s.runtime.offering.value, undefined)
    } else {
      assert.equal(s.runtime.offering.value.id, second)
      available.pop()
      await s.pullDown()
      assert.equal(s.runtime.page.ready.value, true)
      assert.equal(s.runtime.course.value.id, resourceId)
      assert.equal(s.runtime.offering.value, undefined)
    }
  }
})

test('返回课程时资格变为驳回，撤下旧课程并显示认证入口所需的提示', async () => {
  const s = await setupResourcePage('course')
  s.transport(async () => envelope({ ...course, offerings: [offering(first)] }))
  await s.show()
  assert.equal(s.runtime.page.ready.value, true)
  s.user.refresh = async () => {
    if (s.user.user) s.user.user.verification = 'rejected'
    s.user.validated = true
  }
  const requests = s.api.calls.length
  await s.pullDown()
  assert.equal(s.runtime.course.value, null)
  assert.equal(s.runtime.page.ready.value, false)
  assert.equal(s.runtime.page.busy.value, false)
  assert.match(s.runtime.page.gate.value, /认证未通过/)
  assert.equal(s.api.calls.length, requests)
})

test('下拉或返回遇到在途课程评价，按两种响应顺序重读确认票数', async () => {
  for (const scenario of ['refresh-read-first', 'refresh-write-first', 'return-read-first']) {
    const s = await setupResourcePage('course')
    const selected = offering(first)
    const finishWrite = latch()
    const finishOldRead = latch()
    let holdOldRead = false
    let count = 0
    s.transport(async (input) => {
      if (input.method === 'GET') {
        count++
        const snapshot = envelope({
          ...course,
          offerings: [structuredClone(selected), offering(second)],
        })
        if (holdOldRead) {
          holdOldRead = false
          await finishOldRead.promise
        }
        return snapshot
      }
      await finishWrite.promise
      selected.my_style = 'strict'
      selected.my_style_version = 1
      selected.style_summary.strict++
      const { my_style, my_style_version, style_summary, can_vote } = selected
      return envelope({ offering_id: first, my_style, my_style_version, style_summary, can_vote })
    })
    await s.runtime.page.reload()
    const writing = s.runtime.vote('strict')
    holdOldRead = scenario === 'refresh-write-first'
    if (scenario === 'return-read-first') s.hide()
    const refresh = scenario === 'return-read-first' ? s.show() : s.pullDown()
    if (!holdOldRead) await refresh
    else await settle()
    s.runtime.choose(second)
    assert.equal(s.runtime.offering.value.my_style, null)
    assert.equal(s.runtime.offering.value.style_summary.strict, 2)
    finishWrite.release()
    await writing
    await settle()
    finishOldRead.release()
    await refresh
    await settle()
    assert.equal(count, 3)
    assert.equal(s.runtime.selected.value, second)
    assert.equal(s.runtime.offering.value.my_style, null)
    s.runtime.choose(first)
    assert.equal(s.runtime.offering.value.my_style, 'strict')
    assert.equal(s.runtime.offering.value.style_summary.strict, 3)
    assert.equal(s.runtime.pending.value, undefined)
  }
})

test('资料在点评在途时返回或下拉，旧读取不得覆盖已完成的点评', async () => {
  for (const scenario of ['return-read-first', 'refresh-write-first']) {
    const s = await setupResourcePage('detail')
    const finishWrite = latch()
    const finishOldRead = latch()
    const original = s.detail()
    const confirmed = feedbackReceipt('valid', 1)
    let latest = original
    let holdOldRead = scenario === 'refresh-write-first'
    s.transport(async (input) => {
      if (input.method === 'GET') {
        const snapshot = envelope(latest)
        if (holdOldRead) {
          holdOldRead = false
          await finishOldRead.promise
        }
        return snapshot
      }
      await finishWrite.promise
      latest = {
        ...original,
        my_feedback: confirmed.my_feedback,
        my_feedback_version: confirmed.my_feedback_version,
        feedback_summary: confirmed.feedback_summary,
      }
      return envelope(confirmed)
    })
    const writing = s.runtime.submit('valid')
    if (scenario === 'return-read-first') s.hide()
    const read = scenario === 'return-read-first' ? s.show() : s.pullDown()
    if (scenario === 'return-read-first') await read
    else await settle()
    assert.equal(s.runtime.detail.value.my_feedback, null)
    assert.equal(s.runtime.pending.value.sending, true)
    await s.runtime.submit()
    finishWrite.release()
    await writing
    await settle()
    finishOldRead.release()
    await read
    await settle()
    assert.equal(s.runtime.detail.value.my_feedback.kind, 'valid')
    assert.equal(s.runtime.detail.value.feedback_summary.valid, 1)
    assert.equal(s.runtime.pending.value, null)
    assert.equal(s.api.calls.filter((call: Input) => call.method === 'PUT').length, 1)
  }
})

test('课程评价换号及资料点评换版后，旧命令不能回填或锁住新目标', async () => {
  const c = await setupResourcePage('course')
  const oldStyle = latch()
  c.transport(async (input) => {
    if (input.method === 'GET') return envelope({ ...course, offerings: [offering(first)] })
    await oldStyle.promise
    return envelope({
      offering_id: first,
      my_style: 'strict',
      my_style_version: 1,
      style_summary: { strict: 3, balanced: 1, relaxed: 0 },
      can_vote: true,
    })
  })
  await c.runtime.page.reload()
  const style = c.runtime.vote('strict')
  session.setToken('another-verified-session')
  if (c.user.user) c.user.user.id = 'another-verified-owner'
  await c.runtime.page.reload()
  oldStyle.release()
  await style
  await settle()
  assert.equal(c.runtime.offering.value.my_style, null)
  assert.equal(c.runtime.pending.value, undefined)

  const d = await setupResourcePage('detail')
  const newer = {
    ...d.detail(),
    version: 5,
    content_version: 3,
    feedback_summary: {
      content_version: 3,
      valid: 0,
      link_invalid: 0,
      incomplete: 0,
      outdated: 0,
      total: 0,
    },
  }
  const oldFeedback = latch()
  d.transport(async (input) => {
    if (input.method === 'GET') return envelope(newer)
    await oldFeedback.promise
    return envelope(feedbackReceipt('valid', 1))
  })
  const feedback = d.runtime.submit('valid')
  await d.pullDown()
  assert.equal(d.runtime.detail.value.content_version, 3)
  assert.equal(d.runtime.pending.value, null)
  oldFeedback.release()
  await feedback
  await settle()
  assert.equal(d.runtime.detail.value.my_feedback, null)
  assert.equal(d.runtime.detail.value.feedback_summary.valid, 0)
  assert.equal(d.runtime.page.notice.value, '')
})

test('反馈超时后禁言仍可复制和下载，恢复反馈权限后原样核实', async () => {
  for (const asFile of [false, true]) {
    const s = await setupResourcePage('detail')
    const downloadInfo = sample('resourceDownloadInfo')
    const file = asFile
      ? { id: first, name: '材料.pdf', content_type: 'application/pdf', size: 100 }
      : null
    const original = { ...s.detail(), file, allowed_actions: ['copy_download', 'submit_feedback'] }
    let muted = false
    let fail = true
    s.transport(async (input) => {
      if (input.method === 'PUT') {
        if (fail) throw new Error('合成超时')
        return envelope(feedbackReceipt('valid', 1))
      }
      if (input.url.includes('/download-info')) return envelope({ ...downloadInfo, file })
      return envelope({
        ...original,
        allowed_actions: muted ? ['copy_download'] : original.allowed_actions,
      })
    })
    await s.runtime.load()
    await s.runtime.submit('valid')
    const pending = s.api.calls.at(-1)!
    muted = true
    s.hide()
    await s.show()
    await s.runtime.submit()
    assert.equal(s.api.calls.filter((call: Input) => call.method === 'PUT').length, 1)
    if (asFile) {
      await s.runtime.downloadFile()
      assert.equal(s.runtime.downloaded.value?.path, '/synthetic/saved.pdf')
    } else {
      await s.runtime.copy(false)
      assert.equal(s.clipboard(), downloadInfo.copy_text)
    }
    assert.equal(s.api.calls.filter((call: Input) => call.url.includes('/download-info')).length, 1)
    assert.equal(s.runtime.pending.value.key, pending.header?.['Idempotency-Key'])
    muted = false
    fail = false
    await s.runtime.load()
    await s.runtime.submit()
    assert.deepEqual(s.api.calls.at(-1), pending)
    assert.equal(s.runtime.pending.value, null)
  }
})

test('晚到的点评核实不打断正在复制的资料操作', async () => {
  const s = await setupResourcePage('detail')
  const write = latch()
  const original = s.detail()
  const feedback = feedbackReceipt('valid', 1)
  const info = sample('resourceDownloadInfo')
  let current = original
  let detailReads = 0
  s.transport(async (input) => {
    if (input.method === 'PUT') {
      await write.promise
      current = {
        ...original,
        my_feedback: feedback.my_feedback,
        my_feedback_version: feedback.my_feedback_version,
        feedback_summary: feedback.feedback_summary,
      }
      return envelope(feedback)
    }
    if (input.url.includes('/download-info')) return envelope(info)
    detailReads++
    return envelope(current)
  })
  const voting = s.runtime.submit('valid')
  await s.pullDown()
  s.delayClipboard()
  const copying = s.runtime.copy(false)
  await settle()
  write.release()
  await voting
  assert.equal(detailReads, 1)
  assert.equal(s.clipboard(), info.copy_text)
  s.finishClipboard()
  await copying
  assert.equal(detailReads, 2)
  assert.equal(s.runtime.detail.value.my_feedback.kind, 'valid')
  assert.equal(s.runtime.pending.value, null)
  assert.equal(s.runtime.page.notice.value, '已复制')
})

test('分区 404 仅适用于带入口的列表，空映射仍可查看已发布指南', async () => {
  session.setToken('synthetic-entry-test')
  const api = await resourcesRuntime(async () => entryUnavailable())
  await assert.rejects(
    api.listResources({ entry_id: first }),
    (err) =>
      err instanceof Error &&
      err instanceof api.ResourceEntryUnavailable &&
      'statusCode' in err &&
      err.statusCode === 404 &&
      'error_code' in err &&
      err.error_code === 'NOT_FOUND',
  )
  await assert.rejects(
    api.listResources(),
    (err) =>
      err instanceof Error && err instanceof api.RequestError && 'code' in err && err.code === -3,
  )
  assert.equal(
    api.validResourceResponse(
      'resourcesList',
      {
        ...entryUnavailable(),
        data: { ...entryUnavailable().data, error_code: 'BAD_CODE' },
      },
      true,
    ),
    false,
  )

  const s = await setupResourcePage('results', 'verified', { entry_id: first })
  const guide = {
    academic_year: '2026',
    audience: '本院',
    source: '样例来源',
    body: '已发布样例',
    updated_date: '2026-11-30',
    source_url: null,
  }
  const entry = {
    id: first,
    name: '评优资格',
    version: 2,
    enabled: true,
    code: 'award-eligibility',
    group: 'award',
    entry_type: 'guide',
    category_ids: [],
    sort_order: 1,
    guide,
  }
  let mode: 'empty' | 'removed-before-list' | 'removed-before-entry' | 'removed-before-more' =
    'empty'
  s.transport(async (input) => {
    if (input.url.includes('/learning/entries/'))
      return mode === 'removed-before-entry' ? entryUnavailable() : envelope(entry)
    if (mode === 'removed-before-list' || input.url.includes('cursor=')) return entryUnavailable()
    if (mode === 'removed-before-more')
      return envelope({ ...sample('resourcesList'), next_cursor: 'more' })
    return envelope(empty)
  })
  await s.runtime.page.reload()
  assert.equal(s.runtime.page.ready.value, true)
  assert.deepEqual(s.runtime.entry.value.guide, guide)
  assert.deepEqual(s.runtime.list.rows.value, [])
  assert.equal(s.runtime.page.error.value, '')
  for (const unavailable of [
    'removed-before-list',
    'removed-before-entry',
    'removed-before-more',
  ] as const) {
    mode = unavailable
    await s.runtime.page.reload()
    if (mode === 'removed-before-more') {
      assert.ok(s.runtime.list.rows.value.length)
      await s.runtime.more()
    }
    assert.equal(s.runtime.page.ready.value, false)
    assert.match(s.runtime.page.error.value, /入口已停用或不可访问/)
    assert.deepEqual(s.runtime.list.rows.value, [])
  }
})

test('学习目录与广场分别保留条件；通选类别联动、专业课清类别并保持学分', async () => {
  const s = await setupResourcePage('index')
  const seen: URL[] = []
  s.transport(async (req) => {
    seen.push(new URL(req.url))
    return envelope({ items: [], next_cursor: null })
  })
  const courses = () =>
    seen.filter((u) => u.pathname.endsWith('/learning/courses')).at(-1)!.searchParams
  assert.deepEqual(
    s.runtime.creditOptions.map((option: { value: string }) => option.value),
    ['', ...Array.from({ length: 15 }, (_, index) => String(index + 1))],
  )
  await s.runtime.changeCredits('2')
  assert.equal(courses().get('credits'), '2')
  await s.runtime.changeCreditCategory('humanities')
  assert.equal(courses().get('type'), 'general_elective')
  assert.equal(courses().get('credits'), '2')
  assert.equal(courses().get('credit_category'), 'humanities')
  await s.runtime.switchTab('plaza')
  s.runtime.keyword.value = '学期'
  await s.runtime.search()
  await s.runtime.switchTab('learn')
  assert.equal(courses().get('credit_category'), 'humanities')
  assert.equal(courses().has('q'), false)
  await s.runtime.changeType('professional_required')
  assert.equal(courses().has('credit_category'), false)
  assert.equal(courses().get('credits'), '2')
  assert.equal(s.runtime.keyword.value, '学期')
  s.runtime.courseDraft.value = '数据结构'
  await s.runtime.changeCredits('15')
  assert.equal(courses().get('credits'), '15')
  assert.equal(courses().get('q'), '数据结构')
  await s.runtime.clearCourseFilters()
  for (const key of ['type', 'credits', 'credit_category', 'q'])
    assert.equal(courses().has(key), false)
  assert.equal(s.runtime.keyword.value, '学期')
})

test('无教师也能写整课短评，任课切换不丢原课草稿，撤销认证后清空两侧', async () => {
  const s = await setupResourcePage('course')
  let offerings: ReturnType<typeof offering>[] = []
  s.transport(async () => envelope({ ...course, offerings }))
  await s.runtime.page.reload()
  const { courseComments, comments } = s.runtime
  assert.equal(s.runtime.offering.value, undefined)
  assert.equal(courseComments.mayPublish.value, true)
  assert.equal(comments.total.value, null)
  courseComments.compose()
  courseComments.draft.value = '这门课的递归需要多练习。'
  offerings = [offering(first), offering(second)]
  await s.runtime.page.reload()
  await s.runtime.choose(second)
  assert.equal(s.runtime.offering.value.id, second)
  assert.equal(courseComments.draft.value, '这门课的递归需要多练习。')
  assert.equal(comments.draft.value, '')
  comments.compose()
  comments.draft.value = '本次任课的体验。'
  session.clear()
  assert.equal(courseComments.draft.value, '')
  assert.equal(comments.draft.value, '')
})

test('同课双草稿一次确认，取消或输入变化时完整保留，确认后一起清空', async () => {
  const s = await setupResourcePage('course')
  s.transport(async () => envelope({ ...course, offerings: [offering(first)] }))
  await s.runtime.page.reload()
  const { comments, courseComments, confirmLeave } = s.runtime
  comments.compose()
  courseComments.compose()
  comments.draft.value = '体验'
  courseComments.draft.value = '短评'
  const cancel = confirmLeave()
  assert.equal(comments.confirmation.value, 'discard-both')
  assert.equal(courseComments.confirmation.value, null)
  comments.settleConfirmation(false)
  assert.equal(await cancel, false)
  assert.equal(comments.draft.value, '体验')
  assert.equal(courseComments.draft.value, '短评')
  const edited = confirmLeave()
  courseComments.draft.value = '新短评'
  comments.settleConfirmation(true)
  assert.equal(await edited, false)
  assert.equal(comments.draft.value, '体验')
  assert.equal(courseComments.draft.value, '新短评')
  const confirmed = confirmLeave()
  comments.settleConfirmation(true)
  assert.equal(await confirmed, true)
  assert.equal(comments.draft.value, '')
  assert.equal(courseComments.draft.value, '')
})
