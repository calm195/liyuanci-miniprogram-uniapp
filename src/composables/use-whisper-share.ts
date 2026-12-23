import { computed, ref, watch } from 'vue'
import { onHide, onUnload } from '@dcloudio/uni-app'
import { callWhisper } from '@/api/whispers'
import { brandArt, shareSettings, fetchPosterCode, checkSettings } from '@/api/share'
import { useUserStore } from '@/stores/user'
import { session } from '@/utils/session'
import { brandFriendShare, nativeShareQuery, ShareSourceChanged } from '@/utils/share'
import { whisperExcerpt } from '@/utils/whisper-card'
import type { PublicPost } from '@/types/whispers'
import type { SharePaintItem } from '@/utils/share-paint'

export function useWhisperShare(currentPost: () => PublicPost | null) {
  const user = useUserStore()
  const open = ref(false)
  const landscape = ref('')
  const target = computed(() => {
    session.getEpoch()
    return user.validated && user.user?.id && !user.user.penalty_notice && session.getToken()
      ? currentPost()
      : null
  })
  const item = computed<SharePaintItem | null>(() => {
    const post = target.value
    if (!post) return null
    return {
      ...brandArt.value,
      kind: 'whisper',
      name: '悄悄话',
      title: post.title,
      excerpt: whisperExcerpt(post.body),
      notice: post.notice_text || '',
      invite: '读这条悄悄话',
      help: post.comments_open
        ? '想回应这条心事？可以送一个抱抱，或在暖评里留一句鼓励。'
        : '这条心事已关闭暖评。你仍可以读完原文，送一个抱抱。',
    }
  })
  const path = computed(() =>
    target.value ? '/pages/whispers/detail?' + nativeShareQuery(target.value.id) : '',
  )
  let generation = 0
  const revoked = new WeakSet<PublicPost>()
  function close() {
    generation++
    open.value = false
  }
  function reset() {
    close()
    landscape.value = ''
  }
  watch([target, () => session.getEpoch(), () => user.user?.id], reset, { flush: 'sync' })
  onHide(reset)
  onUnload(reset)
  async function check() {
    const post = target.value
    if (!post) throw new Error('请先登录再分享。')
    const current = generation
    const latest = await callWhisper('whisperPostGet', { path: { post_id: post.id } }).catch(
      (failure: unknown) => {
        if (
          current === generation &&
          target.value === post &&
          failure &&
          typeof failure === 'object' &&
          'statusCode' in failure &&
          [401, 403, 404, 409, 410].includes(Number(failure.statusCode))
        )
          revoked.add(post)
        throw failure
      },
    )
    if (current !== generation || target.value !== post)
      throw new Error('分享状态已变化，请重新打开。')
    if (
      latest.id !== post.id ||
      post.content_version !== latest.content_version ||
      post.body !== latest.body ||
      post.title !== latest.title ||
      post.notice_text !== latest.notice_text ||
      post.comments_open !== latest.comments_open
    ) {
      // 海报复核已经确认失效时，右上角的同步分享也要撤销旧帖。
      revoked.add(post)
      throw new ShareSourceChanged('帖子已变化，请重新打开。')
    }
    revoked.delete(post)
    return latest
  }
  async function prepare() {
    const current = ++generation
    try {
      await user.refresh(false, true)
      if (current !== generation) return
      await check()
      if (current === generation) open.value = true
    } catch (e) {
      if (current === generation)
        uni.$emit('app:notice', {
          message: e instanceof Error ? e.message : '分享暂不可用。',
          kind: 'error',
        })
    }
  }
  async function validate() {
    await Promise.all([checkSettings('whisper', shareSettings.value.revision), check()])
  }
  async function getCode() {
    const revision = shareSettings.value.revision
    const [post] = await Promise.all([check(), checkSettings('whisper', revision)])
    return fetchPosterCode(
      '/whispers/posts/' + post.id + '/share-code',
      revision,
      post.content_version,
    )
  }
  function friendShare() {
    const post = target.value
    if (!post || revoked.has(post)) return brandFriendShare()
    return {
      title: post.title,
      imageUrl: landscape.value || brandFriendShare().imageUrl,
      path: path.value,
    }
  }
  function covered(image: string) {
    landscape.value = image
  }
  return { open, close, prepare, item, path, covered, validate, getCode, friendShare }
}
