import { ShareSourceChanged } from '../src/utils/share.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { reactive } from 'vue'
import { glyphs, whisperExcerpt } from '../src/utils/whisper-card.ts'
import { shareLines, type SharePaintItem } from '../src/utils/share-paint.ts'
import { loadRuntime, pageScript, settle } from './support/page-runtime.ts'

const sample = {
  kind: 'wish',
  name: '校园心愿',
  title: '想找一位晚自习搭子',
  invite: '看看如何应愿',
} satisfies SharePaintItem
const path = '/pages/wish-detail/index?id=example&shared=1'
const png = 'iVBORw0KGgoAAAA='
const script = (name: string) =>
  readFileSync(new URL('../src/utils/' + name + '.ts', import.meta.url), 'utf8')

test('卡片按可见字符省略，短末行均分，中文标点留在前字后', () => {
  const fits = (value: string) => glyphs(value).length <= 6
  assert.deepEqual(shareLines('12345678', fits, 2), ['1234', '5678'])
  assert.deepEqual(shareLines('123456，7890', fits, 2), ['12345', '6，7890'])
  assert.deepEqual(shareLines('👩🏽‍🎓👩🏽‍🎓👩🏽‍🎓👩🏽‍🎓👩🏽‍🎓👩🏽‍🎓👩🏽‍🎓', fits, 1), ['👩🏽‍🎓'.repeat(5) + '…'])
  assert.deepEqual(shareLines('   ', fits, 1), [])
})

async function drawing() {
  const text: string[] = []
  const images: unknown[][] = []
  const files: string[] = []
  const exported: number[][] = []
  let invalidCode = false
  const wx = {
    env: { USER_DATA_PATH: '/sandbox' },
    createOffscreenCanvas({
      type,
      width,
      height,
    }: {
      type: string
      width: number
      height: number
    }) {
      assert.equal(type, '2d')
      return {
        width,
        height,
        createImage: () => ({
          width: 360,
          height: 360,
          onload() {},
          onerror() {},
          path: '',
          set src(value: string) {
            this.path = value
            if (value.startsWith('/sandbox/') && invalidCode) this.onerror()
            else this.onload()
          },
        }),
        getContext: () => ({
          scale: (x: number, y: number) => assert.deepEqual([x, y], [3, 3]),
          fillText: (value: string) => text.push(value),
          measureText: (value: string) => ({ width: glyphs(value).length * 12 }),
          drawImage: (image: { path: string }, ...coords: number[]) =>
            images.push([image.path, ...coords]),
          createLinearGradient: () => ({ addColorStop() {} }),
          fill() {},
          fillRect() {},
          arc() {},
          beginPath() {},
          stroke() {},
          setLineDash() {},
          moveTo() {},
          lineTo() {},
        }),
      }
    },
    canvasToTempFilePath(options: {
      fileType: string
      destWidth: number
      destHeight: number
      success: (result: { tempFilePath: string }) => void
    }) {
      assert.equal(options.fileType, 'png')
      exported.push([options.destWidth, options.destHeight])
      options.success({ tempFilePath: '/tmp/result.png' })
    },
  }
  const uni = {
    getFileSystemManager: () => ({
      writeFile: ({
        data,
        filePath,
        success,
      }: {
        data: string
        filePath: string
        success: () => void
      }) => {
        assert.equal(data, png)
        files.push(filePath)
        success()
      },
      unlink: ({ filePath }: { filePath: string }) => files.splice(files.indexOf(filePath), 1),
    }),
  }
  const poster = await loadRuntime(script('share-poster'), { wx, uni })
  const paint = await loadRuntime(script('share-paint'), {
    wx,
    uni,
    glyphs,
    whisperExcerpt,
    withShareCodeImage: poster.withShareCodeImage,
  })
  return {
    paint,
    wx,
    text,
    images,
    exported,
    files,
    invalidate: () => {
      invalidCode = true
    },
  }
}

test('六类封面 1080×864、海报 1080×1620，海报用解码后的微信码，导出后清理原码', async () => {
  for (const kind of ['brand', 'wish', 'story', 'whisper', 'box', 'guide']) {
    const { paint, text, images, exported, files } = await drawing()
    const item = {
      ...sample,
      kind,
      excerpt: '用于摘录的内容',
      notice: '未经证实',
      state: 'opened',
      time: '明天',
      meta: ['校区'],
      guide: '/static/first.jpg',
    }
    await paint.paintShareCover(item)
    assert.equal(text.join('').includes(item.excerpt), kind === 'whisper')
    assert.equal(
      images.some((row) => row[0] === '/static/first.jpg'),
      kind === 'guide',
    )
    assert.deepEqual(files, [])
    text.length = 0
    await paint.paintSharePoster(item, png)
    assert.deepEqual(exported, [
      [1080, 864],
      [1080, 1620],
    ])
    assert.equal(text.join('').includes(item.excerpt), ['wish', 'story', 'whisper'].includes(kind))
    if (kind === 'whisper') assert(text.includes('未经证实'))
    if (kind === 'box')
      assert(images.some((row) => row[0] === '/static/illustrations/share-open-box.png'))
    assert.deepEqual(images.at(-1)?.slice(1), [246, 439, 90, 90])
    assert.match(String(images.at(-1)?.[0]), /^\/sandbox\/share-poster-/)
    assert.deepEqual(files, [])
  }
})

test('微信导出超时后可重试，迟到的图片不再展示并及时回收', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { paint, wx, files } = await drawing()
  const original = wx.canvasToTempFilePath
  let finish!: () => void
  wx.canvasToTempFilePath = ({ success }) => {
    finish = () => {
      files.push('/tmp/late.png')
      success({ tempFilePath: '/tmp/late.png' })
    }
  }
  const pending = assert.rejects(paint.paintSharePoster(sample, png), /图片生成失败/)
  await settle()
  t.mock.timers.tick(10000)
  await pending
  assert.deepEqual(files, [])
  wx.canvasToTempFilePath = original
  assert.equal(await paint.paintSharePoster(sample, png), '/tmp/result.png')
  finish()
  assert.deepEqual(files, [])
})

test('缺码、解码失败不导出图片，缺首图的攻略封面回退品牌，不读取远程图片', async () => {
  const { paint, text, files, exported, invalidate } = await drawing()
  await assert.rejects(paint.paintSharePoster(sample, ''), /小程序码/)
  invalidate()
  await assert.rejects(paint.paintSharePoster(sample, png), /图片读取失败/)
  assert.deepEqual(files, [])
  assert.deepEqual(exported, [])
  await assert.rejects(
    paint.paintShareCover({ ...sample, kind: 'brand', cover: 'https://example.invalid/img' }),
    /图片读取失败/,
  )
  text.length = 0
  await paint.paintShareCover({ ...sample, kind: 'guide', slogan: '校园分享' })
  assert(text.includes('校园分享'))
  assert(!text.includes(sample.title))
})

test('运营主图只影响品牌和攻略缺图回退，内容图片使用固定插画', async () => {
  const { paint, images } = await drawing()
  const art = { hero: '/tmp/brand.jpg', cover: '/tmp/cover.jpg' }
  for (const kind of ['brand', 'guide', 'story', 'wish', 'whisper'] as const) {
    const item = { ...sample, ...art, kind }
    const useBrand = kind === 'brand' || kind === 'guide'
    await paint.paintShareCover(item)
    assert.equal(images.at(-1)?.[0], useBrand ? art.cover : '/static/illustrations/pond.jpg')
    await paint.paintSharePoster(item, png)
    assert.equal(images.at(-2)?.[0], useBrand ? art.hero : '/static/illustrations/pond.jpg')
  }
})

class RequestError extends Error {
  statusCode: number
  constructor(statusCode: number) {
    super('原文不可用')
    this.statusCode = statusCode
  }
}
async function panel(menu?: () => Promise<void>) {
  const page = reactive({ isPageVisible: true, epoch: 1 })
  const props = reactive({
    open: false,
    enabled: true,
    path,
    item: { ...sample },
    getCode: async () => png,
    validate: async () => {},
  })
  const calls: string[] = []
  const emitted: string[] = []
  let serial = 0
  let mount!: () => void
  let unmount!: () => void
  const vm = await loadRuntime(
    pageScript(new URL('../src/components/SharePanel.vue', import.meta.url)) +
      '\nexport {generate,deliver,mode,poster,denied,resetPoster,failed,notice,error}',
    {
      ShareSourceChanged,
      RequestError,
      uni: { $emit: () => emitted.push('notice') },
      defineProps: () => props,
      withDefaults: (value: unknown) => value,
      defineEmits: () => (name: string, payload: string) => emitted.push(name + (payload || '')),
      getCurrentInstance: () => ({ proxy: page }),
      onMounted: (hook: () => void) => {
        mount = hook
      },
      onBeforeUnmount: (hook: () => void) => {
        unmount = hook
      },
      useThemeStore: () => ({}),
      session: { getEpoch: () => page.epoch },
      paintShareCover: async () => '/cover' + ++serial,
      paintSharePoster: async () => '/poster' + serial,
      removeShareImage: (image: string) => {
        if (image) calls.push('remove ' + image)
      },
      savePosterToAlbum: async () => {
        calls.push('save')
        return 'denied'
      },
      openSharePosterMenu: async (
        image: string,
        url: string,
        active: () => boolean,
        allowSave: boolean,
      ) => {
        assert.equal(url, path)
        assert(active())
        assert.equal(allowSave, false)
        calls.push('forward ' + image)
        await menu?.()
        return 'shared'
      },
    },
  )
  assert.equal(emitted.length, 0)
  mount()
  await settle()
  return { vm, page, props, calls, emitted, unmount }
}

test('微信已拿到海报时离页先收起预览，待图片菜单结束后回收，回流不自动发送', async () => {
  let finish!: () => void
  const { vm, props, page, calls, emitted, unmount } = await panel(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve
      }),
  )
  props.open = true
  await vm.generate()
  const pending = vm.deliver('forward')
  await settle()
  assert.deepEqual(calls, ['forward /poster1'])
  page.isPageVisible = false
  assert.equal(vm.poster.value, '')
  assert(!calls.includes('remove /poster1'))
  finish()
  await pending
  assert(calls.includes('remove /poster1'))
  props.open = false
  page.isPageVisible = true
  await settle()
  assert.equal(vm.mode.value, 'options')
  assert.equal(calls.filter((v) => v.startsWith('forward')).length, 1)
  assert.equal(emitted.at(-1), 'cover/cover2')
  unmount()
  assert.equal(emitted.at(-1), 'cover')
})

test('不开面板只预绘封面，禁用只保留原生分支，失败可重试，拒绝授权后不保存直接转发', async () => {
  const { vm, props, calls, emitted } = await panel()
  assert.deepEqual(emitted, ['cover/cover1'])
  let checks = 0
  props.validate = async () => {
    checks++
  }
  props.open = true
  props.enabled = false
  await vm.generate()
  assert.equal(vm.mode.value, 'options')
  props.enabled = true
  props.getCode = async () => {
    throw new Error('取码失败')
  }
  await vm.generate()
  assert.equal(vm.failed.value, '取码失败')
  props.getCode = async () => png
  await vm.generate()
  assert.equal(vm.mode.value, 'preview')
  await vm.deliver('save')
  assert(vm.denied.value)
  await vm.deliver('forward')
  assert(!vm.denied.value)
  assert.equal(checks, 2)
  assert.deepEqual(calls, ['save', 'forward /poster1'])
  assert.equal(vm.notice.value, '')
  props.validate = async () => {
    throw new Error('已撤回')
  }
  await vm.deliver('forward')
  assert.equal(vm.poster.value, '')
  assert.equal(vm.failed.value, '已撤回')
  assert.deepEqual(calls, ['save', 'forward /poster1', 'remove /poster1'])
})

test('分享原文已撤下或更新时通知详情同步撤下旧卡，临时网络错误仍可重试', async () => {
  for (const reason of [
    new ShareSourceChanged('换版'),
    new RequestError(404),
    new RequestError(503),
  ]) {
    for (const step of ['generate', 'deliver']) {
      const { vm, props, calls, emitted } = await panel()
      props.open = true
      if (step === 'generate') {
        props.getCode = async () => {
          throw reason
        }
        await vm.generate()
      } else {
        await vm.generate()
        props.validate = async () => {
          throw reason
        }
        await vm.deliver('forward')
      }
      assert.equal(vm.poster.value, '')
      assert(!calls.some((s) => s.startsWith('forward')))
      const temporary = reason instanceof RequestError && reason.statusCode === 503
      assert.equal(vm.mode.value, temporary ? 'failed' : 'options')
      assert.equal(emitted.includes('notice'), reason instanceof ShareSourceChanged)
      assert.equal(emitted.includes('invalid'), !temporary)
      assert.equal(emitted.includes('close'), !temporary)
    }
  }
})

test('取消和内容切换废弃旧取码结果，换号或离页期间复核结束不会再转发', async () => {
  const { vm, props, page, emitted, calls } = await panel()
  props.open = true
  for (const change of [
    () => vm.resetPoster(),
    () => {
      props.item = { ...sample, title: '新版本' }
    },
  ]) {
    let finish!: () => void
    props.getCode = () =>
      new Promise<string>((resolve) => {
        finish = () => resolve(png)
      })
    const generating = vm.generate()
    change()
    finish()
    await generating
    assert.equal(vm.poster.value, '')
    assert.equal(vm.mode.value, 'options')
  }
  assert(emitted.includes('cover/cover2'))
  for (const change of [
    () => page.epoch++,
    () => {
      page.isPageVisible = false
    },
  ]) {
    props.getCode = async () => png
    await vm.generate()
    let finish!: () => void
    props.validate = () =>
      new Promise<void>((resolve) => {
        finish = resolve
      })
    const sending = vm.deliver('forward')
    change()
    finish()
    await sending
    assert.equal(vm.poster.value, '')
    assert(!calls.some((v) => v.startsWith('forward')))
  }
  assert.equal(emitted.filter((e) => e === 'close').length, 2)
})

test('独立转发不预先索取相册权限，主动保存的拒绝与取消各有分支', async () => {
  let failure = 'auth deny'
  let saves = 0
  const uni = {
    saveImageToPhotosAlbum(options: {
      fail: (result: { errMsg: string }) => void
      success: () => void
    }) {
      saves++
      if (failure) options.fail({ errMsg: failure })
      else options.success()
    },
  }
  const menu = await loadRuntime(script('share-poster'), { uni, wx: {} })
  await assert.rejects(
    menu.openSharePosterMenu('/tmp/image', path, () => true, false),
    /不支持图片转发/,
  )
  assert.equal(saves, 0)
  const save = () => menu.savePosterToAlbum('/tmp/image', () => true)
  assert.equal(await save(), 'denied')
  failure = 'cancel'
  assert.equal(await save(), 'cancelled')
  failure = ''
  assert.equal(await save(), 'saved')
  assert.equal(saves, 3)
})
