import { getCurrentInstance, ref, watch } from 'vue'
import { onHide, onUnload } from '@dcloudio/uni-app'
import { callWhisper } from '@/api/whispers'
import { useUserStore } from '@/stores/user'
import { session } from '@/utils/session'
import { brandFriendShare, nativeShareQuery } from '@/utils/share'
import { whisperCardLines, whisperExcerpt } from '@/utils/whisper-card'
import { RequestError, request } from '@/utils/request'
import {
  openSharePosterMenu,
  sharePosterEnvironment,
  supportsSharePoster,
  withShareCodeImage,
} from '@/utils/share-poster'
import type { PublicPost } from '@/types/whispers'

type Card = Pick<PublicPost, 'id' | 'title' | 'body' | 'content_version' | 'notice_text'>

// 封面和带码图片使用同一公开版本，微信原生回调只取已准备的封面。
export function useWhisperShare(currentPost: () => PublicPost | null) {
  const proxy = getCurrentInstance()?.proxy
  const user = useUserStore()
  const canvasId = 'whisper-share-card'
  const open = ref(false)
  const preparing = ref(false)
  const error = ref('')
  const landscape = ref('')
  let card: Card | null = null
  let generation = 0

  function sameVersion(target: Card | null) {
    const current = currentPost()
    return (
      !!target &&
      current?.id === target.id &&
      current.content_version === target.content_version &&
      current.title === target.title &&
      current.body === target.body &&
      current.notice_text === target.notice_text
    )
  }
  function remove(path: string) {
    if (path) uni.getFileSystemManager?.().unlink({ filePath: path, fail: () => {} })
  }
  function close() {
    generation++
    card = null
    remove(landscape.value)
    landscape.value = ''
    open.value = false
    preparing.value = false
    error.value = ''
  }
  watch(
    currentPost,
    () => {
      if (card && !sameVersion(card)) close()
    },
    { flush: 'sync' },
  )
  watch([() => session.getEpoch(), () => user.user?.id], close, { flush: 'sync' })
  onHide(close)
  onUnload(close)

  async function draw(target: Card, height: number, codePath?: string) {
    const ctx = uni.createCanvasContext(canvasId, proxy)
    ctx.setFillStyle('#edf7f4')
    ctx.fillRect(0, 0, 400, height)
    ctx.setFillStyle('#ffffff')
    ctx.fillRect(16, 16, 368, height - 32)
    ctx.setFillStyle('#173d39')
    ctx.setFontSize(24)
    const title = whisperCardLines(target.title, (text) => ctx.measureText(text).width <= 320, 2)
    title.forEach((text, index) => ctx.fillText(text, 40, 75 + index * 32))
    ctx.setFillStyle('#355f58')
    ctx.setFontSize(20)
    const summary = whisperCardLines(
      whisperExcerpt(target.body),
      (text) => ctx.measureText(text).width <= 320,
      5,
    )
    summary.forEach((text, index) => ctx.fillText(text, 40, 150 + index * 26))
    if (target.notice_text) {
      ctx.setFillStyle('#8a621d')
      ctx.setFontSize(17)
      ctx.fillText(target.notice_text, 40, codePath ? 270 : height - 44)
    }
    if (codePath) {
      ctx.setFillStyle('#216a60')
      ctx.setFontSize(17)
      ctx.fillText('微信扫一扫', 40, 316)
      ctx.fillText('打开小程序查看这条悄悄话', 40, 343)
      ctx.drawImage(codePath, 264, 276, 108, 108)
    }
    return new Promise<string>((resolve, reject) =>
      ctx.draw(false, () =>
        uni.canvasToTempFilePath(
          {
            canvasId,
            width: 400,
            height,
            destWidth: 800,
            destHeight: height * 2,
            fileType: 'png',
            success: ({ tempFilePath }) => resolve(tempFilePath),
            fail: reject,
          },
          proxy,
        ),
      ),
    )
  }

  async function prepare() {
    const target = currentPost()
    if (!target || !user.validated || user.user?.verification !== 'verified') return
    close()
    open.value = true
    preparing.value = true
    const current = generation
    const active = () => current === generation && sameVersion(target)
    try {
      await user.refresh(false, true)
      if (!active()) return
      if (!user.validated || user.user?.verification !== 'verified')
        throw new Error('请先完成学生认证再分享。')
      const latest = await callWhisper('whisperPostGet', { path: { post_id: target.id } })
      if (!active()) return
      if (!sameVersion(latest)) throw new Error('帖子已变化，请刷新后再分享。')
      const friend = await draw(latest, 320)
      if (!active()) {
        remove(friend)
        return
      }
      landscape.value = friend
      card = latest
    } catch (failure) {
      if (active())
        error.value = failure instanceof Error ? failure.message : '分享卡片暂未生成，请重试。'
    } finally {
      if (current === generation) preparing.value = false
    }
  }

  function friendShare() {
    if (
      !card ||
      !sameVersion(card) ||
      !user.validated ||
      user.user?.verification !== 'verified' ||
      !landscape.value
    )
      return brandFriendShare()
    return {
      title: card.title,
      imageUrl: landscape.value,
      path: `/pages/whispers/detail?${nativeShareQuery(card.id)}`,
    }
  }

  async function sharePoster() {
    const target = card
    if (
      !target ||
      !sameVersion(target) ||
      !user.validated ||
      user.user?.verification !== 'verified'
    )
      return
    const sequence = generation
    const active = () => sequence === generation && sameVersion(target)
    try {
      if (!supportsSharePoster()) throw new Error('请在微信小程序内生成带码卡片。')
      const code = await request<{ image_base64: string; content_version: number }>({
        url: `/whispers/posts/${target.id}/share-code?env_version=${sharePosterEnvironment()}`,
        auth: true,
        silent: true,
      })
      if (!active()) return
      if (code.content_version !== target.content_version)
        throw new Error('帖子已变化，请刷新后再分享。')
      const image = await withShareCodeImage(code.image_base64, canvasId, (path) =>
        draw(target, 400, path),
      )
      if (!active()) {
        remove(image)
        return
      }
      const result = await openSharePosterMenu(
        image,
        `/pages/whispers/detail?${nativeShareQuery(target.id)}`,
        active,
      )
      if (active() && result === 'saved')
        uni.$emit('app:notice', { message: '带码卡片已保存到相册。', kind: 'success' })
    } catch (failure) {
      if (active())
        uni.$emit('app:notice', {
          message:
            failure instanceof RequestError && [404, 409].includes(failure.statusCode)
              ? '帖子已变化或暂不可查看，请刷新后再分享。'
              : failure instanceof RequestError && failure.statusCode === 503
                ? '小程序码服务暂不可用，请稍后重试。'
                : failure instanceof Error
                  ? failure.message
                  : '带码卡片未生成，请重试。',
          kind: 'error',
        })
    }
  }

  return {
    canvasId,
    open,
    preparing,
    error,
    landscape,
    close,
    prepare,
    friendShare,
    sharePoster,
  }
}
