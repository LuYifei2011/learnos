// Stroke points stay local to the sheet visible at pointer-down. Older
// journals have no paper origin and retain their original (0, 0) clip.
const boundsCache = new WeakMap()
export function strokeBounds(stroke) {
  if (boundsCache.has(stroke)) return boundsCache.get(stroke)
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
  for (const [x, y] of stroke.points) {
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x)
    bottom = Math.max(bottom, y)
  }
  const { paperX = 0, paperY = 0, size, width, height } = stroke
  const box = {
    left: paperX + Math.max(0, left - size),
    top: paperY + Math.max(0, top - size),
    right: paperX + Math.min(width, right + size),
    bottom: paperY + Math.min(height, bottom + size),
  }
  // Erased ends should no longer enlarge a fitted page or a grading snapshot.
  if (stroke.clip) {
    const [x1, y1, x2, y2] = stroke.clip.bounds
    box.left = Math.max(box.left, paperX + x1)
    box.top = Math.max(box.top, paperY + y1)
    box.right = Math.min(box.right, paperX + x2)
    box.bottom = Math.min(box.bottom, paperY + y2)
  }
  boundsCache.set(stroke, box)
  return box
}

export function pageBounds(events, page) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
  for (const e of events) {
    if (e.page !== page || e.type !== 'stroke' || e.tool === 'eraser') continue
    const box = strokeBounds(e)
    left = Math.min(left, e.paperX === undefined ? 0 : box.left - 8)
    top = Math.min(top, e.paperY === undefined ? 0 : box.top - 8)
    right = Math.max(right, box.right)
    bottom = Math.max(bottom, box.bottom)
  }
  if (left === Infinity) return { left: 0, top: 0, width: 1, height: 1 }
  return { left, top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) }
}

export const homeView = { left: 0, top: 0, scale: 1 }
export const minZoom = 0.125
export const maxZoom = 8

// Keep the same paper point under the moving midpoint of a pinch or drag.
export function moveView(view, from, to, factor = 1) {
  const scale = factor === 1 ? view.scale : Math.max(Math.min(minZoom, view.scale), Math.min(maxZoom, view.scale * factor))
  return {
    left: view.left + from.x / view.scale - to.x / scale,
    top: view.top + from.y / view.scale - to.y / scale,
    scale,
  }
}

export function fitPage(bounds, width, height) {
  if (!width || !height) return homeView
  const scale = Math.min(1, width / (bounds.width + 16), height / (bounds.height + 16))
  return {
    left: bounds.left - (width / scale - bounds.width) / 2,
    top: bounds.top - (height / scale - bounds.height) / 2,
    scale,
  }
}
