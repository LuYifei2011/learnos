export const windowMinimum = {
  question: { width: 260, height: 110 },
  answer: { width: 310, height: 260 },
  chat: { width: 310, height: 260 },
  draft: { width: 350, height: 280 },
}

const clamp = (n, low, high) => Math.min(high, Math.max(low, n))

// Positions are fractions of the remaining room, so resizing changes the
// fraction even when the opposite edge stays at the same pixel coordinate.
function axis(span, length, fraction, minimum, delta, fromStart) {
  const room = Math.max(0, span - length)
  const fixed = room * (fromStart ? 1 - fraction : fraction)
  const resized = clamp(length + (fromStart ? -delta : delta), minimum, span - fixed)
  if (resized === length) return [length, fraction]
  const travel = span - resized
  const offset = travel > 0 ? clamp(fixed / travel, 0, 1) : 0
  return [resized, fromStart ? 1 - offset : offset]
}

export function resizeWindow({ size, position, bounds, minimum, edge, preferred = size }, dx, dy) {
  const [width, x] = edge === 'n' || edge === 's' ? [size.width, position.x]
    : axis(bounds.width, size.width, position.x, minimum.width, dx, edge === 'w')
  const [height, y] = edge === 'e' || edge === 'w' ? [size.height, position.y]
    : axis(bounds.height, size.height, position.y, minimum.height, dy, edge === 'n')
  // A rotation or the on-screen keyboard may temporarily cap the other
  // dimension. Only overwrite the preference for the axis being dragged.
  return {
    size: {
      width: width === size.width ? preferred.width : width,
      height: height === size.height ? preferred.height : height,
    },
    position: { x, y },
  }
}
