import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { loadRuntime } from './support/page-runtime.ts'

const image = '/tmp/poster.png'
const entrance = '/pages/whispers/detail?id=post&shared=1'

async function posterRuntime(
  options: {
    menuError?: string
    withoutMenu?: boolean
    saveErrors?: string[]
    confirm?: boolean
    albumAuthorized?: boolean
    onOpenSetting?: () => void
    active?: () => boolean
  } = {},
) {
  const calls: string[] = []
  const scope = 'scope.writePhotosAlbum'
  let writes = 0
  const runtime = await loadRuntime(
    readFileSync(new URL('../src/utils/share-poster.ts', import.meta.url), 'utf8'),
    {
      wx: options.withoutMenu
        ? {}
        : {
            showShareImageMenu(params: {
              path: string
              entrancePath: string
              needShowEntrance: boolean
              success: () => void
              fail: (result: { errMsg: string }) => void
            }) {
              assert.equal(params.path, image)
              assert.equal(params.entrancePath, entrance)
              assert.equal(params.needShowEntrance, true)
              calls.push('图片菜单')
              if (options.menuError) params.fail({ errMsg: options.menuError })
              else params.success()
            },
          },
      uni: {
        saveImageToPhotosAlbum(params: {
          filePath: string
          success: () => void
          fail: (result: { errMsg: string }) => void
        }) {
          assert.equal(params.filePath, image)
          calls.push('保存相册')
          const errMsg = options.saveErrors?.[writes++]
          if (errMsg) params.fail({ errMsg })
          else params.success()
        },
        showModal(params: {
          content: string
          confirmText: string
          success: (result: { confirm: boolean }) => void
        }) {
          assert.equal(params.confirmText, '去设置')
          calls.push(params.content.includes('手机系统设置') ? '系统设置提示' : '小程序设置提示')
          params.success({ confirm: options.confirm ?? true })
        },
        openSetting(params: {
          success: (result: { authSetting: Record<string, boolean> }) => void
        }) {
          calls.push('小程序设置')
          options.onOpenSetting?.()
          params.success({ authSetting: { [scope]: options.albumAuthorized ?? true } })
        },
        openAppAuthorizeSetting(params: { success: () => void }) {
          calls.push('系统设置')
          params.success()
        },
      },
    },
  )
  return {
    calls,
    open: () => runtime.openSharePosterMenu(image, entrance, options.active ?? (() => true)),
  }
}

test('正常分享或关闭微信图片菜单都不触发相册权限', async () => {
  const shared = await posterRuntime()
  assert.equal(await shared.open(), 'shared')
  assert.deepEqual(shared.calls, ['图片菜单'])
  const cancelled = await posterRuntime({ menuError: 'showShareImageMenu:fail cancel' })
  assert.equal(await cancelled.open(), 'cancelled')
  assert.deepEqual(cancelled.calls, ['图片菜单'])
})

test('原生下载返回权限错误时使用同一张图片请求保存', async () => {
  const poster = await posterRuntime({ menuError: 'showShareImageMenu:fail 无权限下载图片' })
  assert.equal(await poster.open(), 'saved')
  assert.deepEqual(poster.calls, ['图片菜单', '保存相册'])
})

test('拒绝相册权限后，确认去设置且开启权限才重试保存', async () => {
  const denied = {
    menuError: 'showShareImageMenu:fail auth deny',
    saveErrors: ['saveImageToPhotosAlbum:fail auth deny'],
  }
  const attempts = ['图片菜单', '保存相册', '小程序设置提示', '小程序设置']
  const allowed = await posterRuntime(denied)
  assert.equal(await allowed.open(), 'saved')
  assert.deepEqual(allowed.calls, [...attempts, '保存相册'])

  const dismissed = await posterRuntime({ ...denied, confirm: false })
  assert.equal(await dismissed.open(), 'cancelled')
  assert.deepEqual(dismissed.calls, attempts.slice(0, -1))

  const stillDenied = await posterRuntime({ ...denied, albumAuthorized: false })
  assert.equal(await stillDenied.open(), 'cancelled')
  assert.deepEqual(stillDenied.calls, attempts)

  let active = true
  const leftPage = await posterRuntime({
    ...denied,
    active: () => active,
    onOpenSetting: () => {
      active = false
    },
  })
  assert.equal(await leftPage.open(), 'cancelled')
  assert.deepEqual(leftPage.calls, attempts)
})

test('微信系统相册权限被拒时引导去系统设置，兼容无图片分享菜单的客户端', async () => {
  const poster = await posterRuntime({
    withoutMenu: true,
    saveErrors: ['saveImageToPhotosAlbum:fail system auth deny'],
  })
  assert.equal(await poster.open(), 'cancelled')
  assert.deepEqual(poster.calls, ['保存相册', '系统设置提示', '系统设置'])
})

test('取消保存、图片读取故障及缺少隐私声明不弹相册设置', async () => {
  const cancelled = await posterRuntime({
    withoutMenu: true,
    saveErrors: ['saveImageToPhotosAlbum:fail cancel'],
  })
  assert.equal(await cancelled.open(), 'cancelled')
  assert.deepEqual(cancelled.calls, ['保存相册'])

  const invalid = await posterRuntime({ menuError: 'showShareImageMenu:fail invalid path' })
  await assert.rejects(invalid.open(), /分享菜单未打开/)
  assert.deepEqual(invalid.calls, ['图片菜单'])

  const privateAlbum = await posterRuntime({
    withoutMenu: true,
    saveErrors: ['saveImageToPhotosAlbum:fail api scope is not declared in the privacy agreement'],
  })
  await assert.rejects(privateAlbum.open(), /相册权限暂不可用/)
  assert.deepEqual(privateAlbum.calls, ['保存相册'])
})
