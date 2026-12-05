// A board belongs to a page at a particular point in the student's ink
// journal. Keep that binding when reopening a conversation or regrading.
export function boardTurns(result, chat = []) {
  const turns = chat
    .filter((p) => p.board?.length)
    .map((p) => ({
      source: p.requestId,
      at: p.at,
      board: p.board,
      replaceBoard: p.replaceBoard,
    }))
  if (result?.board?.length) {
    turns.push({ source: 'grade', at: result.boardAt, board: result.board, replaceBoard: true })
  }
  return turns.sort((a, b) => a.at - b.at)
}

export function boardEntries(turns, page, count, source) {
  const entries = []
  for (const turn of turns) {
    const additions = turn.board.filter((e) => e.page === page && e.count === count)
    if (additions.length && turn.replaceBoard) entries.length = 0
    for (const e of additions) entries.push({ ...e, source: turn.source })
    if (turn.source === source) break
  }
  return entries
}
