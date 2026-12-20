import { excerptImage, prepareExcerpts } from './excerpts'
import { toCanvas } from 'html-to-image'
import { questionZoom } from './questionZoom'
import { questionPlacement } from './questionInk'
import { draftBook, historyAt } from '../shared/ink.js'
import { placeMark } from '../shared/draftMarks.js'
import { inkRegions, labelRegions, regionTarget } from './inkRegions'
import { captureBounds, pageBounds } from './draftViewport'
import { drawPen } from './pen'

export { historyAt, pageBounds }

// Save the same pen color regardless of theme. Replays and snapshots project
// it onto the current paper so even older strokes remain legible.
export const inkPalette = {
  '#273149': { label: '墨黑', dark: '#e5eaf5' },
  '#315cf5': { label: '蓝色', dark: '#89a6ff' },
  '#e14347': { label: '红色', dark: '#ff828d' },
  '#15946e': { label: '绿色', dark: '#5edab1' },
  '#ffc412': { label: '黄色', dark: '#ffd34e' },
  '#9046ce': { label: '紫色', dark: '#ca9cff' },
}

export function inkColor(color, dark) {
  return dark ? (inkPalette[color.toLowerCase()]?.dark ?? color) : color
}

export function drawStroke(ctx, event, scale, dark, until = Infinity, placement, view, live) {
  const { points, size, color, tool } = event
  if (!points.length) return
  if (event.cuts?.length) {
    // Erase just the transformed ink, never the marks beneath its new position.
    const layer = buffer(ctx.canvas.width, ctx.canvas.height)
    const temp = layer.getContext('2d')
    const { cuts, ...line } = event
    drawStroke(temp, line, scale, dark, until, placement, view)
    const origin = { left: (view?.left ?? 0) - line.paperX, top: (view?.top ?? 0) - line.paperY }
    for (const cut of cuts) drawStroke(temp, cut, scale, dark, Infinity, undefined, origin)
    ctx.drawImage(layer, 0, 0)
    layer.width = 0
    return
  }
  ctx.save()
  ctx.scale(scale, scale)
  ctx.translate((event.paperX ?? 0) - (view?.left ?? 0), (event.paperY ?? 0) - (view?.top ?? 0))
  if (tool === 'excerpt') {
    const image = excerptImage(event.excerpt)
    if (image) ctx.drawImage(image, 0, 0, event.width, event.height)
    ctx.restore()
    return
  }
  if (placement) {
    ctx.translate(placement.x, placement.y)
    ctx.scale(placement.scale, placement.scale)
  }
  // Pointer capture can continue outside the original sheet. Those invisible
  // segments should stay hidden if the writing area gets larger.
  ctx.beginPath()
  ctx.rect(0, 0, event.width, event.height)
  ctx.clip()
  // PencilKit's bitmap eraser clips only the affected stroke. Reapply the
  // mask even during partial replay, leaving earlier ink underneath intact.
  if (event.clip) {
    ctx.beginPath()
    for (const [op, a, b, c, d, e, f] of event.clip.path) {
      switch (op) {
        case 'M': ctx.moveTo(a, b); break
        case 'L': ctx.lineTo(a, b); break
        case 'Q': ctx.quadraticCurveTo(a, b, c, d); break
        case 'C': ctx.bezierCurveTo(a, b, c, d, e, f); break
        case 'Z': ctx.closePath(); break
      }
    }
    ctx.clip(event.clip.rule)
  }
  ctx.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over'
  ctx.globalAlpha = tool === 'marker' ? 0.34 : 1
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.strokeStyle = inkColor(color, dark)
  if (event.smooth && tool === 'pen') {
    drawPen(ctx, event, until, live)
    ctx.restore()
    return
  }
  const thickness = (p) => (tool === 'pen' ? size * (0.45 + 1.1 * p) : size)
  ctx.lineWidth = thickness(points[0][2])
  ctx.beginPath()
  ctx.moveTo(points[0][0], points[0][1])
  // A nonzero segment gives taps in punctuation and equations a round dot.
  ctx.lineTo(points[0][0] + 0.01, points[0][1])
  for (let i = 1; i < points.length && points[i][3] <= until; i++) {
    const [x, y, pressure] = points[i]
    const nextWidth = thickness(pressure)
    if (Math.abs(nextWidth - ctx.lineWidth) > 0.12) {
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(points[i - 1][0], points[i - 1][1])
      ctx.lineWidth = nextWidth
    }
    ctx.lineTo(x, y)
  }
  ctx.stroke()
  ctx.restore()
}

export function buffer(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return canvas
}

// Older marks carried estimated image coordinates. Only snap vertically
// when a single nearby ink group matches. Never rewrite the saved result.
export function resolveLegacyMarks(marks, events, page) {
  if (marks.every((m) => m.region)) return marks
  const view = pageBounds(events, page)
  const { width, height } = view
  const scale = Math.min(2, 1536 / Math.max(width + 12, height + 12))
  const board = buffer(width * scale, height * scale)
  const ctx = board.getContext('2d')
  for (const stroke of historyAt(events, page).strokes) drawStroke(ctx, stroke, scale, false, Infinity, undefined, view)
  const boxes = inkRegions(ctx.getImageData(0, 0, board.width, board.height))
  return marks.map((m) => {
    if (m.region) return m
    const x = m.type === 'arrow' ? m.x2 : (m.x1 + m.x2) / 2
    const y = m.type === 'arrow' ? m.y2 : (m.y1 + m.y2) / 2
    const options = []
    for (const b of boxes) {
      const left = view.left + b.x1 / scale,
        top = view.top + b.y1 / scale,
        right = view.left + b.x2 / scale,
        bottom = view.top + b.y2 / scale
      if (!(left <= x && x <= right)) continue
      const span = Math.abs(m.x2 - m.x1)
      if (m.type === 'circle' && (span > 2.5 * (right - left) || span < (right - left) / 2)) continue
      const distance = Math.max(0, top - y, y - bottom)
      if (distance <= Math.min(80, 2.5 * (bottom - top))) options.push({ box: b, distance })
    }
    options.sort((a, b) => a.distance - b.distance)
    const [nearest, second] = options
    if (!nearest || (second && second.distance < nearest.distance + 12))
      return { page, text: m.text, type: 'unplaced' }
    return { ...m, ...placeMark(m.type, regionTarget(nearest.box, scale, (x - view.left) * scale, view)) }
  })
}

export function visibleInk(ctx) {
  const { data } = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height)
  // WebKit can leave almost transparent antialiasing pixels behind after erasure.
  for (let i = 3; i < data.length; i += 4) if (data[i] > 8) return true
  return false
}

export async function sketchImage(events) {
  const { strokes } = historyAt(events, 1)
  const view = pageBounds(strokes, 1)
  // pageBounds includes an 8-unit margin on the left and top of draft ink.
  const width = view.width + 8
  const height = view.height + 8
  const scale = Math.min(2, 1536 / Math.max(width, height))
  const canvas = buffer(width * scale, height * scale)
  try {
    const ctx = canvas.getContext('2d')
    for (const stroke of strokes) drawStroke(ctx, stroke, scale, false, Infinity, undefined, view)
    if (!visibleInk(ctx)) throw new Error('画布上没有可见笔迹，请先画几笔。')
    ctx.globalCompositeOperation = 'destination-over'
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!png) throw new Error('无法生成速绘图片，请重试。')
    return png
  } finally {
    canvas.width = 0
  }
}

export async function questionImage(content, excerpt = false) {
  await document.fonts.ready
  await Promise.all([...content.querySelectorAll('img')].map((image) => image.decode()))
  const layout = content.getBoundingClientRect()
  const background = await toCanvas(content, {
    pixelRatio: Math.min(2, (excerpt ? 3072 : 1536) / Math.max(content.offsetWidth, content.offsetHeight)),
    // Keep KaTeX's typeset HTML. Its hidden accessibility tree is only needed in the live page.
    filter: (node) =>
      !node.matches?.('.katex-mathml, [data-snapshot-ignore], .ink-blank .ink-tools > *, .ink-blank canvas'),
  })
  // WebKit can omit canvases embedded inside the exported question DOM.
  const ctx = background.getContext('2d')
  const sx = background.width / layout.width
  const sy = background.height / layout.height
  for (const pad of content.querySelectorAll('.ink-blank canvas')) {
    const rect = pad.getBoundingClientRect()
    ctx.drawImage(pad, (rect.x - layout.x) * sx, (rect.y - layout.y) * sy, rect.width * sx, rect.height * sy)
  }
  return background
}

export function lockedInk({ backdrop, left, top, request: { width, height } }, dark) {
  if (!backdrop.length) return
  const scale = Math.min(2, 2048 / Math.max(width, height))
  const image = buffer(width * scale, height * scale)
  const ctx = image.getContext('2d')
  for (const stroke of backdrop) drawStroke(ctx, stroke, scale, dark, Infinity, undefined, { left, top })
  const png = image.toDataURL('image/png').split(',')[1]
  image.width = 0
  if (!png) throw new Error('无法生成已有笔迹的底图。')
  return png
}

export async function captureFinalPages(events, content, dark, part = false) {
  const pages = new Map()
  const { order } = draftBook(events)
  for (const event of events) {
    if (event.type === 'page' || (event.layer === 'draft' && !order.includes(event.page))) continue
    if (event.type === 'clear' && event.reset) pages.delete(event.page)
    if (event.type === 'stroke' || pages.has(event.page)) pages.set(event.page, event)
  }
  if (!pages.size) return []
  await prepareExcerpts(events)
  const theme = getComputedStyle(document.documentElement)
  const paper = theme.getPropertyValue('--surface').trim() || 'white'
  const text = theme.getPropertyValue('--text').trim() || '#28344d'
  let background, layout, placement
  if (content) {
    if (!content.offsetWidth) throw new Error('题目不可见，请展开题目后重试')
    background = await questionImage(content)
    const { width, height } = content.getBoundingClientRect()
    const zoom = questionZoom(content)
    layout = { width: width / zoom, height: height / zoom }
    placement = questionPlacement(content)
    for (const e of events) if (e.type === 'stroke') placement(e)
  }
  const captures = []
  const ordered = [...pages.values()]
  if (ordered[0]?.layer === 'draft') ordered.sort((a,b) => order.indexOf(a.page) - order.indexOf(b.page))
  for (const { page, at, layer } of ordered) {
    const { strokes } = historyAt(events, page)
    const extent = layout ?? captureBounds(strokes, page)
    const { width, height } = extent
    const scale = Math.min(2, 1536 / Math.max(width, height))
    const board = buffer(width * scale, height * scale)
    const ink = board.getContext('2d')
    for (const stroke of strokes) {
      drawStroke(ink, stroke, scale, dark, Infinity, placement?.(stroke), layout ? undefined : extent)
    }
    if (layer === 'blank' && !visibleInk(ink)) {
      board.width = 0
      continue
    }
    const numbered = layer === 'draft' || part
    const top = numbered ? 66 : 38
    const image = buffer(Math.max(440, board.width), board.height + top + (numbered ? 30 : 0))
    const ctx = image.getContext('2d')
    ctx.fillStyle = paper
    ctx.fillRect(0, 0, image.width, image.height)
    if (background) ctx.drawImage(background, 0, top, board.width, board.height)
    if (dark && content?.querySelector('img')) {
      ctx.shadowBlur = 2 * scale
      ctx.shadowColor = paper
    }
    let regions
    if (numbered) {
      const boxes = inkRegions(ink.getImageData(0, 0, board.width, board.height))
      regions = labelRegions(ctx, boxes, scale, top, dark, extent, part ? 'P' + page : '')
    }
    ctx.drawImage(board, 0, top)
    ctx.shadowColor = 'transparent'
    ctx.fillStyle = text
    ctx.font = '18px sans-serif'
    const title = content ? '题面圈画' : '草稿纸 第 ' + (order.indexOf(page) + 1) + ' 页'
    ctx.fillText(layer === 'blank' ? '第 ' + page + (part ? ' 问 · 正式作答' : ' 空') : title, 8, 25)
    const frame = { url: image.toDataURL('image/jpeg', 0.9), at, page, final: true }
    if (numbered) frame.count = events.filter((e) => e.page === page && e.type !== 'page').length
    if (regions?.length) frame[part ? 'partMap' : 'draftMap'] = { regions }
    captures.push(frame)
    // Release large backing stores between frames, including on memory-limited iPads.
    board.width = image.width = 0
  }
  if (background) background.width = 0
  return captures
}
