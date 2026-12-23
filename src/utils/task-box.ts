import type {
  BoxPhase,
  BoxHome,
  BoxPrivateCard,
  BoxProgress,
  BoxEvent,
  BoxReceipt,
  BoxTask,
  BoxPage,
  BoxHistory,
  BoxDetail,
} from '../types/task-box.ts'
import type { WishInput } from '../types/wish.ts'

export const revealed = (phase?: BoxPhase) => phase === 'open' || phase === 'closed'
export const collecting = (event: BoxEvent) => event.phase === 'collecting' && event.enabled
const dayMilliseconds = 86400000

// 只用服务端时间快照与前台经过时间计算。归零只要求重读期次，不能作为已开盒凭据。
export function boxCountdown(event: BoxEvent, elapsed: number) {
  if (!collecting(event)) return
  const remaining = Date.parse(event.opens_at) - Date.parse(event.server_time) - elapsed
  if (remaining <= 0) return { days: 0, nextIn: 0 }
  const days = Math.ceil(remaining / dayMilliseconds)
  return { days, nextIn: remaining - (days - 1) * dayMilliseconds }
}

export function phaseLabel(phase?: BoxPhase) {
  if (revealed(phase)) return '已开盒'
  if (phase === 'collecting') return '收集中'
  return phase === 'paused' ? '已停收' : '尚未开始'
}
export function submissionLabel(status: string) {
  switch (status) {
    case 'approved':
    case 'published':
    case 'accepted':
    case 'pending':
    case 'pending_review':
    case 'pending_scan':
    case 'submitted':
      return '已提交'
    case 'withdrawn':
      return '已撤回'
    case 'rejected':
      return '未通过'
    default:
      return '暂不可查看'
  }
}
export function validBoxBody(text: string) {
  return !!text.trim() && Array.from(text).length <= 500
}
export function checkBox<T>(check: T): asserts check {
  if (!check) throw new Error('任务盒信息不完整。')
}
const validText = (x: unknown) => typeof x === 'string' && !!x.trim()
const validNumber = (x: unknown) => Number.isSafeInteger(x) && Number(x) > 0
const validTime = (x: string) => validText(x) && Number.isFinite(Date.parse(x))
export function validPhase(x: BoxPhase) {
  return ['draft', 'scheduled', 'collecting', 'paused', 'open', 'closed'].includes(x)
}
export function boxEvent(event: BoxEvent) {
  checkBox(
    validText(event?.id) &&
      validText(event.name) &&
      validText(event.category) &&
      validText(event.tag) &&
      typeof event.description === 'string' &&
      typeof event.enabled === 'boolean' &&
      validNumber(event.version) &&
      validPhase(event.phase) &&
      validTime(event.server_time) &&
      validTime(event.starts_at) &&
      validTime(event.opens_at) &&
      Date.parse(event.opens_at) > Date.parse(event.starts_at) &&
      Array.isArray(event.kinds) &&
      event.kinds.length &&
      event.kinds.every(validText) &&
      new Set(event.kinds).size === event.kinds.length,
  )
  const now = Date.parse(event.server_time)
  checkBox(event.enabled === ['collecting', 'open', 'scheduled'].includes(event.phase))
  checkBox(
    event.phase !== 'paused' ||
      (now >= Date.parse(event.starts_at) && now < Date.parse(event.opens_at)),
  )
  checkBox(event.phase !== 'scheduled' || now < Date.parse(event.starts_at))
  checkBox(!revealed(event.phase) || now >= Date.parse(event.opens_at))
  checkBox(
    event.phase !== 'collecting' ||
      (event.enabled && now >= Date.parse(event.starts_at) && now < Date.parse(event.opens_at)),
  )
  return event
}
export function boxPage<T>(result: BoxPage<T>, page: number) {
  checkBox(
    result?.page === page &&
      validNumber(result.page_size) &&
      Array.isArray(result.items) &&
      result.items.length <= result.page_size &&
      Number.isSafeInteger(result.total) &&
      result.total >= result.items.length,
  )
  return result
}
// 封存状态使用单独的白名单，即使收到多余字段，也不能把原文或身份带到页面。
export function boxReceipt(receipt: BoxReceipt, id?: string): BoxReceipt {
  checkBox(
    validText(receipt?.id) &&
      validNumber(receipt.version) &&
      validText(receipt.status) &&
      (!id || receipt.id === id),
  )
  return {
    id: receipt.id,
    status: receipt.status,
    version: receipt.version,
    ...(receipt.sealed_preview_version === 1 ? { sealed_preview_version: 1 as const } : {}),
  }
}
function task(row: BoxTask, owner: boolean): BoxTask {
  const receipt = boxReceipt(row)
  checkBox(!row.replies || Array.isArray(row.replies))
  const replies = (row.replies ?? []).map((reply) => {
    const meta = boxReceipt(reply)
    checkBox(
      reply.status === 'approved' && validText(reply.body) && typeof reply.mine === 'boolean',
    )
    return {
      ...meta,
      kind: '',
      body: reply.body,
      mine: reply.mine,
      label: reply.label,
      created_at: reply.created_at,
      replies: [],
    }
  })
  if (receipt.status === 'withdrawn') {
    // 已撤回楼仅保留合规回复，不接收旧版正文、署名、任务类别或完成反馈。
    checkBox(replies.length)
    return { ...receipt, kind: '', body: '', mine: false, created_at: '', replies }
  }
  checkBox(
    row.status === 'approved' &&
      validText(row.kind) &&
      validText(row.body) &&
      typeof row.mine === 'boolean',
  )
  const feedback =
    row.feedback?.status === 'approved' ||
    (owner && ['pending', 'rejected'].includes(row.feedback?.status ?? ''))
      ? row.feedback
      : undefined
  if (feedback) {
    boxReceipt(feedback)
    checkBox(
      validText(feedback.body) &&
        Array.isArray(feedback.image_ids) &&
        feedback.image_ids.length <= 3 &&
        feedback.image_ids.every(validText) &&
        new Set(feedback.image_ids).size === feedback.image_ids.length,
    )
  }
  return {
    ...receipt,
    kind: row.kind,
    body: row.body,
    mine: row.mine,
    created_at: row.created_at,
    label: row.label,
    feedback: feedback
      ? {
          ...boxReceipt(feedback),
          body: feedback.body,
          image_ids: [...feedback.image_ids],
          ...(owner && feedback.status === 'rejected' && validText(feedback.reason)
            ? { reason: feedback.reason }
            : {}),
        }
      : undefined,
    replies,
  }
}
export function boxDetail(
  raw: BoxDetail,
  eventId: string,
  page: number,
  owner: boolean,
): BoxDetail {
  const event = boxEvent(raw?.event)
  checkBox(event.id === eventId && Array.isArray(raw.mine))
  const opened = revealed(event.phase)
  boxPage(opened ? raw : { ...raw, total: 0, items: [] }, page)
  const counts = boxProgress(raw, opened)
  if (opened && counts.task_count !== undefined) checkBox(counts.task_count <= raw.total)
  let sealed: Partial<BoxDetail> = {}
  if (!opened && raw.sealed_cards !== undefined) {
    checkBox(
      Array.isArray(raw.sealed_cards) &&
        raw.sealed_cards.length <= raw.page_size &&
        count(raw.legacy_sealed_count) &&
        typeof raw.has_more === 'boolean' &&
        validText(raw.list_version),
    )
    const cards = raw.sealed_cards.map(({ kind, label }) => {
      checkBox(event.kinds.includes(kind) && validText(label))
      return { kind, label }
    })
    sealed = {
      sealed_cards: cards,
      legacy_sealed_count: raw.legacy_sealed_count,
      has_more: raw.has_more,
      list_version: raw.list_version,
    }
  }
  if (!owner && raw.quota) {
    const { limit, used, remaining } = raw.quota
    checkBox(limit === 2 && count(used) && remaining === Math.max(0, limit - used))
    sealed.quota = { limit, used, remaining }
  }
  return {
    event,
    ...counts,
    ...sealed,
    items: opened ? raw.items.map((row) => task(row, owner)) : [],
    page,
    page_size: raw.page_size,
    total: opened ? raw.total : 0,
    mine: raw.mine.map((row) => boxReceipt(row)),
  }
}
export function historyRow(raw: BoxHistory, owner: boolean): BoxHistory {
  const receipt = boxReceipt(raw)
  checkBox(
    validText(raw.wish_id) &&
      validText(raw.event_id) &&
      validText(raw.event_name) &&
      typeof raw.title === 'string' &&
      validTime(raw.opens_at) &&
      validPhase(raw.phase),
  )
  const visibleTask = revealed(raw.phase) && raw.task ? task(raw.task, owner) : undefined
  if (visibleTask)
    checkBox(
      visibleTask.status === 'approved' &&
        (owner || (visibleTask.mine && visibleTask.id === raw.id)),
    )
  return {
    ...receipt,
    ...(owner ? boxProgress(raw, revealed(raw.phase)) : {}),
    ...(owner && raw.review_stage ? { review_stage: raw.review_stage } : {}),
    ...(!owner && validNumber(raw.ordinal) ? { ordinal: raw.ordinal } : {}),
    wish_id: raw.wish_id,
    title: raw.title,
    event_id: raw.event_id,
    event_name: raw.event_name,
    opens_at: raw.opens_at,
    phase: raw.phase,
    task: visibleTask,
  }
}
// 心愿编辑器沿用普通表单控件。专属请求只将期次与版本发给服务端，标签和期限不可由用户指定。
export function wishPayload(input: WishInput) {
  if (input.category !== 'task_box') {
    // 普通请求只携带表单允许提交的字段，避免旧版本缓存带入活动参数。
    const data: Partial<WishInput> = {}
    for (const key of [
      'title',
      'body',
      'topics',
      'title_topics',
      'image_ids',
      'identity_mode',
      'identity_tags',
      'identity_tags_from_profile',
      'identity_dictionary_version',
      'campus',
      'category',
      'reward_method',
      'reward_text',
      'duration_days',
    ] as const)
      if (input[key] !== undefined) Object.assign(data, { [key]: input[key] })
    return data as WishInput
  }
  checkBox(validText(input.task_box_event_id) && validNumber(input.expected_task_box_event_version))
  const {
    title,
    body,
    topics,
    title_topics,
    image_ids,
    identity_mode,
    identity_tags,
    identity_tags_from_profile,
    identity_dictionary_version,
    campus,
    category,
    task_box_event_id,
    expected_task_box_event_version,
  } = input
  return {
    title,
    body,
    topics,
    title_topics,
    image_ids,
    identity_mode,
    identity_tags,
    identity_tags_from_profile,
    identity_dictionary_version,
    campus,
    category,
    task_box_event_id,
    expected_task_box_event_version,
  }
}
export function receiptStorageKey(api: string, owner: string, wishId: string) {
  return ['task-box-submit', api, owner, wishId].map(encodeURIComponent).join(':')
}
export function combineRows<T extends { id: string }>(original: T[], next: T[]) {
  return [...new Map([...original, ...next].map((row) => [row.id, row])).values()]
}

const count = (x: unknown): x is number => Number.isSafeInteger(x) && Number(x) >= 0
export function boxProgress(row: BoxProgress, opened: boolean): BoxProgress {
  const { task_count, completed_count, card_kinds } = row
  if (task_count === undefined || (opened && completed_count === undefined)) return {}
  checkBox(count(task_count))
  if (opened) checkBox(count(completed_count) && completed_count <= task_count)
  if (card_kinds !== undefined)
    checkBox(
      Array.isArray(card_kinds) &&
        card_kinds.length <= Math.min(task_count, 5) &&
        card_kinds.every(validText),
    )
  return {
    task_count,
    ...(opened ? { completed_count } : {}),
    ...(card_kinds ? { card_kinds } : {}),
  }
}
export function boxHome(row: BoxHome) {
  checkBox(validTime(row?.server_time) && typeof row.can_create === 'boolean')
  const { box, event, can_create } = row
  if (event) checkBox(boxEvent(event).enabled && ['collecting', 'open'].includes(event.phase))
  else checkBox(event === null && !box && !can_create)
  if (can_create) checkBox(event && collecting(event) && box === null)
  if (!box) {
    checkBox(box === null)
    return row
  }
  checkBox(event && !can_create && validText(box.current_state))
  if (box.current_state === 'unavailable')
    return { ...row, box: { current_state: 'unavailable' } } as BoxHome
  checkBox(
    validText(box.wish_id) &&
      typeof box.title === 'string' &&
      Array.isArray(box.allowed_actions) &&
      box.allowed_actions.every(validText),
  )
  boxProgress(box, revealed(event.phase))
  return row
}
export function privateCard(
  row: BoxPrivateCard,
  id: string,
  wishId: string,
  eventId: string,
): BoxPrivateCard {
  checkBox(
    row?.id === id &&
      row.wish_id === wishId &&
      boxEvent(row.event).id === eventId &&
      !revealed(row.event.phase) &&
      validText(row.label) &&
      row.event.kinds.includes(row.kind) &&
      validNumber(row.revision) &&
      validText(row.body) &&
      validBoxBody(row.body) &&
      Array.isArray(row.allowed_actions) &&
      row.allowed_actions.every((k) => k === 'edit' || k === 'withdraw'),
  )
  return {
    id,
    wish_id: wishId,
    body: row.body,
    revision: row.revision,
    kind: row.kind,
    label: row.label,
    event: row.event,
    allowed_actions: row.allowed_actions,
  }
}
const swatches: Record<string, string> = {
  好好照顾自己: '#6f9d73',
  给你一点好运: '#cca554',
  去看点新的: '#ce8d56',
  学点新东西: '#6e90d0',
  试一次没试过的: '#8b7ac2',
}
export function cardColor(kind: string) {
  return Object.prototype.hasOwnProperty.call(swatches, kind) ? swatches[kind] : '#788984'
}
