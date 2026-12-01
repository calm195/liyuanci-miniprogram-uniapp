import { ref, watch } from 'vue'
import { defineStore } from 'pinia'
import type { ApplicationInput, LearningApplication } from '@/types/learning'
import { session } from '@/utils/session'
import { useUserStore } from '@/stores/user'

import type { ApplicationDraft } from '@/utils/learning-application'
import type { RequestError } from '@/utils/request'

export interface SubmissionCommand {
  version?: '2.2'
  key: string
  body: ApplicationInput
  draft: ApplicationDraft
  sending: boolean
  result?: LearningApplication
  failure?: RequestError
}
export const useLearningApplicationCommands = defineStore('learning-application-commands', () => {
  const user = useUserStore()
  // 仅在当前账号会话内保存原请求，页面离开后仍可核实超时结果。
  const commands = ref<Record<string, SubmissionCommand>>({})
  const clear = () => {
    commands.value = {}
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
      if (old === 'verified' && old !== next) clear()
    },
    { flush: 'sync' },
  )
  return { commands }
})
