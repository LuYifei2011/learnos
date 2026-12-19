import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { holidayCalendar } from '../server/holidayCalendar.js'
import { initHolidaySync } from '../server/holidaySync.js'

function annualFile(year) {
  const { years, days } = holidayCalendar()
  return {
    year, papers: [years[year].notice],
    days: Object.entries(days).filter(([date]) => date.startsWith(year + '-'))
      .map(([date, { name, rest }]) => ({ date, name, isOffDay: rest })),
  }
}

test('a Beijing new year sync shares concurrent requests and persists a valid mirror across restarts', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2025-12-31T16:00Z') })
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const calls = t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('/2026.json')) return Response.json(annualFile(2026))
    if (url.startsWith('https://cdn.jsdelivr.net/')) return Response.json({ year: 2027, papers: [], days: [] })
    const next = annualFile(2027)
    // Simulate a forthcoming notice that also announces a December change.
    next.days.unshift({ date: '2026-12-31', name: '元旦', isOffDay: false })
    return Response.json(next)
  })
  const sync = initHolidaySync(db)
  assert.deepEqual(sync.read(), { days: {}, years: {} })
  assert.equal(calls.mock.callCount(), 0)
  await Promise.all([sync.refresh(), sync.refresh()])
  const restarted = initHolidaySync(db)
  await restarted.refresh()
  assert.equal(calls.mock.callCount(), 3)
  const { days, years } = restarted.read()
  assert.equal(years[2026].source, 'jsDelivr')
  assert.equal(years[2027].source, 'GitHub')
  assert.deepEqual(days['2026-12-31'], { name: '元旦', rest: false, noticeYear: 2027 })
  assert.deepEqual(days['2027-02-05'], { name: '春节', rest: true })
  assert.deepEqual(days['2027-02-14'], { name: '春节', rest: false })
})

test('a failed refresh or incomplete calendar cannot replace a previously valid year', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-19T00:00Z') })
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const sync = initHolidaySync(db)
  let invalid = false
  const calls = t.mock.method(globalThis, 'fetch', async url => {
    const file = annualFile(url.endsWith('/2026.json') ? 2026 : 2027)
    if (invalid) {
      if (file.year === 2026) throw new Error('offline')
      if (url.startsWith('https://cdn.jsdelivr.net/')) file.days.push({ ...file.days[0], isOffDay: false })
      else file.days.pop()
    }
    return Response.json(file)
  })
  await sync.refresh()
  const prior = sync.read()
  assert.ok(prior.years[2027])
  invalid = true
  t.mock.timers.tick(86_400_000)
  await sync.refresh()
  assert.equal(calls.mock.callCount(), 6)
  assert.deepEqual(sync.read(), prior)
})
