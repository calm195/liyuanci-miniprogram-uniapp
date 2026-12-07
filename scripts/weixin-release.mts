export function assertReleaseApi(value: unknown, preview = false): asserts value is string {
  const expected = preview ? 'https://kurous.cn/preview/api/v1' : 'https://kurous.cn/api/v1'
  if (value !== expected)
    throw new Error(`微信${preview ? '体验' : '正式'}构建的 API 必须为 ${expected}`)
}
