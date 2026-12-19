// A quick retry after revealing the answer must not replace the first
// self-assessment of the day. Use the subject and topic at review time.
export function recallHistory(db, userId, spaceId, format, since = 0) {
  const rows = db.prepare(`
    SELECT r.cardId, r.at, r.subject, r.topic, r.rating
    FROM memory_cards c JOIN memory_reviews r ON r.cardId=c.id
    WHERE c.userId=? AND c.spaceId=? AND r.at>=? ORDER BY r.at, r.rowid
  `).iterate(userId, spaceId, since)
  const last = new Map()
  const history = []
  for (const row of rows) {
    const date = format.format(row.at)
    if (last.get(row.cardId) === date) continue
    last.set(row.cardId, date)
    history.push({ ...row, date })
  }
  return history
}
