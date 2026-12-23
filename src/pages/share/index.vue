<script setup lang="ts">
import AppNoticeHost from '@/components/AppNoticeHost.vue'
import { usePageNotices } from '@/composables/use-page-notices'
import { ref } from 'vue'
import { onLoad, onHide } from '@dcloudio/uni-app'
import ShareBrand from '@/components/BrandSharePreview.vue'
import SharePanel from '@/components/SharePanel.vue'
import { brandDrawing, shareSettings, checkSettings, fetchPosterCode } from '@/api/share'
import { isShareBrowseOnly } from '@/utils/shared-content-navigation'
const notifications = usePageNotices()
const open = ref(false)
const browsing = isShareBrowseOnly()
onLoad((q) => {
  open.value = !browsing && q?.open === '1'
})
onHide(() => {
  open.value = false
})
function validate() {
  return checkSettings('brand', shareSettings.value.revision)
}
async function getCode() {
  const revision = shareSettings.value.revision
  await checkSettings('brand', revision)
  return fetchPosterCode('/brand/share-code', revision)
}
</script>
<template>
  <AppNoticeHost :items="notifications.items.value" @dismiss="notifications.dismiss" />
  <ShareBrand full @share="open = true" />
  <SharePanel
    v-if="!browsing"
    :item="brandDrawing"
    :open="open"
    :enabled="shareSettings.posters.brand"
    :get-code="getCode"
    :validate="validate"
    path="/pages/index/index?fromShare=1"
    timeline
    @close="open = false"
  />
</template>
