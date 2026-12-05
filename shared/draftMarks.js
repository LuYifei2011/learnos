// Coordinates in the same logical units as the original draft strokes.
export function placeMark(type, [left, top, right, bottom, tipX, tipY]) {
  switch (type) {
    case 'circle': {
      const dx = Math.min(left, 2 + (right - left) * 0.15)
      const dy = Math.min(top, 2 + (bottom - top) * 0.15)
      return { x1: left - dx, y1: top - dy, x2: right + dx, y2: bottom + dy }
    }
    case 'arrow': {
      if (tipY < 32) return { x1: tipX + 32, y1: tipY, x2: tipX + 3, y2: tipY }
      return { x1: tipX + 14, y1: tipY - 32, x2: tipX, y2: tipY - 2 }
    }
    case 'line':
      return { x1: left, y1: bottom + 2, x2: right, y2: bottom + 2 }
    case 'note':
      return { x1: left, y1: top, x2: left, y2: top }
  }
}
