import { computed, ref, watch } from 'vue'
import type { Ref } from 'vue'
import {
  getLearningComments,
  postLearningComment,
  withdrawLearningComment,
} from '@/api/learning-comments'
import { listReportTypes, submitReport } from '@/api/safety'
import type { MyLearningComment, PublicLearningComment } from '@/types/learning-comments'
import type { ReportInput, ReportType } from '@/types/safety'
import { acceptedSafety, findSafetyItem } from '@/utils/safety'
import {
  learningCommentLength,
  learningCommentLimit,
  learningCommentPreviewSize,
  trimLearningComment,
} from '@/utils/learning-comments'
import { resourceCommandKey } from '@/utils/resources'
import { RequestError } from '@/utils/request'

type Write =
  | { action: 'publish'; key: string; body: string; previousId?: string; sending: boolean }
  | { action: 'withdraw'; key: string; id: string; version: number; sending: boolean }

export function useLearningComments(
  selected: Ref<string>,
  ticket: () => () => boolean,
  subject: () => string,
  pageSize = learningCommentPreviewSize,
  scope: () => 'offering' | 'course' = () => 'offering',
) {
  const label = () => (scope() === 'course' ? '课程短评' : '授课体验')
  const targetKind = (): 'learning_course_comment' | 'learning_offering_comment' =>
    scope() === 'course' ? 'learning_course_comment' : 'learning_offering_comment'
  const rows = ref<PublicLearningComment[]>([])
  const mine = ref<MyLearningComment | null>(null)
  const total = ref<number | null>(null)
  const next = ref<string | null>(null)
  const mayPublish = ref(false)
  const mayWithdraw = ref(false)
  const loading = ref(false)
  const listError = ref('')
  const notice = ref('')
  const actionError = ref('')
  const uncertain = ref(false)
  const editor = ref<{ offeringId: string; previousId?: string } | null>(null)
  const draft = ref('')
  const length = computed(() => learningCommentLength(draft.value))
  const hasDraft = computed(() => editor.value !== null && length.value > 0)
  const commands = ref<Record<string, Write>>({})
  const pending = computed(() => commands.value[selected.value])
  const report = ref<{
    id: string
    types: ReportType[]
    code: string
    loading: boolean
    error: string
  } | null>(null)
  const reportCommands = ref<Record<string, { input: ReportInput; key: string; sending: boolean }>>(
    {},
  )
  const reportWrite = computed(() =>
    report.value ? reportCommands.value[report.value.id] : undefined,
  )
  const reported = ref<string[]>([])
  const confirmation = ref<'discard' | 'discard-both' | 'withdraw' | null>(null)
  let answer: ((confirmed: boolean) => void) | undefined
  let view = 0
  let query = 0
  let reportRead = 0
  const retryAppend = ref(false)
  const transientRead = ref(false)
  const seen = new Set<string>()

  function scoped() {
    const active = ticket()
    const generation = view
    const id = selected.value
    return () => active() && view === generation && id === selected.value
  }
  function clearList() {
    rows.value = []
    mine.value = null
    total.value = null
    next.value = null
    mayPublish.value = false
    mayWithdraw.value = false
    seen.clear()
    retryAppend.value = false
    transientRead.value = false
  }
  function clearView() {
    view++
    query++
    reportRead++
    settleConfirmation(false)
    clearList()
    report.value = null
    loading.value = false
    listError.value = ''
    actionError.value = ''
    notice.value = ''
    uncertain.value = false
  }
  function discard() {
    editor.value = null
    draft.value = ''
    actionError.value = ''
  }
  function settleConfirmation(confirmed: boolean) {
    answer?.(confirmed)
    answer = undefined
    confirmation.value = null
  }
  function confirm(kind: 'discard' | 'discard-both' | 'withdraw') {
    if (answer) return Promise.resolve(false)
    confirmation.value = kind
    return new Promise<boolean>((resolve) => {
      answer = resolve
    })
  }
  watch(
    subject,
    () => {
      discard()
      clearView()
      commands.value = {}
      reportCommands.value = {}
      reported.value = []
    },
    { flush: 'sync' },
  )
  watch(
    selected,
    () => {
      discard()
      clearView()
    },
    { flush: 'sync' },
  )

  function prepareDiscard() {
    const current = scoped()
    const original = draft.value
    const form = editor.value
    return {
      required: hasDraft.value,
      confirm,
      valid: () => current() && draft.value === original && editor.value === form && !answer,
      discard,
    }
  }

  // 两个编辑器共用一次离开确认。等待期间任一上下文或草稿已变，都保留原文。
  async function guardDraft(other?: ReturnType<typeof prepareDiscard>) {
    const first = prepareDiscard()
    const prompt = first.required ? first : other
    const both = first.required && other?.required
    if (prompt?.required && !(await prompt.confirm(both ? 'discard-both' : 'discard'))) return false
    if (!first.valid() || (other && !other.valid())) return false
    first.discard()
    other?.discard()
    return true
  }

  async function load(append = false) {
    if (!selected.value || (append && (loading.value || !next.value))) return
    const id = selected.value
    const cursor = append ? (next.value ?? undefined) : undefined
    const generation = ++query
    const active = scoped()
    const current = () => active() && generation === query
    listError.value = ''
    loading.value = true
    retryAppend.value = false
    transientRead.value = false
    try {
      const data = await getLearningComments(id, cursor, pageSize, scope())
      if (!current()) return
      if (!append) seen.clear()
      if (data.next_cursor && seen.has(data.next_cursor)) {
        listError.value = '列表位置已变化，请从第一页重新读取。'
        return
      }
      if (data.next_cursor) seen.add(data.next_cursor)
      const byId = new Map(append ? rows.value.map((row) => [row.id, row]) : [])
      data.items.forEach((row) => byId.set(row.id, row))
      rows.value = [...byId.values()]
      total.value = data.total
      next.value = data.next_cursor
      if (!append) {
        mine.value = data.my_comment
        mayPublish.value = data.can_publish
        mayWithdraw.value = data.can_withdraw
        if (
          !pending.value &&
          editor.value &&
          (data.my_comment?.status === 'pending' || data.my_comment?.status === 'published')
        )
          discard()
      }
    } catch (failure) {
      if (!current()) return
      const status = failure instanceof RequestError ? failure.statusCode : 0
      if ([401, 403, 404].includes(status)) {
        clearList()
        discard()
        report.value = null
      } else {
        retryAppend.value = append && status !== 400
        transientRead.value = status !== 400
      }
      listError.value =
        status === 404
          ? `当前${label()}不可查看。`
          : status === 401 || status === 403
            ? `当前账号无法查看${label()}，请重新登录或核对学生认证。`
            : status === 400
              ? '列表位置已变化，请从第一页重新读取。'
              : `${label()}暂时无法读取，请重试。`
    } finally {
      if (current()) loading.value = false
    }
  }

  function compose(previous?: MyLearningComment) {
    if (!mayPublish.value || pending.value) return
    notice.value = ''
    actionError.value = ''
    uncertain.value = false
    editor.value = { offeringId: selected.value, previousId: previous?.id }
    draft.value = previous?.body ?? ''
  }
  function writeFeedback(value: MyLearningComment) {
    const feedback = {
      pending: '评论已提交，待审核期间仅你可见。',
      published: '评论已公开。',
      rejected: '评论未通过审核，可查看原因。',
      withdrawn: '评论已撤回。',
      removed: '评论已下架，可查看处理结果。',
    }
    notice.value = feedback[value.status]
  }
  function definite(failure: unknown) {
    return (
      failure instanceof RequestError &&
      failure.statusCode >= 400 &&
      failure.statusCode < 500 &&
      ![408, 429].includes(failure.statusCode)
    )
  }
  async function send(command: Write, verify = false) {
    const id = selected.value
    const owner = subject()
    const active = scoped()
    const stillOwned = () => subject() === owner && commands.value[id]?.key === command.key
    const forget = () => {
      if (stillOwned()) delete commands.value[id]
    }
    const accept = async (value: MyLearningComment) => {
      if (!stillOwned()) return
      forget()
      if (!active()) {
        // 页面可能在写入期间返回并已经发出一次读取。确认后再读当前任课的权威状态。
        if (id === selected.value && ticket()()) await load()
        return
      }
      // 撤回回执已确定，即使后续刷新断网也应立即撤下已确认的公开行。
      if (value.status === 'withdrawn') {
        const wasPublic =
          rows.value.some((row) => row.id === value.id) ||
          (mine.value?.id === value.id && mine.value.status === 'published')
        rows.value = rows.value.filter((row) => row.id !== value.id)
        if (wasPublic && total.value !== null) total.value = Math.max(0, total.value - 1)
      }
      mine.value = value
      // 写回执不含发言资格，恢复新发表入口须等列表重新确认（作者可能已禁言）。
      mayPublish.value = false
      mayWithdraw.value = value.status === 'pending' || value.status === 'published'
      if (command.action === 'publish') discard()
      writeFeedback(value)
      await load()
    }
    commands.value[id] = { ...command, sending: true }
    actionError.value = ''
    uncertain.value = false
    notice.value = ''
    try {
      if (verify) {
        // 先查本人回执，再用原键核实未确认的写入，避免更换正文形成第二条评论。
        const fresh = await getLearningComments(id, undefined, pageSize, scope())
        if (!active() || !stillOwned()) return
        if (
          command.action === 'withdraw' &&
          fresh.my_comment?.id === command.id &&
          fresh.my_comment.status === 'withdrawn'
        ) {
          await accept(fresh.my_comment)
          return
        }
      }
      const result =
        command.action === 'publish'
          ? await postLearningComment(id, command.body, command.key, command.previousId, scope())
          : await withdrawLearningComment(command.id, command.version, command.key, scope())
      await accept(result)
    } catch (failure) {
      if (!stillOwned()) return
      if (definite(failure)) forget()
      if (!active()) return
      if (failure instanceof RequestError && failure.error_code === 'CONTENT_VIOLATION') {
        actionError.value = '内容未通过安全检测，请修改后再提交。'
      } else if (definite(failure)) {
        actionError.value = '评论或发言资格已变化，请核对最新状态。'
        await load()
      } else {
        uncertain.value = true
        actionError.value = '尚未确认操作结果，输入已保留，可以核实本次操作。'
      }
    } finally {
      if (stillOwned()) commands.value[id] = { ...command, sending: false }
    }
  }
  async function publish() {
    if (!mayPublish.value || pending.value || editor.value?.offeringId !== selected.value) return
    if (length.value < 1 || length.value > learningCommentLimit) {
      actionError.value = length.value
        ? '请将正文缩短至 500 字以内。'
        : `请输入${label()}，不能只填空白。`
      return
    }
    await send({
      action: 'publish',
      key: resourceCommandKey(),
      body: trimLearningComment(draft.value),
      previousId: editor.value.previousId,
      sending: false,
    })
  }
  async function withdraw() {
    const value = mine.value
    if (!value || !mayWithdraw.value || pending.value) return
    const active = scoped()
    if (!(await confirm('withdraw')) || !active() || pending.value) return
    await send({
      action: 'withdraw',
      id: value.id,
      version: value.version,
      key: resourceCommandKey(),
      sending: false,
    })
  }

  async function showReport(id: string) {
    if (reported.value.includes(id) || !rows.value.some((row) => row.id === id && row.can_report))
      return
    const active = scoped()
    const request = ++reportRead
    const state = { id, types: [] as ReportType[], code: '', loading: true, error: '' }
    report.value = state
    const current = () => active() && reportRead === request && report.value?.id === id
    const collected = new Map<string, ReportType>()
    try {
      await findSafetyItem(
        (cursor) => listReportTypes(cursor, true, targetKind()),
        (item) => {
          if (
            !item ||
            typeof item.code !== 'string' ||
            !item.code ||
            typeof item.label !== 'string' ||
            !item.label
          )
            throw new Error('举报类型异常')
          collected.set(item.code, item)
          return false
        },
        current,
      )
      if (!current()) return
      report.value = {
        ...state,
        types: [...collected.values()],
        loading: false,
        code: reportCommands.value[id]?.input.type_code ?? '',
        error: collected.size ? '' : '暂无可选举报类型。',
      }
    } catch {
      if (current())
        report.value = { ...state, loading: false, error: '举报类型读取失败，请重试。' }
    }
  }
  async function sendReport() {
    const currentReport = report.value
    if (!currentReport || currentReport.loading || reportWrite.value?.sending) return
    const old = reportWrite.value
    const retrying = old?.input.id === currentReport.id
    if (!retrying && !rows.value.some((row) => row.id === currentReport.id && row.can_report)) {
      currentReport.error = `这条${label()}当前不可举报。`
      return
    }
    const command =
      old?.input.id === currentReport.id
        ? old
        : {
            input: {
              target_kind: targetKind(),
              reason_scope: targetKind(),
              id: currentReport.id,
              type_code: currentReport.code,
            },
            key: resourceCommandKey(),
            sending: false,
          }
    if (
      !command.input.type_code ||
      (!retrying && !currentReport.types.some((choice) => choice.code === command.input.type_code))
    ) {
      currentReport.error = '请选择举报原因。'
      return
    }
    const active = scoped()
    const id = command.input.id
    reportCommands.value[id] = { ...command, sending: true }
    currentReport.error = ''
    try {
      if (!acceptedSafety(await submitReport(command.input, command.key, true)))
        throw new Error('举报回执异常')
      if (reportCommands.value[id]?.key !== command.key) return
      delete reportCommands.value[id]
      reported.value = [...reported.value, command.input.id]
      if (!active()) return
      report.value = null
      notice.value = '举报已提交，等待平台核查。'
    } catch (failure) {
      if (reportCommands.value[id]?.key !== command.key) return
      const rejected = definite(failure)
      if (rejected) delete reportCommands.value[id]
      else reportCommands.value[id] = { ...command, sending: false }
      if (!active()) return
      currentReport.error = rejected
        ? '举报未受理，请核对当前权限和评论。'
        : '尚未确认举报结果，可以重试本次举报。'
      if (rejected) {
        await load()
        if (active() && rows.value.some((row) => row.id === id && row.can_report)) {
          await showReport(id)
          if (report.value?.id === id && report.value.types.length)
            report.value.error = '举报未受理，请核对最新原因后重新选择。'
        }
      }
    }
  }

  return {
    rows,
    mine,
    total,
    next,
    mayPublish,
    mayWithdraw,
    loading,
    listError,
    notice,
    actionError,
    uncertain,
    editor,
    draft,
    length,
    hasDraft,
    pending,
    report,
    reportWrite,
    reported,
    confirmation,
    settleConfirmation,
    clearView,
    guardDraft,
    prepareDiscard,
    load,
    transientRead,
    retryAppend,
    retry: () => load(retryAppend.value),
    compose,
    publish,
    withdraw,
    showReport,
    sendReport,
    verify: () => (pending.value && !pending.value.sending ? send(pending.value, true) : undefined),
    closeReport: () => {
      if (reportWrite.value?.sending) return
      reportRead++
      report.value = null
    },
  }
}
