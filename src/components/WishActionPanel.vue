<script setup lang="ts">
import AppSheet from './AppSheet.vue'
defineProps<{ sheet: boolean; busy: boolean }>()
const emit = defineEmits<{ close: [] }>()
</script>
<template>
  <AppSheet v-if="sheet" title="更多操作" :busy="busy" @close="emit('close')">
    <slot />
  </AppSheet>
  <slot v-else />
</template>
