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
      case 'transform':
      case 'stroke':
      case 'clear':
        if (event.type === 'clear' && event.reset && event.layer === 'draft') done.length = 0
        else done.push(event)
        undone.length = 0
    }
  }
  const lastClear = done.findLastIndex((e) => e.type === 'clear')
  let strokes = []
  for (let i = lastClear + 1; i < done.length; i++) {
    const e = done[i]
    if (e.type === 'stroke') strokes.push(e)
    else if (e.type === 'transform' && e.strokes) {
      const replaced = new Set(e.indices)
      if (!e.duplicate) strokes = strokes.filter((_, j) => !replaced.has(j))
      strokes.push(...e.strokes)
    }
  }
  return { strokes, canUndo: !!done.length, canRedo: !!undone.length }
}

// Page numbers in the journal are stable slots. Only their presentation
// changes, so a reorder never rewrites a PencilKit archive or a tutor turn.
export const maxDraftPages = 8

export function validOrder(order) {
  return Array.isArray(order) && order.length > 0 && order.length <= maxDraftPages &&
    order.every(p => Number.isInteger(p) && p >= 1 && p <= maxDraftPages) && new Set(order).size === order.length
}

export function draftBook(events, count = events.length) {
  let order = [1], arranged = false
  const removed = []
  for (let i = 0; i < count; i++) {
    const e = events[i]
    if (e.layer !== 'draft') continue
    if (e.type === 'page' && validOrder(e.order)) {
      arranged = true
      for (const page of order) {
        if (!e.order.includes(page)) removed.push({ page, index: order.indexOf(page) })
      }
      order = e.order.slice()
    } else if (!arranged) {
      while (order.length < Math.min(maxDraftPages, e.page)) order.push(order.length + 1)
    } else if (!order.includes(e.page)) {
      // An older writer can still add a sheet without sending an order.
      order.push(e.page)
    }
    if (removed.length) {
      for (let j = removed.length - 1; j >= 0; j--) {
        if (order.includes(removed[j].page)) removed.splice(j, 1)
      }
    }
  }
  return { order, removed, arranged }
}

export function pageLabel(order, page) {
  const index = order.indexOf(page)
  return index < 0 ? '已删除的草稿页' : '第 ' + (index + 1) + ' 页'
}
