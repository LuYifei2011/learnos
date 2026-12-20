import { shiftDate } from '../shared/studyDays.js'

// Compare local calendar days so late-night lessons still appear tomorrow.
// A retest that has already started stays available across time zone changes.
export function lessonTiming(row, format, today) {
  const dueDate = row.stage === 'summary' || row.stage === 'retest'
    ? shiftDate(format.format(row.completedAt), 1) : null
  return { dueDate, due: row.stage === 'retest' || (dueDate !== null && dueDate <= today) }
}

export function lessonOverview(db, userId, spaceId, format, today) {
  const rows = db.prepare(`SELECT id,topic,subject,stage,completedAt,updatedAt FROM lessons
    WHERE userId=? AND spaceId=? AND stage!='result' ORDER BY updatedAt DESC`)
  let due = 0, active = 0, next, nextDate
  for (const row of rows.iterate(userId, spaceId)) {
    const timing = lessonTiming(row, format, today)
    if (timing.due) {
      if (!due) next = row
      due++
    } else if (!timing.dueDate) {
      next ??= row
      active++
    } else if (!nextDate || timing.dueDate < nextDate) nextDate = timing.dueDate
  }
  return next || nextDate ? { due, active, next, nextDate } : null
}
