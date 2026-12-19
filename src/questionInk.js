import { questionZoom } from './questionZoom.js'

// A question can reflow between strokes. Keep the original samples and attach
// each stroke to a glyph, diagram or control in the immutable question body.
const atomic =
  'img, svg, .option-letter, .katex-html > :is(.base, .katex-base), input, textarea, select, canvas, [data-ink-target]'
const skip = '.katex-mathml, .answer-check, [data-snapshot-ignore]'
const isText = (node) => node.nodeType === Node.TEXT_NODE

function bottom(content, origin) {
  return content.querySelector('.question-body').lastElementChild.getBoundingClientRect().bottom - origin.top
}

function textRange(node, start = 0, end = node.length) {
  const range = document.createRange()
  range.setStart(node, start)
  range.setEnd(node, end)
  return range
}

function distance(rects, x, y) {
  let best = Infinity
  for (const r of rects) {
    if (!r.width || !r.height) continue
    const dx = Math.max(0, r.left - x, x - r.right)
    const dy = Math.max(0, r.top - y, y - r.bottom)
    best = Math.min(best, dx * dx + dy * dy)
  }
  return best
}

function nearest(content, x, y, zoom) {
  let node, offset
  let best = Infinity
  // An empty part of option A may be closer to the letter B in the
  // adjacent column. Keep marks inside their own answer.
  const choice = Array.from(content.querySelectorAll('.option')).find(
    (el) => distance(el.getClientRects(), x, y) === 0
  )
  function visit(el) {
    if (isText(el)) {
      if (!el.data.trim()) return
    } else if (el.nodeType !== Node.ELEMENT_NODE || el.matches(skip)) return
    const d = distance((isText(el) ? textRange(el) : el).getClientRects(), x, y)
    if (d >= best) return
    if (isText(el) || el.matches(atomic)) {
      node = el
      best = d
    } else {
      for (const child of el.childNodes) visit(child)
    }
  }
  visit(choice ?? content)
  if (choice && best > (24 * zoom) ** 2) node = choice
  if (!node) return
  if (isText(node)) {
    // A Range can have several line boxes. Narrow it down without wrapping
    // every character in an element or changing the browser's selection.
    let start = 0,
      end = node.length
    const score = (lo, hi) => distance(textRange(node, lo, hi).getClientRects(), x, y)
    while (end - start > 1) {
      const mid = Math.floor((start + end) / 2)
      if (score(start, mid) <= score(mid, end)) end = mid
      else start = mid
    }
    offset = start
  }
  const path = []
  for (let el = node; el !== content; el = el.parentNode) {
    path.unshift(Array.prototype.indexOf.call(el.parentNode.childNodes, el))
  }
  if (node === choice) {
    const r = choice.getBoundingClientRect()
    return { path, fraction: (x - r.left) / r.width }
  }
  return { path, offset }
}

function locate(content, origin, { path, offset, fraction = 0.5 }, zoom) {
  if (!Array.isArray(path)) return
  if (!path.length) return { x: 0, y: bottom(content, origin) / zoom, span: origin.width / zoom }
  let node = content
  for (const i of path) {
    if (!Number.isInteger(i) || i < 0 || i >= node.childNodes.length) return
    node = node.childNodes[i]
  }
  if (isText(node) && (!Number.isInteger(offset) || offset < 0 || offset >= node.length)) return
  const r = (isText(node) ? textRange(node, offset, offset + 1) : node).getBoundingClientRect?.()
  if (!r?.width || !r.height) return
  return {
    x: (r.left + r.width * fraction - origin.left) / zoom,
    y: (r.top + r.height / 2 - origin.top) / zoom,
    span: (node.matches?.('img, svg, canvas, [data-ink-target]') ? r.width : r.height) / zoom,
  }
}

const boxes = new WeakMap()
function bounds(stroke) {
  if (stroke.clip) {
    const [left, top, right, bottom] = stroke.clip.bounds
    return { left, top, right, bottom }
  }
  if (!boxes.has(stroke)) {
    let left = stroke.width,
      top = stroke.height,
      right = 0,
      bottom = 0
    for (const [x, y] of stroke.points) {
      left = Math.min(left, Math.max(0, x))
      top = Math.min(top, Math.max(0, y))
      right = Math.max(right, Math.min(stroke.width, x))
      bottom = Math.max(bottom, Math.min(stroke.height, y))
    }
    boxes.set(stroke, { left, top, right, bottom })
  }
  return boxes.get(stroke)
}

export function anchorStroke(stroke, content) {
  const origin = content.getBoundingClientRect()
  const box = bounds(stroke)
  const zoom = questionZoom(content)
  const x = (box.left + box.right) / 2 * zoom
  const y = (box.top + box.bottom) / 2 * zoom
  // Writing below the question follows its bottom edge across column changes.
  const target = y > bottom(content, origin) ? { path: [] } : nearest(content, origin.left + x, origin.top + y, zoom)
  const pos = target && locate(content, origin, target, zoom)
  if (pos) stroke.anchor = { ...target, ...pos }
}

// A final pen-up can arrive after the divider moved, but before the new
// native view mounts. Measure those strokes against their authoring width.
export function anchorNativeChanges(events, content, width) {
  const previous = content.style.width
  if (content.clientWidth !== width) content.style.width = width + 'px'
  try {
    for (const event of events) if (event.type === 'stroke') anchorStroke(event, content)
  } finally {
    content.style.width = previous
  }
}

// Use the same transform for live ink, replay, and images sent for grading.
// The original path is never stretched between lines when the text wraps.
export function questionPlacement(content) {
  const cache = new WeakMap()
  return (stroke) => {
    if (!stroke.anchor) return
    if (cache.has(stroke)) return cache.get(stroke)
    const origin = content.getBoundingClientRect()
    const from = stroke.anchor
    const to = locate(content, origin, from, questionZoom(content))
    if (!to || ![from.x, from.y, from.span, to.x].every(Number.isFinite) || from.span < 0.01) return
    const scale = to.span / from.span
    const x = to.x - from.x * scale
    const y = to.y - from.y * scale
    const bottom = y + Math.min(stroke.height, bounds(stroke).bottom + stroke.size) * scale
    const transform = { scale, x, y, bottom }
    cache.set(stroke, transform)
    return transform
  }
}
