import type { BannerTarget } from '@/api/events'

type WechatOfficialAccount = {
  openOfficialAccountArticle?: (options: {
    url: string
    success: () => void
    fail: () => void
  }) => void
  openOfficialAccountProfile?: (options: {
    username: string
    success: () => void
    fail: () => void
  }) => void
}

declare const wx: WechatOfficialAccount

export function openBannerTarget(target: BannerTarget): Promise<unknown> {
  if (target.kind === 'event')
    return uni.navigateTo({ url: '/pages/events/detail?id=' + encodeURIComponent(target.event_id) })
  const native = typeof wx === 'undefined' ? undefined : wx
  return new Promise<void>((resolve, reject) => {
    const success = () => resolve()
    if (target.kind === 'article' && native?.openOfficialAccountArticle) {
      native.openOfficialAccountArticle({
        url: target.article_url,
        success,
        fail: () => reject(new Error('文章暂时无法打开。')),
      })
    } else if (target.kind === 'profile' && native?.openOfficialAccountProfile) {
      native.openOfficialAccountProfile({
        username: target.original_id,
        success,
        fail: () => reject(new Error('公众号主页暂时无法打开。')),
      })
    } else {
      reject(new Error('当前微信版本不支持此跳转，请更新微信后重试。'))
    }
  })
}

// 服务端负责业务域名授权，客户端再核对协议及实际显示的主机。
export function externalHost(value: string | undefined): string | undefined {
  return /^https:\/\/([a-z\d-]+(?:\.[a-z\d-]+)+)(?::443)?(?:[/?#][^\s\\]*)?$/i
    .exec(value ?? '')?.[1]
    ?.toLowerCase()
}
