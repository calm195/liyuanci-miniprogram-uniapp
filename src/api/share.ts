import { computed, shallowRef } from 'vue'
import { config } from '@/config'
import { request, RequestError, isAllowedApiBaseUrl } from '@/utils/request'
import { sharePosterEnvironment } from '@/utils/share-poster'
import { setBrandCard, ShareSourceChanged } from '@/utils/share'
import {
  defaultShare,
  validShareConfig,
  shareDirectory,
  type ShareConfig,
} from '@/utils/share-config'
import { paintShareCover, removeShareImage, type SharePaintItem } from '@/utils/share-paint'

const pond = '/static/illustrations/pond.jpg'
export const shareSettings = shallowRef(defaultShare)
const activeImage = shallowRef('')
export const brandArt = computed(() => {
  const s = shareSettings.value
  const hero =
    activeImage.value ||
    (s.hero.builtin === 'pavilion' ? '/static/illustrations/pavilion.png' : pond)
  return { hero, cover: s.native_cover === 'hero' ? hero : pond, slogan: s.slogan, intro: s.intro }
})
export const brandDrawing = computed(() => ({
  ...brandArt.value,
  kind: 'brand' as const,
  name: '品牌分享',
  title: '鲤愿池',
  invite: '打开鲤愿池',
  friendTitle: shareSettings.value.native_title,
  home_label: shareSettings.value.home_label,
  items: shareDirectory(shareSettings.value),
}))
let generation = 0
let coverPath = ''
let storage = ''
export function restoreBrand() {
  try {
    const info = uni.getAccountInfoSync().miniProgram
    storage = `liyuanci:brand:1:${config.apiBaseUrl}:${info.appId}:${info.envVersion}`
    const cached = uni.getStorageSync(storage)
    const age = Date.now() - cached?.at
    if (
      Number.isSafeInteger(cached?.at) &&
      age >= 0 &&
      age < 86400000 &&
      validShareConfig(cached.value) &&
      cached.value.hero.builtin
    ) {
      shareSettings.value = cached.value
      setBrandCard(cached.value.native_title, '')
    }
  } catch {
    /* 微信冷启动仅使用可读的本地缓存。 */
  }
}
export function pauseShareRefresh() {
  generation++
}
function downloadHero(id: string, revision: number) {
  const base = config.apiBaseUrl.replace(/\/$/, '')
  return new Promise<string>((resolve) => {
    if (!isAllowedApiBaseUrl(base)) return resolve('')
    uni.downloadFile({
      url: `${base}/share-config/images/${id}?revision=${revision}`,
      timeout: 8000,
      success: (r) => {
        const path = r.tempFilePath
        if (r.statusCode !== 200 || !path) return resolve('')
        // 下载成功也可能返回非图片内容，不能让无效临时文件阻断实际转发。
        uni.getImageInfo({
          src: path,
          success: () => resolve(path),
          fail: () => {
            removeShareImage(path)
            resolve('')
          },
        })
      },
      fail: () => resolve(''),
    })
  })
}
async function loadSettings() {
  const data = await request<unknown>({ url: '/share-config', auth: false, silent: true })
  if (!validShareConfig(data)) throw new Error('分享配置暂不可用，请稍后重试。')
  return data
}
async function apply(s: ShareConfig, run: number) {
  const asset = s.hero.image_asset_id
  const same = JSON.stringify(shareSettings.value) === JSON.stringify(s)
  const local = asset ? (same && activeImage.value) || (await downloadHero(asset, s.revision)) : ''
  if (run !== generation) {
    if (local && local !== activeImage.value) removeShareImage(local)
    return
  }
  const repaint = !same || local !== activeImage.value || !coverPath
  if (activeImage.value && activeImage.value !== local) removeShareImage(activeImage.value, true)
  if (!same) shareSettings.value = s
  activeImage.value = local
  try {
    if (storage)
      uni.setStorageSync(storage, {
        at: Date.now(),
        value: { ...s, hero: asset ? { builtin: 'pond' } : s.hero },
      })
  } catch {
    /* 本次展示不依赖持久化。 */
  }
  if (!repaint) return
  setBrandCard(s.native_title, '')
  if (coverPath) removeShareImage(coverPath, true)
  coverPath = ''
  const cover = await paintShareCover(brandDrawing.value)
  if (run !== generation) {
    removeShareImage(cover)
    return
  }
  setBrandCard(s.native_title, cover)
  coverPath = cover
}
export async function refreshShareConfig() {
  if (config.useMock) return
  const run = ++generation
  try {
    const data = await loadSettings()
    if (run === generation) await apply(data, run)
  } catch {
    if (run === generation && !coverPath) {
      try {
        const cover = await paintShareCover(brandDrawing.value)
        if (run === generation) {
          coverPath = cover
          setBrandCard(shareSettings.value.native_title, cover)
        } else removeShareImage(cover)
      } catch {
        /* 微信绘图不可用时仍可使用内置卡片。 */
      }
    }
  }
}
export async function checkSettings(kind: SharePaintItem['kind'], expected: number) {
  const live = await loadSettings()
  // 离线缓存只用于展示。生成与交付不能仅凭同一版号沿用缓存中的摘录授权。
  const excerptChanged =
    (kind === 'wish' || kind === 'story') &&
    live.excerpts[kind] !== shareSettings.value.excerpts[kind]
  if (live.revision !== expected || !live.posters[kind] || excerptChanged) {
    void refreshShareConfig()
    throw new Error(
      live.posters[kind] ? '分享内容已更新，请重新生成。' : '海报已关闭，仍可转发小程序卡片。',
    )
  }
}
export async function fetchPosterCode(
  path: string,
  revision: number,
  version?: number,
  guide = false,
) {
  try {
    const result = await request<{
      revision: number
      image_base64: string
      public_revision?: number
      content_version?: number
    }>({
      url: `${path}?env_version=${sharePosterEnvironment()}`,
      silent: true,
      header: {
        'X-Share-Config-Revision': String(revision),
        ...(version === undefined ? {} : { 'X-Share-Content-Version': String(version) }),
      },
    })
    if (
      result.revision !== revision ||
      version !== (guide ? result.public_revision : result.content_version) ||
      !result.image_base64
    )
      throw new ShareSourceChanged('内容已更新，请重新打开分享。')
    return result.image_base64
  } catch (e) {
    if (e instanceof RequestError) {
      if (e.statusCode === 409) void refreshShareConfig()
      if ([404, 409, 410].includes(e.statusCode))
        throw new ShareSourceChanged('分享状态已变化，请重新打开。')
      throw new Error(
        e.statusCode === 403 ? '当前无法分享这条内容。' : '小程序码获取失败，请稍后重试。',
      )
    }
    throw e
  }
}
