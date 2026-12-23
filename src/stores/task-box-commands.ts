import { ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { session } from '@/utils/session'
import { useUserStore } from '@/stores/user'
import type { BoxCommand } from '@/api/task-box'

// 只保存已公开任务的待核实操作，不持久化表单、图片路径或封存投递。
export const useTaskBoxCommands = defineStore('task-box-commands', () => {
  const user = useUserStore()
  const pending = ref<Record<string, BoxCommand>>({})
  watch(
    [() => session.getEpoch(), () => user.user?.id],
    () => {
      pending.value = {}
    },
    { flush: 'sync' },
  )
  function save(wish: string, command: BoxCommand) {
    if (!user.validated || !user.user?.id || !session.getToken() || pending.value[wish])
      return false
    pending.value[wish] = command
    return true
  }
  function forget(wish: string, key: string) {
    if (pending.value[wish]?.key === key) delete pending.value[wish]
  }
  return { pending, save, forget }
})
