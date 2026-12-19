// Everything stored in the ink journal lives in the reflowed page's CSS
// pixels. Only the live DOM/client coordinates include this extra zoom.
export function questionZoom(node) {
  return Number(node.closest?.('.question-zoom-plane')?.dataset.zoom) || 1
}

// Keep the same paper point under the fingers even when they move apart
// asymmetrically or the zoom reaches one of its limits.
export function zoomTarget(panel, origin, zoom, { x, y, dx = 0, dy = 0, factor = 1 }, previous) {
  const next = Math.min(4, Math.max(1, zoom * factor))
  // WebKit rounds each scroll position. Reuse only the missing fraction
  // on an unchanged axis. A clamped edge or a manual scroll starts fresh.
  const carry = (actual, before, target) =>
    actual === before && Math.abs(target - actual) < 1 ? target - actual : 0
  const left = origin.left - carry(panel.scrollLeft, previous?.scrollLeft, previous?.left)
  const top = origin.top - carry(panel.scrollTop, previous?.scrollTop, previous?.top)
  return {
    zoom: next,
    left: panel.scrollLeft + (x - dx - left) * (next / zoom) - (x - origin.left),
    top: panel.scrollTop + (y - dy - top) * (next / zoom) - (y - origin.top),
  }
}
