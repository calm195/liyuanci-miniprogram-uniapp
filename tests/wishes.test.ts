import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createPinia, setActivePinia } from 'pinia'
import ts from 'typescript'
import {
  emptyWish,
  validateWish,
  publicWishBody,
  ownWishBody,
  wishContentNotice,
} from '../src/utils/wish.ts'
import { genders } from '../src/types/wish.ts'
import type { WishResult, WishInput } from '../src/types/wish.ts'

test('T015 / REQ-003：500 Unicode 码点、默认值、期限和枚举边界', () => {
  const input = emptyWish()
  assert.equal(input.duration_days, 7)
  assert.equal(input.reward_method, 'sincere_thanks')
  assert.ok(validateWish(input))
  input.title = '合成心愿'
  input.body = '😀'.repeat(500)
  assert.equal(validateWish(input), '')
  input.body += ' '
  assert.ok(validateWish(input))
  input.body = '合成正文'
  for (const days of [1, 7, 30, 60, 90])
    assert.equal(validateWish({ ...input, duration_days: days }), '')
  for (const days of [0, 91, 1.5, NaN]) assert.ok(validateWish({ ...input, duration_days: days }))
  assert.ok(validateWish({ ...input, body: ' \n\t' }))
  assert.ok(validateWish({ ...input, category: 'invalid' as typeof input.category }))
  assert.ok(validateWish({ ...input, campus: 'invalid' as typeof input.campus }))
})
test('心愿按当前展示版本的有效通知呈现，涉校分类本身不产生提示', () => {
  const published = {
    id: 'wish',
    body: '公开正文',
    content_version: 3,
    school_related: true,
    notice_codes: [],
    notice_text: '',
  }
  assert.equal(wishContentNotice(published, published), '')
  const older = {
    ...published,
    content_version: 2,
    notice_codes: ['UNVERIFIED_SCHOOL'],
    notice_text: '未经证实',
  }
  assert.equal(wishContentNotice(older, older), '未经证实')
  assert.equal(wishContentNotice(emptyWish(), older, 2), '未经证实')
  assert.equal(wishContentNotice(emptyWish(), older, 3), '')
  assert.equal(wishContentNotice(null, older, 2), '')
})
test('T015 / REQ-008、018：屏障隐藏本人正文，公开列表不从私有投影补位', () => {
  const wish: WishResult = {
    id: 'synthetic',
    version: 1,
    current_state: 'published',
    allowed_actions: [],
    own_content: { ...emptyWish(), title: '合成心愿', body: '合成本人正文' },
  }
  assert.equal(publicWishBody(wish), '')
  assert.equal(ownWishBody(wish), '合成本人正文')
  wish.public = {
    id: wish.id,
    body: '合成公开正文',
    content_version: 1,
    school_related: false,
    notice_codes: [],
    notice_text: '',
  }
  assert.equal(publicWishBody(wish), '合成公开正文')
  wish.privacy_review_required = true
  assert.equal(publicWishBody(wish), '')
  assert.equal(ownWishBody(wish), '')
  wish.privacy_review_required = false
  for (const state of ['draft', 'pending_review', 'ready', 'expired', 'rejected'] as const) {
    wish.current_state = state
    assert.equal(publicWishBody(wish), '')
  }
})
const config = { useMock: true }
Object.assign(globalThis, { __wishTest: { config, validateWish } })
const source = readFileSync(new URL('../src/stores/wishes.ts', import.meta.url), 'utf8')
  .replace("from 'vue'", `from '${import.meta.resolve('vue')}'`)
  .replace("from 'pinia'", `from '${import.meta.resolve('pinia')}'`)
  .replace(
    "import { config } from '@/config'",
    'const { config, validateWish } = globalThis.__wishTest',
  )
  .replace("import { validateWish } from '@/utils/wish'", '')
const compiled = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
}).outputText
const { useWishStore } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`
)
test('T015 / REQ-004、005、015：合成提交须审核，批准自动上架，超过三条仍可发布', () => {
  setActivePinia(createPinia())
  const store = useWishStore()
  const input = { ...emptyWish(), title: '合成心愿', body: '合成测试心愿' }
  const wish = store.save(input)
  assert.throws(() => store.transition(wish.id, 'publish'))
  store.transition(wish.id, 'submit')
  assert.equal(store.demoWishes[0].current_state, 'pending_review')
  assert.throws(() => store.save(input, wish.id))
  store.transition(wish.id, 'reject')
  assert.ok(store.demoWishes[0].review_result.revision_suggestion)
  const changed = store.save({ ...input, body: '合成修改版' }, wish.id)
  assert.equal(changed.content_version, 2)
  assert.equal(changed.review_result, undefined)
  for (let index = 0; index < 4; index++) {
    const current = index === 0 ? changed : store.save(input)
    store.transition(current.id, 'submit')
    store.transition(current.id, 'approve')
    assert.equal(
      store.demoWishes.find((item: WishResult) => item.id === current.id).current_state,
      'published',
    )
  }
  config.useMock = false
  assert.throws(() => store.save(input))
  assert.throws(() => store.transition(changed.id, 'publish'))
})

test('T015 / REQ-003、018：可选标签省略与保密不同，性别映射及空年级边界', () => {
  const input = { ...emptyWish(), title: '合成心愿', body: '合成标签心愿' }
  assert.equal(Object.prototype.hasOwnProperty.call(input, 'identity_tags'), false)
  assert.equal(validateWish(input), '')
  assert.deepEqual(
    genders.map(({ value, label }) => [value, label]),
    [
      ['male', '男'],
      ['female', '女'],
      ['undisclosed', '保密'],
    ],
  )
  for (const { value: gender } of genders) {
    assert.equal(validateWish({ ...input, identity_tags: { gender } }), '')
  }
  assert.equal(validateWish({ ...input, identity_tags: {} }), '')
  assert.ok(validateWish({ ...input, identity_tags: { grade: '' } }))
  assert.ok(validateWish({ ...input, identity_tags: { gender: '其他' } } as unknown as WishInput))
  assert.ok(
    validateWish({ ...input, identity_tags: { campus: 'invalid' } } as unknown as WishInput),
  )
})

test('标题与自定义报答按Unicode码点校验', () => {
  const input = {
    ...emptyWish(),
    title: '😀'.repeat(40),
    body: '心愿',
    reward_method: 'custom' as const,
    reward_text: '谢谢'.repeat(50),
  }
  assert.equal(validateWish(input), '')
  assert.ok(validateWish({ ...input, title: input.title + '字' }))
  assert.ok(validateWish({ ...input, title: ' ' }))
  assert.ok(validateWish({ ...input, reward_text: ' ' }))
  assert.ok(validateWish({ ...input, reward_text: '字'.repeat(101) }))
})
