import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { whisperExcerpt, whisperCardLines } from '../src/utils/whisper-card.ts'
import { nativeShareQuery, brandFriendShare, ShareSourceChanged } from '../src/utils/share.ts'
import { postId, setup } from './support/whisper-pages-runtime.ts'
import { session } from '../src/utils/session.ts'
import { loadRuntime, settle } from './support/page-runtime.ts'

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

test('未认证用户可分享悄悄话，换版后拒绝转发', async () => {
  const target = {
    id: postId,
    title: '已审标题',
    body: '已审正文',
    content_version: 7,
    comments_open: false,
  }
  let returnedVersion = 7
  let denied = false
  const runtime = await loadRuntime(
    readFileSync(new URL('../src/composables/use-whisper-share.ts', import.meta.url), 'utf8'),
    {
      useUserStore: () => ({
        user: { id: 'user', verification: 'pending' },
        validated: true,
        refresh: async () => {},
      }),
      session: { getEpoch: () => 1, getToken: () => 'synthetic' },
      brandFriendShare,
      ShareSourceChanged,
      callWhisper: async () => {
        if (denied) throw Object.assign(new Error('已撤下'), { statusCode: 404 })
        return { ...target, content_version: returnedVersion }
      },
      nativeShareQuery,
      whisperExcerpt,
      brandArt: { value: {} },
      shareSettings: { value: { revision: 7 } },
      checkSettings: async () => {},
      fetchPosterCode: async (url: string, rev: number, ver: number) => {
        assert.deepEqual([url, rev, ver], ['/whispers/posts/' + postId + '/share-code', 7, 7])
        return 'code'
      },
    },
  )
  const share = runtime.useWhisperShare(() => target)
  await share.prepare()
  assert.equal(share.open.value, true)
  share.covered('/current.png')
  assert.equal(share.friendShare().path, '/pages/whispers/detail?' + nativeShareQuery(postId))
  assert.equal(share.item.value.excerpt, '已审正文')
  assert.match(share.item.value.help, /已关闭/)
  assert.equal(await share.getCode(), 'code')
  returnedVersion++
  await assert.rejects(share.validate(), ShareSourceChanged)
  assert.deepEqual(share.friendShare(), brandFriendShare())
  returnedVersion--
  await share.validate()
  assert.equal(share.friendShare().path, '/pages/whispers/detail?' + nativeShareQuery(postId))
  denied = true
  await assert.rejects(share.getCode(), /已撤下/)
  assert.deepEqual(share.friendShare(), brandFriendShare())
})

test('封面文本按宽度限制换行，在最后一行保留省略号', () => {
  assert.deepEqual(
    whisperCardLines('甲乙丙丁戊己', (v) => v.length <= 2, 2),
    ['甲乙', '丙…'],
  )
})

test('悄悄话游客登录后只打开一次原帖分享面板，认证状态不影响续接', async () => {
  const s = await setup('detail', { id: postId, shared: '1' }, true)
  await s.runtime.requestShare()
  assert.equal(s.entry.loginVisible, true)
  session.setToken('synthetic-login')
  s.user.user = { id: 'student', verification: 'pending' }
  await s.entry.completeLogin()
  await settle()
  await settle()
  assert.equal(s.runtime.share.open.value, true)
  assert.equal(s.calls.filter((x) => x.url === '/me/whispers').length, 1)
  assert.equal(
    s.runtime.share.friendShare().path,
    '/pages/whispers/detail?' + nativeShareQuery(postId),
  )
  assert.deepEqual(s.routes, [])
})

test('悄悄话广场游客和四种认证状态均可分享当行通用卡，详情无封面仍直达已审原帖', async () => {
  const feed = await setup('index', {}, true)
  const expected = '/pages/whispers/detail?' + nativeShareQuery(postId)
  assert.equal(feed.friendShare(postId)?.path, expected)
  assert.deepEqual(feed.friendShare('missing'), brandFriendShare())
  for (const verification of ['unverified', 'pending', 'rejected', 'verified']) {
    const feed = await setup('index')
    feed.user.user!.verification = verification
    assert.equal(feed.friendShare(postId)?.path, expected)
    assert.equal(feed.friendShare(postId)?.title, '鲤愿池 · 一条悄悄话')
    const s = await setup('detail', { id: postId })
    s.user.user!.verification = verification
    await s.runtime.requestShare()
    assert.equal(s.runtime.share.open.value, true)
    assert.equal(s.friendShare(postId)?.path, expected)
    assert.equal(s.friendShare(postId)?.imageUrl, brandFriendShare().imageUrl)
    assert.equal(s.friendShare(postId)?.title, s.runtime.post.value.title)
    assert.equal(s.entry.loginVisible, false)
    assert.deepEqual(s.routes, [])
    s.user.user!.penalty_notice = '受限'
    assert.equal(s.runtime.share.open.value, false)
    assert.deepEqual(s.friendShare(postId), brandFriendShare())
  }
})
test('悄悄话在登录取消、公开版本变化或换号后不恢复分享', async () => {
  for (const reason of ['cancel', 'version', 'switch']) {
    const s = await setup('detail', { id: postId }, true)
    await s.runtime.requestShare()
    if (reason === 'cancel') s.entry.cancelLogin()
    if (reason === 'version')
      s.setPublic({
        ...s.publicPost(),
        content_version: Number(s.publicPost().content_version) + 1,
      })
    session.setToken('synthetic-login')
    s.user.user = { id: 'student', verification: 'rejected' }
    await s.entry.completeLogin()
    if (reason === 'switch') session.setToken('synthetic-new')
    await settle()
    await settle()
    assert.equal(s.runtime.share.open.value, false, reason)
    assert.deepEqual(s.routes, [])
  }
})
