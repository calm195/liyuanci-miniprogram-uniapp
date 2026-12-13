<script setup lang="ts">
import { computed } from 'vue'
import { openHashtag } from '@/utils/hashtag-navigation'
import type { HashtagKind } from '@/utils/hashtags'
import { hashtagParts } from '@/utils/hashtags'

const props = defineProps<{
  value: string
  active?: boolean
  origin?: HashtagKind
  contentId?: string
  range?: number
}>()
const parts = computed(() =>
  props.active ? hashtagParts(props.value) : [{ text: props.value, name: undefined }],
)
</script>
<template>
  <text
    ><template v-for="(part, index) in parts" :key="index"
      ><text
        v-if="part.name"
        class="hashtag-link"
        role="link"
        @click.stop="openHashtag(part.name, origin, range, contentId)"
        >{{ part.text }}</text
      ><text v-else>{{ part.text }}</text></template
    ></text
  >
</template>
<style scoped>
.hashtag-link {
  color: var(--theme-teal);
  text-decoration: underline;
  text-underline-offset: 3px;
}
</style>
