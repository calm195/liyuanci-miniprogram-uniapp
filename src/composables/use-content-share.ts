import { computed, ref, watch } from 'vue'
import { session } from '@/utils/session'
import { config } from '@/config'
import { useUserStore } from '@/stores/user'
import type { ShareKind } from '@/types/story'
import type { WishPublicContent } from '@/types/wish'
import {
  brandFriendShare,
  brandTimelineShare,
  nativeShareQuery,
  sharePage,
  shareTitle,
} from '@/utils/share'

export function useContentShare(kind: ShareKind, content: () => WishPublicContent | null) {
  const user = useUserStore()
  function currentTarget() {
    session.getEpoch()
    return !config.useMock &&
      user.validated &&
      user.user?.id &&
      !user.user.penalty_notice &&
      session.getToken()
      ? content()
      : null
  }
  const cover = ref('')
  const target = computed(currentTarget)
  watch(
    [target, () => session.getEpoch(), () => user.user?.id],
    () => {
      cover.value = ''
    },
    { flush: 'sync' },
  )
  function friendShare() {
    const item = currentTarget()
    return item
      ? {
          title: shareTitle(kind, item),
          imageUrl: cover.value || brandFriendShare().imageUrl,
          path: `${sharePage(kind)}?${nativeShareQuery(item.id)}`,
        }
      : brandFriendShare()
  }
  function timelineShare() {
    const item = currentTarget()
    return item
      ? {
          title: shareTitle(kind, item),
          imageUrl: cover.value || brandFriendShare().imageUrl,
          query: nativeShareQuery(item.id),
        }
      : brandTimelineShare()
  }
  return { target, cover, friendShare, timelineShare }
}
