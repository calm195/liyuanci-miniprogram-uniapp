import assert from 'node:assert/strict'
import { test } from 'node:test'
import { reactive } from 'vue'
import * as markdown from '../src/utils/guide-markdown.ts'
import { loadRuntime, pageScript, settle } from './support/page-runtime.ts'

const guide = '6a0e4a7b-a423-46c8-ac46-2d6b64e612c4'
const asset = (index: number) => '6a0e4a7b-a423-46c8-ac46-' + String(index).padStart(12, '0')

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

async function editorContext(context: Record<string, unknown>) {
  const page = await loadRuntime(
    pageScript(new URL('../src/pages/guides/editor.vue', import.meta.url)) +
      `\nexport function prepare() { owner.value = 'author'; revisionRead.value = true; visible = true }
      export {
        choose, entries, save, restoreHistory, rows, pending, item, id, busy,
        hiddenSnapshots, missingSnapshots, imageInvalidated, drainImageRead
      }`,
    {
      ...markdown,
      guideCategories: [{ value: 'life' }],
      guideImageId: (value: string) => !!value,
      useContentPublishingPolicyStore: () => ({ requiresVerification: () => false }),
      useUserStore: () => ({}),
      session: { getEpoch: () => 1, getToken: () => 'synthetic' },
      interactionKey: (() => {
        let index = 0
        return () => `image-${++index}`
      })(),
      ...context,
    },
  )
  page.prepare()
  return page
}

test('撤销批量添加使第十张的迟到响应失效，不能成为封面', async () => {
  const paths = Array.from({ length: 10 }, (_, index) => `image-${index + 1}.jpg`)
  const { promise: late, resolve: complete } = deferred<{
    id: string
    status: string
  }>()
  const { promise: waiting, resolve: slow } = deferred<void>()
  let uploadCount = 0
  let saves = 0
  const page = await editorContext({
    uni: {
      chooseImage: async () => ({
        tempFilePaths: paths,
        tempFiles: paths.map(() => ({ size: 8192 })),
      }),
      getImageInfo: async () => ({ type: 'jpeg', width: 512, height: 512 }),
      $emit: () => {},
    },
    saveGuide: async () => ++saves,
    uploadGuideImage: async () => {
      if (++uploadCount < 10) return { id: asset(uploadCount), status: 'ready' }
      slow()
      return late
    },
  })
  const uploading = page.choose()
  await waiting
  assert.equal(page.entries.value.length, 10)
  await page.save()
  await page.save(true)
  assert.equal(saves, 0)
  await page.restoreHistory()
  assert.deepEqual(page.entries.value, [])
  complete({ id: asset(10), status: 'ready' })
  await uploading
  assert.deepEqual(page.entries.value, [])
  await page.restoreHistory(true)
  assert.equal(page.entries.value.length, 9)
  assert.equal(page.entries.value[0].media.id, asset(1))
  assert.equal(
    page.entries.value.some((entry: { media: { id: string } }) => entry.media.id === asset(10)),
    false,
  )
})

test('攻略缩略图失效在写入结束后重读，并保留原命令', async () => {
  const detail = {
    id: guide,
    version: 2,
    status: 'draft',
    title: '当前稿',
    body: '正文',
    category: 'life',
    images: [],
    image_ids: [],
    body_blocks: markdown.parseGuideBody('正文', []),
  }
  let reads = 0
  const page = await editorContext({
    guideBodyMatchesProjection: () => true,
    validGuideWrite: () => true,
    RequestError: Error,
    getMyGuide: async () => {
      reads++
      return detail
    },
    uni: { $emit: () => {} },
  })
  const command = { action: 'submit', id: guide, key: 'original', version: 2 }
  page.id.value = guide
  page.item.value = detail
  page.pending.value = command
  page.busy.value = true
  page.imageInvalidated('editor', asset(1), 404)
  await settle()
  assert.equal(reads, 0)
  assert.equal(page.hiddenSnapshots.value, true)
  page.busy.value = false
  await settle()
  assert.equal(reads, 1)
  assert.equal(page.hiddenSnapshots.value, false)
  assert.deepEqual(page.missingSnapshots.value.editor, [asset(1)])
  assert.deepEqual(page.pending.value, command)
})

test('缩略图重读等待整批选图结束，取消系统相册不影响下一批', async () => {
  const first = deferred<{ id: string; status: string }>()
  const second = deferred<{ id: string; status: string }>()
  const starts = [deferred<void>(), deferred<void>()]
  let choosing = 0
  let reads = 0
  let uploaded = 0
  const detail = {
    id: guide,
    version: 2,
    status: 'draft',
    title: '当前稿',
    body: '正文',
    category: 'life',
    images: [],
    image_ids: [],
    body_blocks: markdown.parseGuideBody('正文', []),
  }
  const page = await editorContext({
    guideBodyMatchesProjection: () => true,
    validGuideWrite: () => true,
    getMyGuide: async () => {
      reads++
      return detail
    },
    uploadGuideImage: async () => {
      const index = uploaded++
      starts[index]!.resolve()
      return [first.promise, second.promise][index]
    },
    uni: {
      chooseImage: async () => {
        if (++choosing === 1) throw { errMsg: 'chooseImage:fail cancel' }
        return {
          tempFilePaths: ['one.jpg', 'two.jpg'],
          tempFiles: [{ size: 8192 }, { size: 8192 }],
        }
      },
      getImageInfo: async () => ({ type: 'jpeg', width: 512, height: 512 }),
      $emit: () => {},
    },
  })
  page.id.value = guide
  page.item.value = detail
  await page.choose()
  const uploading = page.choose()
  await starts[0]!.promise
  page.imageInvalidated('editor', asset(1))
  first.resolve({ id: asset(2), status: 'ready' })
  await starts[1]!.promise
  assert.equal(reads, 0)
  second.resolve({ id: asset(3), status: 'ready' })
  await uploading
  await settle()
  assert.equal(reads, 1)
  assert.equal(page.hiddenSnapshots.value, false)
  assert.equal(page.entries.value.length, 2)
})

test('切换攻略图库图片使上一张的原图回执失效', async () => {
  const first = asset(1)
  const second = asset(2)
  const { promise: late, resolve: complete } = deferred<string>()
  const body = await loadRuntime(
    pageScript(new URL('../src/components/GuideBody.vue', import.meta.url)) +
      '\nexport { open, picture, original, currentId, openingOriginal, detectionHint }',
    {
      ...markdown,
      defineProps: () =>
        reactive({
          blocks: [],
          imageIds: [first, second],
          images: [
            { id: first, status: 'ready' },
            { id: second, status: 'scanning' },
          ],
          version: 1,
          scope: { kind: 'owner' },
        }),
      defineEmits: () => () => {},
      onUnmounted: () => {},
      session: { getEpoch: () => 1 },
      downloadGuideImage: async (image: { id: string }, variant: string) =>
        image.id === first && variant === 'original' ? late : image.id + '-' + variant,
    },
  )
  body.open(0)
  const original = body.picture(first, 'original')
  assert.equal(body.openingOriginal.value, true)
  body.open(1)
  assert.equal(body.openingOriginal.value, false)
  await body.picture(second, 'original')
  complete('迟到原图')
  await original
  assert.equal(body.currentId.value, second)
  assert.equal(body.original.value, second + '-original')
  assert.equal(body.detectionHint(second), '配图检测中')
})

test('攻略恢复只读取临时失败的配图，拒绝访问和已成功图片不会重发', async () => {
  const ids = [asset(1), asset(2), asset(3)]
  class GuideImageError extends Error {
    statusCode: number
    constructor(code: number) {
      super()
      this.statusCode = code
    }
  }
  const calls: string[] = []
  const denied: string[] = []
  const body = await loadRuntime(
    pageScript(new URL('../src/components/GuideBody.vue', import.meta.url)) +
      '\nexport {recoverThumbnails, pendingThumbnails, thumbnails}',
    {
      ...markdown,
      GuideImageError,
      guideImageUrl: () => '/thumbnail',
      defineProps: () =>
        reactive({
          blocks: [],
          imageIds: ids,
          images: ids.map((id) => ({ id, status: 'ready' })),
          version: 1,
          scope: { kind: 'owner' },
        }),
      defineEmits: () => (_event: string, id: string) => denied.push(id),
      onUnmounted: () => {},
      session: { getEpoch: () => 1 },
      downloadGuideImage: async (image: { id: string }) => {
        calls.push(image.id)
        if (image.id === ids[1]) throw new GuideImageError(403)
        if (image.id === ids[0] && calls.length === 1) throw new GuideImageError(503)
        return image.id
      },
    },
  )
  await settle()
  assert.deepEqual(denied, [ids[1]])
  assert.deepEqual(body.pendingThumbnails.value, [ids[0]])
  body.recoverThumbnails()
  body.recoverThumbnails()
  await settle()
  assert.deepEqual(calls, [...ids, ids[0]])
  assert.equal(body.pendingThumbnails.value.length, 0)
  assert.equal(body.thumbnails.value[ids[1]!].path, '')
})
