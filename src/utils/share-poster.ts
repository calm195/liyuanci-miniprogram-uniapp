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

export async function openSharePosterMenu(
  image: string,
  entrancePath: string,
): Promise<'shared' | 'saved' | 'cancelled'> {
  const menu = wx.showShareImageMenu
  if (!menu) {
    await new Promise<void>((resolve, reject) =>
      uni.saveImageToPhotosAlbum({
        filePath: image,
        success: () => resolve(),
        fail: () => reject(new Error('图片未保存，请检查相册权限后重试。')),
      }),
    )
    return 'saved'
  }
  return new Promise((resolve, reject) =>
    menu.call(wx, {
      path: image,
      needShowEntrance: true,
      entrancePath,
      success: () => resolve('shared'),
      fail: ({ errMsg }) =>
        errMsg?.includes('cancel')
          ? resolve('cancelled')
          : reject(new Error('分享菜单未打开，请重试。')),
    }),
  )
}
