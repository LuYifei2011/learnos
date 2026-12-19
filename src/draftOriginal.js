import { historyAt } from '../shared/ink.js'

// A question can outlive a page, its order, and even reuse of its slot.
// Rebuild only the prefix the learner actually shared.
export function originalStrokes(events, selection) {
  const { page, count, at } = selection
  if (!Number.isSafeInteger(count) || count < 1) return null
  const edits = []
  for (const e of events) {
    if (e.layer !== 'draft' || e.page !== page || e.type === 'page') continue
    edits.push(e)
    if (edits.length === count) return e.at === at ? historyAt(edits, page).strokes : null
  }
  return null
}

export function selectionView(region, width, height) {
  const scale = Math.min(8, width / (region.width * 1.4 + 24), height / (region.height * 1.4 + 24))
  if (!scale) return { left: 0, top: 0, scale: 1 }
  return {
    left: region.left + (region.width - width / scale) / 2,
    top: region.top + (region.height - height / scale) / 2,
    scale,
  }
}
