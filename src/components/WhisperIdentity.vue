<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
import { computed, reactive, ref, watch } from 'vue'
import { campuses, genders } from '@/types/wish'
import type { WhisperTagsDraft } from '@/utils/whisper-content'
import {
  semiReady,
  publicTagName,
  whisperTagLabels,
  whisperTagsDraft,
} from '@/utils/whisper-content'
import IdentityLabel from '@/components/IdentityLabel.vue'
import WhisperNicknameSetup from '@/components/WhisperNicknameSetup.vue'
import type { IdentityInput, ModuleConfig, NicknameState } from '@/types/whispers'
import { useUserStore } from '@/stores/user'
import { useWhispersStore } from '@/stores/whispers'
import { session } from '@/utils/session'
const props = defineProps<{
  mode: IdentityInput['mode']
  tags: WhisperTagsDraft
  config: ModuleConfig | null
  nickname: NicknameState | null
  disabled: boolean
  profileDefaults?: boolean
  comment?: boolean
  originalNicknameUnavailable?: boolean
  wish?: { locked?: boolean; namedPreview: string; alias?: string }
}>()
const user = useUserStore()
const whispers = useWhispersStore()
const identityCampuses = campuses.filter((item) => item.value !== 'any')
const emit = defineEmits<{
  choosing: [value: boolean]
  'update:mode': [value: IdentityInput['mode']]
  'update:tags': [value: WhisperTagsDraft]
  'update:nickname': [value: NicknameState]
}>()
const semi = computed(() => semiReady(props.config))
const nicknameOpen = ref(false)
const displayedMode = computed(() => props.mode)
watch(nicknameOpen, (v) => emit('choosing', v))
const profileTags = computed<WhisperTagsDraft | null>(() => {
  if (!props.profileDefaults || !user.validated || user.user?.verification !== 'verified')
    return null
  const tags = user.user.identity_tags
  const campus = tags?.campus
  const gender = tags?.gender
  const grade = tags?.grade
  return {
    campus: campus && campus !== 'any' ? campus : '',
    gender: gender && gender !== 'undisclosed' ? gender : '',
    grade:
      grade && props.config?.grade_dictionary.items.some((item) => item.code === grade)
        ? grade
        : '',
  }
})
let selectedSemi = false
const uncheckedTags = reactive(whisperTagsDraft())
const candidates = computed<WhisperTagsDraft>(() => ({
  campus: props.tags.campus || uncheckedTags.campus || profileTags.value?.campus || '',
  gender: props.tags.gender || uncheckedTags.gender || profileTags.value?.gender || '',
  grade: props.tags.grade || uncheckedTags.grade || profileTags.value?.grade || '',
}))
const labels = computed(() => whisperTagLabels(candidates.value, props.config))
const fields = { campus: '校区', grade: '年级', gender: '性别' } as const
const modes = [
  { value: 'anonymous', label: '完全匿名' },
  { value: 'semi', label: '半匿名' },
  { value: 'named', label: '悄悄话昵称' },
] as const
const availableModes = computed(() =>
  props.wish
    ? ([
        { value: 'named', label: '公开署名' },
        { value: 'semi', label: '半匿名' },
      ] as const)
    : modes,
)
const noTags = computed(() => !props.tags.campus && !props.tags.gender && !props.tags.grade)
function candidate(mode: IdentityInput['mode']) {
  if (props.wish)
    return mode === 'named' ? props.wish.namedPreview : props.wish.alias || '发布后生成'
  if (mode === 'anonymous')
    return whispers.anonymousName || (whispers.anonymousError ? '读取失败' : '读取中')
  if (mode === 'named') {
    if (props.nickname?.active) return props.nickname.active.label
    if (!props.nickname) return '查看进度'
    if (['scanning', 'review_pending'].includes(props.nickname.candidate?.status || ''))
      return '审核中'
    return '去设置'
  }
  if (!semi.value) return '暂不可用'
  if (noTags.value) return '请选择标签'
  if (user.user?.hide_identity_tags) return '小鲤鱼'
  return publicTagName(props.tags, props.config) || '请核对标签'
}
const options = computed(() =>
  availableModes.value.map((item) => ({ ...item, name: candidate(item.value) })),
)
watch(
  [displayedMode, () => session.getEpoch(), () => props.config?.enabled],
  () => {
    if (!props.wish && props.config?.enabled) void whispers.loadAnonymousName()
  },
  { immediate: true },
)
function unavailable(mode: IdentityInput['mode']) {
  if (props.wish) return !!props.wish.locked || (mode === 'semi' && !semi.value)
  return (mode === 'semi' && !semi.value) || (mode === 'named' && !props.config?.enabled)
}
function choose(mode: IdentityInput['mode']) {
  if (props.disabled || unavailable(mode)) return
  nicknameOpen.value = !props.wish && mode === 'named' && !props.nickname?.active
  if (nicknameOpen.value) return
  if (props.mode === 'semi' || !noTags.value) selectedSemi = true
  if (mode === 'semi' && !selectedSemi && profileTags.value) {
    selectedSemi = true
    emit('update:tags', { ...profileTags.value })
  }
  emit('update:mode', mode)
}
function tag(field: keyof WhisperTagsDraft, value: string) {
  if (!props.disabled) emit('update:tags', { ...props.tags, [field]: value })
}
function toggleTag(field: keyof WhisperTagsDraft, event: unknown) {
  const checked = (event as { detail?: { value: boolean } }).detail?.value
  if (props.disabled || typeof checked !== 'boolean') return
  if (!checked)
    Object.assign(uncheckedTags, { [field]: labels.value[field] ? props.tags[field] : '' })
  tag(field, checked ? (candidates.value[field] ?? '') : '')
}
function pick(field: keyof WhisperTagsDraft, event: { detail: { value: string | number } }) {
  const index = Number(event.detail.value) - 1
  if (!Number.isInteger(index) || index < -1) return
  const value =
    field === 'campus'
      ? identityCampuses[index]?.value
      : field === 'gender'
        ? genders[index]?.value
        : props.config?.grade_dictionary.items[index]?.code
  tag(field, value ?? '')
}
</script>
<template>
  <view class="identity-card">
    <view class="identity-title" role="heading"><text>身份展示</text></view>
    <view class="identity-choices">
      <button
        v-for="item in options"
        :key="item.value"
        :aria-label="item.label + '，' + item.name"
        class="identity-option"
        :class="{ 'identity-selected': displayedMode === item.value }"
        :aria-pressed="displayedMode === item.value"
        :aria-expanded="
          !wish && item.value === 'named' && !nickname?.active ? nicknameOpen : undefined
        "
        :disabled="disabled || unavailable(item.value)"
        @click="choose(item.value)"
      >
        <text>{{ item.label }}</text
        ><IdentityLabel :value="item.name" /><text
          v-if="displayedMode === item.value"
          class="selected-check"
          >✓</text
        >
      </button>
    </view>
    <text v-if="wish?.locked" class="identity-hint">首次公开后身份模式固定。</text>
    <text v-if="!semi && !wish" class="identity-hint">身份标签暂不可用，仍可选择其他身份。</text>
    <template v-if="nicknameOpen">
      <WhisperNicknameSetup
        :initial-state="nickname"
        :disabled="disabled"
        @update:state="emit('update:nickname', $event)"
        @close="nicknameOpen = false"
      />
      <text v-if="mode !== 'named'" class="identity-hint">
        选用已审核的悄悄话昵称前，当前身份仍为{{ mode === 'semi' ? '半匿名' : '完全匿名' }}。
      </text>
    </template>
    <view v-else-if="displayedMode === 'semi' && semi && profileTags" class="tag-settings">
      <text class="identity-hint">
        {{
          Object.values(profileTags).some(Boolean)
            ? '来自个人资料，可选择展示的项目。'
            : '可在个人资料补充身份标签。'
        }}
      </text>
      <view v-for="(name, field) in fields" :key="field" class="tag-toggle">
        <view class="tag-caption">
          <text>{{ name }}</text>
          <text class="identity-hint">{{
            labels[field] || (tags[field] ? '原选项已停用' : '未填写')
          }}</text>
        </view>
        <switch
          :aria-label="`展示${name}`"
          :checked="!!tags[field]"
          :disabled="disabled || (!labels[field] && !tags[field])"
          @change="toggleTag(field, $event)"
        />
      </view>
    </view>
    <view v-else-if="displayedMode === 'semi' && semi">
      <text class="ui-copy">选择希望展示的标签。</text>
      <picker
        class="ui-picker"
        :disabled="disabled"
        :range="[{ value: '', label: '不公开' }, ...identityCampuses]"
        range-key="label"
        @change="runPageAction(() => pick('campus', $event))"
        ><text class="ui-copy"
          >校区：{{ campuses.find((item) => item.value === tags.campus)?.label || '不公开' }}</text
        ></picker
      >
      <picker
        class="ui-picker"
        :disabled="disabled"
        :range="[{ value: '', label: '不公开' }, ...genders]"
        range-key="label"
        @change="runPageAction(() => pick('gender', $event))"
        ><text class="ui-copy"
          >性别：{{ genders.find((item) => item.value === tags.gender)?.label || '不公开' }}</text
        ></picker
      >
      <picker
        class="ui-picker"
        :disabled="disabled"
        :range="[{ code: '', label: '不公开' }, ...(config?.grade_dictionary.items || [])]"
        range-key="label"
        @change="runPageAction(() => pick('grade', $event))"
        ><text class="ui-copy"
          >年级：{{
            config?.grade_dictionary.items.find((item) => item.code === tags.grade)?.label ||
            '不公开'
          }}</text
        ></picker
      >
    </view>
    <text v-if="displayedMode === 'semi' && noTags" class="identity-hint identity-warning">
      {{ wish ? '请至少选择一项身份标签。' : '保留至少一项，或选择完全匿名。' }}
    </text>
    <template v-if="!wish && displayedMode === 'anonymous'">
      <button
        v-if="whispers.anonymousError"
        class="ui-button"
        @click="whispers.loadAnonymousName()"
      >
        匿名署名读取失败，重试
      </button>
      <AutomaticRead
        scope="WhisperIdentity"
        :enabled="!!whispers.anonymousError"
        :busy="whispers.anonymousLoading"
        @read="whispers.loadAnonymousName()"
      />
    </template>
    <slot />
  </view>
</template>

<style scoped lang="scss">
@use '../styles/identity-editor';

.identity-choices .identity-option {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 6rpx;
  padding: 20rpx 10rpx;
  overflow: hidden;
}
.identity-option .selected-check {
  position: absolute;
  top: 4rpx;
  right: 6rpx;
  font-size: 20rpx;
}
@media (max-width: 340px) {
  .identity-choices {
    flex-direction: column;
  }
}
.tag-settings {
  display: flex;
  flex-direction: column;
}
.tag-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14rpx;
  min-height: 47px;
  border-bottom: 1px solid var(--theme-line);
}
.tag-caption {
  display: flex;
  flex-wrap: wrap;
  gap: 4rpx 12rpx;
  min-width: 0;
  font-size: 27rpx;
}
.tag-caption text {
  margin: 0;
}
.identity-warning {
  color: var(--theme-danger);
}
</style>
