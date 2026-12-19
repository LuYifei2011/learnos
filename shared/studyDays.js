// The device's local calendar date has already been resolved by the server.
export function shiftDate(date, days) {
  return new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10)
}

export function weekStart(date) {
  return shiftDate(date, 1 - (new Date(date).getUTCDay() || 7))
}

export function isWeekend(date) {
  const day = new Date(date).getUTCDay()
  return day === 0 || day === 6
}

export function isRestDay(date, overrides, holidays) {
  if (overrides?.[date]) return overrides[date] === 'rest'
  return holidays[date]?.rest ?? isWeekend(date)
}

export function scheduleForDate(settings, date) {
  return settings.weekOverrides?.[weekStart(date)] ?? settings
}

export function dailyMinutes(settings, date, holidays) {
  const { minutes, weekendMinutes } = scheduleForDate(settings, date)
  return isRestDay(date, settings.dayOverrides, holidays) ? weekendMinutes ?? minutes : minutes
}
