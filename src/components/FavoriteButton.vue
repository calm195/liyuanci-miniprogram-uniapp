<script setup lang="ts">
import { useLogin } from '@/composables/use-login'
const { requestLogin } = useLogin()
import { nextTick, onUnmounted, ref, watch } from 'vue'
import { onShow, onHide } from '@dcloudio/uni-app'
import AppIcon from '@/components/AppIcon.vue'
import { interactionKey, setFavorite } from '@/api/interactions'
import type { ContentKind } from '@/types/interactions'
import { session } from '@/utils/session'
import { pendingOperationMessage } from '@/utils/operation-feedback'
const props = defineProps<{
  kind: ContentKind
  targetId: string
  favorited?: boolean
  count?: number
  paired?: boolean
  compact?: boolean
  taskBox?: boolean
  browseOnly?: boolean
  deferLogin?: boolean
  refreshTarget?: (id: string) => Promise<boolean>
}>()
const emit = defineEmits<{ change: [active: boolean]; guest: [chosen: boolean] }>()
const active = ref(props.favorited === true)
const busy = ref(false)
const error = ref('')
const pending = ref<{
  kind: ContentKind
  id: string
  active: boolean
  key: string
  epoch: number
} | null>(null)
let generation = 0
let visible = true
watch(
  () => [props.targetId, props.kind, session.getEpoch()],
  () => {
    generation++
    active.value = props.favorited === true
    busy.value = false
    pending.value = null
    error.value = ''
  },
  { flush: 'sync' },
)
watch(
  () => props.favorited,
  (value) => {
    // 刷新投影不能抹掉尚未确认的写入意图和幂等键。
    if (!pending.value) active.value = value === true
  },
)
onShow(() => {
  visible = true
})
onHide(() => {
  visible = false
  generation++
  busy.value = false
  error.value = ''
})
onUnmounted(() => {
  visible = false
  generation++
})
async function toggle(chosen?: boolean) {
  if (!visible || busy.value) return
  if (props.browseOnly) {
    uni.$emit('app:notice', { message: '请先点击微信的「前往小程序」，再继续操作。', kind: 'info' })
    return
  }
  if (!session.getToken()) {
    const { kind, targetId } = props
    const intent = !active.value
    if (props.deferLogin) {
      emit('guest', intent)
      return
    }
    requestLogin(async () => {
      if (props.refreshTarget && !(await props.refreshTarget(targetId))) return
      await nextTick()
      if (visible && props.targetId === targetId && props.kind === kind && session.getToken())
        await toggle(intent)
    })
    return
  }
  const current = generation
  const command = pending.value ?? {
    kind: props.kind,
    id: props.targetId,
    active: chosen ?? !active.value,
    key: interactionKey(),
    epoch: session.getEpoch(),
  }
  pending.value = command
  busy.value = true
  error.value = ''
  try {
    const result = await setFavorite(command.kind, command.id, command.active, command.key)
    if (!visible || generation !== current || session.getEpoch() !== command.epoch) return
    active.value = result?.favorited ?? command.active
    pending.value = null
    emit('change', active.value)
    uni.$emit('app:notice', { message: active.value ? '收藏成功' : '已取消收藏', kind: 'success' })
  } catch (failure) {
    if (visible && generation === current && session.getEpoch() === command.epoch) {
      const status = (failure as { statusCode?: number }).statusCode ?? 0
      if (status >= 400 && status < 500 && ![408, 429].includes(status)) {
        pending.value = null
        error.value = '当前内容无法收藏。'
      } else
        error.value = pendingOperationMessage(
          failure,
          command.active ? '收藏' : '取消收藏',
          '核实本次收藏操作',
        )
    }
  } finally {
    if (generation === current) busy.value = false
  }
}
defineExpose({ toggle })
</script>
<template>
  <view class="favorite-control" :class="{ compact, taskBox, paired }"
    ><button
      class="favorite-button"
      :disabled="busy"
      :loading="isPageActionPending('favorite-toggle')"
      :aria-pressed="active"
      @click.stop="runPageAction(toggle, 'favorite-toggle')"
    >
      <AppIcon v-if="!paired" name="star" :active="active" :size="taskBox ? 25 : 32" /><text
        >{{ pending ? '核实收藏' : active ? '已收藏' : '收藏'
        }}{{ !pending && count !== undefined ? ' ' + count : '' }}</text
      ></button
    ><AppNotice :message="error" :kind="pending ? 'uncertain' : 'error'"
  /></view>
</template>
<style scoped>
.favorite-control {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}
button.favorite-button {
  display: inline-flex;
  align-items: center;
  gap: 10rpx;
  margin: 0;
  padding: 8rpx 0;
  min-height: 72rpx;
  background: transparent;
  color: var(--theme-teal);
  border: 0;
  border-radius: 0;
  font-size: 26rpx;
  line-height: 1.5;
}
.favorite-button text {
  margin: 0;
}
.favorite-control.compact {
  min-width: 0;
  align-items: flex-end;
}
.compact button.favorite-button {
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  padding: 0 4rpx;
  font-size: 24rpx;
  white-space: nowrap;
}
.taskBox button.favorite-button {
  width: var(--box-favorite-width, 184rpx);
  height: var(--box-favorite-height, 80rpx);
  padding: 0;
  justify-content: center;
  border: 2rpx solid #ede4da;
  border-radius: 22rpx;
  color: #63707a;
  font-size: 25rpx;
}
.taskBox button[aria-pressed='true'] {
  color: #c95137;
}
.paired button.favorite-button {
  color: var(--theme-ink);
  font-weight: 600;
  font-size: 28rpx;
  border-radius: 24rpx;
  border: 1px solid var(--theme-line);
  width: 100%;
  min-height: 44px;
  justify-content: center;
  box-sizing: border-box;
}
.paired button[aria-pressed='true'] {
  color: var(--theme-teal);
}
</style>
