<script setup lang="ts">
import {
  onHide,
  onLoad,
  onPullDownRefresh,
  onShow,
  onShareAppMessage,
  onShareTimeline,
} from '@dcloudio/uni-app'
import { ref, watch } from 'vue'
import { useUserStore } from '@/stores/user'
import { session } from '@/utils/session'
import AppPage from '@/components/AppPage.vue'
import PageHeading from '@/components/PageHeading.vue'
import ShareActions from '@/components/ShareActions.vue'
import { useLogin } from '@/composables/use-login'
import StoryWall from '@/components/StoryWall.vue'
import AppSheet from '@/components/AppSheet.vue'
import AppIcon from '@/components/AppIcon.vue'
import { useContentShare } from '@/composables/use-content-share'
import { shareReference } from '@/utils/share'
import {
  isShareBrowseOnly,
  prepareSharedContentBackStack,
  sharedContentPath,
} from '@/utils/shared-content-navigation'
import type { WishPublicContent } from '@/types/wish'

const storyId = ref('')
const shareRef = ref<string>()
const sharedEntry = ref(false)
const browseOnly = ref(false)
const publicStory = ref<WishPublicContent | null>(null)
const storyWall = ref<InstanceType<typeof StoryWall> | null>(null)
let visible = false
const { requestLogin } = useLogin()
const user = useUserStore()
const moreOpen = ref(false)
let sharingId = ''
function matchesStory(id: string) {
  // 扫码时 ID 由故事墙解析公开引用后给出，不采信附带的 id 参数。
  return (
    !browseOnly.value &&
    !!id &&
    (sharedEntry.value && shareRef.value !== undefined ? !!shareRef.value : storyId.value === id)
  )
}
const sharingVersion = ref<number>()
watch(
  [() => session.getEpoch(), () => user.user?.id, () => user.user?.penalty_notice],
  () => {
    sharingVersion.value = undefined
    moreOpen.value = false
  },
  { flush: 'sync' },
)
function setPublicStory(content: WishPublicContent | null) {
  moreOpen.value = false
  if (content?.id !== sharingId || content?.content_version !== sharingVersion.value)
    sharingVersion.value = undefined
  publicStory.value = content
}
function shareStory() {
  const content = publicStory.value
  if (!visible || !content || !matchesStory(content.id)) return
  moreOpen.value = false
  const reference = shareRef.value
  requestLogin(() => {
    if (!visible || shareRef.value !== reference || !matchesStory(content.id)) return
    if (user.user?.penalty_notice) {
      uni.$emit('app:notice', { kind: 'error', message: '当前账号暂时无法分享这条内容。' })
      return
    }
    // 登录会重读故事。仅允许在同一版本的公开投影返回后恢复面板。
    if (
      publicStory.value &&
      (publicStory.value.id !== content.id ||
        publicStory.value.content_version !== content.content_version)
    )
      return
    sharingId = content.id
    sharingVersion.value = content.content_version
  })
}
const {
  friendShare,
  timelineShare,
  cover: shareImage,
  target,
} = useContentShare('story', () =>
  publicStory.value && matchesStory(publicStory.value.id) ? publicStory.value : null,
)
onShareAppMessage(friendShare)
onShareTimeline(timelineShare)
onLoad((query) => {
  shareRef.value = shareReference(query)
  sharedEntry.value = shareRef.value !== undefined || query?.shared === '1'
  browseOnly.value = sharedEntry.value && isShareBrowseOnly()
  if (shareRef.value === undefined && typeof query?.id === 'string') storyId.value = query.id
  if (sharedEntry.value && !storyId.value && shareRef.value === undefined) shareRef.value = ''
})
onShow(async () => {
  visible = true
  browseOnly.value = sharedEntry.value && isShareBrowseOnly()
  if (
    sharedEntry.value &&
    (await prepareSharedContentBackStack(sharedContentPath('story', storyId.value, shareRef.value)))
  )
    return
  if (visible) await storyWall.value?.show()
})
onHide(() => {
  visible = false
  setPublicStory(null)
  storyWall.value?.hide()
})
onPullDownRefresh(async () => {
  try {
    await storyWall.value?.refresh()
  } finally {
    uni.stopPullDownRefresh()
  }
})
</script>
<template>
  <AppPage
    :share-landing="sharedEntry || !!storyId"
    responsive-padding
    :tab="storyId || sharedEntry ? undefined : 'pond'"
    :hide-entry-prompts="browseOnly"
  >
    <PageHeading
      v-if="!storyId && !sharedEntry"
      title="还愿故事"
      description="读读那些被认真回应的期待。"
    />
    <StoryWall
      ref="storyWall"
      :story-id="storyId"
      :share-ref="shareRef"
      :read-only="sharedEntry"
      :browse-only="browseOnly"
      @more="moreOpen = true"
      @share-content="setPublicStory"
      @share="shareStory"
    />
    <view v-if="moreOpen && publicStory && !browseOnly" class="story-menu">
      <AppSheet title="更多操作" @close="moreOpen = false">
        <navigator
          class="story-option"
          :url="'/pages/report/index?kind=story&id=' + encodeURIComponent(publicStory.id)"
          @click="moreOpen = false"
        >
          举报此内容<AppIcon name="chevron" :size="32" />
        </navigator>
        <navigator
          v-if="
            publicStory.author &&
            (!publicStory.author.id || publicStory.author.id !== user.user?.id)
          "
          class="story-option"
          :url="
            '/pages/blacklist/index?sourceKind=story&sourceId=' + encodeURIComponent(publicStory.id)
          "
          @click="moreOpen = false"
        >
          屏蔽发布者<AppIcon name="chevron" :size="32" />
        </navigator>
      </AppSheet>
    </view>
    <ShareActions
      v-if="target"
      :content="target"
      kind="story"
      :open="sharingVersion === target.content_version"
      @invalid="storyWall?.refresh()"
      @close="sharingVersion = undefined"
      @cover="shareImage = $event"
    />
  </AppPage>
</template>

<style scoped>
.story-menu {
  --sheet-shade: #17232068;
}
.story-option {
  margin: 0;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: max(44px, 124rpx);
  color: var(--theme-ink);
  font-size: 30rpx;
  font-weight: 650;
}
.story-option + .story-option {
  border-top: 1px solid var(--theme-line);
}
</style>
