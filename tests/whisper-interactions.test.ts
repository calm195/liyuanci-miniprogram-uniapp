import assert from 'node:assert/strict'
import { test } from 'node:test'
import { session } from '../src/utils/session.ts'
import { settle } from './support/page-runtime.ts'
import { WhisperTestError as RequestError } from './support/whispers-runtime.ts'
import { setup, postId, commentId } from './support/whisper-pages-runtime.ts'

test('REQ-010：未认证正常账号新建暖评不取Workspace，使用当前父帖版本与epoch，202不冒充公开', async () => {
  const s = await setup('comment-editor', { postId })
  s.workspace.verification = 'unverified'
  const r = s.runtime
  assert.equal(r.canSubmit.value, true)
  assert.equal(
    s.calls.some((x) => x.url === '/me/whispers'),
    false,
  )
  r.body.value = '  合成暖评😀  '
  await r.submit()
  const write = s.calls.find((x) => x.method === 'POST')!
  assert.equal(write.url, `/whispers/posts/${postId}/comments`)
  assert.deepEqual(write.data, {
    body: '  合成暖评😀  ',
    identity: { mode: 'anonymous' },
    expected_post_version: 8,
    expected_comments_epoch: 2,
  })
  assert.match(write.header!['Idempotency-Key']!, /^[0-9a-f-]{36}$/)
  assert.equal(r.record.value, null)
  assert.equal(r.lastAccepted.value.status, 'scanning')
  assert.equal(r.page.notice.value, '暖评已发送')
  assert.equal(r.lastAccepted.value.id, commentId)
  assert.equal(r.body.value, '')
  assert.equal(r.expanded.value, false)
})
test('REQ-010：暖评500码点可提交，超长／全空白／孤立代理项拒绝；三档版本来自当前资料', async () => {
  const s = await setup('comment-editor', { postId })
  const r = s.runtime
  for (const text of ['😀'.repeat(501), ' \n\t ', '\ud800']) {
    r.body.value = text
    await r.submit()
  }
  assert.equal(s.calls.filter((x) => x.method === 'POST').length, 0)
  r.body.value = '😀'.repeat(500)
  s.preference.saveCommentIdentityPreference(
    'synthetic-owner',
    'named',
    { campus: '', gender: '', grade: '' },
    s.moduleConfig,
    s.nickname(),
  )
  await r.load()
  await r.submit()
  assert.deepEqual(s.calls.find((x) => x.method === 'POST')!.data?.identity, {
    mode: 'named',
    nickname_version: 3,
  })
  const semi = await setup('comment-editor', { postId })
  semi.runtime.body.value = '合成半匿名暖评'
  assert.throws(() =>
    semi.preference.saveCommentIdentityPreference(
      'synthetic-owner',
      'semi',
      { campus: 'baoshan', gender: 'private', grade: 'first' },
      semi.moduleConfig,
      semi.nickname(),
    ),
  )
  // 校区枚举严格由正式契约决定，非法标签不能保存。
  assert.equal(semi.calls.filter((x) => x.method === 'POST').length, 0)
  semi.preference.saveCommentIdentityPreference(
    'synthetic-owner',
    'semi',
    { campus: 'wushan', gender: 'undisclosed', grade: 'first' },
    semi.moduleConfig,
    semi.nickname(),
  )
  await semi.runtime.load()
  await semi.runtime.submit()
  assert.deepEqual(semi.calls.find((x) => x.method === 'POST')!.data?.identity, {
    mode: 'semi',
    tags: { campus: 'wushan', gender: 'undisclosed', grade: 'first' },
    dictionary_version: 4,
  })
})
test('暖评内调整身份保留原文，使用明确保存的单项标签并沿用同账号偏好', async () => {
  const s = await setup('comment-editor', { postId })
  const editor = s.runtime
  editor.body.value = '保留这条尚未发送的暖评'
  assert.equal(editor.saveIdentity('semi', { campus: '', grade: '', gender: '' }), false)
  assert.equal(editor.mode.value, 'anonymous')
  assert.equal(editor.saveIdentity('semi', { campus: 'wushan', grade: '', gender: '' }), true)
  assert.equal(editor.body.value, '保留这条尚未发送的暖评')
  assert.deepEqual(
    s.preference.readCommentIdentityPreference('synthetic-owner', s.moduleConfig, s.nickname())
      .identity,
    { mode: 'semi', tags: { campus: 'wushan' }, dictionary_version: 4 },
  )
  assert.equal(
    s.preference.readCommentIdentityPreference('other-owner', s.moduleConfig, s.nickname()).identity
      .mode,
    'anonymous',
  )
  await editor.submit()
  assert.deepEqual(s.calls.find((call) => call.method === 'POST')?.data?.identity, {
    mode: 'semi',
    tags: { campus: 'wushan' },
    dictionary_version: 4,
  })
  assert.equal(editor.saveIdentity('anonymous', { campus: '', grade: '', gender: '' }), false)
})
test('REQ-010：编辑先读本人暖评，不信路由父帖，跨正文重提使用独立本人版本与最新父上下文', async () => {
  const s = await setup('comment-editor', { id: commentId, postId: '不可用的路由父帖' })
  s.setComment({
    ...s.comment(),
    status: 'context_changed',
    parent_content_version: 2,
    version: 21,
  })
  s.setPublic({ ...s.publicPost(), version: 19, comments_epoch: 7, content_version: 4 })
  await s.runtime.load()
  assert.equal(s.runtime.postId.value, postId)
  s.runtime.body.value = '合成当前上下文改稿'
  await s.runtime.submit()
  const write = s.calls.find((x) => x.method === 'PUT')!
  assert.equal(write.url, `/me/whispers/comments/${commentId}`)
  assert.deepEqual(write.data, {
    body: '合成当前上下文改稿',
    identity: { mode: 'anonymous' },
    expected_version: 21,
    expected_post_version: 19,
    expected_comments_epoch: 7,
  })
  assert.equal(s.runtime.record.value, null)
  assert.equal(s.runtime.lastAccepted.value.status, 'scanning')
})
test('REQ-010/018：父帖关闭／删除、隐私屏障与缺动作不能提交，安全候选不复制为草稿或恢复旧父帖', async () => {
  const s = await setup('comment-editor', { id: commentId, postId })
  s.setPublic({ ...s.publicPost(), comments_open: false })
  await s.runtime.load()
  s.runtime.body.value = '合成不得提交'
  await s.runtime.submit()
  assert.equal(
    s.calls.some((x) => x.method === 'PUT'),
    false,
  )
  s.setComment({
    ...s.comment(),
    post_id: null,
    status: 'privacy_hold',
    body: null,
    identity_input: null,
    recovery_body: '合成安全候选',
    allowed_actions: ['whisperCommentWithdraw'],
  })
  const before = s.calls.length
  await s.runtime.load()
  assert.equal(s.runtime.post.value, null)
  assert.equal(s.runtime.body.value, '')
  assert.equal(s.runtime.record.value.recovery_body, '合成安全候选')
  assert.equal(
    s.calls.slice(before).some((x) => x.url.startsWith('/whispers/posts/')),
    false,
  )
  await s.runtime.submit()
  assert.equal(
    s.calls.some((x) => x.method === 'PUT'),
    false,
  )
  const guest = await setup('comment-editor', { postId }, true)
  guest.runtime.body.value = '合成游客输入'
  await guest.runtime.submit()
  assert.equal(guest.calls.length, 0)
})
test('REQ-010：暖评冲突保留未提交文字并重读关闭状态；关系错误保持通用，429不显示受理', async () => {
  const s = await setup('comment-editor', { postId })
  const original = s.defaultTransport()
  s.transport(async (input) => {
    if (input.method === 'POST') {
      s.setPublic({ ...s.publicPost(), comments_open: false, version: 9, comments_epoch: 3 })
      throw new RequestError('合成冲突', 409, 'STATE_CONFLICT', '', 409)
    }
    return original(input)
  })
  s.runtime.body.value = '合成旧意图'
  await s.runtime.submit()
  assert.equal(s.runtime.body.value, '合成旧意图')
  assert.equal(s.runtime.canSubmit.value, false)
  assert.equal(s.calls.filter((x) => x.method === 'POST').length, 1)
  const forbidden = await setup('comment-editor', { postId })
  forbidden.transport(async () => {
    throw new RequestError('合成关系错误', 403, 'INTERACTION_UNAVAILABLE', '', 403)
  })
  forbidden.runtime.body.value = '合成输入'
  await forbidden.runtime.submit()
  assert.doesNotMatch(forbidden.runtime.page.error.value, /对方|拉黑|作者/)
  const limited = await setup('comment-editor', { postId })
  limited.transport(async () => {
    throw new RequestError('合成限频', 429, 'RATE_LIMITED', '', 429)
  })
  limited.runtime.body.value = '合成输入'
  await limited.runtime.submit()
  assert.match(limited.runtime.page.error.value, /频繁/)
  assert.equal(limited.runtime.page.notice.value, '')
})
test('REQ-010/018：暖评结果未知只原键原体重试，离页、同账号换会话与晚到响应清稿', async () => {
  const s = await setup('comment-editor', { postId })
  const original = s.defaultTransport()
  let fail = true
  s.transport(async (input) => {
    if (input.method === 'POST' && fail) {
      fail = false
      throw new RequestError('合成超时', -1)
    }
    return original(input)
  })
  s.runtime.body.value = '合成原稿'
  await s.runtime.submit()
  assert.equal(s.runtime.page.retryReady.value, true)
  s.runtime.body.value = '合成后改稿'
  await s.runtime.submit()
  await s.runtime.page.retry()
  const writes = s.calls.filter((x) => x.method === 'POST')
  assert.equal(writes.length, 2)
  assert.deepEqual(writes[0], writes[1])
  await s.runtime.open({ postId })
  let finish!: (value: unknown) => void
  s.transport(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  s.runtime.body.value = '合成晚到改稿'
  const saving = s.runtime.submit()
  await settle()
  session.setToken('synthetic-replacement-session')
  finish(s.comment())
  await saving
  assert.equal(s.runtime.body.value, '')
  assert.equal(s.runtime.record.value, null)
  assert.equal(s.runtime.page.retryReady.value, false)
  s.hide()
  assert.equal(s.runtime.post.value, null)
})
async function hugPage() {
  const s = await setup('detail', { id: postId })
  s.setPublic({
    ...s.publicPost(),
    viewer_is_author: false,
    my_hug: { active: false, version: 4 },
    hug_count: 100,
    allowed_actions: ['whisperHugSet'],
  })
  await s.runtime.load()
  return s
}
test('REQ-010：抱抱使用目标状态、父帖版本和本人抱抱版本，采用权威总数而非本地加减', async () => {
  const s = await hugPage()
  await s.runtime.hug(postId)
  assert.deepEqual(s.calls.find((x) => x.method === 'PUT')!.data, {
    active: true,
    expected_post_version: 8,
    expected_hug_version: 4,
  })
  assert.equal(s.runtime.post.value.hug_count, 6)
  assert.deepEqual(s.runtime.post.value.my_hug, { active: true, version: 5 })
  await s.runtime.hug(postId)
  assert.deepEqual(s.calls.filter((x) => x.method === 'PUT')[1]!.data, {
    active: false,
    expected_post_version: 8,
    expected_hug_version: 5,
  })
  assert.equal(s.runtime.post.value.hug_count, 5)
})
test('详情爱心烟花等抱抱回执，自动关闭，取消和离页清理反馈', async ({ mock }) => {
  mock.timers.enable({ apis: ['setTimeout'] })
  const s = await hugPage()
  const original = s.defaultTransport()
  s.transport(async (input) => {
    if (input.method === 'PUT') throw new RequestError('合成超时', -1)
    return original(input)
  })
  await s.runtime.hug(postId)
  assert.equal(s.runtime.hugCelebrating.value, false)
  assert.equal(s.runtime.page.retryReady.value, true)
  s.transport(original)
  await s.runtime.page.retry()
  assert.equal(s.runtime.hugCelebrating.value, true)
  mock.timers.tick(1000)
  assert.equal(s.runtime.hugCelebrating.value, false)
  await s.runtime.hug(postId)
  assert.equal(s.runtime.hugCelebrating.value, false)
  await s.runtime.hug(postId)
  assert.equal(s.runtime.hugCelebrating.value, true)
  s.hide()
  assert.equal(s.runtime.hugCelebrating.value, false)
})
test('REQ-010：自抱、游客与缺动作不发送；抱抱冲突只重读，不重新点亮取消意图', async () => {
  const self = await setup('detail', { id: postId })
  self.setPublic({
    ...self.publicPost(),
    my_hug: { active: false, version: 4 },
    allowed_actions: ['whisperHugSet'],
  })
  await self.runtime.load()
  await self.runtime.hug(postId)
  assert.equal(
    self.calls.some((x) => x.method === 'PUT'),
    false,
  )
  const s = await hugPage()
  const original = s.defaultTransport()
  s.transport(async (input) => {
    if (input.method === 'PUT')
      throw new RequestError('合成旧版本', 409, 'VERSION_CONFLICT', '', 409)
    return original(input)
  })
  await s.runtime.hug(postId)
  assert.equal(s.calls.filter((x) => x.method === 'PUT').length, 1)
  assert.equal(s.runtime.post.value.my_hug.active, false)
  assert.equal(s.runtime.page.retryReady.value, false)
  const guest = await setup('detail', { id: postId }, true)
  guest.setPublic({
    ...guest.publicPost(),
    viewer_is_author: false,
    my_hug: null,
    allowed_actions: [],
  })
  await guest.runtime.load()
  await guest.runtime.hug(postId)
  assert.equal(
    guest.calls.some((x) => x.method === 'PUT'),
    false,
  )
})
test('REQ-010/014：抱抱连点互斥、未知结果原请求重试；暖评屏蔽只携来源内容版本', async () => {
  const s = await hugPage()
  let finish!: (value: unknown) => void
  s.transport(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const first = s.runtime.hug(postId)
  await settle()
  await s.runtime.hug(postId)
  assert.equal(s.calls.filter((x) => x.method === 'PUT').length, 1)
  finish({ post_id: postId, hug_count: 10, my_hug: { active: true, version: 5 } })
  await first
  s.transport(async () => {
    throw new RequestError('合成超时', -1)
  })
  await s.runtime.hug(postId)
  await s.runtime.page.retry()
  const writes = s.calls.filter((x) => x.method === 'PUT')
  assert.deepEqual(writes[1], writes[2])
  s.hide()
  assert.equal(s.runtime.post.value, null)
  const block = await setup('detail', { id: postId })
  const contentVersion = block.runtime.comments.value[0].content_version
  await block.runtime.block(block.runtime.comments.value[0])
  assert.deepEqual(block.calls.find((x) => x.method === 'POST')!.data, {
    source: {
      kind: 'whisper_comment',
      id: commentId,
      content_version: contentVersion,
    },
  })
})

test('广场卡片直接抱抱与取消，列表只采用权威回执并串行点击', async () => {
  const s = await setup('index')
  s.setPublic({
    ...s.publicPost(),
    viewer_is_author: false,
    allowed_actions: ['whisperHugSet'],
    my_hug: { active: false, version: 3 },
  })
  await s.runtime.load()
  const original = s.defaultTransport()
  s.transport(async (input) =>
    input.url.endsWith('/hugs')
      ? {
          post_id: postId,
          hug_count: input.data?.active ? 99 : 70,
          my_hug: { active: input.data?.active, version: input.data?.active ? 4 : 5 },
        }
      : original(input),
  )
  await Promise.all([s.runtime.hug(postId), s.runtime.hug(postId)])
  assert.equal(s.calls.filter((x) => x.url.endsWith('/hugs')).length, 1)
  assert.equal(s.runtime.items.value[0].hug_count, 99)
  await s.runtime.hug(postId)
  assert.equal(s.runtime.items.value[0].hug_count, 70)
  assert.equal(s.runtime.items.value[0].my_hug.active, false)
})

test('详情内回复收起重开保留草稿，未知结果期间不能换回复目标', async () => {
  const s = await setup('comment-editor', { postId })
  const r = s.runtime
  await r.open({ postId })
  r.body.value = '留在当前页的回复草稿'
  r.close()
  assert.equal(r.expanded.value, false)
  await r.open({ postId })
  assert.equal(r.body.value, '留在当前页的回复草稿')
  assert.equal(r.expanded.value, true)
  const original = s.defaultTransport()
  let fail = true
  s.transport(async (input) => {
    if (input.method === 'POST' && fail) {
      fail = false
      throw new RequestError('合成响应丢失', -1)
    }
    return original(input)
  })
  await r.submit()
  assert.equal(r.page.retryReady.value, true)
  r.close()
  await r.open({ postId, rootId: 'another-root', replyId: 'another-reply' })
  assert.equal(r.rootId.value, '')
  assert.equal(r.replyId.value, '')
  assert.equal(r.body.value, '留在当前页的回复草稿')
  await r.page.retry()
  const writes = s.calls.filter((input) => input.method === 'POST')
  assert.deepEqual(writes[0], writes[1])
  assert.deepEqual(s.routes, [])
})

test('游客点楼内回复后登录，延迟原帖读取仍展开原回复对象', async () => {
  const s = await setup('detail', { id: postId }, true)
  const r = s.runtime
  await r.openComment(commentId, commentId)
  assert.equal(s.entry.loginVisible, true)
  assert.equal(r.commentEditor.expanded.value, false)
  const original = s.defaultTransport()
  let finish!: () => void
  let delayed = false
  s.transport(async (input) => {
    if (input.url === `/whispers/posts/${postId}` && !delayed) {
      delayed = true
      await new Promise<void>((resolve) => {
        finish = resolve
      })
    }
    return original(input)
  })
  session.setToken('synthetic-inline-login')
  s.user.user = { id: 'synthetic-inline-owner' }
  s.user.validated = true
  const completing = s.entry.completeLogin()
  await settle()
  assert.equal(delayed, true)
  assert.equal(r.commentEditor.expanded.value, false)
  finish()
  await completing
  await settle()
  assert.equal(r.commentEditor.expanded.value, true)
  assert.equal(r.commentEditor.rootId.value, commentId)
  assert.equal(r.commentEditor.replyId.value, commentId)
  assert.equal(r.commentEditor.post.value.id, postId)
  assert.deepEqual(s.routes, [])
})

test('暖评从昵称设置返回仍显示原回复弹窗，保留身份与完整草稿', async () => {
  const s = await setup('detail', { id: postId })
  const editor = s.runtime.commentEditor
  await editor.open({ postId, rootId: 'root', replyId: 'direct', replyLabel: '合成称呼' })
  editor.body.value = ' 原草稿\n😀'
  const identity = editor.identitySnapshot.value
  editor.openNickname()
  assert.equal(s.routes.at(-1), '/pages/whispers/settings?rename=1')
  s.hide()
  await s.show()
  await settle()
  assert.equal(editor.expanded.value, true)
  assert.equal(editor.body.value, ' 原草稿\n😀')
  assert.equal(editor.rootId.value, 'root')
  assert.equal(editor.replyId.value, 'direct')
  assert.equal(editor.replyLabel.value, '合成称呼')
  assert.deepEqual(editor.identitySnapshot.value, identity)
  assert.equal(editor.returningNickname.value, true)
})
