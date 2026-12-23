import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { reactive } from 'vue'
import { session } from '../src/utils/session.ts'
import * as content from '../src/utils/whisper-content.ts'
import { campuses, genders } from '../src/types/wish.ts'
import { loadRuntime, pageScript, settle } from './support/page-runtime.ts'
import { WhisperTestError as RequestError } from './support/whispers-runtime.ts'
import { setup, sample, postId, commentId } from './support/whisper-pages-runtime.ts'
test('REQ-009：保存只创建草稿，提交单独授权，更新取本人版本，正文不隐式trim', async () => {
  const s = await setup('editor')
  s.runtime.title.value = '合成标题'
  const r = s.runtime
  r.body.value = '  合成😀正文  '
  await r.save()
  assert.equal(s.calls.filter((x) => x.method !== 'GET').length, 1)
  assert.equal(r.record.value.status, 'draft')
  assert.match(r.page.notice.value, /尚未提交/)
  const save = s.calls.find((x) => x.method === 'POST')!
  assert.equal(save.data?.body, '  合成😀正文  ')
  assert.equal(Object.prototype.hasOwnProperty.call(save.data, 'image_ids'), false)
  r.body.value = '修改后未保存'
  await r.submit()
  assert.equal(s.calls.filter((x) => x.url.endsWith('/submit')).length, 0)
  await r.save()
  const update = s.calls.find((x) => x.method === 'PUT')!
  assert.equal(update.data?.expected_version, 9)
  await r.submit()
  assert.equal(r.record.value.status, 'scanning')
  assert.match(r.page.notice.value, /扫描中/)
  assert.equal(s.calls.find((x) => x.url.endsWith('/submit'))!.data?.expected_version, 10)
})
test('悄悄话选图返回保留草稿与已选图片，按顺序保存并支持显式清空', async () => {
  const s = await setup('editor', { id: postId })
  Object.assign(s.moduleConfig, { media_enabled: true })
  const original = s.defaultTransport()
  s.transport(async (input) => {
    const result = await original(input)
    if (input.method !== 'PUT') return result
    const ids = input.data!.image_ids as string[]
    return Object.assign({}, result, {
      images: ids.map((id, position) => ({
        id,
        position,
        url: `/api/v1/me/whispers/images/${id}`,
        scan_state: 'approved',
      })),
    })
  })
  const r = s.runtime
  await r.load()
  const firstImage = '6c500000-0000-4000-8000-000000000003'
  const secondImage = '6c500000-0000-4000-8000-000000000004'
  const requestCount = s.calls.length
  r.body.value = '选图前编辑的正文'
  r.imageIds.value = [firstImage]
  r.imagesPicking.value = true
  s.hide()
  r.imagesPicking.value = false
  r.imageIds.value = [secondImage, firstImage]
  await s.show()
  assert.equal(s.calls.length, requestCount)
  assert.equal(r.body.value, '选图前编辑的正文')
  await r.save()
  assert.deepEqual(r.imageIds.value, [secondImage, firstImage])
  assert.equal(r.changed.value, false)
  r.imageIds.value = []
  await r.save()
  const writes = s.calls.filter((call) => call.method === 'PUT')
  assert.deepEqual(
    writes.map((call) => call.data?.image_ids),
    [[secondImage, firstImage], []],
  )
  assert.equal(writes[0]?.header?.['X-Whisper-Media-Version'], '1')
  assert.deepEqual(r.imageIds.value, [])
  r.imagesPicking.value = true
  s.hide()
  s.unload()
  assert.equal(r.body.value, '')
})
test('悄悄话图片有待检回执即可关联，后续显示权威审核状态且仍可移除', async () => {
  const imageId = '6c500000-0000-4000-8000-000000000007'
  const props = { modelValue: [], whisper: true, scanStates: {} as Record<string, string> }
  const output = new Map<string, unknown>()
  const uploaded: string[] = []
  const runtime = await loadRuntime(
    pageScript(new URL('../src/components/WishImageEditor.vue', import.meta.url)) +
      '\nexport { choose, entries, error, scanState, remove }',
    {
      defineProps: () => props,
      defineEmits: () => (name: string, value: unknown) => output.set(name, value),
      onUnmounted: () => {},
      session,
      interactionKey: () => 'synthetic-image-key',
      uploadWhisperImage: async (path: string) => {
        uploaded.push(path)
        return { id: imageId, scan_state: 'pending' }
      },
      uni: {
        chooseImage: async () => ({ tempFilePaths: ['/tmp/small.png', '/tmp/synthetic.png'] }),
        getFileInfo: async ({ filePath }: { filePath: string }) => ({
          size: filePath === '/tmp/small.png' ? 2048 : 2049,
        }),
        getImageInfo: async () => ({ width: 21, height: 21, type: 'png' }),
        $emit: () => {},
      },
    },
  )
  await runtime.choose()
  assert.deepEqual(uploaded, ['/tmp/synthetic.png'])
  assert.match(runtime.error.value, /大于 2 KB/)
  assert.deepEqual(output.get('update:modelValue'), [imageId])
  assert.equal(output.get('busy'), false)
  assert.equal(runtime.scanState(runtime.entries.value[0]), 'pending')
  props.scanStates[imageId] = 'rejected'
  assert.equal(runtime.scanState(runtime.entries.value[0]), 'rejected')
  runtime.remove(0)
  assert.deepEqual(output.get('update:modelValue'), [])
})

test('悄悄话退出编辑仍恢复未完成草稿，可直接保存并送审', async () => {
  const s = await setup('editor')
  const r = s.runtime
  await s.show()
  r.body.value = '尚未填写标题的悄悄话'
  assert.match(r.draftMessage.value, /自动保存/)
  s.hide()
  await s.show()
  assert.equal(r.body.value, '尚未填写标题的悄悄话')
  assert.equal(s.calls.filter((call) => call.method === 'POST').length, 0)
  r.title.value = '继续编辑的标题'
  await r.submitDraft()
  assert.deepEqual(
    s.calls.filter((call) => call.method === 'POST').map((call) => call.url),
    ['/me/whispers/posts', `/me/whispers/posts/${postId}/submit`],
  )
  assert.equal(r.record.value.status, 'scanning')
})
test('悄悄话选中的 2 MiB JPG 转换后超限时提示降低分辨率', async () => {
  class RequestError extends Error {
    error_code = 'CONTENT_IMAGE_NORMALIZED_TOO_LARGE'
    statusCode = 400
  }
  const runtime = await loadRuntime(
    pageScript(new URL('../src/components/WishImageEditor.vue', import.meta.url)) +
      '\nexport { choose, entries, error }',
    {
      defineProps: () => ({ modelValue: [], whisper: true }),
      defineEmits: () => () => {},
      onUnmounted: () => {},
      session,
      RequestError,
      interactionKey: () => 'synthetic-image-key',
      uploadWhisperImage: async () => {
        throw new RequestError()
      },
      uni: {
        chooseImage: async () => ({
          tempFilePaths: ['/tmp/large-png-after-conversion.jpg'],
          tempFiles: [{ size: 2 * 1024 * 1024 }],
        }),
        getImageInfo: async () => ({ width: 1800, height: 1200, type: 'jpeg' }),
      },
    },
  )
  await runtime.choose()
  assert.equal(runtime.entries.value[0]?.status, 'failed')
  assert.match(runtime.error.value, /处理后超过 4 MiB.*降低分辨率/)
})
test('悄悄话详情内选图返回时原地保留编辑，换号清除隐藏编辑草稿', async () => {
  const s = await setup('detail', { id: postId })
  const r = s.runtime
  await r.edit()
  assert.equal(r.editing.value, true)
  r.editor.body.value = '详情里的未保存正文'
  r.editor.imagesPicking.value = true
  s.hide()
  await s.show()
  r.editor.imagesPicking.value = false
  assert.equal(r.editing.value, true)
  assert.equal(r.editor.body.value, '详情里的未保存正文')
  r.editor.imagesPicking.value = true
  s.hide()
  session.clear()
  assert.equal(r.editing.value, false)
  assert.equal(r.editor.body.value, '')
})
test('悄悄话仅改话题也须先保存；失败重试同一组话题与原键，回读恢复首次写法及标题来源', async () => {
  const s = await setup('editor')
  const r = s.runtime
  r.title.value = '合成标题'
  r.body.value = '合成正文'
  r.topics.value = ['＃ＡＩ', '#自习']
  r.titleTopics.value = ['＃ＡＩ']
  await r.save()
  assert.deepEqual(r.record.value.topics, ['＃ＡＩ', '#自习'])
  assert.equal(r.changed.value, false)
  r.topics.value = ['#自习']
  r.titleTopics.value = []
  assert.equal(r.changed.value, true)
  await r.submit()
  assert.equal(
    s.calls.some((call) => call.url.endsWith('/submit')),
    false,
  )
  const transport = s.defaultTransport()
  let fail = true
  s.transport(async (input) => {
    if (input.method === 'PUT' && fail) {
      fail = false
      throw new RequestError('断网', -1)
    }
    return transport(input)
  })
  await r.save()
  assert.ok(r.page.retryReady.value)
  r.topics.value.push('#未发出')
  await r.page.retry()
  const writes = s.calls.filter((call) => call.method === 'PUT')
  assert.equal(writes.length, 2)
  assert.deepEqual(writes[0], writes[1])
  await r.load()
  assert.deepEqual(r.topics.value, ['#自习'])
  assert.deepEqual(r.titleTopics.value, [])
})
test('REQ-009：500码点通过，501／全空白／孤立代理项不发送；游客与未授权不发帖', async () => {
  const s = await setup('editor')
  s.runtime.title.value = '合成标题'
  const r = s.runtime
  for (const text of ['😀'.repeat(501), '  \n ', '\ud800']) {
    r.body.value = text
    await r.save()
  }
  assert.equal(s.calls.filter((x) => x.method !== 'GET').length, 0)
  r.body.value = '😀'.repeat(500)
  await r.save()
  assert.equal(r.record.value.body.length, 1000)
  const guest = await setup('editor', {}, true)
  assert.equal(guest.runtime.canSave.value, false)
  const restricted = await setup('editor')
  restricted.workspace.allowed_actions = []
  await restricted.runtime.load()
  restricted.runtime.body.value = '不该提交'
  await restricted.runtime.save()
  assert.equal(restricted.calls.filter((x) => x.method !== 'GET').length, 0)
})
test('悄悄话免认证仍取工作区动作，认证权限收紧时保留当前编辑内容', async () => {
  const s = await setup('editor')
  const r = s.runtime
  s.workspace.verification = 'unverified'
  await r.load()
  assert.equal(r.canSave.value, false)
  s.policy.whisper = false
  assert.equal(r.canSave.value, true)
  r.title.value = '保留的标题'
  r.body.value = '保留的正文'
  const transport = s.defaultTransport()
  s.transport(async (input) => {
    if (input.method === 'POST') {
      s.policy.whisper = true
      s.workspace.allowed_actions = []
      throw new RequestError('需要认证', 403, 'VERIFICATION_REQUIRED', '', 403)
    }
    return transport(input)
  })
  await r.save()
  assert.equal(r.canSave.value, false)
  assert.equal(r.body.value, '保留的正文')
  assert.match(r.page.error.value, /完成学生认证/)
  r.openPublishingVerification()
  assert.deepEqual(s.routes, ['/pages/verification/index'])
  s.hide()
  s.workspace.verification = 'verified'
  s.workspace.allowed_actions = ['whisperPostCreate']
  await s.show()
  assert.equal(r.body.value, '保留的正文')
  assert.equal(r.canSave.value, true)
  s.hide()
})

test('暖评政策限制适用于根评论和楼内回复，重新放开后按服务端动作恢复', async () => {
  const s = await setup('detail', { id: postId })
  const r = s.runtime
  s.user.user!.verification = 'unverified'
  s.policy.comment = true
  await r.openComment()
  await r.openComment(commentId, commentId)
  assert.equal(r.commentEditor.expanded.value, false)
  assert.equal(r.comments.value.length, 1)
  s.policy.comment = false
  await r.openComment(commentId, commentId)
  assert.equal(r.commentEditor.canSubmit.value, true)
  assert.equal(r.commentEditor.replyId.value, commentId)
  s.hide()
})

test('REQ-009：三档身份只用受控版本，named使用active而非candidate，字典缺失禁止semi', async () => {
  const s = await setup('editor')
  s.runtime.title.value = '合成标题'
  const r = s.runtime
  r.body.value = '合成正文'
  r.mode.value = 'named'
  await r.save()
  assert.deepEqual(s.calls.find((x) => x.method === 'POST')!.data?.identity, {
    mode: 'named',
    nickname_version: 3,
  })
  r.mode.value = 'semi'
  r.tags.value = { campus: 'university_town', gender: 'undisclosed', grade: 'first' }
  await r.save()
  assert.deepEqual(s.calls.find((x) => x.method === 'PUT')!.data?.identity, {
    mode: 'semi',
    tags: { campus: 'university_town', gender: 'undisclosed', grade: 'first' },
    dictionary_version: 4,
  })
  s.moduleConfig.semi_available = false
  await r.load()
  r.mode.value = 'semi'
  r.body.value = '合成正文修改'
  await r.save()
  assert.equal(s.calls.filter((x) => x.method !== 'GET').length, 2)
  assert.match(r.page.error.value, /年级/)
})
test('REQ-009：隐私屏障清正文与编辑，撤回／开关使用最新资源版本，撤回不会自动重提', async () => {
  const s = await setup('editor', { id: postId })
  const r = s.runtime
  await r.commentsSetting()
  assert.equal(s.calls.find((x) => x.url.endsWith('/comments-setting'))!.data?.expected_version, 8)
  await r.withdraw()
  assert.equal(r.record.value.status, 'withdrawn')
  assert.equal(s.calls.filter((x) => x.url.endsWith('/submit')).length, 0)
  s.setOwner({
    ...s.owner(),
    status: 'privacy_hold',
    title: null,
    body: null,
    identity_input: null,
    allowed_actions: ['whisperPostWithdraw'],
  } as unknown as ReturnType<typeof s.owner>)
  await r.load()
  assert.equal(r.body.value, '')
  assert.equal(r.canSave.value, false)
  await r.save()
  assert.equal(
    s.calls.filter((x) => x.method === 'PUT' && !x.url.endsWith('comments-setting')).length,
    0,
  )
})
test('REQ-009/018：结果未知原键原体重试，不确认成功；离页与同账号换会话清输入和晚到结果', async () => {
  const s = await setup('editor')
  s.runtime.title.value = '合成标题'
  const r = s.runtime
  const original = s.defaultTransport()
  let fail = true
  s.transport(async (input) => {
    if (input.method === 'POST' && fail) throw new RequestError('合成超时', -1)
    return original(input)
  })
  r.body.value = '合成待确认正文'
  await r.save()
  assert.equal(r.page.retryReady.value, true)
  assert.equal(r.record.value, null)
  r.body.value = '被程序改变的表单'
  await r.save()
  assert.equal(s.calls.filter((x) => x.method === 'POST').length, 1)
  fail = false
  await r.page.retry()
  const writes = s.calls.filter((x) => x.method === 'POST')
  assert.deepEqual(writes[0], writes[1])
  assert.equal(r.body.value, '合成待确认正文')
  let done: (value: unknown) => void = () => {}
  s.transport(
    () =>
      new Promise((resolve) => {
        done = resolve
      }),
  )
  const pending = r.load()
  await settle()
  s.hide()
  done(sample('ModuleConfig'))
  await pending
  assert.equal(r.body.value, '')
  assert.equal(r.record.value, null)
  await s.show()
  session.setToken('synthetic-same-account-new-token')
  assert.equal(r.body.value, '')
  assert.equal(r.record.value, null)
})
test('REQ-009：版本冲突刷新当前状态，受限后不能沿用旧正文重新保存', async () => {
  const s = await setup('editor', { id: postId })
  const r = s.runtime
  const original = s.defaultTransport()
  s.transport(async (input) => {
    if (input.method === 'PUT') {
      s.setOwner({
        ...s.owner(),
        status: 'restricted',
        title: null,
        body: null,
        identity_input: null,
        allowed_actions: ['whisperPostWithdraw'],
      } as unknown as ReturnType<typeof s.owner>)
      throw new RequestError('合成冲突', 409, 'VERSION_CONFLICT', '', 409)
    }
    return original(input)
  })
  r.body.value = '并发改稿'
  await r.save()
  assert.equal(r.body.value, '')
  assert.equal(r.record.value.status, 'restricted')
  assert.equal(r.canSave.value, false)
  await r.save()
  assert.equal(s.calls.filter((x) => x.method === 'PUT').length, 1)
})
test('REQ-009：昵称候选独立展示，提交使用NicknameState版本，旧active不被候选替换', async () => {
  const s = await setup('nickname')
  const r = s.runtime
  r.label.value = '新合成昵称'
  await r.save()
  assert.deepEqual(s.calls.find((x) => x.method === 'PUT')!.data, {
    label: '新合成昵称',
    expected_version: 5,
  })
  assert.equal(r.state.value.active.label, '合成旧昵称')
  assert.equal(r.state.value.candidate.label, '新合成昵称')
  assert.equal(r.label.value, '')
  r.label.value = '一'
  await r.save()
  assert.equal(s.calls.filter((x) => x.method === 'PUT').length, 1)
  s.hide()
  assert.equal(r.state.value, null)
  assert.equal(r.label.value, '')
})
test('REQ-009：公开空页继续补齐、跨页去重，循环游标停止，停用不展示入口资料', async () => {
  const s = await setup('index', {}, true)
  const r = s.runtime
  const original = s.defaultTransport()
  let count = 0
  s.transport(async (input) =>
    input.url.startsWith('/whispers/posts?')
      ? ++count === 1
        ? { items: [], next_cursor: 'a/b' }
        : { items: [s.publicPost(), s.publicPost()], next_cursor: null }
      : original(input),
  )
  await r.load()
  assert.equal(count, 2)
  assert.equal(r.items.value.length, 1)
  assert.equal(r.cursor.value, null)
  s.transport(async (input) =>
    input.url.startsWith('/whispers/posts?')
      ? { items: [s.publicPost()], next_cursor: 'a/b' }
      : original(input),
  )
  await r.load()
  assert.equal(r.cursor.value, null)
  assert.match(r.error.value, /分页/)
  s.moduleConfig.enabled = false
  await r.load()
  assert.equal(r.ready.value, false)
  assert.match(r.error.value, /尚未开放/)
})
test('REQ-009/010：详情按父正文读取公开暖评，关闭保留只读；父版本变化或404清旧串', async () => {
  const s = await setup('detail', { id: postId })
  const r = s.runtime
  assert.equal(r.comments.value.length, 1)
  s.setPublic({ ...s.publicPost(), comments_open: false })
  await r.load()
  assert.equal(r.comments.value.length, 1)
  assert.equal(r.post.value.comments_open, false)
  r.cursor.value = 'next'
  s.setPublic({ ...s.publicPost(), version: 9, comments_epoch: 3 })
  await r.load(true)
  assert.equal(r.post.value, null)
  assert.deepEqual(r.comments.value, [])
  s.transport(async () => {
    throw new RequestError('合成下线', 404, 'NOT_FOUND', '', 404)
  })
  await r.load()
  assert.equal(r.post.value, null)
  assert.equal(r.unavailable.value, true)
})
test('列表与详情按显式目标态抱抱，未知回执用原命令重试', async () => {
  for (const name of ['index', 'detail']) {
    const s = await setup(name, { id: postId })
    s.setPublic({
      ...s.publicPost(),
      viewer_is_author: false,
      hug_count: 9,
      my_hug: { active: false, version: 3 },
      allowed_actions: ['whisperHugSet'],
    })
    await s.runtime.load()
    const transport = s.defaultTransport()
    const getPost = () => (name === 'index' ? s.runtime.items.value[0] : s.runtime.post.value)
    let interrupted = false
    s.transport(async (input) => {
      if (input.url.endsWith('/hugs') && !interrupted) {
        interrupted = true
        throw new RequestError('合成超时', -1)
      }
      return transport(input)
    })
    await s.runtime.hug(postId)
    assert.equal(getPost().hug_count, 9)
    const retryState = name === 'index' ? s.runtime : s.runtime.page
    assert.equal(retryState.retryReady.value, true)
    await retryState.retry()
    const commands = s.calls.filter((input) => input.url.endsWith('/hugs'))
    assert.equal(commands.length, 2)
    assert.deepEqual(commands[0], commands[1])
    assert.deepEqual(commands[0]!.data, {
      active: true,
      expected_post_version: 8,
      expected_hug_version: 3,
    })
    assert.equal(getPost().my_hug.active, true)
    assert.equal(getPost().hug_count, 6)
  }
})

test('游客主动抱抱只在登录后复核同一帖子并提交一次', async () => {
  const s = await setup('index', {}, true)
  s.setPublic({
    ...s.publicPost(),
    viewer_is_author: false,
    my_hug: null,
    allowed_actions: [],
  })
  await s.runtime.load()
  await s.runtime.hug(postId)
  assert.equal(s.entry.loginVisible, true)
  assert.equal(
    s.calls.some((input) => input.url.endsWith('/hugs')),
    false,
  )
  s.setPublic({
    ...s.publicPost(),
    my_hug: { active: false, version: 7 },
    allowed_actions: ['whisperHugSet'],
  })
  session.setToken('synthetic-reader')
  s.user.user = { id: 'synthetic-reader' }
  await s.entry.completeLogin()
  await settle()
  const commands = s.calls.filter((input) => input.url.endsWith('/hugs'))
  assert.equal(commands.length, 1)
  assert.equal(commands[0]!.data?.expected_hug_version, 7)
})
test('REQ-014：匿名屏蔽只提交来源内容版本，成功清正文，不取得作者或block_id映射', async () => {
  const s = await setup('detail', { id: postId })
  s.runtime.post.value.viewer_is_author = false
  s.runtime.post.value.allowed_actions = ['whisperCommentCreate']
  await s.runtime.block()
  assert.ok(s.calls.find((x) => x.method === 'POST'))
  assert.deepEqual(s.calls.find((x) => x.method === 'POST')!.data, {
    source: { kind: 'whisper_post', id: postId, content_version: 3 },
  })
  assert.equal(s.runtime.post.value, null)
  assert.match(s.runtime.page.notice.value, /已受理/)
})
test('REQ-009/018：我的帖子和评论切页隔离，隐私记录不回显原文，仅显示安全候选', async () => {
  const mine = await setup('mine')
  assert.equal(mine.runtime.posts.value.length, 1)
  const s = await setup('settings')
  const r = s.runtime
  await r.switchTab('comments')
  assert.equal(r.comments.value[0].status, 'context_changed')
  const original = s.defaultTransport()
  s.transport(async (input) =>
    input.url.startsWith('/me/whispers/comments?')
      ? {
          items: [
            {
              ...sample('OwnerComment'),
              id: commentId,
              status: 'privacy_hold',
              post_id: null,
              body: null,
              identity_input: null,
              recovery_body: '已脱敏合成候选',
              allowed_actions: [],
            },
          ],
          next_cursor: null,
        }
      : original(input),
  )
  await r.load()
  assert.equal(r.comments.value[0].body, null)
  assert.equal(r.comments.value[0].post_id, null)
  assert.equal(r.comments.value[0].recovery_body, '已脱敏合成候选')
  session.setToken('synthetic-new-session')
  assert.deepEqual(r.comments.value, [])
  assert.equal(r.state.value, null)
})
test('REQ-011：公共解忧无需登录，资料缺失保持不可用，不把本人关怀卡当公共目录', async () => {
  const s = await setup('help', {}, true)
  assert.equal(s.runtime.directory.value.status, 'unavailable')
  assert.equal(
    s.calls.some((x) => x.url.startsWith('/me/')),
    false,
  )
  const source = readFileSync(new URL('../src/pages/whispers/help.vue', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /\b1[0-9]{10}\b/)
})
test('REQ-014：举报来源发送前重验，内容版本取当前投影，类型来自配置；失效不提交', async () => {
  const s = await setup('report', { id: postId, kind: 'whisper_post' })
  const r = s.runtime
  r.typeCode.value = 'unsafe'
  s.setPublic({ ...s.publicPost(), content_version: 4 })
  await r.submit()
  assert.ok(
    s.calls.find((x) => x.method === 'POST'),
    r.page.error.value,
  )
  assert.deepEqual(s.calls.find((x) => x.method === 'POST')!.data, {
    source: { kind: 'whisper_post', id: postId, content_version: 4 },
    type_code: 'unsafe',
  })
  const c = await setup('report', { id: commentId, kind: 'whisper_comment', postId })
  c.runtime.typeCode.value = 'unsafe'
  await c.runtime.submit()
  assert.equal(c.calls.filter((x) => x.method === 'POST').length, 1)
  c.transport(async () => {
    throw new RequestError('不可见', 404, 'NOT_FOUND', '', 404)
  })
  await c.runtime.submit()
  assert.equal(c.calls.filter((x) => x.method === 'POST').length, 1)
})
test('REQ-009：身份选择组件关闭未就绪档位，半匿名校区不包含不限，不推断年级或个人资料', async () => {
  const props = reactive({
    mode: 'anonymous',
    tags: { campus: '', gender: '', grade: '' },
    config: null,
    nickname: null,
    disabled: false,
  }) as Record<string, unknown>
  const events: unknown[][] = []
  const runtime = await loadRuntime(
    pageScript(new URL('../src/components/WhisperIdentity.vue', import.meta.url)) +
      '\nexport { choose,pick,candidate,semi,identityCampuses,nicknameOpen,displayedMode }',
    {
      useUserStore: () => ({ validated: false }),
      campuses,
      genders,
      ...content,
      defineProps: () => props,
      defineEmits:
        () =>
        (...args: unknown[]) =>
          events.push(args),
    },
  )
  runtime.choose('semi')
  runtime.choose('named')
  assert.equal(events.length, 0)
  runtime.choose('anonymous')
  assert.deepEqual(events[0], ['update:mode', 'anonymous'])
  assert.ok(runtime.identityCampuses.every((item: { value: string }) => item.value !== 'any'))
  assert.deepEqual(
    content.identityFor(
      'semi',
      { campus: '', gender: '', grade: 'first' },
      {
        ...sample('ModuleConfig'),
        enabled: true,
        semi_available: true,
        grade_dictionary: { version: 1, items: [{ code: 'first', label: '合成' }] },
      } as never,
      null,
    ),
    { mode: 'semi', tags: { grade: 'first' }, dictionary_version: 1 },
  )
  assert.equal(runtime.candidate('anonymous'), '读取中')
  assert.equal(
    content.whisperIdentityPreview(
      'anonymous',
      { campus: '', gender: '', grade: '' },
      null,
      undefined,
      undefined,
      undefined,
      undefined,
      '小鲤鱼aB1234',
    ),
    '小鲤鱼aB1234',
  )
  props.config = { enabled: true }
  runtime.choose('named')
  assert.equal(runtime.nicknameOpen.value, true)
  assert.equal(events.length, 1)
  props.nickname = { active: null, candidate: { label: '待审昵称', status: 'review_pending' } }
  runtime.choose('named')
  assert.equal(events.length, 1)
  runtime.choose('anonymous')
  assert.equal(runtime.nicknameOpen.value, false)
  assert.deepEqual(events[1], ['update:mode', 'anonymous'])
  props.config = {
    ...sample('ModuleConfig'),
    enabled: true,
    semi_available: true,
    grade_dictionary: { version: 1, items: [{ code: 'first', label: '合成' }] },
  }
  runtime.choose('named')
  assert.equal(runtime.nicknameOpen.value, true)
  runtime.choose('semi')
  assert.equal(runtime.nicknameOpen.value, false)
  assert.deepEqual(events[2], ['update:mode', 'semi'])
  props.mode = 'semi'
  props.tags = { campus: 'wushan', gender: '', grade: 'first' }
  runtime.choose('named')
  assert.equal(runtime.displayedMode.value, 'semi')
  assert.equal(props.mode, 'semi')
  assert.equal(events.length, 3)
  runtime.nicknameOpen.value = false
  assert.equal(runtime.displayedMode.value, 'semi')
  assert.deepEqual(props.tags, { campus: 'wushan', gender: '', grade: 'first' })
  runtime.choose('named')
  runtime.choose('semi')
  assert.equal(runtime.displayedMode.value, 'semi')
  assert.equal(runtime.nicknameOpen.value, false)
  props.nickname = { active: { label: '已审昵称', nickname_version: 2 }, candidate: null }
  runtime.choose('named')
  assert.equal(runtime.nicknameOpen.value, false)
  assert.deepEqual(events.at(-1), ['update:mode', 'named'])
})
test('公开旧帖身份版本更新时，未修改不写入，修改后须确认当前身份', async () => {
  const s = await setup('editor', { id: postId })
  s.setOwner({
    ...s.owner(),
    status: 'published',
    identity_input: { mode: 'semi', tags: { campus: 'wushan' }, dictionary_version: 3 },
  } as never)
  await s.runtime.load()
  assert.equal(s.runtime.changed.value, false)
  assert.equal(s.runtime.identityNeedsConfirmation.value, true)
  await s.runtime.save()
  s.runtime.title.value = '合成改稿标题'
  await s.runtime.save()
  assert.equal(s.calls.filter((call) => call.method === 'PUT').length, 0)
  s.runtime.confirmIdentity()
  await s.runtime.save()
  const update = s.calls.find((call) => call.method === 'PUT')!
  assert.deepEqual(update.data?.identity, {
    mode: 'semi',
    tags: { campus: 'wushan' },
    dictionary_version: 4,
  })
})
test('REQ-009/018：所有悄悄话页面注册并使用可见性边界，无正文持久化、主页跳转或语音分享入口', () => {
  const pages = JSON.parse(readFileSync(new URL('../src/pages.json', import.meta.url), 'utf8'))
    .pages as { path: string }[]
  for (const name of ['index', 'detail', 'editor', 'nickname', 'mine', 'report', 'help']) {
    assert.ok(pages.some((item) => item.path === 'pages/whispers/' + name))
    const source = readFileSync(
      new URL(`../src/pages/whispers/${name}.vue`, import.meta.url),
      'utf8',
    )
    assert.match(source, /AppPage/)
    assert.doesNotMatch(
      source,
      /setStorage|localStorage|v-html|rich-text|public-profile|RecorderManager/,
    )
  }
})

test('REQ-014：真实工作区缺屏蔽能力时不借公共投影放行，本人来源也不提交', async () => {
  const s = await setup('detail', { id: postId })
  s.runtime.post.value.viewer_is_author = false
  s.workspace.allowed_actions = ['whisperPostCreate']
  await s.runtime.load()
  s.runtime.post.value.viewer_is_author = false
  await s.runtime.block()
  assert.equal(s.calls.filter((x) => x.method === 'POST').length, 0)
  s.workspace.allowed_actions = ['interactionBlockCreate']
  await s.runtime.load()
  s.runtime.post.value.viewer_is_author = true
  await s.runtime.block()
  assert.equal(s.calls.filter((x) => x.method === 'POST').length, 0)
})

test('体验版标题必填并按字符计数，保存与编辑回显同一标题版本', async () => {
  const s = await setup('editor')
  const r = s.runtime
  r.body.value = '今天想说的话'
  for (const title of ['', '  ', '😀'.repeat(41), '\ud800']) {
    r.title.value = title
    await r.save()
  }
  assert.equal(s.calls.filter((x) => x.method === 'POST').length, 0)
  r.title.value = '😀'.repeat(40)
  await r.save()
  assert.equal(s.calls.find((x) => x.method === 'POST')!.data?.title, '😀'.repeat(40))
  assert.equal(r.title.value, '😀'.repeat(40))
  assert.equal(r.changed.value, false)
})

test('下拉期间保留当前列表，成功替换且权威失效清空，编辑输入保留', async () => {
  const s = await setup('index')
  const original = s.defaultTransport()
  let finish!: (value: unknown) => void
  s.transport((input) =>
    input.url.startsWith('/whispers/posts?')
      ? new Promise((resolve) => {
          finish = resolve
        })
      : original(input),
  )
  const pending = s.refresh()
  await settle()
  assert.equal(s.runtime.items.value.length, 1)
  finish({ items: [{ ...s.publicPost(), title: '刷新后的标题' }], next_cursor: null })
  await pending
  assert.equal(s.runtime.items.value[0].title, '刷新后的标题')
  s.transport(async () => {
    throw new RequestError('合成失权', 403, 'FORBIDDEN', '', 403)
  })
  await s.refresh()
  assert.deepEqual(s.runtime.items.value, [])
  const editing = await setup('editor', { id: postId })
  editing.runtime.title.value = '尚未保存的标题'
  editing.runtime.body.value = '尚未保存的正文'
  await editing.refresh()
  assert.equal(editing.runtime.title.value, '尚未保存的标题')
  assert.equal(editing.runtime.body.value, '尚未保存的正文')
  editing.transport(async () => {
    throw new RequestError('合成网络故障', -1)
  })
  await editing.refresh()
  assert.equal(editing.runtime.body.value, '尚未保存的正文')
})

test('悄悄话返回保留轮次，剔除失效项，暂时不可读的内容可单独重试', async () => {
  const s = await setup('index', {}, true)
  const original = s.defaultTransport()
  const items = Array.from({ length: 42 }, (_, index) => ({
    ...s.publicPost(),
    id: 'fc500000-0000-4000-8000-' + String(index + 1).padStart(12, '0'),
  }))
  const cursors: (string | null)[] = []
  let removed = false
  let unavailable = false
  s.transport(async (input) => {
    const url = new URL(input.url, 'https://example.test')
    if (url.pathname === '/whispers/posts') {
      const cursor = url.searchParams.get('cursor')
      cursors.push(cursor)
      const start = Number(cursor ?? 0)
      return {
        items: items.slice(start, start + 20),
        next_cursor: start < 40 ? String(start + 20) : null,
      }
    }
    const row = items.find(({ id }) => url.pathname === '/whispers/posts/' + id)
    if (row === items[7] && removed) throw new RequestError('已失效', 404, '', '', 404)
    if (row === items[9] && unavailable) throw new RequestError('暂不可读', 503, '', '', 503)
    return row ?? original(input)
  })
  await s.runtime.load()
  assert.equal(s.runtime.items.value.length, 20)
  s.hide()
  removed = true
  unavailable = true
  await s.show()
  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.equal(s.runtime.items.value.length, 19)
  assert.equal(
    s.runtime.items.value.some(({ id }: { id: string }) => id === items[9]!.id),
    true,
  )
  assert.equal(s.runtime.recheckFailed.value, true)
  assert.deepEqual(cursors, [null])
  unavailable = false
  await s.runtime.retryRecheck()
  assert.equal(s.runtime.recheckFailed.value, false)
  await s.runtime.nextBatch()
  assert.equal(s.runtime.items.value[0].id, items[20]!.id)
  await s.runtime.nextBatch()
  assert.equal(s.runtime.items.value[0].id, items[40]!.id)
  assert.deepEqual(cursors, [null, '20', '40'])
})

test('本人详情原地打开共用编辑器，内容正常回显，改稿后不继续展示旧公开投影', async () => {
  const s = await setup('detail', { id: postId })
  await s.runtime.edit()
  assert.equal(s.runtime.editing.value, true)
  assert.equal(s.runtime.editor.title.value, '合成旧标题')
  assert.equal(s.runtime.editor.body.value, '合成旧正文')
  assert.equal(s.runtime.post.value, null)
  s.runtime.editor.title.value = '新标题'
  await s.runtime.editor.save()
  assert.equal(s.runtime.editor.record.value.title, '新标题')
  assert.deepEqual(s.routes, [])
})

test('本人草稿详情继续读取服务端版本，返回后再次编辑恢复本机修改', async () => {
  const s = await setup('detail', { id: postId, manage: '1' })
  const r = s.runtime
  assert.equal(r.editing.value, false)
  assert.equal(r.ownerPost.value.body, '合成旧正文')
  assert.ok(!s.calls.some((x) => x.url === '/me/whispers/nickname'))
  await r.edit()
  r.editor.body.value = '未保存的修改'
  await r.cancelEdit()
  assert.equal(r.editing.value, false)
  assert.equal(r.ownerPost.value.body, '合成旧正文')
  assert.equal(r.editor.body.value, '')
  assert.ok(s.calls.every((x) => x.method === 'GET'))
  await r.edit()
  assert.equal(r.editor.body.value, '未保存的修改')
})

test('已公开的本人帖子取消编辑后回到公开详情和暖评', async () => {
  const s = await setup('detail', { id: postId })
  s.setOwner({ ...s.owner(), status: 'published' })
  const r = s.runtime
  assert.equal(r.comments.value.length, 1)
  await r.edit()
  await r.cancelEdit()
  assert.equal(r.editing.value, false)
  assert.equal(r.post.value.id, postId)
  assert.equal(r.comments.value.length, 1)
})

test('悄悄话设置对原帖关闭和不可访问给提示，昵称审核与评论分页独立', async () => {
  const s = await setup('settings')
  assert.equal(s.runtime.state.value.active.label, '合成旧昵称')
  await s.runtime.switchTab('comments')
  s.setPublic({ ...s.publicPost(), comments_open: false })
  await s.runtime.openComment(s.runtime.comments.value[0])
  assert.match(s.runtime.page.notice.value, /评论已关闭/)
  assert.equal(s.routes.length, 1)
  s.transport(async () => {
    throw new RequestError('合成不可查看', 404, 'NOT_FOUND', '', 404)
  })
  await s.runtime.openComment(s.runtime.comments.value[0])
  assert.match(s.runtime.page.notice.value, /关闭、违规或当前不可查看/)
  assert.equal(s.routes.length, 1)
})

test('固定署名读取失败，保留匿名稿且不送审，重读后才可主动提交', async () => {
  const s = await setup('editor')
  const r = s.runtime
  await s.show()
  r.title.value = '匿名草稿'
  r.body.value = '保留我的内容'
  s.module.anonymousName = ''
  await r.submitDraft()
  assert.match(r.page.error.value, /固定匿名署名/)
  assert.equal(r.body.value, '保留我的内容')
  assert.equal(s.calls.filter((c) => c.method === 'POST').length, 0)
  s.module.anonymousName = '小鲤鱼aB1234'
  await r.submitDraft()
  assert.equal(s.calls.filter((c) => c.method === 'POST').length, 2)
})
