<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { callWhisper } from '@/api/whispers'
import WhisperIdentity from '@/components/WhisperIdentity.vue'
import { session } from '@/utils/session'
import { semiIdentityFor, semiReady } from '@/utils/whisper-content'
import type { WhisperTagsDraft } from '@/utils/whisper-content'
import type { ModuleConfig } from '@/types/whispers'
import { useUserStore } from '@/stores/user'
import { campuses, genders } from '@/types/wish'
import type { IdentityTags } from '@/types/wish'

const props = defineProps<{
  mode: 'named' | 'semi'
  tags: IdentityTags
  locked?: boolean
  disabled?: boolean
}>()
const emit = defineEmits<{
  'update:mode': [value: 'named' | 'semi']
  'update:tags': [value: IdentityTags]
}>()

const user = useUserStore()
const config = ref<ModuleConfig | null>(null)
const loading = ref(false)
const semiTags = computed<WhisperTagsDraft>(() => ({
  campus: props.tags.campus === 'any' ? '' : (props.tags.campus ?? ''),
  gender: props.tags.gender ?? '',
  grade: props.tags.grade ?? '',
}))
async function refresh() {
  if (loading.value) return
  const epoch = session.getEpoch()
  loading.value = true
  config.value = null
  try {
    const result = await callWhisper('whisperConfigGet', {})
    if (session.getEpoch() === epoch) config.value = result
  } catch {
    // 公开署名仍可使用，用户可重试读取受控标签。
  } finally {
    loading.value = false
  }
}
onMounted(refresh)

function selectedSemiTags(tags: WhisperTagsDraft): IdentityTags {
  return {
    ...(tags.campus ? { campus: tags.campus } : {}),
    ...(tags.gender ? { gender: tags.gender } : {}),
    ...(tags.grade ? { grade: tags.grade } : {}),
  }
}
function prepare() {
  if (props.mode !== 'semi') return {}
  const identity = semiIdentityFor(semiTags.value, config.value, '请至少选择一项身份标签。')
  return {
    identity_tags: identity.tags,
    identity_dictionary_version: identity.dictionary_version,
  }
}
function updateMode(mode: 'anonymous' | 'semi' | 'named') {
  if (mode !== 'anonymous') emit('update:mode', mode)
}
defineExpose({ prepare, refresh })

const namedPreview = computed(() => {
  const profile = user.validated ? user.user : null
  const tags = profile?.identity_tags
  const campus = tags?.campus
  const grade = tags?.grade
  const gender = tags?.gender
  const labels = profile?.hide_identity_tags
    ? ['身份标签已全局隐藏']
    : [
        campus !== 'any' ? campuses.find((item) => item.value === campus)?.label : '',
        profile?.grade_options?.find((item) => item.code === grade)?.label ?? grade,
        gender !== 'undisclosed' ? genders.find((item) => item.value === gender)?.label : '',
      ]
  return ['可公开头像 · 昵称 · 展示编号 · 公开主页', ...labels].filter(Boolean).join(' · ')
})
</script>

<template>
  <WhisperIdentity
    :mode="mode"
    :tags="semiTags"
    :config="config"
    :nickname="null"
    :disabled="!!disabled"
    :wish="{ locked, namedPreview }"
    profile-defaults
    @update:mode="updateMode"
    @update:tags="emit('update:tags', selectedSemiTags($event))"
  >
    <view v-if="!semiReady(config)" class="tag-pickers">
      <text class="ui-copy">{{ loading ? '正在读取身份标签…' : '半匿名标签暂不可用。' }}</text>
      <button v-if="!loading" class="ui-button" :disabled="disabled" @click="refresh">
        重新读取标签
      </button>
    </view>
    <text v-if="mode === 'named'" class="ui-copy">
      自动展示个人资料中的校区、年级和性别，全局隐藏设置优先。
    </text>
  </WhisperIdentity>
</template>

<style scoped lang="scss">
.tag-pickers {
  display: flex;
  flex-direction: column;
  gap: 12rpx;
}
</style>
