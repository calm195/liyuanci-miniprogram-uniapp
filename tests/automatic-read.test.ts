import assert from 'node:assert/strict'
import test from 'node:test'
import { reactive, nextTick } from 'vue'
import { loadRuntime, pageScript } from './support/page-runtime.ts'

test('读取失败有退避上限，跨挂载共享次数，后台、断网和忙碌时停止', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const budget = new Map()
  const props = reactive({ enabled: true, busy: false, scope: 'example' })
  let reads = 0
  let hide!: () => void,
    show!: () => void,
    dispose!: () => void,
    network!: (s: { isConnected: boolean }) => void
  const mount = () =>
    loadRuntime(pageScript(new URL('../src/components/AutomaticRead.vue', import.meta.url)), {
      defineProps: () => props,
      defineEmits: () => () => reads++,
      pageReadBudget: () => budget,
      onMounted: (fn: () => void) => fn(),
      onHide: (fn: () => void) => (hide = fn),
      onShow: (fn: () => void) => (show = fn),
      onUnmounted: (fn: () => void) => (dispose = fn),
      uni: { onNetworkStatusChange: (fn: typeof network) => (network = fn) },
    })
  const tick = (n: number) => t.mock.timers.tick(n)
  await mount()
  tick(1999)
  assert.equal(reads, 0)
  tick(1)
  dispose()
  await mount()
  for (const ms of [5000, 15000, 30000, 60000]) tick(ms)
  assert.equal(reads, 4)
  network({ isConnected: true })
  tick(60000)
  assert.equal(reads, 4, '联网重复通知不能重置退避次数')
  hide()
  network({ isConnected: true })
  tick(10000)
  assert.equal(reads, 4)
  show()
  tick(250)
  assert.equal(reads, 5)
  network({ isConnected: false })
  props.busy = true
  await nextTick()
  props.busy = false
  await nextTick()
  tick(60000)
  assert.equal(reads, 5)
  props.busy = true
  await nextTick()
  network({ isConnected: true })
  tick(60000)
  assert.equal(reads, 5)
  props.busy = false
  await nextTick()
  tick(2000)
  assert.equal(reads, 6)
  dispose()
  tick(60000)
  assert.equal(reads, 6)
})

test('回执仅暂时失败重试，请求清空错误期间保持忙碌，权限失效后停止', async () => {
  class RequestError extends Error {
    statusCode = 403
  }
  const failures: Error[] = [new Error(), new RequestError()]
  const page = await loadRuntime(
    pageScript(new URL('../src/pages/events/receipt.vue', import.meta.url)) +
      "\nvisible=true;id.value='example';export {load,reading,retryable}",
    {
      session: { getEpoch: () => 1, getToken: () => true },
      RequestError,
      getMyEventSubmission: async () => {
        throw failures.shift()
      },
    },
  )
  await page.load()
  assert.equal(page.retryable.value, true)
  const next = page.load()
  assert.equal(page.reading.value, true)
  assert.equal(page.retryable.value, false)
  await next
  assert.equal(page.reading.value, false)
  assert.equal(page.retryable.value, false)
})
