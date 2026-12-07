import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assertReleaseApi } from '../scripts/weixin-release.mts'

test('微信正式构建只接受正式 API', () => {
  assert.doesNotThrow(() => assertReleaseApi('https://kurous.cn/api/v1'))
  for (const url of [
    undefined,
    '',
    'https://kurous.cn/preview/api/v1',
    'https://api.campus.example/api/v1',
    'http://kurous.cn/api/v1',
    'https://127.0.0.1/api/v1',
    'https://kurous.cn/api/v1?x=1',
  ])
    assert.throws(() => assertReleaseApi(url), /正式构建/)
})

test('微信体验构建只接受体验 API', () => {
  assert.doesNotThrow(() => assertReleaseApi('https://kurous.cn/preview/api/v1', true))
  assert.throws(() => assertReleaseApi('https://kurous.cn/api/v1', true), /体验构建/)
})
