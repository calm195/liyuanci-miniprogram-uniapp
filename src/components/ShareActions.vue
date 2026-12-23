<script setup lang="ts">
import { computed, ref } from 'vue'
import SharePanel from './SharePanel.vue'
import { createShare, resolveShare } from '@/api/stories'
import { brandArt, checkSettings, shareSettings, fetchPosterCode } from '@/api/share'
import { contentDrawing } from '@/utils/share-content'
import { useUserStore } from '@/stores/user'
import type { ShareKind, ShareLink } from '@/types/story'
import type { WishPublicContent } from '@/types/wish'
import { sharePath, ShareSourceChanged } from '@/utils/share'
import { isPublicContent } from '@/utils/story'
import { session } from '@/utils/session'

const props = defineProps<{ kind: ShareKind; content: WishPublicContent; open: boolean }>()
const emit = defineEmits<{ close: []; invalid: []; cover: [path: string] }>()
const user = useUserStore()
const path = ref('')
const item = computed(() => ({
  ...brandArt.value,
  ...contentDrawing(props.kind, props.content, shareSettings.value.excerpts[props.kind]),
}))
let pending: { identity: string; key: string; link?: ShareLink } | undefined
function identity() {
  const v = props.content
  return [
    session.getEpoch(),
    props.kind,
    v.id,
    v.content_version,
    shareSettings.value.revision,
  ].join(':')
}
function current(key: string) {
  if (user.user?.penalty_notice) throw new Error('当前账号交互权限受限。')
  if (!props.open || !user.validated || !user.user || !session.getToken() || identity() !== key)
    throw new Error('分享状态已变化，请重新打开。')
}
async function validate() {
  const key = identity()
  current(key)
  const command = pending
  if (command?.identity !== key || !command.link) throw new Error('请重新生成海报。')
  const { kind, content } = props
  const [latest] = await Promise.all([
    resolveShare(command.link.ref),
    checkSettings(item.value.kind, shareSettings.value.revision),
  ])
  current(key)
  const target = latest.target
  if (
    latest.target_kind !== kind ||
    !isPublicContent(target) ||
    target.id !== content.id ||
    target.content_version !== content.content_version ||
    JSON.stringify(contentDrawing(kind, target, shareSettings.value.excerpts[kind])) !==
      JSON.stringify(contentDrawing(kind, content, shareSettings.value.excerpts[kind]))
  )
    throw new ShareSourceChanged('内容已变化，请重新打开详情。')
}
async function getCode() {
  const key = identity()
  current(key)
  const { kind, content } = props
  if (pending?.identity !== key)
    pending = { identity: key, key: `share-${Date.now()}-${Math.random().toString(36).slice(2)}` }
  const command = pending
  const link = command.link ?? (await createShare(kind, content.id, command.key))
  current(key)
  path.value = sharePath(kind, link)
  command.link = link
  await validate()
  current(key)
  return fetchPosterCode(
    '/share-links/' + link.ref + '/code',
    shareSettings.value.revision,
    content.content_version,
  )
}
</script>
<template>
  <SharePanel
    :open="open"
    :item="item"
    :enabled="shareSettings.posters[item.kind]"
    :get-code="getCode"
    :validate="validate"
    :path="path"
    @cover="emit('cover', $event)"
    @close="emit('close')"
    @invalid="emit('invalid')"
  />
</template>
