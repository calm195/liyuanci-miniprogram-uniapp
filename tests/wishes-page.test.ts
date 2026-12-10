import { editableArticle } from '../src/utils/topic-editor.ts'
import { contentSafetyMessage } from '../src/utils/content-safety.ts'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { reactive } from 'vue'
import ts from 'typescript'
import { canMeAction, canWishAction } from '../src/utils/actions.ts'
import { categories, campuses, rewards, genders } from '../src/types/wish.ts'
import {
  emptyWish,
  validateWish,
  wishStateLabels,
  publicWishBody,
  ownWishBody,
} from '../src/utils/wish.ts'
import type { WishResult } from '../src/types/wish.ts'
import { loadRuntime } from './support/page-runtime.ts'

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
    name === 'vue' ? `import { computed, ref, watch } from '${import.meta.resolve('vue')}'\n` : '',
  )
}
async function setup() {
  const hooks: Record<string, () => void> = {}
  let epoch = 1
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
  let rows = [structuredClone(sample)]
  let nextCursor: string | null = null
  let command: (options: Transport) => Promise<unknown> = async () => ({
    ...sample,
    current_state: 'pending_review',
  })
  class RequestError extends Error {
    code: number
    constructor(code: number) {
      super('合成错误')
      this.code = code
    }
  }
  const request = async (options: Transport) => {
    calls.push(JSON.parse(JSON.stringify(options)))
    if (!options.method && /^\/wishes\/[^/?]+$/.test(options.url))
      return structuredClone(rows.find((row) => options.url.endsWith(row.id)))
    return options.method
      ? command(options)
      : {
          items: structuredClone(
            options.url.startsWith('/me/')
              ? rows
              : rows.flatMap((row) => (row.public ? [row.public] : [])),
          ),
          next_cursor: nextCursor,
        }
  }
  Object.assign(globalThis, { __wishRequest: request, uni: { stopPullDownRefresh() {} } })
  const api = await moduleFrom(
    `const request = globalThis.__wishRequest;\n${stripImports(readFileSync(new URL('../src/api/wishes.ts', import.meta.url), 'utf8'))}`,
  )
  const draftStorage = new Map<string, unknown>()
  const session = { getEpoch: () => epoch, getToken: () => 'synthetic-session' }
  const drafts = await loadRuntime(
    readFileSync(new URL('../src/composables/use-content-draft.ts', import.meta.url), 'utf8'),
    {
      config,
      session,
      storage: {
        get: (key: string) => draftStorage.get(key),
        set: (key: string, value: unknown) =>
          draftStorage.set(key, JSON.parse(JSON.stringify(value))),
        remove: (key: string) => draftStorage.delete(key),
      },
    },
  )
  Object.assign(globalThis, {
    __wishPage: {
      ...api,
      useContentDraft: drafts.useContentDraft,
      restoreHashtagOrigin: async () => {},
      config,
      useLoginRefresh: () => {},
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
      defineProps: () => ({ mainTab: true }),
      defineExpose: () => {},
    },
  })
  const script = readFileSync(new URL('../src/components/WishPond.vue', import.meta.url), 'utf8')
    .split('<script setup lang="ts">')[1]!
    .split('</script>')[0]!
  const names =
    'restoreHashtagOrigin, useLoginRefresh, useContentDraft, listWishes, createWish, updateWish, deleteWishDraft, submitWishReview, publishWish, getWish, config, useUserStore, useContentPublishingPolicyStore, useWishStore, useHiddenWishes, canMeAction, canWishAction, session, RequestError, contentSafetyMessage, categories, campuses, rewards, genders, editableArticle, emptyWish, validateWish, wishStateLabels, publicWishBody, ownWishBody, defineProps, defineExpose'
  const page = await moduleFrom(
    `const { ${names} } = globalThis.__wishPage;\n${stripImports(script)}\nexport { own, load, search, items, edit, save, act, form, selectFormOption, error, editing, writing, rows, category, state, show, leave, refresh, pendingWrite, retryWrite, cancelEdit, imagesBusy, imagesPicking, draftMessage };`,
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
    RequestError,
    setCursor: (value: string | null) => {
      nextCursor = value
    },
    setRows: (value: WishResult[]) => {
      rows = value
    },
    setCommand: (fn: typeof command) => {
      command = fn
    },
    changeSession: () => {
      epoch++
    },
  }
}
async function settle() {
  for (let i = 0; i < 12; i++) await Promise.resolve()
}
const writes = (calls: Transport[]) => calls.filter((call) => call.method)

test('未写完的心愿自动保存，返回编辑可恢复并一次提交', async () => {
  const s = await setup()
  s.config.wishWritesReady = true
  s.page.edit()
  s.page.form.value.body = '尚未填写标题的心愿'
  assert.match(s.page.draftMessage.value, /自动保存/)
  s.page.cancelEdit()
  s.page.edit()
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
  assert.equal(s.page.form.value.body, '原账号私有草稿')
  let submits = 0
  s.setCommand(async (call) => {
    if (call.url === '/wishes') return sample
    if (++submits === 1) throw new s.RequestError(503)
    return sample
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
  await s.page.load(true)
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
