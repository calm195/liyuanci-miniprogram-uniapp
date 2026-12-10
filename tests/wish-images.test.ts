import assert from 'node:assert/strict'
import { test } from 'node:test'
import { reactive, ref } from 'vue'
import { loadRuntime, pageScript, settle } from './support/page-runtime.ts'

test('微信容器返回从原图回到当前图片，再返回只收起预览', async () => {
  const props = reactive({
    originalPath: 'original',
    current: 1,
    slides: [{ id: 'a' }, { id: 'b' }],
  })
  const events: string[] = []
  const runtime = await loadRuntime(
    pageScript(new URL('../src/components/ImageViewer.vue', import.meta.url)) +
      '\nexport { shown, beforeLeave, afterLeave, changeSlide }',
    {
      defineProps: () => props,
      defineEmits: () => (event: string) => {
        events.push(event)
        if (event === 'return-from-original') props.originalPath = ''
      },
      onUnmounted() {},
    },
  )

  runtime.changeSlide({ detail: { current: 0 } })
  assert.deepEqual(events, [])
  runtime.beforeLeave()
  assert.equal(runtime.shown.value, false)
  await runtime.afterLeave()
  assert.deepEqual(events, ['return-from-original'])
  assert.equal(runtime.shown.value, true)
  assert.equal(props.current, 1)
  runtime.beforeLeave()
  // 预览层退出期间原图请求恰好返回，不能改变本次退出的目标。
  props.originalPath = 'late-original'
  await runtime.afterLeave()
  assert.deepEqual(events, ['return-from-original', 'close'])
  assert.equal(runtime.shown.value, false)
})

test('编辑预览点一下图片只关闭查看，普通相册点图不退出', async () => {
  const props = reactive({ tapToClose: false })
  const events: string[] = []
  const runtime = await loadRuntime(
    pageScript(new URL('../src/components/ImageViewer.vue', import.meta.url)) +
      '\nexport { tapImage, zoomed, shown, afterLeave }',
    {
      defineProps: () => props,
      defineEmits: () => (event: string) => events.push(event),
      onUnmounted() {},
    },
  )
  runtime.tapImage('a')
  props.tapToClose = true
  runtime.zoomed.value.a = true
  runtime.tapImage('a')
  assert.deepEqual(events, [])
  runtime.zoomed.value.a = false
  runtime.tapImage('a')
  assert.equal(runtime.shown.value, false)
  await runtime.afterLeave()
  assert.deepEqual(events, ['close'])
})

test('大图优先加载点击项，同页重新授权后复用临时文件，原图按需下载', async () => {
  const props = reactive({ images: [{ id: 'a' }, { id: 'b' }], wishId: 'wish', compact: false })
  const epoch = ref(1)
  const requests: {
    id: string
    variant?: string
    revision?: string
    resolve: (path: string) => void
    reject: () => void
    cancelled: boolean
  }[] = []
  let mounted = () => {}
  let hide = () => {}
  let show = () => {}
  let dispose = () => {}
  let intersect: (value: { intersectionRatio: number }) => void = () => {}
  const metadata: string[] = []
  const checkedFiles: string[] = []
  let revision = 'a'.repeat(64)
  let denied = false
  class RequestError extends Error {
    statusCode = 403
  }
  Object.assign(globalThis, {
    uni: {
      createIntersectionObserver: () => ({
        relativeToViewport() {
          return this
        },
        observe(_selector: string, callback: typeof intersect) {
          intersect = callback
        },
        disconnect() {},
      }),
      previewImage: () => assert.fail('查看原图不应调用会使页面隐藏的微信原生预览'),
      getFileSystemManager: () => ({
        access({ path, success }: { path: string; success: () => void }) {
          checkedFiles.push(path)
          success()
        },
      }),
      $emit() {},
    },
  })
  const runtime = await loadRuntime(
    pageScript(new URL('../src/components/WishImages.vue', import.meta.url)) +
      '\nexport { paths, failed, preview, gallery, closePreview, currentSlide, viewOriginal, originalPath, returnFromOriginal }',
    {
      defineProps: () => props,
      getCurrentInstance: () => ({ proxy: {} }),
      onMounted: (fn: () => void) => {
        mounted = fn
      },
      onUnmounted: (fn: () => void) => {
        dispose = fn
      },
      onHide: (fn: () => void) => {
        hide = fn
      },
      onShow: (fn: () => void) => {
        show = fn
      },
      session: { getEpoch: () => epoch.value },
      RequestError,
      async wishPreviewRevision(id: string) {
        metadata.push(id)
        if (denied) throw new RequestError('denied')
        return { revision }
      },
      requestWishImage: (id: string, _wish: string, variant?: string, revision?: string) => {
        let resolve!: (path: string) => void
        let reject!: () => void
        const promise = new Promise<string>((success, failure) => {
          resolve = success
          reject = () => failure(new Error('denied'))
        })
        const request = { id, variant, revision, resolve, reject, cancelled: false }
        requests.push(request)
        return {
          promise,
          cancel: () => {
            request.cancelled = true
            reject()
          },
        }
      },
    },
  )
  mounted()
  intersect({ intersectionRatio: 0 })
  assert.equal(requests.length, 0)
  intersect({ intersectionRatio: 1 })
  assert.deepEqual(
    requests.map((item) => item.variant),
    ['thumbnail', 'thumbnail'],
  )
  requests[1]!.resolve('thumb-b')
  await settle()
  assert.deepEqual(
    runtime.paths.value.map((item: { path: string }) => item.path),
    ['', 'thumb-b'],
  )
  requests[0]!.resolve('thumb-a')
  await settle()
  const preview = runtime.preview('a')
  await settle()
  assert.deepEqual(metadata, ['a'])
  assert.deepEqual(
    requests.slice(2).map(({ id, variant }) => [id, variant]),
    [['a', 'preview']],
  )
  assert.equal(requests[2]!.revision, revision)
  requests[2]!.resolve('preview-a')
  await preview
  assert.equal(runtime.gallery.value[0].path, 'preview-a')
  assert.equal(runtime.gallery.value[1].state, 'loading')
  await settle()
  assert.equal(requests[3]!.id, 'b')
  requests[3]!.reject()
  await settle()
  assert.equal(runtime.gallery.value[0].path, 'preview-a')
  const original = runtime.viewOriginal()
  assert.equal(requests[4]!.variant, undefined)
  requests[4]!.resolve('original-a')
  await original
  assert.equal(runtime.originalPath.value, 'original-a')
  const requestCount = requests.length
  runtime.returnFromOriginal()
  assert.equal(runtime.originalPath.value, '')
  assert.equal(runtime.currentSlide.value, 0)
  assert.equal(runtime.gallery.value[0].path, 'preview-a')
  assert.equal(requests.length, requestCount)

  runtime.closePreview()
  const reused = requests.length
  await runtime.preview('a')
  assert.deepEqual(checkedFiles, ['preview-a'])
  assert.equal(runtime.gallery.value[0].path, 'preview-a')
  assert.equal(
    requests.slice(reused).some(({ id }) => id === 'a'),
    false,
  )
  assert.deepEqual(
    metadata.filter((id) => id === 'a'),
    ['a', 'a'],
  )

  runtime.closePreview()
  revision = 'b'.repeat(64)
  const changed = requests.length
  const fresh = runtime.preview('a')
  await settle()
  assert.equal(requests[changed]!.revision, revision)
  requests[changed]!.resolve('preview-a-v2')
  await fresh
  assert.equal(runtime.gallery.value[0].path, 'preview-a-v2')

  runtime.closePreview()
  denied = true
  const revoked = requests.length
  await runtime.preview('a')
  assert.equal(runtime.gallery.value[0].state, 'failed')
  assert.equal(runtime.gallery.value[0].path, '')
  assert.equal(requests.length, revoked)

  const refreshed = requests.length
  epoch.value++
  assert.equal(runtime.gallery.value.length, 0)
  assert.equal(
    runtime.paths.value.every((item: { path: string }) => !item.path),
    true,
  )
  requests[refreshed]!.resolve('fresh-a')
  await settle()
  requests[refreshed + 1]!.reject()
  await settle()
  assert.equal(runtime.paths.value.length, 0)
  assert.equal(runtime.failed.value, true)
  const oldIntersect = intersect
  hide()
  show()
  const before = requests.length
  oldIntersect({ intersectionRatio: 1 })
  assert.equal(requests.length, before, '离页前的观察回调不能启动新下载')
  intersect({ intersectionRatio: 1 })
  hide()
  assert.equal(requests.at(-1)!.cancelled, true)
  requests.at(-1)!.resolve('late')
  await settle()
  assert.equal(runtime.paths.value.length, 0)
  dispose()
})
