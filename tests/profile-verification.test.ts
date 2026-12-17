import assert from 'node:assert/strict'
import { test } from 'node:test'
import { reactive } from 'vue'
import { campuses } from '../src/types/wish.ts'
import { loadRuntime, pageScript } from './support/page-runtime.ts'

test('本人未认证标识直达认证页，资料入口和返回时的认证刷新独立', async () => {
  const user = reactive({
    isLoggedIn: true,
    validated: true,
    user: { verification: 'unverified' },
    refresh: async () => {
      user.user.verification = 'pending'
    },
  })
  const routes: string[] = []
  const notices: string[] = []
  let reject = false
  let show: (() => void) | undefined
  const page = await loadRuntime(
    pageScript(new URL('../src/pages/profile/index.vue', import.meta.url)) +
      '\nexport { canOpenVerification, openProfile, openVerification }',
    {
      useUserStore: () => user,
      useEntryStore: () => ({}),
      useThemeStore: () => ({ preference: 'system' }),
      useLogin: () => ({ requestLogin: (navigate: () => void) => navigate() }),
      onShow: (hook: () => void) => (show = hook),
      uni: {
        navigateTo: async ({ url }: { url: string }) => {
          if (reject) throw new Error('合成导航失败')
          routes.push(url)
        },
        $emit: (_event: string, payload: { message: string }) => notices.push(payload.message),
      },
    },
  )
  assert.equal(page.canOpenVerification.value, true)
  await page.openVerification()
  page.openProfile()
  assert.deepEqual(routes, ['/pages/verification/index', '/pages/settings/index'])
  reject = true
  await page.openVerification()
  assert.deepEqual(notices, ['无法打开身份认证，请重试。'])
  show?.()
  assert.equal(user.user.verification, 'pending')
  for (const state of ['pending', 'rejected', 'verified']) {
    user.user.verification = state
    assert.equal(page.canOpenVerification.value, false)
    await page.openVerification()
  }
  user.user.verification = 'unverified'
  user.validated = false
  assert.equal(page.canOpenVerification.value, false)
  user.validated = true
  user.isLoggedIn = false
  assert.equal(page.canOpenVerification.value, false)
  assert.equal(routes.length, 2)
})

test('我的页头根据会话与认证状态展示登录、校区和唯一认证入口', async () => {
  const user = reactive({
    isLoggedIn: false,
    expired: false,
    validated: false,
    label: '已认证',
    user: { verification: 'verified', identity_tags: { campus: 'wushan' } },
  })
  const { subtitle, verificationCard } = await loadRuntime(
    pageScript(new URL('../src/pages/profile/index.vue', import.meta.url)) +
      '\nexport { subtitle, verificationCard }',
    {
      campuses,
      useUserStore: () => user,
      useEntryStore: () => ({}),
      useThemeStore: () => ({ preference: 'system' }),
    },
  )
  assert.equal(subtitle.value, '点击微信登录')
  assert.equal(verificationCard.value, null)
  user.expired = true
  assert.match(subtitle.value, /重新登录/)
  user.expired = false
  user.isLoggedIn = true
  assert.equal(verificationCard.value.action, '核对')
  assert.equal(subtitle.value, '个人资料与隐私')
  user.validated = true
  for (const [state, action] of Object.entries({
    unverified: '去认证',
    pending: '查看',
    rejected: '去修改',
  })) {
    user.user.verification = state
    assert.equal(verificationCard.value.action, action)
    assert.equal(subtitle.value, '个人资料与隐私')
  }
  user.user.verification = 'verified'
  assert.equal(verificationCard.value, null)
  assert.equal(subtitle.value, '已认证 · 五山校区')
  user.user.identity_tags.campus = 'international'
  assert.equal(subtitle.value, '已认证 · 国际校区')
  user.user.identity_tags.campus = 'any'
  assert.equal(subtitle.value, '已认证')
})
