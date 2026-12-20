import { placeMark } from '../shared/draftMarks.js'

export function regionBoxes(regions, prefix = '') {
  if (!Array.isArray(regions) || !regions.length || regions.length > 48) return new Map()
  const boxes = new Map()
  for (const [index, box] of regions.entries()) {
    if (
      Array.isArray(box) &&
      box.length === 6 &&
      box.every(Number.isFinite) &&
      box[4] >= box[0] &&
      box[4] < box[2] &&
      box[5] >= box[1] &&
      box[5] < box[3]
    )
      boxes.set(prefix + 'R' + (index + 1), box)
  }
  return boxes
}

export function draftMaps(captures, pages) {
  const maps = new Map()
  for (const { layer, page, at, final, draftMap } of captures) {
    if (layer !== 'draft' || !final || at === undefined || pages.get('draft/' + page) !== at) continue
    const boxes = regionBoxes(draftMap?.regions)
    if (boxes.size) maps.set(page, boxes)
  }
  return maps
}

function target(boxes, ids) {
  if (!ids.length || ids.length > 3 || ids.some((id) => !boxes.has(id))) return
  const [first, ...rest] = ids.map((id) => boxes.get(id)).sort((a, b) => a[0] - b[0])
  let [left, top, right, bottom] = first
  for (const [x1, y1, x2, y2] of rest) {
    const gap = Math.max(bottom - top, y2 - y1)
    if (x1 - right > gap || Math.max(top - y2, y1 - bottom) > gap / 4) return
    top = Math.min(top, y1)
    right = Math.max(right, x2)
    bottom = Math.max(bottom, y2)
  }
  return [left, top, right, bottom, ...boxes.get(ids[0]).slice(4)]
}

export function projectAnnotations(raw, maps) {
  const marks = []
  if (!Array.isArray(raw)) return marks
  for (const a of raw.slice(0, 96)) {
    const boxes = maps.get(a?.page)
    if (!boxes || !['circle', 'line', 'arrow', 'note'].includes(a.type)) continue
    if (typeof a.text !== 'string' || !a.text.trim()) continue
    if (marks.filter((m) => m.page === a.page).length >= 6) continue
    const ids = Array.isArray(a.region) ? a.region : [a.region]
    const box = target(boxes, ids)
    if (!box) continue
    marks.push({
      page: a.page,
      region: ids.join(','),
      type: a.type,
      text: a.text.trim().slice(0, 180),
      ...placeMark(a.type, box),
    })
  }
  return marks.sort((a, b) => a.page - b.page)
}
