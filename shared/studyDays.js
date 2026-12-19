// The server already converted the instant to a local YYYY-MM-DD. Read that
// calendar date in UTC so another device or the NAS cannot shift the weekday.
export function isRestDay(date, swappedDates = []) {
  const day = new Date(date).getUTCDay()
  return (day === 0 || day === 6) !== swappedDates.includes(date)
}

export function dailyMinutes(settings, date) {
  return isRestDay(date, settings.swappedDates) ? settings.weekendMinutes ?? settings.minutes : settings.minutes
}
