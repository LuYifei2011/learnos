import { draftBook, historyAt } from './ink.js'

export const maxWorksheetCount = 20

export function hasInk(state, events, partsOnly = false) {
  const pages = new Map()
  const { order } = draftBook(events)
  for (const event of events) {
    if (partsOnly && event.layer !== 'blank') continue
    if (event.layer === 'draft' && !order.includes(event.page)) continue
    if (event.layer === 'blank' && !state.handwritten?.includes(event.page)) continue
    const key = event.layer + '/' + event.page
    if (!pages.has(key)) pages.set(key, [])
    pages.get(key).push(event)
  }
  for (const ink of pages.values()) {
    if (historyAt(ink, ink[0].page).strokes.some((s) => s.tool !== 'eraser')) return true
  }
  return false
}

export function missingChoice(mode, answer) {
  return (mode === 'single' || mode === 'multiple') && !answer.length
}

export function hasAnswer(state, events = [], partsOnly = false) {
  const entries = Array.isArray(state.answer) ? state.answer : [state.answer]
  return (
    entries.some((s, i) => !state.handwritten?.includes(i + 1) && String(s ?? '').trim()) ||
    (!partsOnly && Object.keys(state.values).length > 0) ||
    hasInk(state, events, partsOnly)
  )
}

export function needsReview({ result, uncertain, excluded }) {
  return !excluded && !!result && !result.skipped && (
    result.correct === false || result.mastery === 'review' || !!uncertain || !!result.assisted
  )
}
