import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assertReleaseApi } from '../scripts/weixin-release.mts'

test('微信生产地址只接受 HTTPS 域名及业务 API 前缀', () => {
  for (const url of [
    'https://kurous.cn/api/v1',
    'https://api.campus.example:8443/api/v1/',
    'https://kurous.cn/preview/api/v1',
    'https://kurous.cn/preview/api/v1/',
  ])
    assert.doesNotThrow(() => assertReleaseApi(url))
  for (const url of [
    undefined,
    '',
    'http://kurous.cn/api/v1',
    'https://127.0.0.1/api/v1',
    'https://[::1]/api/v1',
    'https://host.localhost/api/v1',
    'https://lab.local/api/v1',
    'https://localhost/api/v1',
    'https://user@kurous.cn/api/v1',
    'https://kurous.cn/',
    'https://kurous.cn/api/v1/users',
    'https://kurous.cn/preview/api/v1/users',
    'https://kurous.cn/preview/../api/v1',
    'https://kurous.cn/other/api/v1',
    'https://kurous.cn/PREVIEW/api/v1',
    'https://kurous.cn:99999/api/v1',
    'https://kurous.cn/api/v1?x=1',
    'https://kurous.cn/api/v1#',
    'https://kurous.cn/API/V1',
    'https://kurous.cn/api/v1\n',
    ' HTTPS://kurous.cn/api/v1',
  ])
    assert.throws(() => assertReleaseApi(url))
})
