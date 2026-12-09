import assert from 'node:assert/strict'
import { test } from 'node:test'
import { reactive } from 'vue'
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
