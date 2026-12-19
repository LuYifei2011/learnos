// The device's local calendar date has already been resolved by the server.
export function isWeekend(date) {
  const day = new Date(date).getUTCDay()
  return day === 0 || day === 6
}

export function isRestDay(date, overrides, holidays) {
  if (overrides?.[date]) return overrides[date] === 'rest'
  return holidays[date]?.rest ?? isWeekend(date)
}

export function dailyMinutes(settings, date, holidays) {
  return isRestDay(date, settings.dayOverrides, holidays) ? settings.weekendMinutes ?? settings.minutes : settings.minutes
}
