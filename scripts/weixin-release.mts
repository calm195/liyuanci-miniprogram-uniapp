export const weixinReleaseApi = {
  release: 'https://kurous.cn/api/v1',
  preview: 'https://kurous.cn/preview/api/v1',
} as const

export function assertWeixinReleaseApis(release: unknown, preview: unknown) {
  if (release !== weixinReleaseApi.release)
    throw new Error(`微信发行构建的正式 API 必须为 ${weixinReleaseApi.release}`)
  if (preview !== weixinReleaseApi.preview)
    throw new Error(`微信发行构建的体验 API 必须为 ${weixinReleaseApi.preview}`)
}
