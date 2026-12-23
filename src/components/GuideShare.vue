<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { getGuide, guideCategoryLabel, type GuideDetail } from '@/api/guides'
import { brandArt, checkSettings, shareSettings, fetchPosterCode } from '@/api/share'
import { downloadGuideImage, GuideImageError } from '@/utils/guide-images'
import { sharedContentPath } from '@/utils/shared-content-navigation'
import { ShareSourceChanged } from '@/utils/share'
import { removeShareImage, type SharePaintItem } from '@/utils/share-paint'
import { useUserStore } from '@/stores/user'
import { session } from '@/utils/session'
import SharePanel from './SharePanel.vue'
const props = defineProps<{ entry: GuideDetail; skipCover: boolean }>()
const emit = defineEmits<{ close: []; invalid: []; missing: [id: string] }>()
const user = useUserStore()
const image = ref('')
const pending = ref(false)
const item = computed<SharePaintItem>(() => ({
  ...brandArt.value,
  kind: 'guide',
  name: '校园攻略',
  title: props.entry.title,
  meta: [guideCategoryLabel(props.entry.category)],
  invite: image.value ? '打开图文攻略' : '打开校园攻略',
  guide: image.value,
  help: '打开攻略阅读图文，点收藏后可在「我的收藏」里随时找回。',
}))
let ready: Promise<void>
watch(
  [() => props.entry, () => props.skipCover],
  ([entry, skipCover], _, cleanup) => {
    let active = true
    cleanup(() => {
      active = false
      if (image.value) removeShareImage(image.value, true)
    })
    image.value = ''
    const cover = skipCover ? undefined : entry.cover
    pending.value = !!cover
    ready = cover
      ? downloadGuideImage(cover, 'preview', { kind: 'public', guideId: entry.id }, [cover.id])
          .then((local) => {
            if (active) image.value = local
            else removeShareImage(local)
          })
          .catch((e) => {
            if (active && e instanceof GuideImageError && e.statusCode === 404) {
              emit('close')
              emit('missing', cover.id)
            }
          })
      : Promise.resolve()
    void ready.finally(() => {
      if (active) pending.value = false
    })
  },
  { immediate: true },
)
async function validate() {
  const epoch = session.getEpoch()
  const before = props.entry
  const [fresh] = await Promise.all([
    getGuide(before.id, true),
    checkSettings('guide', shareSettings.value.revision),
  ])
  if (epoch !== session.getEpoch() || before !== props.entry)
    throw new Error('攻略已更新，请重新打开。')
  if (
    fresh?.id !== before.id ||
    before.public_revision !== fresh.public_revision ||
    fresh.title !== before.title ||
    fresh.category !== before.category ||
    fresh.cover?.id !== before.cover?.id
  )
    throw new ShareSourceChanged('攻略已更新，请重新打开。')
  if (user.user?.penalty_notice) throw new Error('当前账号交互权限受限。')
}
async function getCode() {
  await ready
  const revision = shareSettings.value.revision
  await validate()
  return fetchPosterCode(
    '/guides/' + props.entry.id + '/share-code',
    revision,
    Number(props.entry.public_revision),
    true,
  )
}
</script>
<template>
  <view v-if="pending" class="ui-state">正在准备分享封面…</view
  ><SharePanel
    v-else
    open
    :item="item"
    :enabled="shareSettings.posters.guide"
    :path="sharedContentPath('guide', entry.id)"
    :get-code="getCode"
    :validate="validate"
    @close="emit('close')"
    @invalid="emit('invalid')"
  />
</template>
