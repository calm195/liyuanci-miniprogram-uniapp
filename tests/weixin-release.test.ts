import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assertWeixinReleaseApis } from '../scripts/weixin-release.mts'

const release = 'https://kurous.cn/api/v1'
const preview = 'https://kurous.cn/preview/api/v1'

test('微信发行构建同时接受正式 API 和体验 API', () => {
  assert.doesNotThrow(() => assertWeixinReleaseApis(release, preview))
})

test('微信发行构建拒绝无效的正式 API', () => {
  for (const url of [
    undefined,
    '',
    preview,
    'https://api.campus.example/api/v1',
    'http://kurous.cn/api/v1',
    'https://127.0.0.1/api/v1',
    'https://kurous.cn/api/v1?x=1',
  ])
    assert.throws(() => assertWeixinReleaseApis(url, preview), /正式 API/)
})

test('微信发行构建拒绝无效的体验 API', () => {
  for (const url of [
    undefined,
    '',
    release,
    'http://kurous.cn/preview/api/v1',
    'https://api.campus.example/preview/api/v1',
    'https://kurous.cn/preview/api/v1/',
  ])
    assert.throws(() => assertWeixinReleaseApis(release, url), /体验 API/)
})
