// Journal samples are always real contacts. Coalesced samples keep the
// original sub-pixel positions, pressure and relative time for replay.
function appendPoint(event, current, rect) {
  const { stroke, origin, kind } = current
  const round = (v) => Math.round(v * 10) / 10
  const x = round(((event.clientX - rect.left) * stroke.width) / rect.width)
  const y = round(((event.clientY - rect.top) * stroke.height) / rect.height)
  const last = stroke.points.at(-1)
  const pressure = kind === 'pen' ? Math.round((event.pressure || last?.[2] || 0.5) * 100) / 100 : 0.5
  if (last && x === last[0] && y === last[1] && pressure === last[2]) return
  stroke.points.push([x, y, pressure, Math.max(last?.[3] ?? 0, Math.round(event.timeStamp - origin))])
}

// Limit the disposable tip to about one frame. Discard long extrapolations
// at sharp turns and never ask a browser without prediction support to guess.
function predictedTip(event, stroke, rect) {
  const samples = event.getPredictedEvents?.()
  if (!samples?.length) return
  const [x, y] = stroke.points.at(-1)
  const sx = stroke.width / rect.width
  const sy = stroke.height / rect.height
  for (let i = samples.length - 1; i >= 0; i--) {
    const point = samples[i]
    const dt = point.timeStamp - event.timeStamp
    const dx = point.clientX - rect.left - x / sx
    const dy = point.clientY - rect.top - y / sy
    if (dt > 0 && dt <= 17 && Math.hypot(dx, dy) <= 16) return [x + dx * sx, y + dy * sy]
  }
}

export function collectSamples(event, current, rect) {
  const moving = event.type === 'pointermove'
  const samples = moving && event.getCoalescedEvents?.()
  for (const sample of samples?.length ? samples : [event]) appendPoint(sample, current, rect)
  if (current.live) current.live.tip = moving ? predictedTip(event, current.stroke, rect) : undefined
}

// Join consecutive midpoints tangent to the sampled path. Only the final
// half-segment depends on future input. Use the same curve in saved images.
export function drawPen(ctx, { points, size }, until, live) {
  let i = live?.drawn || 1
  const start = points[i - 1]
  const previous = points[i - 2] || start
  let x = (previous[0] + start[0]) / 2
  let y = (previous[1] + start[1]) / 2
  ctx.beginPath()
  ctx.moveTo(x, y)
  const width = p => size * (0.65 + 0.7 * p)
  ctx.lineWidth = width(start[2])
  for (; i < points.length && points[i][3] <= until; i++) {
    const [cx, cy, pressure] = points[i - 1]
    const [nx, ny, next] = points[i]
    const prior = points[i - 2]?.[2] ?? pressure
    const weight = width((prior + 2 * pressure + next) / 4)
    if (Math.abs(weight - ctx.lineWidth) > size * 0.035) {
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineWidth = weight
    }
    // Keep abrupt reversals and corners in small symbols like √ and 4.
    if ((cx - x) * (nx - cx) + (cy - y) * (ny - cy) <= 0) ctx.lineTo(cx, cy)
    x = (cx + nx) / 2
    y = (cy + ny) / 2
    ctx.quadraticCurveTo(cx, cy, x, y)
  }
  const end = points[i - 1]
  if (live) {
    // A separate vector tip avoids a canvas readback on every WebKit
    // pointermove. Its geometry is replaced as the next real curve arrives.
    live.drawn = i
    live.width = ctx.lineWidth
    live.path = `M${x} ${y} ` + (live.tip
      ? `Q${end[0]} ${end[1]} ${live.tip[0]} ${live.tip[1]}`
      : `L${end[0] + 0.01} ${end[1]}`)
  } else {
    ctx.lineTo(end[0] + 0.01, end[1])
  }
  ctx.stroke()
}
