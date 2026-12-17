import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canExpandReplies, mergePublicComments } from '../src/utils/comment-order.ts'

test('定位后补读中间页，按公开微秒和 ID 稳定去重', () => {
  const open = (id: string, fraction: string) => ({ id, at: `2026-12-12T09:00:00.${fraction}Z` })
  const first = open('c', '100001')
  const middle = open('a', '100002')
  const secondAtSameTime = open('b', '100002')
  const located = open('d', '112003')
  const result = mergePublicComments(
    [first, located],
    [middle, secondAtSameTime, located],
    (row) => row.at,
  )
  assert.deepEqual(
    result.map(({ id }) => id),
    ['c', 'a', 'b', 'd'],
  )
})

test('整楼公开数优先，旧响应缺少数量时只信任已核实的回复', () => {
  assert.equal(canExpandReplies(0, [{ id: 'stale' }]), false)
  assert.equal(canExpandReplies(7, []), true)
  assert.equal(canExpandReplies(undefined, []), false)
  assert.equal(canExpandReplies(null, [{ id: 'read' }]), true)
  assert.equal(canExpandReplies(-1), false)
})
