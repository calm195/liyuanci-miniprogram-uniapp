<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppSheet from '@/components/AppSheet.vue'
import { interactionKey } from '@/api/interactions'
import { boxFailure, editMyCard, myBoxCard, refused, resolveCardEdit } from '@/api/task-box'
import { config } from '@/config'
import { useBoxScope } from '@/composables/use-box-scope'
import { useUserStore } from '@/stores/user'
import type { BoxEvent, BoxPrivateCard, BoxReceipt } from '@/types/task-box'
import { storage } from '@/utils/storage'
import { collecting, receiptStorageKey, revealed, validBoxBody } from '@/utils/task-box'
const props = defineProps<{ wishId: string; event: BoxEvent; locked: boolean }>()
const emit = defineEmits<{ changed: []; withdraw: [record: BoxReceipt] }>()
const user = useUserStore()
const card = ref<BoxPrivateCard>()
const text = ref('')
const editing = ref(false)
const busy = ref(false)
const error = ref('')
const unresolved = ref<{ id: string; key: string }>()
const storageKey = computed(
  () => receiptStorageKey(config.apiBaseUrl, user.user?.id || '', props.wishId) + ':edit',
)
let sequence = 0
function close() {
  sequence++
  busy.value = false
  text.value = ''
  editing.value = false
  card.value = undefined
  error.value = ''
}
function restore() {
  close()
  const stored =
    user.validated && user.user?.id
      ? storage.get<{ id: string; key: string }>(storageKey.value)
      : null
  unresolved.value = stored?.key && stored.id ? { id: stored.id, key: stored.key } : undefined
}
const scope = useBoxScope(restore, () => {
  close()
  unresolved.value = undefined
})
watch(
  [storageKey, () => props.event],
  () => {
    if (scope.visible()) restore()
  },
  { flush: 'sync' },
)
const canEdit = computed(
  () =>
    !!card.value &&
    collecting(props.event) &&
    collecting(card.value.event) &&
    card.value.allowed_actions.includes('edit'),
)
async function open(record: BoxReceipt) {
  if (
    props.locked ||
    busy.value ||
    record.sealed_preview_version !== 1 ||
    record.status !== 'submitted' ||
    revealed(props.event.phase) ||
    !user.validated ||
    !user.user?.id
  )
    return
  if (unresolved.value) {
    error.value = '请先核实上一次修改。'
    return
  }
  close()
  const ticket = sequence
  const active = scope.active()
  busy.value = true
  try {
    const row = await myBoxCard(record.id, props.wishId, props.event.id)
    if (!active() || sequence !== ticket) return
    if (row.event.version !== props.event.version || row.revision !== record.version) {
      emit('changed')
      error.value = '卡片已变化，请重新打开。'
      return
    }
    card.value = row
  } catch (e) {
    if (active() && sequence === ticket) error.value = boxFailure(e)
  } finally {
    if (active() && sequence === ticket) busy.value = false
  }
}
function startEdit() {
  const row = card.value
  if (!row || !canEdit.value || props.locked || busy.value) return
  text.value = row.body
  editing.value = true
}
function withdraw() {
  const row = card.value
  if (!row?.allowed_actions.includes('withdraw') || busy.value || props.locked) return
  close()
  emit('withdraw', {
    id: row.id,
    version: row.revision,
    status: 'submitted',
    sealed_preview_version: 1,
  })
}
function finish(saved: string, key: string, message: string) {
  if (storage.get<{ key: string }>(saved)?.key === key) storage.remove(saved)
  unresolved.value = undefined
  close()
  uni.$emit('app:notice', { kind: 'success', message })
  emit('changed')
}
async function save() {
  const row = card.value
  if (!row || !canEdit.value || !editing.value || busy.value || props.locked || unresolved.value)
    return
  if (!validBoxBody(text.value) || text.value === row.body) {
    error.value = '请修改正文并填写 1–500 字。'
    return
  }
  const ticket = sequence
  const active = scope.active()
  const saved = storageKey.value
  busy.value = true
  error.value = ''
  try {
    const answer = await uni.showModal({
      title: '重新提交审核？',
      content: '将保留原类别和署名，原卡面暂时撤下，重审仍占用原名额。',
      confirmText: '重新送审',
    })
    if (!active() || sequence !== ticket || !answer.confirm || !canEdit.value || props.locked)
      return
    // 持久化内容只含核实操作必需的目标和原键，不允许恢复或重发私稿。
    const key = interactionKey()
    if (storage.get(saved)) {
      restore()
      return
    }
    storage.set(saved, { id: row.id, key })
    try {
      await editMyCard(row, text.value, key)
      if (active() && sequence === ticket) finish(saved, key, '改稿已提交审核。')
    } catch (e) {
      if (!active() || sequence !== ticket) return
      if (refused(e)) {
        if (storage.get<{ key: string }>(saved)?.key === key) storage.remove(saved)
        close()
        error.value = boxFailure(e)
        emit('changed')
      } else {
        close()
        unresolved.value = { id: row.id, key }
        error.value = '修改结果待核实，请勿重复提交。'
      }
    }
  } catch {
    if (active() && sequence === ticket) error.value = '暂时无法确认本次修改，尚未发送。'
  } finally {
    if (active() && sequence === ticket) busy.value = false
  }
}
async function resolve() {
  const operation = unresolved.value
  if (!operation || busy.value || props.locked) return
  const saved = storageKey.value
  const ticket = sequence
  const active = scope.active()
  busy.value = true
  try {
    const result = await resolveCardEdit(operation.id, operation.key)
    if (active() && sequence === ticket)
      finish(saved, operation.key, result ? '已核实改稿已受理。' : '已核实改稿未受理。')
  } catch {
    if (active() && sequence === ticket) error.value = '暂时无法核实，请稍后重试。'
  } finally {
    if (active() && sequence === ticket) busy.value = false
  }
}
defineExpose({ open })
</script>
<template>
  <text v-if="busy && !card" class="ui-meta">正在核实我的卡…</text>
  <button
    v-if="unresolved"
    class="ui-button"
    :disabled="busy || locked"
    :loading="isPageActionPending('box-check-edit')"
    @click="runPageAction(resolve, 'box-check-edit')"
  >
    核实本次改稿
  </button>
  <AppNotice v-if="!card" :message="error" :kind="unresolved ? 'uncertain' : 'error'" />
  <AppSheet v-if="card" title="我的任务卡" :busy="busy" @close="close">
    <view class="ui-stack">
      <text class="ui-section-title">{{ card.kind }} · {{ card.label }}</text>
      <text class="ui-meta">开盒前仅你能在本人记录中查看正文。修改后需重新审核。</text>
      <textarea
        v-if="editing"
        v-model="text"
        class="ui-textarea"
        :disabled="busy || locked"
        :maxlength="-1"
      />
      <text v-else class="private-body">{{ card.body }}</text>
      <AppNotice :message="error" kind="error" />
      <button
        v-if="canEdit && editing"
        class="ui-button ui-button-primary"
        :disabled="busy || locked"
        :loading="isPageActionPending('box-edit-private')"
        @click="runPageAction(save, 'box-edit-private')"
      >
        重新送审
      </button>
      <button
        v-else-if="canEdit"
        class="ui-button ui-button-primary"
        :disabled="busy || locked"
        @click="startEdit"
      >
        编辑正文
      </button>
      <button
        v-if="!editing && card.allowed_actions.includes('withdraw')"
        class="ui-button"
        :disabled="busy || locked"
        @click="withdraw"
      >
        撤回这张卡
      </button>
    </view>
  </AppSheet>
</template>
<style scoped>
.private-body {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  padding: 26rpx;
  border-radius: 24rpx;
  background: var(--theme-mint);
  color: var(--theme-ink);
}
</style>
