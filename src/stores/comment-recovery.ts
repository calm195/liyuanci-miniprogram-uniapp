import { ref, watch } from 'vue'
import { defineStore } from 'pinia'
import type { GuideCommentInput } from '@/api/guides'
import type { WhisperPendingCommand } from '@/utils/whispers'
import { session } from '@/utils/session'

export type GuideCommentCommand = { key: string; feedback?: string; reconcile?: boolean } & (
  { data: GuideCommentInput } | { removal: string }
)

// 结果未确认的评论命令留在当前会话内存，普通离页后继续原键核实。
export const useCommentRecovery = defineStore('comment-recovery', () => {
  const guides = ref<Record<string, GuideCommentCommand>>({})
  const whispers = ref<Record<string, WhisperPendingCommand>>({})
  watch(
    () => session.getEpoch(),
    () => {
      guides.value = {}
      whispers.value = {}
    },
    { flush: 'sync' },
  )
  return { guides, whispers }
})
