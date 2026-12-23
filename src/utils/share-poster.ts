declare const wx: {
  env: { USER_DATA_PATH: string }
  getAccountInfoSync(): { miniProgram: { envVersion: 'develop' | 'trial' | 'release' } }
  showShareImageMenu?: (options: {
    path: string
    needShowEntrance: boolean
    entrancePath: string
    success: () => void
    fail: (failure: { errMsg?: string }) => void
  }) => void
}

export function supportsSharePoster() {
  return typeof wx !== 'undefined'
}

export function sharePosterEnvironment() {
  return wx.getAccountInfoSync().miniProgram.envVersion
}

export async function withShareCodeImage<T>(
  data: string,
  name: string,
  draw: (path: string) => Promise<T>,
): Promise<T> {
  if (
    typeof data !== 'string' ||
    data.length > 1_398_104 ||
    !/^iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(data)
  )
    throw new Error('小程序码暂不可用，请稍后重试。')
  const fs = uni.getFileSystemManager()
  const path = `${wx.env.USER_DATA_PATH}/${name}-${Date.now()}.png`
  try {
    await new Promise<void>((resolve, reject) =>
      fs.writeFile({
        filePath: path,
        data,
        encoding: 'base64',
        success: () => resolve(),
        fail: reject,
      }),
    )
    return await draw(path)
  } finally {
    fs.unlink({ filePath: path, fail: () => {} })
  }
}

const albumScope = 'scope.writePhotosAlbum'

function albumPermissionDenied(message: string) {
  return /auth(?:orize)? (?:deny|denied|no response)|system permission denied|无权限下载图片|无相册权限/i.test(
    message,
  )
}

function writePosterToAlbum(image: string) {
  return new Promise<string | null>((resolve) =>
    uni.saveImageToPhotosAlbum({
      filePath: image,
      success: () => resolve(null),
      fail: ({ errMsg }) => resolve(errMsg ?? ''),
    }),
  )
}

function posterSaveError(message: string) {
  if (message.includes('not declared in the privacy agreement'))
    return new Error('小程序的相册权限暂不可用，仍可直接分享图片。')
  if (message.includes('privacy')) return new Error('请同意小程序隐私保护指引后，再下载图片。')
  if (albumPermissionDenied(message)) return new Error('图片未保存，请检查微信和小程序的相册权限。')
  return new Error('图片未保存，请重新生成带码卡片后再试。')
}

function openAlbumSettings(systemDenied: boolean, active: () => boolean) {
  const canOpenSystemSettings = typeof uni.openAppAuthorizeSetting === 'function'
  return new Promise<boolean>((resolve, reject) =>
    uni.showModal({
      title: '保存图片需要相册权限',
      content: systemDenied
        ? '请在手机系统设置中允许微信访问相册，返回后重新下载。'
        : '请在小程序设置中开启「保存到相册」权限。',
      showCancel: !systemDenied || canOpenSystemSettings,
      confirmText: systemDenied && !canOpenSystemSettings ? '知道了' : '去设置',
      success: ({ confirm }) => {
        if (!confirm || !active()) return resolve(false)
        if (systemDenied) {
          if (!canOpenSystemSettings) return resolve(false)
          uni.openAppAuthorizeSetting({
            success: () => resolve(false),
            fail: () => reject(new Error('请在手机系统设置中允许微信访问相册，再下载图片。')),
          })
          return
        }
        // 微信要求从用户点击后打开设置，因此直接在确认回调中调用。
        uni.openSetting({
          success: ({ authSetting }) => resolve(authSetting?.[albumScope] === true),
          fail: () => reject(new Error('请从小程序右上角的设置中开启相册权限，再下载图片。')),
        })
      },
      fail: () => reject(new Error('请在设置中开启相册权限后再下载图片。')),
    }),
  )
}

async function attemptSave(image: string, active: () => boolean) {
  if (!active()) return 'cancelled'
  const failure = await writePosterToAlbum(image)
  if (failure === null) return 'saved'
  if (!active() || failure.includes('cancel')) return 'cancelled'
  if (failure.includes('privacy') || !albumPermissionDenied(failure)) throw posterSaveError(failure)
  return { failure }
}

// 独立保存入口允许面板在被拒绝后继续转发，不会自行打开系统设置。
export async function savePosterToAlbum(
  image: string,
  active: () => boolean,
): Promise<'saved' | 'cancelled' | 'denied'> {
  const result = await attemptSave(image, active)
  return typeof result === 'string' ? result : 'denied'
}

async function saveSharePoster(
  image: string,
  active: () => boolean,
): Promise<'saved' | 'cancelled'> {
  // 微信原生菜单中的下载仍沿用旧版保存与设置流程。
  const result = await attemptSave(image, active)
  if (typeof result === 'string') return result
  const { failure } = result
  const systemDenied =
    /system (?:auth|permission)/i.test(failure) ||
    uni.getAppAuthorizeSetting?.()?.albumAuthorized === 'denied'
  if (!(await openAlbumSettings(systemDenied, active)) || !active()) return 'cancelled'
  const retryFailure = await writePosterToAlbum(image)
  if (retryFailure === null) return 'saved'
  if (retryFailure.includes('cancel')) return 'cancelled'
  throw posterSaveError(retryFailure)
}

export async function openSharePosterMenu(
  image: string,
  entrancePath: string,
  active: () => boolean,
  allowSaveFallback = true,
): Promise<'shared' | 'saved' | 'cancelled'> {
  if (!active()) return 'cancelled'
  const menu = wx.showShareImageMenu
  if (!menu && !allowSaveFallback) throw new Error('当前微信版本不支持图片转发，可先保存图片。')
  if (!menu) return saveSharePoster(image, active)
  // 发送给好友、朋友圈和收藏不需要写入相册，先直接打开微信菜单。
  const failure = await new Promise<string | null>((resolve) =>
    menu.call(wx, {
      path: image,
      needShowEntrance: true,
      entrancePath,
      success: () => resolve(null),
      fail: ({ errMsg }) => resolve(errMsg ?? ''),
    }),
  )
  if (failure === null) return 'shared'
  if (failure.includes('cancel')) return 'cancelled'
  if (albumPermissionDenied(failure)) {
    if (!allowSaveFallback) throw posterSaveError(failure)
    return saveSharePoster(image, active)
  }
  throw new Error('分享菜单未打开，请重试。')
}
