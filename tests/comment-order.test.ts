import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mergePublicComments } from '../src/utils/comment-order.ts'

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
