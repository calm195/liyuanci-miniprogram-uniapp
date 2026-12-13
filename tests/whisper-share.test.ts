import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { whisperExcerpt, whisperCardLines } from '../src/utils/whisper-card.ts'
import { nativeShareQuery } from '../src/utils/share.ts'
import { postId, setup } from './support/whisper-pages-runtime.ts'
import { loadRuntime } from './support/page-runtime.ts'

test('分享摘要合并空白，按可见字符截断且不拆开组合表情', () => {
  const emoji = '👩🏽‍🎓'
  assert.equal(whisperExcerpt('  一段\n\n公开内容 '), '一段 公开内容')
  assert.equal(whisperExcerpt('字'.repeat(59) + emoji + '尾'), '字'.repeat(59) + emoji + '…')
  assert.equal(whisperExcerpt('字'.repeat(59) + emoji), '字'.repeat(59) + emoji)
})

test('朋友圈单页直接匿名读取原帖，不读取工作区或评论', async () => {
  const s = await setup('detail', { id: postId, shared: '1' }, false, true)
  assert.equal(s.runtime.post.value?.id, postId)
  assert.deepEqual(
    s.calls.map((call) => [call.url, call.auth]),
    [[`/whispers/posts/${postId}`, false]],
  )
})

test('扫描带码卡片可用精简场景值打开原帖', async () => {
  const s = await setup('detail', { scene: postId.replace(/-/g, '') }, true, true)
  assert.equal(s.runtime.post.value?.id, postId)
  assert.deepEqual(
    s.calls.map((call) => call.url),
    [`/whispers/posts/${postId}`],
  )
})

test('悄悄话带码图片绘制已审内容与小程序码，图片菜单入口指向原帖', async () => {
  const target = { id: postId, title: '已审标题', body: '已审正文', content_version: 7 }
  const calls: string[] = []
  let returnedVersion = target.content_version
  const runtime = await loadRuntime(
    readFileSync(new URL('../src/composables/use-whisper-share.ts', import.meta.url), 'utf8'),
    {
      getCurrentInstance: () => ({}),
      useUserStore: () => ({
        user: { verification: 'verified' },
        validated: true,
        refresh: async () => {},
      }),
      session: { getEpoch: () => 1 },
      callWhisper: async () => target,
      nativeShareQuery,
      whisperCardLines,
      whisperExcerpt,
      RequestError: class extends Error {},
      request: async ({ url }: { url: string }) => {
        assert.equal(url, `/whispers/posts/${postId}/share-code?env_version=trial`)
        return { image_base64: 'iVBORw0KGgoA', content_version: returnedVersion }
      },
      wx: {
        env: { USER_DATA_PATH: '/tmp' },
        getAccountInfoSync: () => ({ miniProgram: { envVersion: 'trial' } }),
        showShareImageMenu({
          entrancePath,
          success,
        }: {
          entrancePath: string
          success: () => void
        }) {
          assert.equal(entrancePath, `/pages/whispers/detail?${nativeShareQuery(postId)}`)
          calls.push('打开菜单')
          success()
        },
      },
      uni: {
        getFileSystemManager: () => ({
          writeFile: ({ success }: { success: () => void }) => success(),
          unlink: () => {},
        }),
        createCanvasContext: () => ({
          setFillStyle: () => {},
          fillRect: () => {},
          setFontSize: () => {},
          fillText: (text: string) => calls.push(text),
          measureText: (text: string) => ({ width: text.length * 20 }),
          drawImage: () => calls.push('绘制码'),
          draw: (_reserve: boolean, callback: () => void) => callback(),
        }),
        canvasToTempFilePath: (options: { success: (result: { tempFilePath: string }) => void }) =>
          options.success({ tempFilePath: '/tmp/whisper-poster.png' }),
        $emit: (_event: string, notice: { kind: string }) => calls.push(notice.kind),
      },
    },
  )
  const share = runtime.useWhisperShare(() => target)
  await share.prepare()
  calls.length = 0
  await share.sharePoster()
  assert.deepEqual(calls, [
    '已审标题',
    '已审正文',
    '微信扫一扫',
    '打开小程序查看这条悄悄话',
    '绘制码',
    '打开菜单',
  ])
  calls.length = 0
  returnedVersion++
  await share.sharePoster()
  assert.deepEqual(calls, ['error'])
})

test('封面文本按宽度限制换行，在最后一行保留省略号', () => {
  assert.deepEqual(
    whisperCardLines('甲乙丙丁戊己', (v) => v.length <= 2, 2),
    ['甲乙', '丙…'],
  )
})
