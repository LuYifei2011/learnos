import { historyAt, maxDraftPages } from '../shared/ink.js'

export function newSlot(book) {
  const slots = Array.from({ length: maxDraftPages }, (_, i) => i + 1)
  return slots.find(p => !book.order.includes(p) && !book.removed.some(r => r.page === p)) ?? book.removed[0]?.page
}

// The same data can appear on two pages. Never reuse a checkpoint ID for a
// different archive, even if a previously deleted slot is being recycled.
export function archiveId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = 64 | (bytes[6] & 15)
  bytes[8] = 128 | (bytes[8] & 63)
  return Array.from(bytes, (n,i) => ([4,6,8,10].includes(i) ? '-' : '') + n.toString(16).padStart(2,'0')).join('')
}

export function pageChange(log, book, active, command, source, index, drawings, at = Date.now()) {
  const order = book.order.slice()
  const changes = []
  const from = order.indexOf(source)
  let page = active, edit
  if (command === 'restore') {
    const last = book.removed.at(-1)
    if (!last) return
    page = last.page
    order.splice(last.index, 0, page)
  } else if (from < 0) return
  else if (command === 'move') {
    if (from === index || index < 0 || index >= order.length) return
    order.splice(from, 1)
    order.splice(index, 0, source)
  } else if (command === 'delete') {
    if (order.length === 1) return
    order.splice(from, 1)
    if (source === active) page = order[Math.min(from, order.length - 1)]
  } else {
    page = newSlot(book)
    if (!page) return
    order.splice(index, 0, page)
    if (book.removed.some(r => r.page === page))
      changes.push({ layer: 'draft', type: 'clear', reset: true, page, at })
    if (command === 'duplicate') {
      const { strokes } = historyAt(log, source)
      for (const stroke of strokes) {
        const { native, ...copy } = stroke
        changes.push({ ...copy, page, at })
      }
      const tag = log.findLast(e => e.page === source && e.type !== 'page')?.native
      const drawing = drawings?.['draft/' + source]
      if (tag && drawing && tag.id === drawing.id && strokes.length) {
        const id = archiveId()
        changes.at(-1).native = { ...tag, id }
        edit = { key: 'draft/' + page, drawing: { ...drawing, id } }
      }
    }
  }
  changes.push({ type: 'page', layer: 'draft', at, page, order })
  return { changes, edit, page }
}
