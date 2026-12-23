import type {
  IdentityInput,
  ModuleConfig,
  NicknameState,
  OwnerPost,
  OwnerComment,
  Tags,
} from '../types/whispers.ts'
import { whisperSchemas } from './whispers-contract-extensions.ts'
import { matchesSchema } from './whispers-schema.ts'
import { campuses, genders } from '../types/wish.ts'

export type WhisperTagsDraft = {
  campus: Tags['campus'] | ''
  gender: Tags['gender'] | ''
  grade: string
}

export function whisperTagsDraft(identity?: IdentityInput | null): WhisperTagsDraft {
  return { campus: '', grade: '', gender: '', ...(identity?.mode === 'semi' ? identity.tags : {}) }
}

export function whisperTagLabels(
  tags: WhisperTagsDraft,
  config: Pick<ModuleConfig, 'enabled' | 'grade_dictionary' | 'semi_available'> | null,
) {
  return {
    campus: campuses.find((item) => item.value === tags.campus)?.label,
    grade: config?.grade_dictionary.items.find((item) => item.code === tags.grade)?.label,
    gender: genders.find((item) => item.value === tags.gender)?.label,
  }
}

// 服务端主帖与评论的标签称呼依次拼接校区、在用年级与性别。
export function publicTagName(
  tags: Partial<WhisperTagsDraft>,
  config: Parameters<typeof whisperTagLabels>[1],
) {
  const { campus, grade } = whisperTagLabels({ campus: '', grade: '', gender: '', ...tags }, config)
  return [
    campus,
    grade,
    tags.gender === 'male' ? '男生' : tags.gender === 'female' ? '女生' : '',
  ].join('')
}

export function whisperIdentityPreview(
  mode: IdentityInput['mode'],
  tags: WhisperTagsDraft,
  config: Pick<ModuleConfig, 'enabled' | 'grade_dictionary' | 'semi_available'> | null,
  approvedLabel?: string,
  hidden?: boolean,
  profileNickname?: string,
  hiddenLabel = '小鲤鱼',
  anonymousName = '',
) {
  if (mode === 'named') return approvedLabel || '悄悄话昵称暂不可用'
  if (mode === 'anonymous') return anonymousName
  if (hidden) return `${hiddenLabel} · 全局隐藏已开启`
  const labels = Object.values(whisperTagLabels(tags, config)).filter(Boolean)
  if (!labels.length) return '请选择要展示的标签'
  return [profileNickname?.trim(), ...labels].filter(Boolean).join(' · ')
}

export const whisperStates: Record<OwnerPost['status'] | OwnerComment['status'], string> = {
  draft: '草稿，尚未提交',
  scanning: '安全扫描中',
  review_pending: '等待人工审核',
  published: '已公开',
  rejected: '未通过审核',
  withdrawn: '已撤回，需再次显式提交',
  cancelled: '本次提交已取消',
  restricted: '当前内容受限',
  isolated: '内容已安全隔离',
  privacy_hold: '隐私处理中，正文不可读取',
  context_changed: '原帖上下文已变化',
}
export function whisperText(value: string, min = 1, max = 500) {
  const points = Array.from(value)
  if (
    !value.trim() ||
    points.length < min ||
    points.length > max ||
    points.some((p) => p.length === 1 && p.charCodeAt(0) >= 0xd800 && p.charCodeAt(0) <= 0xdfff)
  )
    throw new Error(`请填写${min}至${max}个字的非空白文字。`)
  return value
}
export function semiReady(
  config: Pick<ModuleConfig, 'enabled' | 'grade_dictionary' | 'semi_available'> | null,
): boolean {
  return !!(
    config?.semi_available &&
    config.grade_dictionary.version &&
    config.grade_dictionary.items.length
  )
}
export function identityFor(
  mode: IdentityInput['mode'],
  tags: WhisperTagsDraft,
  config: Pick<ModuleConfig, 'enabled' | 'grade_dictionary' | 'semi_available'> | null,
  nickname: Pick<NicknameState, 'active'> | null,
): IdentityInput {
  if (!config?.enabled) throw new Error('悄悄话尚未开放。')
  if (mode === 'anonymous') return { mode }
  if (mode === 'named') {
    if (!nickname?.active) throw new Error('请先设置并等待悄悄话昵称审核通过。')
    return { mode, nickname_version: nickname.active.nickname_version }
  }
  return semiIdentityFor(tags, config)
}

export function semiIdentityFor(
  tags: WhisperTagsDraft,
  config: Pick<ModuleConfig, 'enabled' | 'grade_dictionary' | 'semi_available'> | null,
  emptyMessage = '保留至少一项，或选择完全匿名。',
): Extract<IdentityInput, { mode: 'semi' }> {
  if (!tags.campus && !tags.grade && !tags.gender) throw new Error(emptyMessage)
  if (
    !config ||
    !semiReady(config) ||
    (tags.grade && !config.grade_dictionary.items.some((item) => item.code === tags.grade))
  )
    throw new Error('受控年级资料不可用，请选择可用的匿名方式。')
  const input = {
    mode: 'semi',
    tags: Object.fromEntries(Object.entries(tags).filter(([, value]) => value)),
    dictionary_version: config.grade_dictionary.version!,
  }
  if (!matchesSchema(whisperSchemas.IdentityInput!, input, whisperSchemas))
    throw new Error('请从受控选项选择身份标签。')
  return input as Extract<IdentityInput, { mode: 'semi' }>
}
export function mergeWhisperPage<T extends { id: string }>(
  old: T[],
  page: { items: T[]; next_cursor: string | null },
  previous: string | undefined,
  seen: Set<string>,
) {
  const next = page.next_cursor
  if (next !== null && (next === previous || seen.has(next))) throw new Error('分页游标重复。')
  if (previous) seen.add(previous)
  const merged = new Map(old.map((item) => [item.id, item]))
  for (const item of page.items) merged.set(item.id, item)
  return { items: [...merged.values()], cursor: next }
}
