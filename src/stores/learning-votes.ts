import { ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { useUserStore } from '@/stores/user'
import { session } from '@/utils/session'
import type { TeachingStyle } from '@/types/learning'
import type { ResourceFeedbackInput } from '@/types/resource'
export interface FeedbackCommand {
  id: string
  key: string
  input: ResourceFeedbackInput
  sending: boolean
}
export interface StyleCommand {
  protocol?: '2.2'
  id: string
  key: string
  style: TeachingStyle | null
  version: number
  sending: boolean
}
export interface FeedbackRefresh {
  id: string
  contentVersion: number
  result?: 'confirmed' | 'conflict'
}
interface StyleRefresh {
  courseId: string
  offeringId: string
  notice?: string
}
// 未知结果只绑定本次会话及原始目标。同一张详情重建时仍可重放原命令。
export const useLearningVotes = defineStore('learning-votes', () => {
  const user = useUserStore(),
    feedback = ref<Record<string, FeedbackCommand>>({}),
    style = ref<Record<string, StyleCommand>>({}),
    feedbackRefresh = ref<FeedbackRefresh | null>(null),
    styleRefresh = ref<StyleRefresh | null>(null)
  function clear() {
    feedback.value = {}
    style.value = {}
    feedbackRefresh.value = null
    styleRefresh.value = null
  }
  watch(() => session.getEpoch(), clear, { flush: 'sync' })
  watch(
    () => user.user?.id,
    (next, old) => {
      if (old && old !== next) clear()
    },
    { flush: 'sync' },
  )
  watch(
    () => user.user?.verification,
    (next, old) => {
      if (old === 'verified' && next !== old) clear()
    },
    { flush: 'sync' },
  )
  return { feedback, style, feedbackRefresh, styleRefresh }
})
