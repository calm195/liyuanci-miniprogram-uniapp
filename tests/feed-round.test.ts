import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  emptyFeedRound,
  feedCursor,
  recheckFeedRows,
  takeFeedBatch,
} from '../src/utils/feed-round.ts'

type Candidate = { id: string }

test('广场候选跨服务端页补齐，暂存末页余项，断网后从原游标继续', async () => {
  const rows = Array.from({ length: 42 }, (_, index) => ({ id: String(index + 1) }))
  const reads: (string | undefined)[] = []
  const rechecks: string[] = []
  let offline = false
  const take = (state: ReturnType<typeof emptyFeedRound<Candidate>>) =>
    takeFeedBatch(
      state,
      20,
      async (cursor) => {
        reads.push(cursor)
        if (offline) throw new Error('暂时断网')
        const start = Number(cursor ?? 0)
        const end = Math.min(start + 20, rows.length)
        return {
          items: rows.slice(start, end),
          next_cursor: end < rows.length ? String(end) : null,
        }
      },
      (row) => row.id !== '1',
      async (row) => {
        rechecks.push(row.id)
        return row
      },
      () => true,
    )
  const first = (await take(emptyFeedRound<Candidate>()))!
  assert.deepEqual(
    first.items.map(({ id }) => id),
    rows.slice(1, 21).map(({ id }) => id),
  )
  assert.deepEqual(reads, [undefined, '20'])
  assert.equal(first.round.remainder.length, 19)
  offline = true
  await assert.rejects(take(first.round), /断网/)
  assert.equal(first.round.remainder.length, 19)
  assert.equal(first.round.cursor, '40')
  offline = false
  const second = (await take(first.round))!
  const third = (await take(second.round))!
  assert.deepEqual([first.items.length, second.items.length, third.items.length], [20, 20, 1])
  assert.equal(
    new Set([...first.items, ...second.items, ...third.items].map(({ id }) => id)).size,
    41,
  )
  assert.ok(rechecks.includes('42'))
  assert.equal(feedCursor(third.round), null)
})

test('局部断网保留未确认项，已确认隐藏的卡片移除', async () => {
  const checked = await recheckFeedRows(
    [{ id: 'hidden' }, { id: 'offline' }, { id: 'valid' }],
    async (item) => {
      if (item.id === 'offline') throw new Error('暂时断网')
      return item.id === 'hidden' ? undefined : item
    },
    () => true,
  )
  assert.equal(checked.failed, true)
  assert.deepEqual(
    checked.rows.map(({ id }) => id),
    ['offline', 'valid'],
  )
})

test('暂存候选失权后略过，旧轮次响应无法推进游标', async () => {
  const initial = {
    ...emptyFeedRound<Candidate>(),
    remainder: [{ id: 'hidden' }, { id: 'readable' }],
    cursor: 'next',
  }
  let visible = true
  const result = await takeFeedBatch(
    initial,
    3,
    async () => {
      visible = false
      return { items: [{ id: 'late' }], next_cursor: null }
    },
    () => true,
    async (item) => (item.id === 'hidden' ? undefined : item),
    () => visible,
  )
  assert.equal(result, undefined)
  assert.equal(initial.cursor, 'next')
  assert.deepEqual(
    initial.remainder.map(({ id }) => id),
    ['hidden', 'readable'],
  )
})

test('换批遇到空尾页只重开一次，重开失败可沿原游标重试', async () => {
  const initial = { ...emptyFeedRound<Candidate>(), cursor: 'end', shown: new Set(['prior']) }
  const calls: Array<string | undefined> = []
  let offline = true
  let empty = false
  const replace = () =>
    takeFeedBatch(
      initial,
      20,
      async (cursor) => {
        calls.push(cursor)
        if (cursor === 'end') return { items: [{ id: 'prior' }], next_cursor: null }
        if (offline) throw new Error('暂时断网')
        return { items: empty ? [] : [{ id: 'prior' }], next_cursor: null }
      },
      () => true,
      async (item) => item,
      () => true,
      true,
    )
  await assert.rejects(replace(), /断网/)
  assert.equal(initial.cursor, 'end')
  assert.deepEqual([...initial.shown], ['prior'])
  offline = false
  assert.deepEqual((await replace())?.items, [{ id: 'prior' }])
  empty = true
  const exhausted = await replace()
  assert.deepEqual(exhausted?.items, [])
  assert.equal(exhausted?.round.cursor, null)
  assert.deepEqual(calls, ['end', undefined, 'end', undefined, 'end', undefined])
})
