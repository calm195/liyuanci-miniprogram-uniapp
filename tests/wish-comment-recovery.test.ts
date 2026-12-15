import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { reactive } from 'vue'
import { createPinia, defineStore } from 'pinia'
import { loadRuntime, pageScript, settle } from './support/page-runtime.ts'

async function setup() {
  const identity = reactive({ epoch: 1, id: 'synthetic-owner', verification: 'unverified' })
  const session = { getEpoch: () => identity.epoch, getToken: () => 'synthetic-token' }
  const user = {
    get isLoggedIn() {
      return !!identity.id
    },
    get user() {
      return identity.id ? { id: identity.id, verification: identity.verification } : null
    },
  }
  const storeModule = await loadRuntime(
    readFileSync(new URL('../src/stores/wish-comment-commands.ts', import.meta.url), 'utf8'),
    { defineStore, session, useUserStore: () => user },
  )
  const recovery = storeModule.useWishCommentCommands(createPinia())
  const calls: unknown[][] = []
  let status = 408
  let errorCode = ''
  let readStatus = 0
  const props = reactive({
    wishId: 'synthetic-wish',
    version: 3,
    commentsEpoch: 2,
    commentsOpen: true,
    canCreateComment: true,
    requiresVerification: false,
  })
  let nextKey = 0
  Object.assign(globalThis, {
    uni: { $emit: () => {}, navigateTo: () => {}, showModal: async () => ({ confirm: true }) },
  })
  async function mount() {
    const hooks: Record<string, () => void> = {}
    const empty = async () => {
      if (readStatus) throw { statusCode: readStatus }
      return { items: [], next_cursor: null }
    }
    const runtime = await loadRuntime(
      pageScript(new URL('../src/components/WishComments.vue', import.meta.url)) +
        '\nexport { body, openNickname,beginReply,choose,identity,composerOpen,reply,submit, pending, pendingControl, own, withdraw, runControl, load, canWrite, needsVerification }',
      {
        defineProps: () => props,
        defineEmits: () => () => {},
        useUserStore: () => user,
        useWishCommentCommands: () => recovery,
        session,
        onHide: (fn: () => void) => {
          hooks.hide = fn
        },
        onShow: (fn: () => void) => {
          hooks.show = fn
        },
        onUnmounted: (fn: () => void) => {
          hooks.unmount = fn
        },
        interactionKey: () => `original-${++nextKey}`,
        listWishComments: empty,
        listOwnWishComments: empty,
        createWishComment: async (...args: unknown[]) => {
          calls.push(args)
          if (status) throw { statusCode: status, error_code: errorCode }
          return { id: 'receipt', wish_id: 'synthetic-wish' }
        },
        updateWishComment: async () => {},
        setWishComments: async () => {},
        withdrawWishComment: async (...args: unknown[]) => {
          calls.push(args)
          if (status) throw { statusCode: status }
        },
      },
    )
    await settle()
    return { runtime, hooks }
  }
  return {
    mount,
    identity,
    recovery,
    calls,
    props,
    setReadStatus: (value: number) => {
      readStatus = value
    },
    setStatus: (value: number, nextErrorCode = '') => {
      status = value
      errorCode = nextErrorCode
    },
  }
}

test('评论408/429与页面重建保留同body、版本和key，成功回执后才清除', async () => {
  const s = await setup()
  const first = await s.mount()
  first.runtime.body.value = '合成评论正文'
  await first.runtime.submit()
  first.hooks.hide!()
  assert.equal(first.runtime.body.value, '')
  assert.equal(s.recovery.get('synthetic-wish').pending.input.body, '合成评论正文')
  first.hooks.unmount!()
  s.setStatus(429)
  const second = await s.mount()
  assert.equal(second.runtime.body.value, '合成评论正文')
  await second.runtime.submit()
  second.hooks.hide!()
  second.hooks.show!()
  s.setStatus(0)
  await second.runtime.submit()
  assert.equal(s.calls.length, 3)
  assert.deepEqual(s.calls[0], s.calls[1])
  assert.deepEqual(s.calls[1], s.calls[2])
  assert.equal(s.recovery.get('synthetic-wish'), null)
})

test('评论切到需要认证时保留输入，未知原请求不因认证拒绝换键', async () => {
  const s = await setup()
  const { runtime } = await s.mount()
  runtime.body.value = '保留我的评论内容'
  s.setStatus(403, 'VERIFICATION_REQUIRED')
  await runtime.submit()
  assert.equal(runtime.body.value, '保留我的评论内容')
  assert.equal(runtime.pending.value, null)

  s.setStatus(408)
  await runtime.submit()
  s.props.requiresVerification = true
  s.props.canCreateComment = false
  assert.equal(runtime.canWrite.value, false)
  assert.equal(runtime.needsVerification.value, true)
  s.setStatus(403, 'VERIFICATION_REQUIRED')
  await runtime.submit()
  assert.deepEqual(s.calls[1], s.calls[2])
  assert.equal(runtime.pending.value.input.body, '保留我的评论内容')

  s.identity.verification = 'verified'
  s.props.canCreateComment = true
  s.setStatus(0)
  await runtime.submit()
  assert.deepEqual(s.calls[2], s.calls[3])
  assert.equal(runtime.pending.value, null)
})

test('评论撤回429保存原版本跨隐藏重试；换号立即清理正文与命令', async () => {
  const s = await setup()
  const { runtime, hooks } = await s.mount()
  s.setStatus(429)
  const item = {
    id: 'comment',
    version: 5,
    body: '合成隐私正文',
    allowed_actions: ['wishCommentWithdraw'],
  }
  runtime.own.value = [item]
  await runtime.withdraw(runtime.own.value[0])
  item.version = 99
  hooks.hide!()
  hooks.show!()
  s.setStatus(0)
  await runtime.runControl()
  assert.deepEqual(s.calls[0], s.calls[1])
  runtime.body.value = '另一条未确认正文'
  s.setStatus(408)
  await runtime.submit()
  s.identity.epoch++
  s.identity.id = 'different-owner'
  assert.equal(runtime.body.value, '')
  assert.equal(runtime.pending.value, null)
  assert.equal(s.recovery.get('synthetic-wish'), null)
})

test('明确拒绝403清除待确认命令及私有正文，不产生新键重发', async () => {
  const s = await setup()
  const { runtime } = await s.mount()
  runtime.body.value = '不应保留的正文'
  s.setStatus(403)
  await runtime.submit()
  assert.equal(runtime.body.value, '')
  assert.equal(s.recovery.get('synthetic-wish'), null)
  assert.equal(s.calls.length, 1)
})

test('评论关闭仍可核实未知原命令，读取403清除命令与私有正文', async () => {
  const s = await setup()
  const { runtime } = await s.mount()
  runtime.body.value = '同一条合成评论'
  await runtime.submit()
  s.props.commentsOpen = false
  s.props.commentsEpoch++
  await settle()
  s.setStatus(0)
  await runtime.submit()
  assert.deepEqual(s.calls[0], s.calls[1])
  s.props.commentsOpen = true
  runtime.body.value = '权限变化后应清理'
  s.setStatus(429)
  await runtime.submit()
  s.setReadStatus(403)
  await runtime.load()
  assert.equal(runtime.body.value, '')
  assert.equal(runtime.pending.value, null)
  assert.equal(s.recovery.get('synthetic-wish'), null)
})

test('昵称设置返回心愿，重建页面后恢复原正文、回复目标和原选择，切号丢弃', async () => {
  const s = await setup()
  const first = await s.mount()
  first.runtime.beginReply({ id: 'child', root_comment_id: 'root', identity: { label: '同学' } })
  first.runtime.body.value = '  原稿😀\n'
  first.runtime.choose({ mode: 'semi', tags: { campus: 'wushan' }, dictionary_version: 5 })
  first.runtime.openNickname()
  first.hooks.hide!()
  first.hooks.unmount!()
  const next = await s.mount()
  assert.equal(next.runtime.composerOpen.value, true)
  assert.equal(next.runtime.body.value, '  原稿😀\n')
  assert.equal(next.runtime.reply.value.id, 'child')
  assert.equal(next.runtime.reply.value.root_comment_id, 'root')
  assert.equal(next.runtime.identity.value.mode, 'semi')
  s.props.commentsEpoch++
  await settle()
  assert.equal(next.runtime.body.value, '  原稿😀\n')
  assert.equal(next.runtime.reply.value.id, 'child')
  next.runtime.openNickname()
  s.identity.epoch++
  assert.deepEqual(s.recovery.drafts, {})
})
