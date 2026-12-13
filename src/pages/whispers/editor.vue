<script setup lang="ts">
import { useLoginRefresh } from '@/composables/use-login'
import AppPage from '@/components/AppPage.vue'
import PageHeading from '@/components/PageHeading.vue'
import WhisperPostEditor from '@/components/WhisperPostEditor.vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import { useWhisperPostEditor } from '@/composables/use-whisper-post-editor'
let openingVerification = false
const editor = useWhisperPostEditor(() => openingVerification)
const { id, page, load } = editor
function openPublishingVerification() {
  if (openingVerification || editor.busy.value || editor.writing.value) return
  openingVerification = true
  uni.navigateTo({
    url: '/pages/verification/index',
    fail: () => {
      openingVerification = false
      editor.error.value = '无法打开学生认证，请重试。'
    },
  })
}
onLoad((query) => {
  id.value = typeof query?.id === 'string' ? query.id : ''
})
page.onRefresh(() => load(true))
onShow(() => {
  const returning = openingVerification
  openingVerification = false
  if (!page.returnedFromImagePicker()) void load(returning)
})
useLoginRefresh(() => load(true))
</script>
<template>
  <AppPage responsive-padding>
    <PageHeading :title="id ? '编辑悄悄话' : '写悄悄话'" />
    <WhisperPostEditor :editor="editor" :open-verification="openPublishingVerification" />
  </AppPage>
</template>
