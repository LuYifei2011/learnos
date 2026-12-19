// Offline fallback transcribed from the annual State Council notices. An
// online year replaces its entire fallback, including dates later withdrawn.
const notices = {
  2026: 'https://www.gov.cn/zhengce/zhengceku/202511/content_7047091.htm',
  2027: 'https://www.gov.cn/zhengce/zhengceku/202611/content_7085102.htm',
}

const days = {}
function holiday(name, start, length, ...workdays) {
  const first = Date.parse(start)
  for (let i = 0; i < length; i++) {
    const date = new Date(first + i * 86_400_000).toISOString().slice(0, 10)
    days[date] = { name, rest: true }
  }
  for (const date of workdays) days[date] = { name, rest: false }
}

holiday('元旦', '2026-01-01', 3, '2026-01-04')
holiday('春节', '2026-02-15', 9, '2026-02-14', '2026-02-28')
holiday('清明节', '2026-04-04', 3)
holiday('劳动节', '2026-05-01', 5, '2026-05-09')
holiday('端午节', '2026-06-19', 3)
holiday('中秋节', '2026-09-25', 3)
holiday('国庆节', '2026-10-01', 7, '2026-09-20', '2026-10-10')

holiday('元旦', '2027-01-01', 3)
holiday('春节', '2027-02-05', 9, '2027-01-31', '2027-02-14')
holiday('清明节', '2027-04-03', 3)
holiday('劳动节', '2027-05-01', 5, '2027-05-08')
holiday('端午节', '2027-06-09', 1)
holiday('中秋节', '2027-09-15', 1)
holiday('国庆节', '2027-10-01', 7, '2027-09-26', '2027-10-09')

export function holidayCalendar(cache = { days: {}, years: {} }) {
  const years = { ...cache.years }
  const merged = {}
  for (const [year, notice] of Object.entries(notices)) {
    if (years[year]) continue
    years[year] = { source: '内置', notice }
    for (const [date, entry] of Object.entries(days)) {
      if (date.startsWith(year)) merged[date] = entry
    }
  }
  return { years, days: { ...merged, ...cache.days } }
}
