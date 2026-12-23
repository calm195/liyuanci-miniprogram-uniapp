import { computed } from 'vue'
import type { BoxProgress } from '../types/task-box.ts'
import { displayDate, displayTime } from './time.ts'

// 日期来自帖子所属期次，跨年和非零点开盒均按北京时间展示。
export function boxDate(value?: string) {
  const date = displayDate(value)
  const short = date === '—' ? date : date.split('-').slice(1).map(Number).join('.')
  return { date, short, at: displayTime(value).replace(/-/g, '.'), dotted: date.replace(/-/g, '.') }
}

export function useBoxProgress(props: { data: BoxProgress; opened: boolean; compact?: boolean }) {
  const count = computed(() =>
    Number.isSafeInteger(props.data.task_count) && props.data.task_count! >= 0
      ? props.data.task_count
      : undefined,
  )
  const kinds = computed(() =>
    Array.isArray(props.data.card_kinds)
      ? props.data.card_kinds.slice(0, Math.min(props.compact ? 4 : 5, count.value ?? 0))
      : [],
  )
  const hasCards = computed(() => Array.isArray(props.data.card_kinds))
  const progress = computed(() => {
    const n = count.value
    if (n === undefined) return '任务进度待核实'
    if (!props.opened) return '已挂 ' + n + ' 张卡'
    if (!n) return '已开盒 · 暂无任务卡'
    const done = props.data.completed_count
    return Number.isSafeInteger(done) && done! >= 0 && done! <= n
      ? '已完成 ' + done + ' / ' + n
      : '完成进度待核实'
  })

  return { count, kinds, hasCards, progress }
}
