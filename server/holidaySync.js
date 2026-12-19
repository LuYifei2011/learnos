import { holidayCalendar } from './holidayCalendar.js'

const sources = [
  ['jsDelivr', 'https://cdn.jsdelivr.net/gh/NateScarlet/holiday-cn@master/'],
  ['GitHub', 'https://raw.githubusercontent.com/NateScarlet/holiday-cn/master/'],
]
const beijing = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
})
const holidays = ['元旦', '春节', '清明', '劳动节', '端午', '中秋', '国庆']

function calendar(data, year) {
  if (data?.year !== year || !Array.isArray(data.days) || !Array.isArray(data.papers)) return
  const notice = data.papers.find(url => typeof url === 'string' &&
    /^https:\/\/www\.gov\.cn\/zhengce\/(?:zhengceku|content)\/\d{6}\/content_\d+\.htm$/.test(url))
  if (!notice) return
  const days = {}
  const names = []
  for (const { date, name, isOffDay } of data.days) {
    // A New Year's break can start in December of the preceding year.
    if (typeof date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(date) || date < (year - 1) + '-12-01' ||
        date > year + '-12-31' || new Date(date).toISOString().slice(0, 10) !== date || days[date] ||
        typeof name !== 'string' || !name.trim() || name.length > 40 || typeof isOffDay !== 'boolean') return
    days[date] = { name: name.trim(), rest: isOffDay }
    if (isOffDay && date.startsWith(String(year))) names.push(name)
  }
  // The upstream publishes empty placeholders before the annual notice.
  // Mid-Autumn and National Day can be listed under a combined name.
  if (names.length < 15 || !data.days.some(day => !day.isOffDay)) return
  if (!holidays.every(holiday => names.some(name => name.includes(holiday)))) return
  if (!['01-01', '05-01', '10-01'].every(suffix => days[year + '-' + suffix]?.rest)) return
  return { notice, days }
}

async function download(base, year) {
  const response = await fetch(base + year + '.json', { redirect: 'error', signal: AbortSignal.timeout(8000) })
  if (!response.ok) {
    await response.body?.cancel()
    return
  }
  const chunks = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.byteLength
    if (size > 64 * 1024) return
    chunks.push(chunk)
  }
  return calendar(JSON.parse(Buffer.concat(chunks).toString()), year)
}

export function initHolidaySync(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS holiday_calendars (
    year INTEGER PRIMARY KEY, days TEXT NOT NULL, source TEXT NOT NULL, updatedAt INTEGER NOT NULL, notice TEXT NOT NULL
  )`)
  const all = db.prepare('SELECT * FROM holiday_calendars ORDER BY year')
  const find = db.prepare('SELECT updatedAt,days,notice FROM holiday_calendars WHERE year=?')
  const save = db.prepare('INSERT OR REPLACE INTO holiday_calendars(year,days,source,updatedAt,notice) VALUES(?,?,?,?,?)')

  function read() {
    const days = {}, years = {}
    for (const row of all.iterate()) {
      const { year, source, updatedAt, notice } = row
      years[year] = { source, updatedAt, notice }
      for (const [date, entry] of Object.entries(JSON.parse(row.days))) {
        // A December adjustment may belong to the following year's notice.
        days[date] = date.startsWith(String(year)) ? entry : { ...entry, noticeYear: year }
      }
    }
    return { days, years }
  }

  async function update(year, today) {
    const old = find.get(year)
    if (old && beijing.format(old.updatedAt) === today) return
    // A truncated file can still contain all seven holiday names. Never
    // shorten a previously known year on the basis of the same notice.
    const fallback = holidayCalendar()
    const notice = old?.notice ?? fallback.years[year]?.notice
    const known = old ? Object.keys(JSON.parse(old.days)) : Object.keys(fallback.days).filter(d => d.startsWith(String(year)))
    for (const [source, base] of sources) {
      try {
        const next = await download(base, year)
        if (!next || (notice === next.notice && Object.keys(next.days).length < known.length)) continue
        save.run(year, JSON.stringify(next.days), source, Date.now(), next.notice)
        return
      } catch {
        // Try the mirror. A failed refresh must leave the last good year intact.
      }
    }
  }

  let pending
  function refresh() {
    if (!pending) {
      const today = beijing.format(Date.now())
      const year = Number(today.slice(0, 4))
      pending = Promise.allSettled([update(year, today), update(year + 1, today)]).finally(() => { pending = null })
    }
    return pending
  }
  return { read, refresh }
}
