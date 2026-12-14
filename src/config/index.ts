declare const wx: {
  getAccountInfoSync?: () => { miniProgram?: { envVersion?: unknown } } | undefined
}

const configuredApiBaseUrl = import.meta.env.VITE_API_BASE_URL || ''

export const config = {
  title: '鲤愿池',
  // 真实写入入口已开放，具体操作仍检查当前会话、服务端动作与对象版本。
  verificationWritesReady: true,
  wishWritesReady: true,
  isDev: import.meta.env.DEV,
  apiBaseUrl: configuredApiBaseUrl,
  // 只有显式开启才启用隔离合成状态，生产构建不能开启。
  useMock: import.meta.env.DEV && import.meta.env.VITE_USE_MOCK === 'true',
}

// #ifdef MP-WEIXIN
// 发行包在微信确认版本前没有可用的 API 地址。
if (!config.isDev) config.apiBaseUrl = ''
// #endif

export function initializeWeixinReleaseApi() {
  // #ifdef MP-WEIXIN
  if (config.isDev) return
  let version: unknown
  try {
    if (typeof wx !== 'undefined') version = wx.getAccountInfoSync?.()?.miniProgram?.envVersion
  } catch {
    // 微信未能返回版本时，仍按未知版本处理。
  }

  let apiBaseUrl: string | undefined
  switch (version) {
    case 'develop':
    case 'trial':
      apiBaseUrl = import.meta.env.VITE_WEIXIN_PREVIEW_API_BASE_URL
      break
    case 'release':
      apiBaseUrl = configuredApiBaseUrl
      break
  }

  // 页面还会直接下载媒体，无法确认版本时在页面挂载前中止启动。
  if (!apiBaseUrl) throw new Error('微信未能识别当前版本，请关闭小程序后重新进入。')
  config.apiBaseUrl = apiBaseUrl
  // #endif
}
