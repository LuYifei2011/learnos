import { localMatrix, transformedLines } from './selectionTransform.js'
import { historyAt } from '../shared/ink.js'
import { archiveId, pageChange } from './draftBook.js'
import { pageBounds, strokeBounds } from './draftViewport.js'
import { nativeEvents, nativePaper } from './nativeInk.js'

function contains(path, x, y) {
  let inside = false
  let a = path.at(-1)
  for (const b of path) {
    if ((a.y > y) !== (b.y > y) && x < a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y)) inside = !inside
    a = b
  }
  return inside
}

// Select whole strokes, in drawing order. A long stroke crossing the lasso
// briefly should not bring an unrelated line into the copy.
export function lassoIndices(strokes, path) {
  if (path.length < 3) return []
  const selected = []
  strokes.forEach((s, i) => {
    if (s.tool !== 'pen' && s.tool !== 'marker') return
    const b = strokeBounds(s)
    let hits = 0, samples = 0
    const step = Math.max(1, Math.ceil(s.points.length / 64))
    for (let k = 0; k < s.points.length; k += step) {
      const x = s.points[k][0] + (s.paperX ?? 0), y = s.points[k][1] + (s.paperY ?? 0)
      if (x < b.left || x > b.right || y < b.top || y > b.bottom) continue
      samples++
      if (contains(path, x, y)) hits++
    }
    if (hits && hits * 2 >= samples) selected.push(i)
  })
  return selected
}

export function destination(log, book, page, target, at) {
  if (!target) {
    const change = pageChange(log, book, page, 'insert', page, book.order.indexOf(page) + 1, null, at)
    if (change) return change
  } else if (book.order.includes(target)) {
    return { page: target, changes: [{ type: 'page', layer: 'draft', page: target, at }] }
  }
  throw new Error('没有可用的草稿页，请先整理页面。')
}

export async function pasteInk({ log, book, page, drawings, bridge, indices, target }, at = Date.now()) {
  if (target === page || !indices.length) throw new Error('请圈选笔迹并选择另一页。')
  const { page: dest, changes } = destination(log, book, page, target, at)
  const nav = changes.pop()
  const current = target ? historyAt(log, dest).strokes : []
  const source = historyAt(log, page).strokes
  const selected = indices.map(i => source[i])
  const box = pageBounds(selected, page)
  const bounds = pageBounds(current, dest)
  const paper = nativePaper(target ? log : [], current, 'draft', dest)
  const left = paper.left, top = paper.top
  const dx = Math.round(left + 16 - box.left)
  const dy = Math.round(Math.max(top, bounds.top + bounds.height) + 16 - box.top)
  const from = drawings?.['draft/' + page]
  const key = 'draft/' + dest
  const tag = log.findLast(e => e.page === page && e.type !== 'page')?.native
  const first = source.length - (tag?.count ?? 0)
  let edit
  if (bridge && from && from.id === tag?.id && indices.every(i => i >= first)) {
    if (!paper.previous.length) {
      paper.request.height = Math.min(8192, Math.max(paper.request.height, Math.ceil(box.top + dy + box.height - top + 24)))
      paper.request.width = Math.min(8192, Math.max(paper.request.width, Math.ceil(box.width + 32)))
    }
    const { width, height, id: priorId } = paper.request
    if (!globalThis.learnOSLongDraft && box.height + box.top + dy > top + height)
      throw new Error('目标页下方空间不足，请选择空白页或新建一页。')
    const id = archiveId()
    const result = await bridge.postMessage({
      action: 'transfer', token: id, indices: indices.map(i => i - first),
      source: from.data, count: tag.count, prior: paper.previous.length,
      ...(priorId && { target: drawings[key]?.data }),
      dx: from.left + dx - left, dy: from.top + dy - top, width, height,
    })
    if (!result?.data || result.strokes?.length !== indices.length) throw new Error('未能复制完整笔迹，请重试。')
    const strokes = paper.previous.concat(result.strokes)
    changes.push(...nativeEvents(paper, { id, append: true, strokes }, at))
    edit = { key, drawing: { id, left, top, width, height, data: result.data } }
  } else {
    if (paper.previous.length) throw new Error('为保留目标页的原生笔迹，请把这组选区复制到空白页，或在新版 iPad 客户端复制原生笔迹。')
    // Web erasers are separate operations. Restrict their effect to the
    // copied area so a long erase gesture cannot damage earlier target ink.
    const selectedSet = new Set(indices)
    for (let i = indices[0]; i < source.length; i++) {
      const { native, ...copy } = source[i]
      const x = copy.paperX ?? 0, y = copy.paperY ?? 0
      if (copy.tool === 'eraser') {
        const b = strokeBounds(copy)
        const l = box.left - x, t = box.top - y, r = l + box.width, bottom = t + box.height
        if (b.left > r + x || b.right < box.left || b.top > bottom + y || b.bottom < box.top) continue
        copy.clip = { bounds: [l,t,r,bottom], rule: 'nonzero',
          path: [['M',l,t],['L',r,t],['L',r,bottom],['L',l,bottom],['Z']] }
      } else if (!selectedSet.has(i)) continue
      changes.push({ ...copy, page: dest, at, paperX: x + dx, paperY: y + dy })
    }
  }
  changes.push({ ...nav, transfer: true })
  return { changes, edit }
}

export async function transformInk({ log, page, drawings, bridge, indices, matrix, duplicate }, at = Date.now()) {
  const strokes = historyAt(log, page).strokes
  const key = 'draft/' + page
  const drawing = drawings?.[key]
  const tag = log.findLast(e => e.page === page && e.type !== 'page')?.native
  const first = strokes.length - (tag?.count ?? 0)
  const lines = transformedLines(strokes, indices, matrix)
  const bounds = pageBounds(lines, page)
  const nav = { layer: 'draft', type: 'page', page, transfer: true, at,
    reveal: [bounds.left, bounds.top, bounds.width, bounds.height] }
  if (drawing && tag?.id === drawing.id) {
    if (!bridge || indices.some(i => i < first))
      throw new Error('请在新版 iPad 客户端中只圈选原生笔迹，底图不参与变换。')
    const paper = nativePaper(log, strokes, 'draft', page)
    const { left, top, request: { width, height } } = paper
    if (bounds.top + 8 < top || bounds.left + 8 < left - 32768 || bounds.left + bounds.width > left + width + 32768)
      throw new Error('选区超出纸面，请向内移动后再试。')
    const id = archiveId()
    const result = await bridge.postMessage({
      action: 'transform', token: id, source: drawing.data, count: tag.count, prior: 0,
      indices: indices.map(i => i - first), matrix: localMatrix(matrix, left, top),
      width, height, dx: 0, dy: 0, duplicate,
    })
    if (!result?.data || result.strokes?.length !== tag.count + (duplicate ? indices.length : 0))
      throw new Error('未收到完整笔迹，已保留原稿。')
    const changes = nativeEvents(paper, { id, strokes: result.strokes }, at)
    return { changes: [...changes, nav], edit: { key, drawing: { ...drawing, id, data: result.data } } }
  }
  const event = { layer: 'draft', type: 'transform', page, at, indices, duplicate,
    strokes: lines.map(s => ({ ...s, at })) }
  return { changes: [event, nav] }
}
