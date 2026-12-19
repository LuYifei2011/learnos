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

// Keep older boards useful without treating every red strike as a root cause.
export function boardStages(entries) {
  const stages = [{ id: 'original', label: '原稿', entries: [] }]
  const roots = entries.filter((e) => e.role === 'root' || (!e.role && e.tone === 'red' && e.type === 'circle'))
  const steps = entries.filter((e) =>
    e.role ? ['root', 'consequence', 'reasoning'].includes(e.role) : e.tone === 'red' || e.type === 'connect'
  )
  if (roots.length && roots.length < entries.length) stages.push({ id: 'root', label: '错因', entries: roots })
  if (steps.length > roots.length && steps.length < entries.length)
    stages.push({ id: 'steps', label: '推导', entries: steps })
  stages.push({ id: 'full', label: '完整板书', entries })
  return stages
}
