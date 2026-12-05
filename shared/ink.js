export function historyAt(events, page, count = events.length) {
  const done = [],
    undone = []
  for (let i = 0; i < count; i++) {
    const event = events[i]
    if (event.page !== page) continue
    switch (event.type) {
      case 'undo':
        if (done.length) undone.push(done.pop())
        break
      case 'redo':
        if (undone.length) done.push(undone.pop())
        break
      case 'stroke':
      case 'clear':
        done.push(event)
        undone.length = 0
    }
  }
  const lastClear = done.findLastIndex((e) => e.type === 'clear')
  return { strokes: done.slice(lastClear + 1), canUndo: !!done.length, canRedo: !!undone.length }
}
