<script setup lang="ts">
import { ref } from 'vue'
import { onLoad, onUnload } from '@dcloudio/uni-app'
import AppPage from '@/components/AppPage.vue'
import { getExternalTarget } from '@/api/events'
import { externalHost } from '@/utils/event-destination'

const address = ref('')
const message = ref('正在确认外部征集渠道…')
let open = true
onUnload(() => {
  open = false
})
onLoad(async (query) => {
  try {
    const result = await getExternalTarget(query?.id || '')
    if (!open) return
    if (
      result.mode !== 'external' ||
      String(result.version) !== query?.version ||
      !externalHost(result.external_url)
    )
      throw new Error('外部征集渠道已更新')
    address.value = result.external_url ?? ''
  } catch {
    if (open) message.value = '外部征集渠道已变更或不可用，请返回活动页面。'
  }
})
</script>
<template>
  <web-view v-if="address" :src="address" />
  <AppPage v-else responsive-padding>
    <text class="ui-state">{{ message }}</text>
  </AppPage>
</template>
