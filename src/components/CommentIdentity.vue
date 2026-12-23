<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import IdentityLabel from './IdentityLabel.vue'
import { useCommentIdentity } from '@/stores/comment-identity'

import { campuses, genders } from '@/types/wish'
import type { IdentityInput, Tags } from '@/types/whispers'
const props = defineProps<{
  identity: IdentityInput
  caption: string
  disabled?: boolean
  fixed?: boolean
  task?: boolean
  settings?: boolean
  reopen?: boolean
  invalid?: string
}>()
const emit = defineEmits<{
  change: [identity: IdentityInput]
  configure: [target?: string]
  choosing: [pending: boolean]
}>()
const store = useCommentIdentity()

const profile = computed(() => store.candidates)
const expanded = ref(!!props.settings || !!props.reopen || !!props.task)
const picking = ref(false)
const error = ref('')
watch(picking, (v) => emit('choosing', v))
watch(
  () => props.identity,
  () => {
    picking.value = false
    error.value = ''
  },
)
const options = [
  { key: 'anonymous', label: '完全匿名' },
  { key: 'semi', label: '半匿名' },
  { key: 'named', label: '悄悄话昵称' },
] as const
const fields = [
  { key: 'campus', name: '校区' },
  { key: 'grade', name: '年级' },
  { key: 'gender', name: '性别' },
] as const
const selected = computed(() => (props.identity.mode === 'semi' ? props.identity.tags : {}))
const choices = computed(() => ({
  campus: campuses.filter((c) => c.value !== 'any'),
  grade:
    profile.value?.grade_dictionary.items.map((i) => ({ value: i.code, label: i.label })) ?? [],
  gender: genders.filter((g) => g.value !== 'undisclosed'),
}))
const labels = computed(() =>
  fields.map(({ key, name }) => {
    const value = selected.value[key]
    const label = choices.value[key].find((c) => c.value === value)?.label
    return { key, name, label }
  }),
)
const preview = computed(() =>
  props.invalid ? '请核对署名' : store.label(props.identity) || '请核对署名',
)
const modes = computed(() =>
  options.map((opt) => {
    const c = profile.value
    let name = '读取中'
    if (!c) name = store.loading ? '读取中' : '暂不可用'
    else if (opt.key === 'anonymous') name = c.anonymous?.label || '暂不可用'
    else if (opt.key === 'named')
      name =
        c.named?.active?.label || (c.named?.state === 'unavailable' ? '暂不可用' : '设置或查进度')
    else if (noTags.value || c.semi?.state !== 'ready') name = '暂无可用标签'
    else if (props.identity.mode === 'semi') name = preview.value
    else name = c.hide_identity_tags ? '小鲤鱼' : c.profile_nickname || '请选择标签'
    return { ...opt, name }
  }),
)
function save(id: IdentityInput) {
  if (props.disabled || props.fixed) return
  try {
    const result = store.choose(id)
    picking.value = false
    error.value = ''
    emit('change', result)
  } catch (e) {
    error.value = e instanceof Error ? e.message : '评论身份未保存'
  }
}
function choose(mode: IdentityInput['mode']) {
  if (props.disabled || props.fixed) return
  error.value = ''
  if (mode === 'semi') {
    if (noTags.value) return
    if (props.identity.mode === 'semi' && !store.issue(props.identity)) save(props.identity)
    else picking.value = !picking.value
  } else if (mode === 'named') {
    const active = profile.value?.named?.active
    if (!active) {
      if (profile.value?.named?.state === 'unavailable') {
        error.value = '昵称暂不可用，原身份继续生效'
        return
      }
      emit('configure')
      return
    }
    save({ mode, nickname_version: active.nickname_version })
  } else save({ mode })
}
function profileValue(key: keyof Tags) {
  const value = profile.value?.profile_tags?.[key]
  return choices.value[key].some((i) => i.value === value) ? value : undefined
}
const noTags = computed(() => fields.every(({ key }) => !profileValue(key)))
function completeProfile() {
  if (props.settings) uni.navigateTo({ url: '/pages/settings/index' })
  else emit('configure', 'profile')
}
function toggle(key: keyof Tags) {
  const c = profile.value
  if (!c?.grade_dictionary.version || props.disabled || props.fixed) return
  const tags: Tags = picking.value ? {} : { ...selected.value }
  if (tags[key]) delete tags[key]
  else {
    const value = profileValue(key)
    if (!value) {
      error.value = '未填写该资料，请使用其他标签'
      return
    }
    Object.assign(tags, { [key]: value })
  }
  if (!Object.keys(tags).length) {
    error.value = '半匿名至少保留一项'
    return
  }
  save({ mode: 'semi', tags, dictionary_version: c.grade_dictionary.version })
}
</script>
<template>
  <view class="comment-choice">
    <button
      v-if="!settings"
      class="summary"
      :class="{ profile: settings }"
      :disabled="disabled || fixed || settings"
      @click="expanded = !expanded"
    >
      <text v-if="!settings" class="caption">{{ caption }}</text>
      <view v-if="!expanded || fixed" class="preview">
        <text class="clip"
          >{{ options.find((o) => o.key === identity.mode)?.label }} · {{ preview }}</text
        ></view
      >
      <text v-if="!settings && !fixed" class="arrow">{{ expanded ? '收起' : '切换' }}</text>
    </button>
    <view v-if="expanded && !fixed" class="modes">
      <button
        v-for="opt in modes"
        :key="opt.key"
        :aria-label="opt.label + '，' + opt.name"
        class="mode"
        :class="{ chosen: !invalid && identity.mode === opt.key }"
        :disabled="disabled || (opt.key === 'semi' && noTags)"
        :aria-pressed="!invalid && identity.mode === opt.key"
        @click="choose(opt.key)"
      >
        <text class="clip">{{ opt.label }}</text>
        <IdentityLabel :value="opt.name" />
        <text v-if="!invalid && identity.mode === opt.key" class="tick">✓</text>
      </button>
    </view>
    <view v-if="expanded && !fixed && (picking || identity.mode === 'semi')" class="tags">
      <button
        v-for="tag in labels"
        :key="tag.key"
        class="tag"
        :class="{ on: !!tag.label && !picking }"
        :disabled="disabled || (!profileValue(tag.key) && !tag.label)"
        :aria-pressed="!!tag.label && !picking"
        @click="toggle(tag.key)"
      >
        <text class="clip">{{
          tag.label && !picking
            ? '✓ ' + tag.label
            : profileValue(tag.key)
              ? '＋ ' + tag.name
              : tag.name + '未填'
        }}</text>
      </button>
    </view>
    <view v-if="expanded && !fixed && noTags" class="missing"
      ><text class="sub">暂无可用资料</text
      ><button @click="completeProfile">去补充资料 ›</button></view
    >
    <text v-else-if="picking || error || store.issue(identity) || invalid" class="sub">{{
      error || (picking ? '请选择至少一项' : store.issue(identity) || invalid)
    }}</text>
    <text
      v-else-if="expanded && identity.mode === 'semi' && profile?.hide_identity_tags"
      class="sub"
      >标签已全局隐藏</text
    >
  </view>
</template>
<style scoped>
.comment-choice {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
  min-width: 0;
}
.comment-choice button {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--theme-ink);
  background: transparent;
  margin: 0;
  padding: 0;
  border: 0;
  font-size: 26rpx;
  line-height: 1.35;
  min-width: 0;
}
.comment-choice button::after {
  border: none;
}
.comment-choice .summary {
  width: 100%;
  gap: 12rpx;
  min-height: 76rpx;
  opacity: 1;
}
.caption,
.sub,
.arrow {
  color: var(--theme-muted);
  font-size: 26rpx;
}
.caption {
  margin-right: auto;
  flex-shrink: 0;
}
.preview {
  min-width: 0;
  text-align: left;
  font-weight: 600;
  font-size: 28rpx;
  max-width: 12em;
}
.clip {
  display: block;
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.modes,
.tags {
  display: flex;
  gap: 12rpx;
}
.comment-choice .mode {
  border: 2rpx solid var(--theme-line);
  border-radius: 22rpx;
  flex: 1 1 0;
  min-height: 44px;
  position: relative;
  padding: 20rpx 8rpx;
}
.comment-choice .chosen,
.comment-choice .on {
  color: var(--theme-teal);
  background: var(--theme-mint);
  border-color: var(--theme-teal);
}
.comment-choice .chosen {
  font-weight: 600;
}
.tick {
  position: absolute;
  top: 0;
  right: 6rpx;
  font-size: 20rpx;
}
.tags {
  flex-wrap: wrap;
}
.comment-choice .tag {
  font-size: 26rpx;
  flex: 1 1 0;
  min-height: 72rpx;
  padding: 0 16rpx;
  border: 2rpx dashed var(--theme-comment-edge, var(--theme-line));
  border-radius: 20rpx;
  max-width: 100%;
}
.comment-choice .tag[disabled] {
  opacity: 0.5;
}
.comment-choice .summary.profile {
  justify-content: flex-start;
  gap: 24rpx;
  padding-bottom: 14rpx;
}
.profile .preview {
  font-size: 34rpx;
}
.preview .sub {
  font-size: 24rpx;
  font-weight: 400;
  margin-top: 4rpx;
}
.comment-choice .tag.on {
  background: var(--theme-comment-soft, #f4f6f8);
  border: 2rpx solid transparent;
  color: var(--theme-ink);
}
.comment-choice .tag:not(.on) {
  color: var(--theme-muted);
}
.comment-choice .mode,
.comment-choice .tag {
  box-sizing: border-box;
  overflow: hidden;
}
.comment-choice .mode .clip {
  flex: 1;
  text-align: center;
}
.missing {
  display: flex;
  align-items: center;
  gap: 12rpx;
}
.missing button {
  color: var(--theme-teal);
  font-weight: 600;
  font-size: 26rpx;
  width: auto;
  padding: 8rpx 0;
}
.comment-choice .mode .clip,
.comment-choice .tag .clip,
.comment-choice .preview .clip {
  display: block;
  height: auto;
  min-height: 0;
  padding: 0;
  margin: 0;
  line-height: 1.4;
}
.comment-choice .mode,
.comment-choice .tag {
  text-align: center;
  display: flex;
  align-items: center;
  justify-content: center;
}
.comment-choice .mode .tick {
  position: absolute;
  top: 4rpx;
  right: 4rpx;
  line-height: 1;
  font-weight: 700;
  font-size: 20rpx;
}
.comment-choice text,
.comment-choice .caption,
.comment-choice .sub,
.comment-choice .arrow {
  margin: 0;
  min-height: 0;
  line-height: 1.4;
}
.comment-choice .caption {
  margin-right: auto;
}
.comment-choice .missing .sub,
.comment-choice .missing button {
  display: flex;
  align-items: center;
  height: 64rpx;
  line-height: 1.4;
  margin: 0;
  padding: 0;
}
.comment-choice .mode {
  flex-direction: column;
  gap: 6rpx;
  min-width: 0;
}
.comment-choice .mode .clip {
  flex: none;
}
@media (max-width: 340px) {
  .modes {
    flex-direction: column;
  }
}
</style>
