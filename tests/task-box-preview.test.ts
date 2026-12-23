import { test } from 'node:test'
import assert from 'node:assert/strict'
import { campaigns, samples } from '../src/pages/task-box/preview/samples.ts'

test('任务盒原型按各期北京时间显示相应的封存倒计时', () => {
  const { regular, newyear } = campaigns
  assert.equal(regular.remaining, 7 * 86400 + 10 * 3600 + 18 * 60 + 39)
  assert.equal(newyear.remaining, 10 * 86400 + 14 * 3600 + 18 * 60 + 39)
  assert.equal(regular.at, '2026.05.18 20:00')
  assert.equal(newyear.at, '2027.01.01 00:00')
})

test('任务盒通用样例不继承新年文案和投递数据', () => {
  const { regular, newyear } = campaigns
  const first = samples(newyear)
  first[0].list.length = 0
  const next = samples(regular)
  assert.equal(next[0].list.length, 6)
  assert.doesNotMatch(JSON.stringify([regular, next]), /新年|元旦|2027|12-21|去年|今年/)
  assert.equal(samples(newyear)[0].list.length, 6)
  assert.match(samples(newyear)[0].text, /元旦/)
})
