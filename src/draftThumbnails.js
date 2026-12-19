import { strokeBounds } from './draftViewport.js'

// Match the page shown when opening a past conversation. The latest answer
// and the full replay journal stay intact, even when a board uses older ink.
export function draftRevision(log, page, turns, selection) {
  const ink = log.filter(event => event.page === page && event.type !== 'page')
  const onPage = turn => turn.board.some(entry => entry.page === page)
  const latest = turns.findLast(onPage)
  if (!latest || selection?.legacy) return { ink }
  const source = turns.find(turn => turn.source === selection?.source && onPage(turn)) ?? latest
  const saved = source.board.find(entry => entry.page === page).count
  if (saved > ink.length || (saved !== ink.length && !selection)) return { ink }
  return {
    ink: saved === ink.length ? ink : ink.slice(0, saved),
    source,
    historical: saved !== ink.length || latest !== source,
  }
}

// Center the ink itself, including sheets written far from the original
// viewport. Eraser paths can cross a lot of unused paper.
export function thumbnailView(strokes, width, height) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
  for (const stroke of strokes) {
    if (stroke.tool === 'eraser') continue
    const box = strokeBounds(stroke)
    if (box.left >= box.right || box.top >= box.bottom) continue
    left = Math.min(left, box.left)
    right = Math.max(right, box.right)
    top = Math.min(top, box.top)
    bottom = Math.max(bottom, box.bottom)
  }
  if (left === Infinity) return
  const scale = Math.min(2, 0.9 * width / (right - left), 0.9 * height / (bottom - top))
  return { left: (left + right - width / scale) / 2, top: (top + bottom - height / scale) / 2, scale }
}
