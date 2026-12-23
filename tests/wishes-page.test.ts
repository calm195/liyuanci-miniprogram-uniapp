import { editableArticle } from '../src/utils/topic-editor.ts'
import { contentSafetyMessage } from '../src/utils/content-safety.ts'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { reactive, ref } from 'vue'
import ts from 'typescript'
import { canMeAction, canWishAction } from '../src/utils/actions.ts'
import { categories, campuses, rewards, genders } from '../src/types/wish.ts'
import {
  emptyWish,
  validateWish,
  wishStateLabels,
  reviewLabel,
  publicWishBody,
  ownWishBody,
} from '../src/utils/wish.ts'
import { openBoxWishEditor, takeBoxWishEntry } from '../src/utils/navigation.ts'
import { wishPayload } from '../src/utils/task-box.ts'
import * as feedRound from '../src/utils/feed-round.ts'
import type { WishResult } from '../src/types/wish.ts'
import { loadRuntime } from './support/page-runtime.ts'
import { pendingOperationMessage, operationWasNotSent } from '../src/utils/operation-feedback.ts'

const sample: WishResult = {
  id: 'synthetic-wish-a',
  version: 9,
  content_version: 3,
  current_state: 'draft',
  allowed_actions: [
    'putWishesIdContent',
    'deleteWishesIdDraft',
    'postWishesIdSubmitReview',
    'postWishesIdPublish',
  ],
  own_content: { ...emptyWish(), title: '合成标题', body: '合成正文' },
}
type Transport = {
  url: string
  method?: string
  data?: Record<string, unknown>
  header?: Record<string, string>
}
async function moduleFrom(source: string) {
  const compiled = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
  }).outputText
  return import(
    `data:text/javascript;base64,${Buffer.from(compiled + `\n// ${Math.random()}`).toString('base64')}`
  )
}
function stripImports(source: string) {
  return source.replace(/^import\s[\s\S]*?from\s+'([^']+)'\n/gm, (_all, name) =>
    name === 'vue'
      ? `import { computed, nextTick, ref, watch } from '${import.meta.resolve('vue')}'\n`
      : '',
  )
}
async function setup(mainTab = true) {
  const activity = {
    id: 'winter',
    version: 3,
    phase: 'collecting',
    enabled: true,
    tag: '#冬日',
    category: '冬日',
    opens_at: '2026-12-25T12:00:00Z',
  }
  let occupied = ''
  let url = ''
  const hooks: Record<string, () => void> = {}
  const epoch = ref(1)
  let token = 'synthetic-session'
  const config = reactive({
    useMock: false,
    wishWritesReady: false,
    apiBaseUrl: 'https://synthetic.invalid/api/v1',
  })
  const policy = reactive({ wish: true })
  const user = reactive({
    isLoggedIn: true,
    validated: true,
    user: {
      id: 'synthetic-student-a',
      verification: 'verified',
      version: 99,
      allowed_actions: ['postWishes'],
    },
    refresh: async () => {},
  })
  const calls: Transport[] = []
  let afterLogin: (() => Promise<void>) | undefined
  let rows = [structuredClone(sample)]
  let nextCursor: string | null = null
  let publicFeed: ((input: Transport) => Promise<unknown>) | undefined
  let publicCard: ((id: string) => Promise<unknown>) | undefined
  let command: (options: Transport) => Promise<unknown> = async (req) => ({
    ...sample,
    current_state: req.url.endsWith('/submit-review') ? 'pending_review' : 'draft',
  })
  class RequestError extends Error {
    code: number
    statusCode: number
    constructor(code: number) {
      super('合成错误')
      this.code = code
      this.statusCode = code
    }
  }
  const request = async (options: Transport) => {
    calls.push(JSON.parse(JSON.stringify(options)))
    if (!options.method && options.url.startsWith('/wishes?') && publicFeed)
      return publicFeed(options)
    const card = !options.method && /^\/wishes\/([^/?]+)\?projection=plaza$/.exec(options.url)
    if (card) {
      const id = decodeURIComponent(card[1]!)
      if (publicCard) return publicCard(id)
      const row = rows.find((row) => row.id === id)
      if (!row?.public) throw new RequestError(404)
      return {
        projection: 'plaza',
        id,
        current_state: 'published',
        allowed_actions: [],
        public: { support_count: 0, supported: false, ...structuredClone(row.public) },
      }
    }
    if (!options.method && /^\/(?:me\/)?wishes\/[^/?]+$/.test(options.url)) {
      const row = rows.find((row) => options.url.split('/').at(-1) === encodeURIComponent(row.id))
      if (!row) throw new RequestError(404)
      return structuredClone(row)
    }
    return options.method
      ? command(options)
      : {
          items: structuredClone(
            options.url.startsWith('/me/')
              ? rows
              : rows.flatMap((row) => (row.public ? [row.public] : [])),
          ),
          next_cursor: options.url.includes('cursor=') ? null : nextCursor,
        }
  }
  Object.assign(globalThis, {
    __wishRequest: request,
    __wishPayload: wishPayload,
    uni: {
      navigateBack() {},
      stopPullDownRefresh() {},
      pageScrollTo() {},
      navigateTo: async (options: { url: string }) => {
        url = options.url
      },
    },
  })
  const api = await moduleFrom(
    `const request = globalThis.__wishRequest, wishPayload = globalThis.__wishPayload;\n${stripImports(readFileSync(new URL('../src/api/wishes.ts', import.meta.url), 'utf8'))}`,
  )
  const draftStorage = new Map<string, unknown>()
  let draftStorageUnavailable = false
  let draftRemovalUnavailable = false
  const session = { getEpoch: () => epoch.value, getToken: () => token }
  const drafts = await loadRuntime(
    readFileSync(new URL('../src/composables/use-content-draft.ts', import.meta.url), 'utf8'),
    {
      config,
      session,
      storage: {
        get: (key: string) => draftStorage.get(key),
        set: (key: string, value: unknown) => {
          if (draftStorageUnavailable) throw new Error('合成存储错误')
          draftStorage.set(key, JSON.parse(JSON.stringify(value)))
        },
        remove: (key: string) => {
          if (draftRemovalUnavailable) return false
          draftStorage.delete(key)
          return true
        },
      },
    },
  )
  Object.assign(globalThis, {
    __wishPage: {
      ...api,
      ...feedRound,
      useContentDraft: drafts.useContentDraft,
      restoreFeedHashtagOrigin: async () => false,
      config,
      useLoginRefresh: () => {},
      useLogin: () => ({
        requestLogin: (resume: () => Promise<void>) => (afterLogin = resume),
      }),
      useUserStore: () => user,
      useContentPublishingPolicyStore: () => ({
        requiresVerification: () => policy.wish,
        refresh: async () => {},
      }),
      useWishStore: () => ({}),
      useHiddenWishes: () => ({ hidden: reactive({ value: new Set<string>() }) }),
      canMeAction,
      canWishAction,
      session,
      RequestError,
      contentSafetyMessage,
      pendingOperationMessage,
      operationWasNotSent,
      categories,
      campuses,
      rewards,
      genders,
      editableArticle,
      emptyWish,
      validateWish,
      wishStateLabels,
      publicWishBody,
      ownWishBody,
      takeBoxWishEntry,
      readBoxEvent: async () => ({ ...activity }),
      myBoxHome: async () => ({
        event: { ...activity },
        can_create: !occupied && activity.enabled && activity.phase === 'collecting',
        box: occupied ? { wish_id: occupied } : null,
      }),
      defineProps: () => ({ mainTab }),
      defineExpose: () => {},
    },
  })
  const script = readFileSync(new URL('../src/components/WishPond.vue', import.meta.url), 'utf8')
    .split('<script setup lang="ts">')[1]!
    .split('</script>')[0]!
  const names =
    'takeBoxWishEntry,myBoxHome, readBoxEvent, restoreFeedHashtagOrigin, useLogin, useLoginRefresh, useContentDraft, emptyFeedRound, FeedRecheckError, FeedCursorError, feedCursor, takeFeedBatch, recheckFeedRows, listWishes, createWish, updateWish, deleteWishDraft, submitWishReview, publishWish, recheckPublicWishCard, getOwnWish, config, useUserStore, useContentPublishingPolicyStore, useWishStore, useHiddenWishes, canMeAction, canWishAction, session, RequestError, contentSafetyMessage, pendingOperationMessage, operationWasNotSent, categories, campuses, rewards, genders, editableArticle, emptyWish, validateWish, wishStateLabels, publicWishBody, ownWishBody, defineProps, defineExpose'
  const page = await moduleFrom(
    `const { ${names} } = globalThis.__wishPage;\n${stripImports(script)}\nexport { existingBox,chooseRange,leaveEditor, reviewing,writeAnother,chooseDraft,draftChoice,progressNotice,recoverList,own,load, search, nextBatch, showBatchAction, items, edit, save, act, form, selectFormOption, selectFilter, tab, retryBatchRead, error, editing, writing, rows, category, campus, state, show, leave, refresh, pendingWrite, retryWrite, cancelEdit, imagesBusy, imagesPicking, draftMessage, confirmDraftReturn, requestDraftReturn, finishDraftReturn, composeWish };`,
  )
  let query: Record<string, string> | undefined
  hooks.load = ((next: Record<string, string>) => {
    query = next
  }) as () => void
  hooks.show = () => {
    const next = query
    query = undefined
    return page.show(next)
  }
  hooks.hide = page.leave
  hooks.pull = page.refresh
  hooks.show!()
  await settle()
  page.own.value = true
  await page.load()
  return {
    page,
    config,
    user,
    policy,
    hooks,
    calls,
    activity,
    occupy: (id: string) => {
      occupied = id
    },
    enterBox: async () => {
      await openBoxWishEditor(activity.id, user.user.id, session.getEpoch())
      assert.match(url, /^\/pages\/wishes\/shortcut\?compose=1&box=/)
      return page.show(Object.fromEntries(new URL(url, config.apiBaseUrl).searchParams))
    },
    completeLogin: () => afterLogin?.(),
    RequestError,
    setCursor: (value: string | null) => {
      nextCursor = value
    },
    setRows: (value: WishResult[]) => {
      rows = value
    },
    setPublicFeed: (fn: typeof publicFeed) => {
      publicFeed = fn
    },
    setPublicCard: (fn: typeof publicCard) => {
      publicCard = fn
    },
    setCommand: (fn: typeof command) => {
      command = fn
    },
    setDraftStorageUnavailable: (unavailable: boolean) => {
      draftStorageUnavailable = unavailable
    },
    setDraftRemovalUnavailable: (unavailable: boolean) => {
      draftRemovalUnavailable = unavailable
    },
    changeSession: () => {
      epoch.value++
    },
    expireSession: () => {
      token = ''
      epoch.value++
      user.isLoggedIn = false
      user.validated = false
      epoch.value++
    },
  }
}
async function settle() {
  for (let i = 0; i < 12; i++) await Promise.resolve()
}
const writes = (calls: Transport[]) => calls.filter((call) => call.method)

test('心愿池游客沿用悬浮发布按钮，登录后仅在可许愿时打开编辑', async () => {
  const template = readFileSync(new URL('../src/components/WishPond.vue', import.meta.url), 'utf8')
  const buttons = template.match(/<FloatingActionButton\b[^>]*>/g) ?? []
  const composeButton = buttons.find((button) => button.includes('runPageAction(composeWish,'))
  assert.ok(composeButton)
  assert.match(composeButton, /:label="[^"]*'登录后许愿'/)
  const verificationButton = buttons.find((button) =>
    button.includes('v-else-if="wishNeedsVerification"'),
  )
  assert.ok(verificationButton)
  assert.match(verificationButton, /url="\/pages\/verification\/index"/)
  for (const allowed of [true, false]) {
    const s = await setup()
    s.config.wishWritesReady = true
    s.user.isLoggedIn = false
    s.user.validated = false
    s.page.composeWish()
    assert.equal(s.page.editing.value, false)
    s.user.isLoggedIn = true
    s.user.validated = true
    if (!allowed) s.user.user.allowed_actions = []
    s.changeSession()
    await s.completeLogin()
    assert.equal(s.page.editing.value, allowed)
    assert.equal(writes(s.calls).length, 0)
  }
})

test('资格读取暂时失败后恢复同一账号草稿，删除失败保留输入', async () => {
  const s = await setup()
  s.page.edit()
  s.page.form.value.title = '第一版'
  s.user.validated = false
  s.page.form.value.title = '第二版'
  s.user.validated = true
  s.page.requestDraftReturn()
  await s.page.finishDraftReturn(true)
  s.page.edit()
  assert.ok(s.page.draftChoice.value)
  await s.page.chooseDraft()
  assert.equal(s.page.form.value.title, '第二版')
  s.setDraftRemovalUnavailable(true)
  s.page.requestDraftReturn()
  await s.page.finishDraftReturn(false)
  assert.equal(s.page.form.value.title, '第二版')
  assert.equal(s.page.editing.value, true)
  assert.match(s.page.error.value, /未删除/)
  s.setDraftRemovalUnavailable(false)
  s.page.requestDraftReturn()
  await s.page.finishDraftReturn(false)
  s.page.edit()
  assert.equal(s.page.form.value.title, '')
})

test('空心愿取消选图后直接返回，不恢复空图数组草稿', async () => {
  const s = await setup()
  s.page.edit()
  s.page.form.value.image_ids = []
  await s.page.requestDraftReturn()
  assert.equal(s.page.confirmDraftReturn.value, false)
  assert.equal(s.page.editing.value, false)
  s.page.edit()
  assert.equal(s.page.form.value.image_ids, undefined)
})

test('新建心愿丢回执后先只读核对本人记录，保留本地输入及待核实状态', async () => {
  const s = await setup()
  s.config.wishWritesReady = true
  s.page.edit()
  s.page.form.value.title = '正待核实的心愿'
  s.page.form.value.body = '不会再次创建'
  s.setCommand(async () => {
    throw new s.RequestError(503)
  })
  await s.page.save()
  assert.ok(s.page.pendingWrite.value)
  s.page.leave()
  await s.hooks.show()
  await s.page.retryWrite()
  assert.ok(s.calls.some(({ url }) => url.includes('/me/wishes?limit=8')))
  assert.equal(writes(s.calls).length, 1)
  assert.ok(s.page.pendingWrite.value)
  assert.equal(s.page.form.value.title, '正待核实的心愿')
})

test('未写完的心愿自动保存，返回编辑可恢复并一次提交', async () => {
  const s = await setup()
  s.config.wishWritesReady = true
  s.page.edit()
  s.page.form.value.body = '尚未填写标题的心愿'
  assert.match(s.page.draftMessage.value, /自动保存/)
  s.page.cancelEdit()
  s.page.edit()
  assert.ok(s.page.draftChoice.value)
  await s.page.chooseDraft()
  assert.equal(s.page.form.value.body, '尚未填写标题的心愿')
  assert.equal(writes(s.calls).length, 0)
  s.page.form.value.title = '继续编辑的标题'
  await s.page.save(true)
  assert.deepEqual(
    writes(s.calls).map((call) => call.url),
    ['/wishes', `/wishes/${sample.id}/submit-review`],
  )
  s.page.edit()
  assert.equal(s.page.form.value.body, '')
})

test('新建心愿点底栏心愿池时可继续编辑、保留本机草稿或放弃后返回广场', async () => {
  const { page, config, calls } = await setup()
  config.wishWritesReady = true
  page.edit()
  assert.equal(page.own.value, true)
  page.form.value.title = '只有标题也可以保留'
  await page.requestDraftReturn()
  assert.equal(page.confirmDraftReturn.value, true)
  page.confirmDraftReturn.value = false
  assert.equal(page.editing.value, true)
  assert.equal(page.form.value.title, '只有标题也可以保留')

  await page.requestDraftReturn()
  await page.finishDraftReturn(true)
  assert.equal(page.editing.value, false)
  assert.equal(page.own.value, false)
  page.edit()
  assert.ok(page.draftChoice.value)
  await page.chooseDraft()
  assert.equal(page.form.value.title, '只有标题也可以保留')
  await page.requestDraftReturn()
  await page.finishDraftReturn(false)
  assert.equal(page.editing.value, false)
  page.edit()
  assert.deepEqual(page.form.value, emptyWish())
  await page.requestDraftReturn()
  assert.equal(page.confirmDraftReturn.value, false)
  assert.equal(page.editing.value, false)
  assert.equal(writes(calls).length, 0)
})

test('本机草稿保存失败时留在新建心愿页并保留输入', async () => {
  const { page, config, setDraftStorageUnavailable } = await setup()
  config.wishWritesReady = true
  page.edit()
  page.form.value.body = '不要丢掉这次输入'
  setDraftStorageUnavailable(true)
  await page.requestDraftReturn()
  await page.finishDraftReturn(true)
  assert.match(page.error.value, /保存失败/)
  assert.equal(page.editing.value, true)
  assert.equal(page.form.value.body, '不要丢掉这次输入')
  setDraftStorageUnavailable(false)
  await page.requestDraftReturn()
  await page.finishDraftReturn(true)
  page.edit()
  await page.chooseDraft()
  assert.equal(page.form.value.body, '不要丢掉这次输入')
})

test('心愿本机草稿按账号恢复，送审响应丢失时复用原草稿与命令', async () => {
  const s = await setup()
  s.config.wishWritesReady = true
  s.page.edit()
  s.page.form.value = { ...emptyWish(), title: '原账号标题', body: '原账号私有草稿' }
  s.page.cancelEdit()
  const owner = s.user.user.id
  s.user.user.id = 'another-synthetic-owner'
  s.page.edit()
  assert.equal(s.page.form.value.body, '')
  s.page.cancelEdit()
  s.user.user.id = owner
  s.page.edit()
  assert.ok(s.page.draftChoice.value)
  await s.page.chooseDraft()
  assert.equal(s.page.form.value.body, '原账号私有草稿')
  let submits = 0
  s.setCommand(async (call) => {
    if (call.url === '/wishes') return sample
    if (++submits === 1) throw new s.RequestError(503)
    return { ...sample, current_state: 'pending_review' }
  })
  await s.page.save(true)
  assert.ok(s.page.pendingWrite.value)
  await s.page.retryWrite()
  const requested = writes(s.calls)
  assert.equal(requested.filter((call) => call.url === '/wishes').length, 1)
  assert.deepEqual(requested[1], requested[2])
})

test('允许列表确认免认证后的心愿草稿创建与送审', async () => {
  const s = await setup()
  s.config.wishWritesReady = true
  s.user.user.verification = 'unverified'
  await s.page.show({ compose: '1' })
  assert.equal(s.page.editing.value, false)

  s.policy.wish = false
  await s.page.show({ compose: '1' })
  assert.equal(s.page.editing.value, true)
  s.page.form.value = { ...emptyWish(), title: '合成新标题', body: '合成新正文' }
  await s.page.save()
  assert.equal(writes(s.calls).at(-1)?.url, '/wishes')
  assert.equal(s.page.own.value, false)
  await s.page.tab(true)
  await s.page.act(s.page.items.value[0], 'submit')
  assert.equal(writes(s.calls).at(-1)?.url, `/wishes/${sample.id}/submit-review`)
})

test('B14 / I2-A01：默认入口关闭，缺失/错误投影/跨目标和会话变化不写入', async () => {
  const { page, config, calls, changeSession } = await setup()
  await page.act(page.items.value[0], 'publish')
  assert.equal(writes(calls).length, 0)
  config.wishWritesReady = true
  await page.act({ ...sample, id: 'synthetic-wish-b' }, 'publish')
  const wish = page.items.value[0]
  wish.allowed_actions = ['postWishes', 'unknown']
  await page.act(wish, 'publish')
  wish.allowed_actions = ['postWishesIdPublish']
  changeSession()
  await page.act(wish, 'publish')
  assert.equal(writes(calls).length, 0)
})
test('公开署名保存时使用个人资料，提交不携带逐项身份标签', async () => {
  const { page, config, calls } = await setup()
  config.wishWritesReady = true
  page.edit()
  page.form.value.title = '一起看书'
  page.form.value.body = '合成创建'
  page.form.value.reward_method = 'custom'
  page.form.value.reward_text = '分享读书笔记'
  await page.save()
  assert.equal(writes(calls)[0]?.data?.title, '一起看书')
  assert.equal(writes(calls)[0]?.data?.reward_text, '分享读书笔记')
  assert.equal(writes(calls)[0]?.data?.identity_tags_from_profile, true)
  assert.equal(Object.prototype.hasOwnProperty.call(writes(calls)[0]?.data, 'identity_tags'), false)
})
test('实际 API 绑定正文版本，半匿名继续提交逐项选择的标签', async () => {
  const { page, config, calls } = await setup()
  config.wishWritesReady = true
  page.edit(page.items.value[0])
  page.form.value.title = '合成标题'
  page.form.value.body = '合成改版'
  await page.save()
  assert.equal(writes(calls)[0]?.url, '/wishes/synthetic-wish-a/content')
  assert.equal(writes(calls)[0]?.data?.expected_version, 9)
  page.items.value[0].own_content.title = '合成标题'
  page.items.value[0].own_content.identity_mode = 'semi'
  page.items.value[0].own_content.identity_tags = { gender: 'male' }
  page.edit(page.items.value[0])
  await page.save()
  assert.equal(writes(calls).length, 2)
  assert.deepEqual(writes(calls)[1]?.data?.identity_tags, { gender: 'male' })
  assert.equal(writes(calls)[1]?.data?.identity_tags_from_profile, undefined)
})
test('B14 / I2-02–05：送审/上架/删草稿使用正式动作和目标版本', async () => {
  for (const action of ['submit', 'publish', 'delete'] as const) {
    const { page, config, calls } = await setup()
    config.wishWritesReady = true
    await page.act(page.items.value[0], action)
    const call = writes(calls)[0]!
    assert.equal(call.data?.expected_version, 9)
    assert.ok(call.header?.['Idempotency-Key'])
    if (action === 'submit') {
      assert.equal(call.data?.content_version, 3)
      assert.match(call.url, /submit-review$/)
    }
    if (action === 'publish') assert.match(call.url, /publish$/)
    if (action === 'delete') {
      assert.equal(call.method, 'DELETE')
      assert.match(call.url, /draft$/)
    }
  }
})
test('B14 / REQ-018：409只重读，403停止且不自动重试；离开隔离迟到写结果', async () => {
  const { page, config, calls, RequestError, setCommand, setRows, hooks } = await setup()
  config.wishWritesReady = true
  setRows([{ ...sample, version: 10 }])
  setCommand(async () => {
    throw new RequestError(409)
  })
  await page.act(page.items.value[0], 'publish')
  assert.equal(writes(calls).length, 1)
  assert.equal(page.items.value[0].version, 10)
  assert.match(page.error.value, /手动/)
  setCommand(async () => {
    throw new RequestError(403)
  })
  await page.act(page.items.value[0], 'publish')
  assert.equal(writes(calls).length, 2)
  assert.equal(page.items.value.length, 0)
  await page.load()
  let resolve!: (value: unknown) => void
  setCommand(
    () =>
      new Promise((done) => {
        resolve = done
      }),
  )
  const pending = page.act(page.items.value[0], 'publish')
  hooks.hide!()
  resolve(sample)
  await pending
  assert.equal(page.items.value.length, 0)
  assert.equal(page.editing.value, false)
})

test('REQ-003：编辑服务端省略可选默认字段的草稿时补全默认报答和期限', async () => {
  const { page, config, setRows } = await setup()
  config.wishWritesReady = true
  const wish = structuredClone(sample)
  // 契约允许服务器省略可选默认字段，不能因此把合法草稿拦为无效输入。
  Reflect.deleteProperty(wish.own_content!, 'reward_method')
  Reflect.deleteProperty(wish.own_content!, 'duration_days')
  setRows([wish])
  await page.load()
  page.edit(page.items.value[0])
  assert.equal(page.form.value.reward_method, 'sincere_thanks')
  assert.equal(page.form.value.duration_days, 7)
  assert.equal(page.form.value.body, wish.own_content!.body)
  assert.equal(validateWish(page.form.value), '')
})

test('REQ-018：账号变化立即清除我的心愿和未保存正文', async () => {
  const s = await setup()
  assert.equal(s.page.rows.value.length, 1)
  s.page.edit(s.page.items.value[0])
  s.page.form.value.body = '合成未保存正文'
  s.user.user.id = 'synthetic-student-b'
  assert.equal(s.page.rows.value.length, 0)
  assert.equal(s.page.editing.value, false)
  assert.equal(s.page.form.value.body, '')
  assert.equal(s.page.items.value.length, 0)
})

test('原型快捷入口选择组队和本人状态，非法状态回退且不改变写入资格', async () => {
  const s = await setup()
  const enter = s.hooks.load as (query: Record<string, string>) => void
  enter({ category: 'team' })
  await s.hooks.show!()
  assert.equal(s.page.category.value, 'team')
  assert.equal(s.page.own.value, false)
  enter({ own: '1', state: 'realized' })
  await s.hooks.show!()
  assert.equal(s.page.own.value, true)
  assert.equal(s.page.state.value, 'realized')
  enter({ own: '1', state: '__proto__', category: 'invalid' })
  await s.hooks.show!()
  assert.equal(s.page.state.value, '')
  assert.equal(s.page.category.value, '')
  enter({ compose: '1' })
  s.hooks.show!()
  await settle()
  assert.equal(s.page.editing.value, false)
  s.config.wishWritesReady = true
  enter({ compose: '1' })
  s.hooks.show!()
  await settle()
  assert.equal(s.page.editing.value, true)
  assert.equal(writes(s.calls).length, 0)
})

test('REQ-003：真实公共接口的平铺正文转换为只读卡片，不附加写入权限', async () => {
  const { page, setRows } = await setup()
  setRows([
    {
      ...sample,
      current_state: 'published',
      public: {
        id: sample.id,
        body: '公开心愿',
        content_version: 1,
        school_related: true,
        notice_codes: [],
        notice_text: '',
      },
    },
  ])
  page.own.value = false
  await page.load()
  assert.equal(page.items.value[0].public.body, '公开心愿')
  assert.deepEqual(page.items.value[0].allowed_actions, [])
})

test('REQ-003：公共分类筛选与分页游标保留平铺正文，重复资源不追加', async () => {
  const s = await setup()
  const publicRow = (id: string, category: 'help' | 'team'): WishResult => ({
    ...sample,
    id,
    current_state: 'published',
    public: {
      id,
      body: id,
      category,
      content_version: 1,
      school_related: true,
      notice_codes: [],
      notice_text: '',
    },
  })
  s.page.own.value = false
  s.page.category.value = 'team'
  s.setRows([publicRow('team-a', 'team'), publicRow('help-a', 'help')])
  s.setCursor('cursor/+')
  await s.page.load()
  assert.deepEqual(
    s.page.rows.value.map((row: WishResult) => row.id),
    ['team-a'],
  )
  s.setRows([publicRow('team-a', 'team'), publicRow('team-b', 'team')])
  s.setCursor(null)
  await s.page.load()
  assert.deepEqual(
    s.page.rows.value.map((row: WishResult) => row.id),
    ['team-a', 'team-b'],
  )
  assert.ok(
    s.calls.some(
      (call) => call.url.includes('category=team') && call.url.includes('cursor=cursor%2F%2B'),
    ),
  )
  await s.page.search('组队 & 自习', 'hot')
  const filtered = new URL(s.calls.at(-1)!.url, 'https://example.test')
  assert.equal(filtered.searchParams.get('category'), 'team')
  assert.equal(filtered.searchParams.get('keyword'), '组队 & 自习')
  assert.equal(filtered.searchParams.get('sort'), 'hot')
  assert.equal(filtered.searchParams.has('cursor'), false)
})

test('游客心愿广场按原分类与排序换批，尾批再次点击静默回到第一页', async () => {
  const s = await setup()
  s.user.isLoggedIn = false
  s.user.validated = false
  s.page.own.value = false
  s.page.category.value = 'team'
  const publicRows = Array.from({ length: 42 }, (_, index) => ({
    id: '合成心愿' + (index + 1),
    body: '同学组队',
    category: 'team',
    content_version: 1,
    school_related: true,
    notice_codes: [],
    notice_text: '',
  }))
  const cursorReads: (string | null)[] = []
  s.setPublicFeed(async ({ url }) => {
    const query = new URL(url, 'https://example.test').searchParams
    assert.equal(query.get('category'), 'team')
    assert.equal(query.get('keyword'), '组队')
    assert.equal(query.get('sort'), 'hot')
    const cursor = query.get('cursor')
    cursorReads.push(cursor)
    const start = Number(cursor ?? 0)
    const end = Math.min(start + 20, publicRows.length)
    return {
      items: publicRows.slice(start, end),
      next_cursor: end < publicRows.length ? String(end) : null,
    }
  })
  await s.page.search('组队', 'hot')
  assert.equal(s.page.showBatchAction.value, true)
  const counts = [s.page.rows.value.length]
  for (let step = 0; step < 3; step++) {
    await Promise.all([s.page.nextBatch(), s.page.nextBatch()])
    counts.push(s.page.rows.value.length)
    assert.equal(s.page.error.value, '')
  }
  assert.deepEqual(counts, [20, 20, 2, 20])
  assert.deepEqual(cursorReads, [null, '20', '40', null])
})

function samplePlaza() {
  return Array.from({ length: 42 }, (_, i): WishResult => {
    const id = 'wish-fixture-' + (i + 1)
    return {
      ...sample,
      id,
      current_state: 'published',
      public: {
        id,
        title: '合成组队',
        body: '合成组队内容',
        category: 'team',
        campus: 'wushan',
        content_version: 1,
        school_related: true,
        notice_codes: [],
        notice_text: '',
      },
    }
  })
}

test('心愿返回后剔除失效项，下一批及本人筛选互不影响', async () => {
  const s = await setup()
  const fixtures = samplePlaza()
  const cursorReads: (string | null)[] = []
  s.setRows(fixtures)
  s.setPublicFeed(async ({ url }) => {
    const query = new URL(url, 'https://example.test').searchParams
    for (const [key, value] of Object.entries({
      category: 'team',
      campus: 'wushan',
      keyword: '组队',
      sort: 'hot',
    })) {
      assert.equal(query.get(key), value)
    }
    const cursor = query.get('cursor')
    cursorReads.push(cursor)
    const start = Number(cursor ?? 0)
    return {
      items: fixtures.slice(start, start + 20).map((row) => row.public),
      next_cursor: start < 40 ? String(start + 20) : null,
    }
  })
  s.page.own.value = false
  s.page.category.value = 'team'
  s.page.campus.value = 'wushan'
  await s.page.search('组队', 'hot')
  s.page.leave()
  s.setRows(fixtures.filter((row) => row.id !== 'wish-fixture-8'))
  await s.page.show()
  assert.equal(s.page.rows.value.length, 19)
  assert.deepEqual(cursorReads, [null])
  await s.page.nextBatch()
  assert.equal(s.page.rows.value[0]?.id, 'wish-fixture-21')
  await s.page.tab(true)
  await s.page.selectFilter('category', { detail: { value: 0 } })
  await s.page.selectFilter('campus', { detail: { value: 0 } })
  await s.page.tab(false, true)
  await s.page.tab(false)
  s.page.leave()
  await s.page.show({})
  assert.equal(s.page.category.value, 'team')
  assert.equal(s.page.campus.value, 'wushan')
  assert.equal(s.page.rows.value[0]?.id, 'wish-fixture-21')
  await s.page.nextBatch()
  assert.deepEqual(
    s.page.rows.value.map((row: WishResult) => row.id),
    ['wish-fixture-41', 'wish-fixture-42'],
  )
  assert.deepEqual(cursorReads, [null, '20', '40'])
})

test('广场从公开卡片刷新作者的已审正文、支持计数及当前读者状态', async () => {
  const s = await setup()
  const fixtures = samplePlaza()
  const [owner, another, hidden] = fixtures
  owner!.public!.is_owner = true
  owner!.public!.body = '已审公开组队内容'
  owner!.own_content = { ...emptyWish(), body: '未审组队草稿' }
  another!.public!.support_count = 4
  another!.public!.supported = false
  s.setRows([owner!, another!, hidden!])
  s.page.own.value = false
  await s.page.search('组队', 'hot')
  s.page.leave()
  another!.public!.support_count = 5
  another!.public!.supported = true
  s.setRows([owner!, another!])
  await s.page.show()
  assert.deepEqual(
    s.page.rows.value.map((row: WishResult) => row.id),
    [owner!.id, another!.id],
  )
  const [first, second] = s.page.rows.value
  assert.equal(first.public.is_owner, true)
  assert.equal(first.public.body, '已审公开组队内容')
  assert.equal(first.own_content, undefined)
  assert.equal(second.public.support_count, 5)
  assert.equal(second.public.supported, true)
  assert.deepEqual(
    s.calls.filter(({ url }) => url.includes('projection=plaza')).map(({ url }) => url),
    [owner!, another!, hidden!].map(({ id }) => `/wishes/${id}?projection=plaza`),
  )
})

test('广场复核临时失败或收到旧详情投影时保留当批，不把原作者正文写入卡片', async () => {
  const s = await setup()
  const [first, second, third] = samplePlaza()
  s.setRows([first!, second!, third!])
  s.page.own.value = false
  await s.page.search('组队', 'hot')
  s.page.leave()
  s.setPublicCard(async (id) => {
    if (id === first!.id) throw new s.RequestError(429)
    if (id === second!.id) throw new s.RequestError(503)
    return { ...third, own_content: { ...emptyWish(), body: '未审草稿' }, public: undefined }
  })
  await s.page.show()
  assert.match(s.page.error.value, /暂未核对/)
  assert.equal(s.page.retryBatchRead.value, 'recheck')
  assert.deepEqual(
    s.page.rows.value.map((row: WishResult) => row.id),
    [first!.id, second!.id, third!.id],
  )
  assert.ok(s.page.rows.value.every((row: WishResult) => row.own_content === undefined))
  s.setPublicCard(undefined)
  await s.page.show()
  assert.equal(s.page.error.value, '')
  assert.equal(s.page.retryBatchRead.value, null)
  assert.ok(s.page.rows.value.every((row: WishResult) => row.public?.support_count === 0))
})

test('心愿换批遇登录失效后只按旧公共条件读取游客首批，失败可重试', async () => {
  const s = await setup()
  const fixtures = samplePlaza()
  const cursorReads: (string | null)[] = []
  s.setRows(fixtures)
  let guest = false
  let guestFailure = true
  s.setPublicFeed(async ({ url }) => {
    const query = new URL(url, 'https://example.test').searchParams
    assert.equal(query.get('keyword'), '组队')
    assert.equal(query.get('sort'), 'hot')
    const cursor = query.get('cursor')
    cursorReads.push(cursor)
    if (cursor) {
      guest = true
      s.expireSession()
      throw new s.RequestError(401)
    }
    if (guest && guestFailure) throw new s.RequestError(503)
    return {
      items: fixtures.slice(guest ? 10 : 0, guest ? 30 : 20).map((row) => row.public),
      next_cursor: '20',
    }
  })
  s.page.own.value = false
  await s.page.search('组队', 'hot')
  await s.page.nextBatch()
  await settle()
  assert.deepEqual(cursorReads, [null, '20', null])
  assert.equal(s.page.rows.value.length, 0)
  assert.equal(s.page.retryBatchRead.value, 'first')
  assert.match(s.page.error.value, /加载失败/)
  assert.equal(s.page.showBatchAction.value, true)
  guestFailure = false
  await s.page.recoverList()
  assert.equal(s.page.showBatchAction.value, true)
  assert.equal(s.page.rows.value[0]?.id, 'wish-fixture-11')
  assert.deepEqual(cursorReads, [null, '20', null, null])
})

test('自定义报答切换预选清理旧文字，编辑中下拉保留草稿与可保存目标', async () => {
  const { page, config, calls, hooks } = await setup()
  config.wishWritesReady = true
  page.edit(page.items.value[0])
  page.form.value.reward_method = 'custom'
  page.form.value.reward_text = '一起分享笔记'
  page.form.value.body = '未保存的草稿'
  page.selectFormOption('reward_method', { detail: { value: 0 } })
  assert.equal(page.form.value.reward_method, 'milk_tea')
  assert.equal(page.form.value.reward_text, undefined)
  await hooks.pull!()
  assert.equal(page.form.value.body, '未保存的草稿')
  await page.save()
  assert.equal(writes(calls)[0]?.data?.body, '未保存的草稿')
  assert.equal(writes(calls)[0]?.data?.expected_version, 9)
})

test('同会话下拉重读列表时保留已有行，完成后替换为新结果', async () => {
  const { page, setRows } = await setup()
  setRows([{ ...sample, id: 'new-wish' }])
  const pending = page.load()
  assert.equal(page.rows.value[0]?.id, sample.id)
  await pending
  assert.equal(page.rows.value[0]?.id, 'new-wish')
})

// 详情返回的新对象与列表中同ID对象引用不同，仍应进入编辑并保留90天。
test('详情进入已有列表心愿编辑，替换最新对象且取消不改业务状态', async () => {
  const s = await setup()
  s.config.wishWritesReady = true
  s.setRows([
    {
      ...sample,
      current_state: 'published',
      own_content: { ...emptyWish(), title: '九十天心愿', body: '测试正文', duration_days: 90 },
    },
  ])
  await s.page.show({ own: '1', edit: sample.id })
  assert.equal(s.page.editing.value, true)
  assert.equal(s.page.form.value.duration_days, 90)
  assert.equal(s.page.form.value.title, '九十天心愿')
  assert.equal(s.page.items.value[0].current_state, 'published')
  assert.equal(writes(s.calls).length, 0)
})

test('心愿保存超时保留照片草稿，原样重试正文、资源版本与幂等键', async () => {
  const s = await setup()
  s.config.wishWritesReady = true
  s.page.edit(s.page.items.value[0])
  s.page.form.value.image_ids = ['image-a', 'image-b']
  s.page.form.value.topics = ['＃图书馆', '#复习']
  s.page.form.value.title_topics = ['＃图书馆']
  s.page.form.value.identity_tags = { campus: 'wushan' }
  s.setCommand(async () => {
    throw new Error('timeout')
  })
  await s.page.save()
  assert.equal(s.page.editing.value, true)
  assert.deepEqual(s.page.form.value.image_ids, ['image-a', 'image-b'])
  assert.ok(s.page.pendingWrite.value)
  s.page.form.value.body = '不能替换已发出的正文'
  s.page.form.value.image_ids.push('image-c')
  s.page.form.value.topics.push('#未发出')
  await s.page.save()
  assert.equal(writes(s.calls).length, 1)
  s.setCommand(async () => sample)
  await s.page.retryWrite()
  assert.deepEqual(writes(s.calls)[0], writes(s.calls)[1])
  assert.deepEqual(writes(s.calls)[1]?.data?.topics, ['＃图书馆', '#复习'])
  assert.equal(s.page.pendingWrite.value, null)
  assert.equal(s.page.editing.value, false)
})
test('本人心愿版本冲突后只读最新权限，保留写好的文字与话题供本人确认', async () => {
  const s = await setup()
  s.config.wishWritesReady = true
  s.page.edit(s.page.items.value[0])
  s.page.form.value.body = '新的合成正文'
  s.page.form.value.topics = ['#读书']
  s.setRows([{ ...sample, version: 19 }])
  s.setCommand(async () => {
    throw new s.RequestError(409)
  })
  await s.page.save()
  assert.equal(writes(s.calls).length, 1)
  assert.ok(s.page.editing.value)
  assert.equal(s.page.form.value.body, '新的合成正文')
  assert.deepEqual(s.page.form.value.topics, ['#读书'])
  s.setCommand(async () => sample)
  await s.page.save()
  assert.equal(writes(s.calls)[1]?.data?.expected_version, 19)
})
test('心愿保存遇到超时状态或限流时保留原请求', async () => {
  for (const status of [408, 429]) {
    const s = await setup()
    s.config.wishWritesReady = true
    s.page.edit(s.page.items.value[0])
    s.setCommand(async () => {
      throw new s.RequestError(status)
    })
    await s.page.save()
    assert.ok(s.page.pendingWrite.value)
    s.setCommand(async () => sample)
    await s.page.retryWrite()
    assert.deepEqual(writes(s.calls)[0], writes(s.calls)[1])
  }
})

test('取消带上传状态的草稿后，新编辑不会继承图片忙状态', async () => {
  const s = await setup()
  s.config.wishWritesReady = true
  s.page.edit(s.page.items.value[0])
  s.page.imagesBusy.value = true
  s.page.imagesPicking.value = true
  s.page.cancelEdit()
  assert.equal(s.page.imagesBusy.value, false)
  assert.equal(s.page.imagesPicking.value, false)
  s.page.edit(s.page.items.value[0])
  await s.page.save()
  assert.equal(writes(s.calls).length, 1)
})

test('选图恢复时同账号资格刷新保留编辑草稿，换号仍立即清空', async () => {
  const s = await setup()
  s.config.wishWritesReady = true
  s.page.edit(s.page.items.value[0])
  s.page.form.value.body = '选图前未保存正文'
  s.page.imagesPicking.value = true
  s.page.leave()
  s.user.user = { ...s.user.user, version: 100 }
  await s.page.show()
  assert.equal(s.page.editing.value, true)
  assert.equal(s.page.form.value.body, '选图前未保存正文')
  s.page.imagesPicking.value = false
  s.page.form.value.image_ids = ['uploaded-image']
  s.user.user = { ...s.user.user, version: 101 }
  await settle()
  assert.equal(s.page.editing.value, true)
  assert.deepEqual(s.page.form.value.image_ids, ['uploaded-image'])
  s.user.user = { ...s.user.user, id: 'other-student' }
  assert.equal(s.page.editing.value, false)
  assert.deepEqual(s.page.form.value.image_ids ?? [], [])
})

test('新建入口各自绑定类型，分别恢复普通和本期草稿，错期回执不自动送审', async () => {
  const s = await setup(false)
  s.config.wishWritesReady = true
  const { page } = s
  page.composeWish()
  page.form.value.title = '普通心愿'
  page.form.value.body = '请帮忙'
  page.leave()
  await s.enterBox()
  assert.equal(page.form.value.task_box_event_id, 'winter')
  assert.equal(page.form.value.title, '')
  assert.equal(page.form.value.body, '')
  page.form.value.title = '周末的挑战'
  page.form.value.body = '给我一项任务'
  page.selectFormOption('category', { detail: { value: 0 } })
  page.composeWish()
  assert.equal(page.form.value.category, 'task_box')
  page.leave()
  await page.show({ compose: '1' })
  assert.ok(page.draftChoice.value)
  await page.chooseDraft()
  assert.equal(page.form.value.title, '普通心愿')
  assert.equal(page.form.value.body, '请帮忙')
  assert.equal(page.form.value.task_box_event_id, undefined)
  page.leave()
  s.activity.version = 4
  await s.enterBox()
  assert.ok(page.draftChoice.value)
  await page.chooseDraft()
  assert.equal(page.form.value.title, '周末的挑战')
  assert.equal(page.form.value.expected_task_box_event_version, 4)
  s.setCommand(async () => ({ ...sample, task_box_event_id: 'other' }))
  await page.save(true)
  const posts = s.calls.filter((c) => c.method === 'POST')
  assert.equal(posts.length, 1)
  assert.equal(posts[0]?.data?.task_box_event_id, 'winter')
  assert.equal(posts[0]?.data?.duration_days, undefined)
  assert.equal(page.editing.value, false)
  assert.match(page.error.value, /未继续送审/)
})

test('直接打开、复用任务盒新建链接或活动失效都不能创建，也不回落到普通心愿', async () => {
  const s = await setup(false)
  s.config.wishWritesReady = true
  for (const box of ['winter', '']) {
    await s.page.show({ compose: '1', box })
    assert.equal(s.page.editing.value, false)
    assert.match(s.page.error.value, /首页/)
  }
  s.activity.enabled = false
  await s.enterBox()
  assert.equal(s.page.editing.value, false)
  s.activity.enabled = true
  s.activity.phase = 'open'
  await s.enterBox()
  assert.equal(s.page.editing.value, false)
  s.activity.phase = 'collecting'
  await s.enterBox()
  assert.equal(s.page.editing.value, true)
  s.page.leave()
  await s.page.show({ compose: '1', box: 'winter' })
  assert.equal(s.page.editing.value, false)
  assert.equal(writes(s.calls).length, 0)
})

test('普通心愿和任务盒新建表单没有跨类型选择，首页复核占位后直接创建，旧链接转广场', () => {
  const pond = readFileSync(new URL('../src/components/WishPond.vue', import.meta.url), 'utf8')
  const cards = readFileSync(
    new URL('../src/components/TaskBoxEntries.vue', import.meta.url),
    'utf8',
  )
  const list = readFileSync(new URL('../src/pages/task-box/index.vue', import.meta.url), 'utf8')
  assert.doesNotMatch(pond, /TaskBoxEntries|改为普通心愿|选择限时分类/)
  assert.match(cards, /myBoxHome/)
  assert.match(cards, /openBoxWishEditor/)
  assert.match(list, /openBoxPlaza/)
  assert.doesNotMatch(list, /openBoxWishEditor/)
})

test('任务盒旧回执仅核对同一编号、正文、版本、权限与收集状态，连击不重复提交', async () => {
  const confirmed: WishResult = {
    ...sample,
    task_box_event_id: 'winter',
    task_box_phase: 'collecting',
    own_content: { ...sample.own_content!, category: 'task_box', task_box_event_id: 'winter' },
  }
  for (const [overrides, expected] of [
    [{}, 2],
    [{ version: 10 }, 1],
    [{ content_version: 4 }, 1],
    [{ task_box_phase: 'paused' }, 1],
    [{ task_box_event_version: 4 }, 1],
    [{ own_content: { ...confirmed.own_content, task_box_event_id: 'other' } }, 1],
    [{ own_content: sample.own_content }, 1],
    [{ allowed_actions: [] }, 1],
    [{ current_state: 'pending_review' }, 1],
  ] as const) {
    const s = await setup(false)
    s.config.wishWritesReady = true
    s.setRows([{ ...confirmed, ...overrides } as WishResult])
    await s.enterBox()
    s.page.form.value.title = '合成任务盒'
    s.page.form.value.body = '合成挑战'
    await Promise.all([s.page.save(true), s.page.save(true)])
    const posts = writes(s.calls)
    assert.equal(posts.length, expected)
    assert.equal(posts[0]?.url, '/wishes')
    assert.equal(s.calls.filter((c) => c.url === '/me/wishes/' + sample.id).length, 1)
    if (expected === 2) {
      assert.equal(posts[1]?.url, '/wishes/' + sample.id + '/submit-review')
      assert.deepEqual(posts[1]?.data, {
        expected_version: sample.version,
        content_version: sample.content_version,
        publish_intent: true,
      })
      assert.equal(s.page.pendingWrite.value, null)
    }
  }
})
test('任务盒新版回执直送同一编号，普通草稿保留到本人明确选择，放弃需二次确认', async () => {
  const s = await setup(false)
  s.config.wishWritesReady = true
  s.page.edit()
  s.page.form.value.title = '保留普通草稿'
  s.page.leave()
  await s.enterBox()
  s.page.form.value.title = '合成任务盒'
  s.page.form.value.body = '合成挑战'
  s.setCommand(async (req) => ({
    ...sample,
    task_box_event_id: 'winter',
    current_state: req.url === '/wishes' ? 'draft' : 'pending_review',
  }))
  await s.page.save(true)
  assert.equal(s.page.pendingWrite.value, null)
  assert.deepEqual(
    writes(s.calls).map((row) => row.url),
    ['/wishes', '/wishes/' + sample.id + '/submit-review'],
  )
  assert.equal(
    s.calls.some((c) => c.url === '/me/wishes/' + sample.id),
    false,
  )
  await s.page.show({ compose: '1' })
  assert.equal(s.page.form.value.title, '')
  assert.ok(s.page.draftChoice.value)
  await s.page.chooseDraft(true)
  assert.ok(s.page.draftChoice.value.deleting)
  await s.page.chooseDraft(true)
  assert.equal(s.page.draftChoice.value, null)
  assert.equal(s.page.form.value.title, '')
})
test('送审超时后核对已送审状态，不重复写；清理失败不自动回填或重投', async () => {
  const s = await setup()
  s.config.wishWritesReady = true
  await s.page.tab(false)
  s.page.edit()
  s.page.form.value = { ...emptyWish(), title: '合成标题', body: '合成正文' }
  s.setCommand(async (req) => {
    if (req.url === '/wishes') return sample
    throw new s.RequestError(503)
  })
  await s.page.save(true)
  s.setRows([{ ...sample, current_state: 'pending_review', version: 10 }])
  s.setDraftRemovalUnavailable(true)
  await s.page.retryWrite()
  assert.equal(s.page.pendingWrite.value, null)
  assert.equal(s.page.own.value, false)
  assert.ok(s.page.progressNotice.value)
  s.page.edit()
  assert.equal(s.page.draftChoice.value.cloud, true)
  assert.equal(s.page.form.value.title, '')
  await s.page.save(true)
  assert.equal(writes(s.calls).length, 2)
})
test('本人安全阶段、旧响应、停收与普通请求白名单', () => {
  assert.equal(reviewLabel('pending_review'), '审核中')
  assert.equal(reviewLabel('pending_review', 'other'), '审核中')
  assert.equal(reviewLabel('pending_review', 'human_required'), '待人工复核')
  assert.match(reviewLabel('pending_review', 'delayed'), /处理延迟/)
  assert.match(reviewLabel('ready', undefined, 'paused'), /尚未发布/)
  const ordinary = emptyWish()
  assert.deepEqual(
    wishPayload({ ...ordinary, task_box_event_id: 'other', expected_task_box_event_version: 5 }),
    ordinary,
  )
  const template = readFileSync(new URL('../src/pages/task-box/index.vue', import.meta.url), 'utf8')
  assert.doesNotMatch(template, /本期心愿<|box-list-heading|重新读取/)
  assert.match(template, /原活动暂不可用/)
})

test('同一期任务盒本机稿不能另写，仍能继续带图原稿', async () => {
  const s = await setup(false)
  s.config.wishWritesReady = true
  await s.enterBox()
  s.page.form.value.title = '原有标题'
  s.page.form.value.body = '原有正文'
  s.page.form.value.image_ids = ['photo1']
  s.page.leave()
  await s.enterBox()
  assert.ok(s.page.draftChoice.value)
  s.page.writeAnother()
  assert.equal(s.page.draftChoice.value.alternate, false)
  await s.page.chooseDraft()
  assert.equal(s.page.form.value.title, '原有标题')
  assert.equal(s.page.form.value.body, '原有正文')
  assert.deepEqual(s.page.form.value.image_ids, ['photo1'])
  assert.equal(writes(s.calls).length, 0)
})
test('仅续办我的心愿中选中的云稿，送审后只解绑对应编号与版本', async () => {
  const s = await setup()
  s.config.wishWritesReady = true
  s.page.edit()
  s.page.form.value = { ...emptyWish(), title: '云端草稿', body: '本人内容' }
  await s.page.save()
  s.page.edit()
  assert.equal(s.page.draftChoice.value.cloud, true)
  await s.page.chooseDraft()
  const another = { ...sample, id: 'another-draft' }
  s.setRows([another, sample])
  await s.page.load()
  s.setCommand(async (req) => ({
    ...sample,
    id: req.url.split('/')[2],
    current_state: 'pending_review',
  }))
  await s.page.act(s.page.items.value[0], 'submit')
  s.page.edit()
  assert.equal(s.page.draftChoice.value.cloud, true)
  await s.page.chooseDraft()
  await s.page.act(s.page.items.value[1], 'submit')
  s.page.edit()
  assert.equal(s.page.draftChoice.value, null)
  assert.equal(s.page.form.value.body, '')
  assert.deepEqual(
    writes(s.calls).map((req) => req.url),
    ['/wishes', '/wishes/another-draft/submit-review', '/wishes/' + sample.id + '/submit-review'],
  )
})

test('本人列表续办丢回执，先核对原稿，已受理或版本不同禁止重放', async () => {
  for (const [value, count] of [
    [{ current_state: 'pending_review', version: 10 }, 1],
    [{ version: 10 }, 1],
    [{}, 2],
  ] as const) {
    const s = await setup()
    s.config.wishWritesReady = true
    s.setCommand(async () => {
      throw new s.RequestError(503)
    })
    await s.page.act(s.page.items.value[0], 'submit')
    assert.ok(s.page.pendingWrite.value)
    s.setRows([{ ...sample, ...value }])
    s.setCommand(async () => ({ ...sample, current_state: 'pending_review' }))
    await s.page.retryWrite()
    assert.equal(s.calls.filter((c) => c.url === '/me/wishes/' + sample.id).length, 1)
    const posts = writes(s.calls)
    assert.equal(posts.length, count)
    if (count === 2) assert.deepEqual(posts[0], posts[1])
    assert.equal(s.page.pendingWrite.value, null)
  }
})
test('续办任务盒退出遇存储故障时保留输入', async () => {
  const s = await setup(false)
  s.config.wishWritesReady = true
  await s.enterBox()
  s.page.form.value.body = '原稿'
  s.page.leaveEditor()
  s.page.leave()
  await s.enterBox()
  await s.page.chooseDraft()
  s.setDraftStorageUnavailable(true)
  s.page.form.value.body = '备用稿'
  s.page.leaveEditor()
  assert.equal(s.page.editing.value, true)
  assert.equal(s.page.form.value.body, '备用稿')
  assert.match(s.page.error.value, /保存失败/)
  s.setDraftStorageUnavailable(false)
  s.page.leaveEditor()
  s.page.leave()
  await s.enterBox()
  assert.equal(s.page.draftChoice.value.alternate, false)
  await s.page.chooseDraft()
  assert.equal(s.page.form.value.body, '备用稿')
  assert.equal(writes(s.calls).length, 0)
})
test('本人心愿翻页后只复核待审编号，不改变批次与位置', async () => {
  const s = await setup()
  const first = Array.from({ length: 20 }, (_, i) => ({ ...sample, id: 'prior-' + i }))
  s.setRows(first)
  s.setCursor('next')
  await s.page.load()
  s.setRows([{ ...sample, current_state: 'pending_review' }])
  await s.page.load(true)
  assert.ok(s.page.reviewing.value)
  s.setRows([{ ...sample, current_state: 'published', version: 11 }])
  const before = s.calls.length
  await s.page.recoverList()
  assert.deepEqual(
    s.calls.slice(before).map((c) => c.url),
    ['/me/wishes/' + sample.id],
  )
  assert.equal(s.page.rows.value.length, 21)
  assert.equal(s.page.rows.value[20].current_state, 'published')
  assert.equal(s.page.reviewing.value, false)
})

test('同一期建稿冲突或建稿丢回执只读指定原稿，保留本地输入，不重建、不送审', async () => {
  for (const status of [409, 503]) {
    const s = await setup(false)
    s.config.wishWritesReady = true
    await s.enterBox()
    s.page.form.value.title = '我写的题目'
    s.page.form.value.body = '本机不同的内容'
    const occupied = {
      ...sample,
      id: 'remote',
      task_box_event_id: 'winter',
      own_content: {
        ...sample.own_content!,
        task_box_event_id: 'winter',
        category: 'task_box' as const,
      },
    }
    s.occupy(occupied.id)
    s.setRows([occupied])
    s.setCommand(async () => {
      throw Object.assign(new s.RequestError(status), {
        error_code: status === 409 ? 'TASK_BOX_ALREADY_CREATED' : 'UNAVAILABLE',
      })
    })
    await s.page.save(true)
    if (status === 503) await s.page.retryWrite()
    assert.equal(s.page.form.value.body, '本机不同的内容')
    assert.equal(s.page.existingBox.value, occupied.id)
    assert.equal(s.calls.at(-1)?.url, '/me/wishes/remote')
    assert.deepEqual(
      writes(s.calls).map((req) => req.url),
      ['/wishes'],
    )
  }
})
test('广场从指定期切换同名类别后销毁旧游标，保留校区关键词和排序', async () => {
  const s = await setup()
  await s.page.show({ category: 'task_box', event: 'winter' })
  assert.match(s.calls.at(-1)?.url || '', /task_box_event_id=winter/)
  s.page.campus.value = 'wushan'
  await s.page.search('手账', 'hot')
  await s.page.chooseRange('task_box', '校园生活')
  const query = new URL(s.calls.at(-1)!.url, 'https://example.invalid').searchParams
  assert.equal(query.get('task_box_category'), '校园生活')
  assert.equal(query.get('category'), 'task_box')
  assert.equal(query.get('task_box_event_id'), null)
  assert.equal(query.get('campus'), 'wushan')
  assert.equal(query.get('keyword'), '手账')
  assert.equal(query.get('sort'), 'hot')
  assert.equal(query.get('cursor'), null)
  await s.page.chooseRange('', '')
  assert.doesNotMatch(s.calls.at(-1)!.url, /category=|task_box_event_id/)
})
