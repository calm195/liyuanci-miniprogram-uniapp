import { displayTime } from './time.ts'
import { shareCard } from './story.ts'
import { rewards } from '../types/wish.ts'
import { shareTitle } from './share.ts'
import type { ShareKind } from '../types/story.ts'
import type { WishPublicContent } from '../types/wish.ts'
import type { SharePaintItem } from './share-paint.ts'

export function shareDate(value?: string | null, dayOnly = false) {
  const match = /^\d{4}-(\d\d)-(\d\d) (\d\d:\d\d)$/.exec(displayTime(value))
  return match
    ? Number(match[1]) + ' 月 ' + Number(match[2]) + ' 日' + (dayOnly ? '' : ' ' + match[3])
    : ''
}

// 只显式选取可以离开小程序的公开字段，不透传完整帖子。
export function contentDrawing(
  kind: ShareKind,
  target: WishPublicContent,
  excerpt: boolean,
): SharePaintItem {
  const { title, tags } = shareCard({ target_kind: kind, target })
  if (kind === 'wish' && target.task_box_event_id) {
    const state = target.task_box_phase
    const receiving = state === 'collecting'
    const opened = state === 'open' || state === 'closed'
    const invite = receiving ? '来挂一张任务卡' : opened ? '来看看任务卡' : '一起等开盒'
    return {
      kind: 'box',
      name: '任务盒',
      title,
      state: opened ? 'opened' : state,
      invite,
      friendTitle: shareTitle(kind, target),
      time: shareDate(target.task_box_opens_at) + (opened ? ' 已开盒' : ' 开盒'),
      help: receiving
        ? '想一件在校园里就能完成的小事，写给愿主。开盒前，愿主也看不到你写的内容。'
        : opened
          ? '盒子已经打开。到原心愿看看公开的任务卡和愿主的完成反馈。'
          : '暂时不收新任务。等到开盒，再回来看看大家写下的小任务。',
    }
  }
  const story = kind === 'story'
  const when = story
    ? shareDate(target.published_at || target.first_published_at, true)
    : shareDate(target.expires_at)
  const topic = target.topics?.[0] || target.inherited_topics?.[0]
  return {
    kind,
    name: story ? '还愿故事' : '校园心愿',
    title,
    meta: tags,
    topic: topic ? '#' + topic.replace(/^#/, '') : '',
    time: when ? when + (story ? '还愿' : ' 截止') : '',
    reward: story
      ? ''
      : target.reward_text?.trim() ||
        rewards.find((r) => r.value === target.reward_method && r.value !== 'custom')?.label ||
        '',
    excerpt: excerpt ? target.body.trim().replace(/\s+/g, ' ') : '',
    invite: story ? '读完整故事' : '看看如何应愿',
  }
}
