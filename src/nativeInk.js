import { pageBounds } from './draftViewport.js'

// PencilKit keeps one origin as the student pans beyond either edge. Web
// strokes are clipped to their own local rectangle, so move the mask and
// the centerline together. Keep the native page and previous events intact.
function shiftInk(stroke, dx) {
  if (!dx) return stroke
  const { points, clip } = stroke
  const shifted = {
    ...stroke,
    points: points.map(([x, ...rest]) => [x + dx, ...rest]),
  }
  if (clip) {
    shifted.clip = {
      ...clip,
      bounds: clip.bounds.map((n, i) => i % 2 === 0 ? n + dx : n),
      // M/L/Q/C start with an opcode followed by x,y pairs. Z has no pairs.
      path: clip.path.map(command => command.map((n, i) => i % 2 ? n + dx : n)),
    }
  }
  return shifted
}

function draftStroke(stroke, left, width) {
  let min = Infinity, max = -Infinity, height = stroke.height
  for (const [x,y] of stroke.points) {
    height = Math.max(height, Math.ceil(y + stroke.size * 2))
    min = Math.min(min, x)
    max = Math.max(max, x)
  }
  // Move only far enough to fit the whole stroke including the pen tip.
  // A stroke crossing both edges can be wider than the original sheet.
  const start = Math.floor(min - stroke.size)
  const end = Math.ceil(max + stroke.size)
  const offset = Math.min(start, Math.max(0, Math.ceil(end - width)))
  return { ...shiftInk(stroke, -offset), height, paperX: left + offset, width: Math.max(width, end - offset) }
}

// Archiving and restoring a translated PencilKit mask can round its edges
// by 0.01 pt. Ignore that drift without losing actual pressure/point changes.
const maskTolerance = 0.010001
function sameRow(a, b, tolerance = 1e-9) {
  return a === b || (a && b && a.length === b.length &&
    a.every((n, i) => n === b[i] || Math.abs(n - b[i]) < tolerance))
}

function sameRows(a, b, tolerance) {
  return a === b || (a && b && a.length === b.length && a.every((row, i) => sameRow(row, b[i], tolerance)))
}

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
  // The first journal stroke may itself be on an extension. Archives made
  // before horizontal panning used the original page rectangle on every stroke.
  const extended = draft && editable && Number.isFinite(tag.left) && Number.isFinite(tag.width)
  // A resize can leave the first few journal strokes unchanged. The latest
  // question archive then has different dimensions from its first stroke.
  const resized = layer === 'question' && editable && Number.isFinite(tag.width) && Number.isFinite(tag.height)
  const width = extended || resized ? tag.width : prior?.width ?? Math.ceil(Math.max(draft ? 768 : 500, bounds.width + 16))
  const height = resized || (extended && Number.isFinite(tag.height)) ? tag.height :
    prior?.height ?? Math.ceil(Math.max(draft ? 1664 : 136, bounds.height + 16))
  const left = extended ? tag.left : prior?.paperX ?? (draft ? bounds.left : 0)
  const top = prior?.paperY ?? (draft ? bounds.top : 0)
  if (width > 8192 || height > (draft ? 10_000_000 : 8192))
    throw new Error('这页笔迹范围过大，请在网页继续书写或添加一页草稿。')
  return {
    previous: extended ? previous.map(s => ({
      ...shiftInk(s, Math.round(s.paperX - left)), paperX: left, width,
    })) : previous,
    backdrop, left, top, count: entries.length,
    request: {
      layer, page, width, height, ...(editable && { id: tag.id }),
      version: [entries.length, last?.at ?? 0, left, top].join('/'),
    },
  }
}

// Project only the editable suffix. Web ink and earlier archived layers are
// already placed by the web renderer. Merely resizing never edits the journal.
export function layoutQuestion(paper, width, height, place) {
  const req = paper.request
  const placements = paper.previous.map(stroke => {
    const t = place(stroke)
    return t ? [t.scale, t.x, t.y] : [1, 0, 0]
  })
  if (req.id && (req.width !== width || req.height !== height ||
    placements.some(([scale, x, y]) => scale !== 1 || x !== 0 || y !== 0))) req.placements = placements
  req.width = width
  req.height = height
}

// A delta refers to the last accepted native drawing, not to every stroke
// in the journal (older web ink can form a separate, locked background).
export function expandNativeEdit(previous, result) {
  const keep = result.append ? previous.length : (result.keep ?? 0)
  if (!Number.isInteger(keep) || keep < 0 || keep > previous.length || !Array.isArray(result.strokes))
    throw new Error('手写数据不完整，请保留当前页面并重试。')
  return keep ? { ...result, strokes: previous.slice(0, keep).concat(result.strokes) } : result
}

// Express a PencilKit change using ordinary LearnOS operations so older clients,
// grading, review and earlier board versions all see the same page history.
export function nativeEvents(paper, result, at) {
  if (!result) return []
  const { previous, left, top, request: { layer, page, width, height } } = paper
  const { id, strokes } = result
  if (!Array.isArray(strokes) || !id) throw new Error('没有收到完整的手写数据。')
  const events = []
  let common = result.append ? previous.length : (result.keep ?? 0)
  for (; common < previous.length && common < strokes.length; common++) {
    const a = previous[common], b = strokes[common]
    if (a.tool !== b.tool || a.size !== b.size || a.color !== b.color ||
        a.clip?.rule !== b.clip?.rule ||
        !sameRow(a.clip?.bounds, b.clip?.bounds, maskTolerance) ||
        !sameRows(a.clip?.path, b.clip?.path, maskTolerance) ||
        !sameRows(a.points, b.points)) break
  }
  // A different PKDrawing may still have an identical sampled outline.
  // Attach the new archive ID to a real operation in that case too.
  if (common && common === previous.length && common === strokes.length) common--
  for (let i = common; i < previous.length; i++) events.push({ layer, page, type: 'undo', at })
  for (const { tool, size, color, points, clip } of strokes.slice(common)) {
    const event = {
      layer, page, type: 'stroke', at, tool, size, color, points, width, height,
      ...(clip && { clip }),
      ...(layer === 'draft' && { paperY: top }),
      ...(tool === 'pen' && { smooth: true }),
    }
    events.push(layer === 'draft' ? draftStroke(event, left, width) : event)
  }
  if (strokes.length) events.at(-1).native = {
    id, count: strokes.length,
    ...(layer === 'draft' && { left, width, height }),
    ...(layer === 'question' && { width, height }),
  }
  return events
}
