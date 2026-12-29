import { expect, test } from 'bun:test'
import { pressFolder } from '../../core/remote/herdr'
import { ScopedPrReports, type ScopedShownTarget } from '../src/look-reports'

function target(key: string, writes: { path: string; text: string }[], wakes: string[]): ScopedShownTarget {
  return {
    key,
    appHome: `/home-${key}`,
    sessionId: `s-${key}`,
    terminal: `t-${key}`,
    io: {
      random: () => 0.5,
      async write(path, text) {
        writes.push({ path, text })
        return null
      },
      async wake(terminal) {
        wakes.push(terminal)
      },
    },
  }
}

test('a pinned look tells every session it shows that its PRs are shown, at most each 30 seconds per session', async () => {
  const writes: { path: string; text: string }[] = []
  const wakes: string[] = []
  const reports = new ScopedPrReports()
  const a = target('a', writes, wakes)
  const b = target('b', writes, wakes)
  await reports.check([a, b], 1_000)
  expect(wakes).toEqual(['t-a', 't-b'])
  expect(writes[0]!.path.startsWith(`${pressFolder('/home-a', 's-a')}/`)).toBe(true)
  expect(writes[1]!.path.startsWith(`${pressFolder('/home-b', 's-b')}/`)).toBe(true)
  expect(JSON.parse(writes[0]!.text).prsShown).toEqual({ at: 1_000 })
  await reports.check([a, b], 20_000)
  expect(wakes).toHaveLength(2)
  await reports.check([a, b], 31_000)
  expect(wakes).toEqual(['t-a', 't-b', 't-a', 't-b'])
  await reports.check(null, 32_000)
  await reports.check([a], 33_000)
  expect(wakes.at(-1)).toBe('t-a')
  expect(wakes).toHaveLength(5)
})

test('a session whose machine refuses the report does not stop the others', async () => {
  const writes: { path: string; text: string }[] = []
  const wakes: string[] = []
  const broken = target('x', writes, wakes)
  broken.io = { ...broken.io, write: async () => Promise.reject(new Error('unreachable')) }
  await new ScopedPrReports().check([broken, target('ok', writes, wakes)], 1_000)
  expect(wakes).toEqual(['t-ok'])
})
