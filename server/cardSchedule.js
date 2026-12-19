import { reviewDaysAfterGap } from '../shared/review.js'
import { shiftDate } from '../shared/studyDays.js'
import { retryMinutes } from '../shared/cards.js'

const retryDelay = retryMinutes * 60 * 1000

// A short retry is an absolute time. Longer intervals follow the learner's
// calendar, including across daylight-saving transitions.
export function scheduleFor({ lastAt, rating, days }, format, now) {
  const today = format.format(now)
  const lastDay = lastAt == null ? null : format.format(lastAt)
  const retryAt = rating === 'again' ? lastAt + retryDelay : null
  const dueDate = retryAt ? format.format(retryAt) : lastDay && shiftDate(lastDay, days)
  const due = retryAt ? retryAt <= now : !dueDate || dueDate <= today
  const gap = rating === 'good' ? (Date.parse(today) - Date.parse(lastDay)) / 86_400_000 : 0
  return { due, dueDate, retryAt, lastDay, nextDays: reviewDaysAfterGap(gap) }
}

export function cardOverview(db, userId, spaceId, format, now) {
  // Content edits reset scheduling but should not undo work already done today.
  const rows = db.prepare(`
    SELECT lastAt,rating,days,coalesce(lastAt,
      (SELECT max(at) FROM memory_reviews WHERE cardId=memory_cards.id)) reviewedAt
    FROM memory_cards WHERE userId=? AND spaceId=?
  `).all(userId, spaceId)
  if (!rows.length) return null
  const today = format.format(now)
  let due = 0, fresh = 0, reviewed = 0, retryAt = null
  for (const row of rows) {
    const timing = scheduleFor(row, format, now)
    if (!timing.lastDay) fresh++
    else if (timing.due) due++
    else if (timing.retryAt && (!retryAt || timing.retryAt < retryAt)) retryAt = timing.retryAt
    if (row.reviewedAt != null && format.format(row.reviewedAt) === today) reviewed++
  }
  return { due, fresh, reviewed, retryAt, now }
}
