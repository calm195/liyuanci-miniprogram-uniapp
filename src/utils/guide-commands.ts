import { guideImageId, validGuideImageIds, type GuideIssue } from '@/utils/guide-markdown'
import type { GuideImage, GuideDraft, GuideSaveReceipt, GuideWriteReceipt } from '@/api/guides'
import type { GuideEditorCommand } from '@/utils/guide-recovery'
import { guideImageUrl } from '@/utils/guide-images'
import type { RequestError } from '@/utils/request'

const reasons: Record<string, string> = {
  REVIEW_PENDING: '已有待审任务，请查看或撤回。',
  MODE_UNAVAILABLE: '攻略送审暂时暂停。',
  VERIFICATION_REQUIRED: '请完成学生认证后送审。',
  GUIDE_TITLE_REQUIRED: '请填写攻略标题。',
  GUIDE_BODY_REQUIRED: '请填写可阅读的正文。',
  GUIDE_IMAGE_INVALID: '配图已失效，请原位更换或移除。',
  GUIDE_IMAGE_SCANNING: '请等待配图检测完成。',
  GUIDE_IMAGE_FAILED: '图片检测失败，请重试检测或移除。',
  GUIDE_IMAGE_REJECTED: '配图未通过检测，请更换或移除。',
  GUIDE_MARKDOWN_INVALID: '存在不支持的字符或排版，请修正后重试。',
  GUIDE_IMAGE_TARGET_INVALID: '插图引用无法识别，请重新插入。',
  GUIDE_IMAGE_LIST_INVALID: '配图清单无效，请检查重复或失效图片。',
  GUIDE_TITLE_LIMIT: '标题最多 120 字。',
  GUIDE_BODY_LIMIT: '排版后的正文最多 12,000 字。',
  GUIDE_BLOCK_LIMIT: '正文最多 500 个段落或插图块。',
  GUIDE_CAPTION_LIMIT: '每处图片说明最多 120 字。',
  GUIDE_REFERENCE_LIMIT: '正文最多插入 30 处图片。',
  GUIDE_IMAGE_LIMIT: '每篇攻略最多添加 10 张不同的图片。',
  VERSION_CONFLICT: '攻略已有更新，请对照最新版本。',
  IDEMPOTENCY_CONFLICT: '当前命令无法核实，请保留本地副本并检查攻略状态。',
  VALIDATION_FAILED: '攻略输入不符合要求，请核对后重试。',
  CONTENT_VIOLATION: '内容未通过检测，请修改后重试。',
  DEPENDENCY_UNAVAILABLE: '检测服务暂不可用，请稍后用原操作重试。',
}
export function guideIssueText(issue: GuideIssue) {
  const position = [
    Number.isSafeInteger(issue.block_index) && issue.block_index! >= 0
      ? '正文第 ' + (issue.block_index! + 1) + ' 块'
      : '',
    Number.isSafeInteger(issue.image_position) && issue.image_position! >= 0
      ? '配图 ' + (issue.image_position! + 1)
      : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    (position ? position + ' · ' : '') + (reasons[issue.error_code] || '请核对攻略状态后重试。')
  )
}
const sameIds = (a: string[], b: string[]) =>
  a.length === b.length && a.every((id, index) => id === b[index])
export const sameGuideContent = (a: GuideDraft, b: GuideDraft) =>
  a.title === b.title &&
  a.body === b.body &&
  a.category === b.category &&
  sameIds(a.image_ids, b.image_ids)
export function guideImagesReady(ids: string[], images: GuideImage[]) {
  return (
    ids.length === images.length &&
    new Set(images.map(({ id }) => id)).size === ids.length &&
    ids.every((id) => {
      const image = images.find((entry) => entry.id === id)
      return (
        image?.status === 'ready' &&
        ['thumbnail', 'preview', 'original'].every((variant) =>
          guideImageUrl(
            image,
            variant as 'thumbnail' | 'preview' | 'original',
            { kind: 'owner' },
            ids,
          ),
        )
      )
    })
  )
}
export function validGuideWrite(
  receipt: GuideWriteReceipt | undefined,
): receipt is GuideWriteReceipt {
  return (
    !!receipt &&
    guideImageId(receipt.id) &&
    Number.isSafeInteger(receipt.version) &&
    receipt.version > 0 &&
    typeof receipt.title === 'string' &&
    typeof receipt.body === 'string' &&
    typeof receipt.category === 'string' &&
    ['draft', 'pending', 'published', 'rejected', 'withdrawn'].includes(receipt.status) &&
    typeof receipt.can_submit === 'boolean' &&
    Array.isArray(receipt.submit_blockers) &&
    receipt.submit_blockers.every(
      (entry) =>
        entry &&
        typeof entry.error_code === 'string' &&
        [
          'REVIEW_PENDING',
          'MODE_UNAVAILABLE',
          'VERIFICATION_REQUIRED',
          'GUIDE_TITLE_REQUIRED',
          'GUIDE_BODY_REQUIRED',
          'GUIDE_IMAGE_INVALID',
          'GUIDE_IMAGE_SCANNING',
          'GUIDE_IMAGE_FAILED',
          'GUIDE_IMAGE_REJECTED',
        ].includes(entry.error_code),
    ) &&
    receipt.can_submit === (receipt.submit_blockers.length === 0) &&
    validGuideImageIds(receipt.image_ids) &&
    Array.isArray(receipt.images) &&
    receipt.images.every((image) => image && receipt.image_ids.includes(image.id)) &&
    new Set(receipt.images.map(({ id }) => id)).size === receipt.images.length
  )
}
export function guideSaveResult(
  action: Extract<GuideEditorCommand, { action: 'save' }>,
  receipt: GuideSaveReceipt | undefined,
) {
  const expected = (action.version ?? 0) + 1
  if (
    !validGuideWrite(receipt) ||
    (action.id && receipt.id !== action.id) ||
    receipt.saved_version !== expected ||
    receipt.version < expected
  )
    return 'unknown'
  if (receipt.version > expected) return 'conflict'
  if (
    !sameGuideContent(action.input, receipt) ||
    receipt.images.length !== receipt.image_ids.length
  )
    return 'unknown'
  return 'saved'
}

type ReviewCommand = Extract<GuideEditorCommand, { action: 'submit' | 'withdraw' }>
const currentStatuses = {
  pending: ['pending'],
  approved: ['published', 'draft'],
  rejected: ['rejected'],
  withdrawn: ['withdrawn'],
} satisfies Record<string, GuideWriteReceipt['status'][]>

export function guideReviewResult(
  action: ReviewCommand,
  receipt: GuideWriteReceipt | undefined,
  local: GuideDraft,
) {
  const attempt = receipt?.command_attempt
  const compatible: GuideWriteReceipt['status'][] | undefined =
    attempt && currentStatuses[attempt.status as keyof typeof currentStatuses]
  if (
    !validGuideWrite(receipt) ||
    receipt.id !== action.id ||
    receipt.version <= action.version ||
    !guideImageId(receipt.attempt_id) ||
    !attempt ||
    !guideImageId(attempt.id) ||
    !Array.isArray(compatible) ||
    (attempt.automatic !== undefined &&
      (typeof attempt.automatic !== 'boolean' ||
        (attempt.automatic && attempt.status !== 'approved'))) ||
    (action.action === 'withdraw' &&
      (attempt.id !== action.attempt || attempt.status !== 'withdrawn'))
  )
    return 'unknown'

  // 原尝试只说明该命令已执行。后续保存可以带同一尝试、不同的稿件内容与版本。
  const sameAttempt = receipt.attempt_id === attempt.id
  if (
    (sameAttempt && !compatible.includes(receipt.status)) ||
    (!sameAttempt && (attempt.status === 'pending' || receipt.version === action.version + 1))
  )
    return 'unknown'
  const sameTransition =
    action.action === 'withdraw'
      ? receipt.status === 'withdrawn'
      : (receipt.status === 'pending' && attempt.status === 'pending') ||
        (receipt.status === 'published' && attempt.status === 'approved')
  if (
    receipt.version !== action.version + 1 ||
    !sameAttempt ||
    !sameTransition ||
    !action.input ||
    !sameGuideContent(action.input, receipt) ||
    !sameGuideContent(action.input, local)
  )
    return 'conflict'
  return 'current'
}

const draftErrorStatus: Readonly<Record<string, number>> = {
  GUIDE_MARKDOWN_INVALID: 400,
  GUIDE_IMAGE_TARGET_INVALID: 400,
  GUIDE_IMAGE_LIST_INVALID: 400,
  GUIDE_IMAGE_INVALID: 409,
  GUIDE_IMAGE_SCANNING: 409,
  GUIDE_IMAGE_FAILED: 409,
  GUIDE_IMAGE_REJECTED: 409,
  GUIDE_TITLE_LIMIT: 422,
  GUIDE_BODY_LIMIT: 422,
  GUIDE_BLOCK_LIMIT: 422,
  GUIDE_CAPTION_LIMIT: 422,
  GUIDE_REFERENCE_LIMIT: 422,
  GUIDE_IMAGE_LIMIT: 422,
}

export function guideCommandRejected(action: GuideEditorCommand, failure?: RequestError) {
  if (!failure?.businessError) return false
  const { statusCode, error_code: code } = failure
  // 后端先按原键查找回执。下列校验或版本错误只会出现在命令未生效的路径。
  if (code === 'VERSION_CONFLICT') return !!action.id && statusCode === 409
  if (code === 'VALIDATION_FAILED') return statusCode === 400
  if (action.action !== 'save' && action.action !== 'submit') return false
  if (draftErrorStatus[code] === statusCode) return true
  if (code === 'REVIEW_PENDING') return !!action.id && statusCode === 409
  if (action.action !== 'submit') return false
  return (
    (code === 'MODE_UNAVAILABLE' && statusCode === 409) ||
    (code === 'VERIFICATION_REQUIRED' && statusCode === 403) ||
    (['GUIDE_TITLE_REQUIRED', 'GUIDE_BODY_REQUIRED', 'CONTENT_VIOLATION'].includes(code) &&
      statusCode === 422)
  )
}
