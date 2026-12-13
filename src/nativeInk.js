import { pageBounds } from './draftViewport.js'

// Archive IDs tie editable PencilKit layers to a precise journal revision.
// A subsequent web edit, even an undo, invalidates that relationship.
export function nativePaper(log, strokes, layer, page, flatten = false) {
  const entries = log.filter(e => e.page === page && e.type !== 'page')
  const last = entries.at(-1)
  const tag = !flatten && last?.native
  const editable = typeof tag?.id === 'string' && Number.isInteger(tag.count) &&
    tag.count > 0 && tag.count <= strokes.length
  const previous = editable ? strokes.slice(-tag.count) : []
  const backdrop = strokes.slice(0, strokes.length - previous.length)
  const prior = previous[0]
  const draft = layer === 'draft'
  const bounds = pageBounds(backdrop, page)
  const width = prior?.width ?? Math.ceil(Math.max(draft ? 768 : 500, bounds.width + 16))
  const height = prior?.height ?? Math.ceil(Math.max(draft ? 1664 : 136, bounds.height + 16))
  const left = prior?.paperX ?? (draft ? bounds.left : 0)
  const top = prior?.paperY ?? (draft ? bounds.top : 0)
  if (width > 8192 || height > 8192)
    throw new Error('这页笔迹范围过大，请在网页继续书写或添加一页草稿。')
  return {
    previous, backdrop, left, top, count: entries.length,
    request: {
      layer, page, width, height, ...(editable && { id: tag.id }),
      version: [entries.length, last?.at ?? 0, left, top].join('/'),
    },
  }
}

// Express a PencilKit change using ordinary LearnOS operations so older clients,
// grading, review and earlier board versions all see the same page history.
export function nativeEvents(paper, result, at) {
  if (!result) return []
  const { previous, left, top, request: { layer, page, width, height } } = paper
  const { id, strokes } = result
  if (!Array.isArray(strokes) || !id) throw new Error('没有收到完整的手写数据。')
  const events = []
  let common = result.append ? previous.length : 0
  for (; common < previous.length && common < strokes.length; common++) {
    const a = previous[common], b = strokes[common]
    if (a.tool !== b.tool || a.size !== b.size || a.color !== b.color ||
        a.clip?.rule !== b.clip?.rule ||
        JSON.stringify(a.clip?.bounds) !== JSON.stringify(b.clip?.bounds) ||
        JSON.stringify(a.clip?.path) !== JSON.stringify(b.clip?.path) ||
        JSON.stringify(a.points) !== JSON.stringify(b.points)) break
  }
  // A different PKDrawing may still have an identical sampled outline.
  // Attach the new archive ID to a real operation in that case too.
  if (common && common === previous.length && common === strokes.length) common--
  for (let i = common; i < previous.length; i++) events.push({ layer, page, type: 'undo', at })
  for (const { tool, size, color, points, clip } of strokes.slice(common)) {
    events.push({
      layer, page, type: 'stroke', at, tool, size, color, points, width, height,
      ...(clip && { clip }),
      ...(layer === 'draft' && { paperX: left, paperY: top }),
      ...(tool === 'pen' && { smooth: true }),
    })
  }
  if (strokes.length) events.at(-1).native = { id, count: strokes.length }
  return events
}
