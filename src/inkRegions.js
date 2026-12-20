// Read the final alpha mask so erasures, pressure and clipping are already
// reflected in the targets. Consume a copy returned by getImageData.
function components({ data, width, height }) {
  const boxes = []
  for (let p = 0; p < width * height; p++) {
    if (data[p * 4 + 3] <= 8) continue
    let x1 = width,
      y1 = height,
      x2 = 0,
      y2 = 0
    const pending = [p]
    data[p * 4 + 3] = 0
    while (pending.length) {
      const i = pending.pop()
      const x = i % width,
        y = Math.floor(i / width)
      x1 = Math.min(x1, x)
      x2 = Math.max(x2, x + 1)
      y1 = Math.min(y1, y)
      y2 = Math.max(y2, y + 1)
      for (let v = Math.max(y - 1, 0); v <= Math.min(y + 1, height - 1); v++) {
        for (let u = Math.max(x - 1, 0); u <= Math.min(x + 1, width - 1); u++) {
          const j = v * width + u
          if (data[j * 4 + 3] <= 8) continue
          data[j * 4 + 3] = 0
          pending.push(j)
        }
      }
    }
    // The seed is the topmost visible pixel in this component.
    if (x2 - x1 + y2 - y1 >= 5) boxes.push({ x1, y1, x2, y2, tips: [[p % width, y1]] })
    if (boxes.length > 1024) return [] // Too dense to label reliably.
  }
  return boxes
}

function aligned(a, b) {
  const h = Math.max(a.y2 - a.y1, b.y2 - b.y1)
  const w = Math.max(a.x2 - a.x1, b.x2 - b.x1)
  const dy = Math.abs(a.y1 + a.y2 - b.y1 - b.y2) / 2
  // Pair parallel strokes of an equals sign.
  if (w > 3 * h && dy <= w * 0.55 && Math.abs(a.x1 - b.x1) + Math.abs(a.x2 - b.x2) < w / 2) return true
  if (w > h && (a.x2 - a.x1 > 3 * (a.y2 - a.y1) || b.x2 - b.x1 > 3 * (b.y2 - b.y1))) return false
  // Group neighboring symbols, but keep superscripts and adjacent lines apart.
  return dy < 0.35 * h && b.x1 - a.x2 < 0.6 * h && Math.max(a.x2, b.x2) - a.x1 < h * 2.5
}

export function inkRegions(pixels) {
  const groups = []
  for (const b of components(pixels).sort((a, b) => a.x1 - b.x1)) {
    const a = groups.findLast((g) => aligned(g, b))
    if (!a) groups.push(b)
    else {
      a.y1 = Math.min(a.y1, b.y1)
      a.x2 = Math.max(a.x2, b.x2)
      a.y2 = Math.max(a.y2, b.y2)
      a.tips.push(...b.tips)
    }
  }
  return groups
}

// Include an actual stroke edge so an arrow won't point between letters.
export function regionTarget({ x1, y1, x2, y2, tips }, scale, x = (x1 + x2) / 2, view) {
  const distance = ([u, v]) => Math.abs(u - x) + (v - y1) / 2
  const tip = tips.reduce((best, t) => (distance(t) < distance(best) ? t : best))
  return [x1, y1, x2, y2, ...tip].map((n, i) =>
    Math.round((n / scale + ((i % 2 ? view?.top : view?.left) ?? 0)) * 10) / 10
  )
}

// Position labels against the edges of their boxes, only in blank space.
// Unlabelled ink stays readable and won't be offered as an annotation target.
export function labelRegions(ctx, boxes, scale, top, dark, view, prefix = '') {
  const obstacles = [...boxes]
  const regions = []
  const width = 48 + prefix.length * 13,
    height = 26
  const paper = ctx.fillStyle
  const frames = []
  ctx.save()
  ctx.translate(0, top)
  ctx.font = 'bold 19px sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.strokeStyle = dark ? '#52cec8' : '#13817e'
  ctx.lineWidth = 1.5
  for (const box of boxes) {
    const { x1, y1, x2, y2 } = box
    if (regions.length === 48) break
    if (Math.max(x2 - x1, y2 - y1) < 9) continue
    const middle = (y1 + y2 - height) / 2
    const center = Math.max(0, Math.min(ctx.canvas.width - width, (x1 + x2 - width) / 2))
    const candidates = [
      ...[center, x1, x2 - width].flatMap((x) => [
        [x, y1 - 3 - height],
        [x, y2 + 3],
      ]),
      [x1 - 3 - width, middle],
      [x2 + 3, middle],
    ]
    const pos = candidates.find(
      ([x, y]) =>
        x >= 0 &&
        x + width <= ctx.canvas.width &&
        y + top >= 32 &&
        y + top + height <= ctx.canvas.height &&
        obstacles.every((b) => x >= b.x2 + 3 || x + width <= b.x1 - 3 || y >= b.y2 + 3 || y + height <= b.y1 - 3)
    )
    if (!pos) continue
    const [x, y] = pos
    obstacles.push({ x1: x, y1: y, x2: x + width, y2: y + height })
    regions.push(regionTarget(box, scale, undefined, view))
    frames.push([x1 - 3, y1 - 3, x2 - x1 + 6, y2 - y1 + 6])
    ctx.fillStyle = ctx.strokeStyle
    ctx.fillRect(x, y, width, height)
    ctx.fillStyle = dark ? '#142127' : 'white'
    ctx.fillText(prefix + 'R' + regions.length, x + width / 2, y + height / 2)
  }
  // A larger word's bounding box can overlap a superscript. Keep that
  // superscript clear of the word's outline. All ink is drawn afterwards.
  ctx.fillStyle = paper
  for (const rect of frames.sort((a, b) => b[2] * b[3] - a[2] * a[3])) {
    ctx.fillRect(...rect)
    ctx.strokeRect(...rect)
  }
  ctx.restore()
  return regions
}
