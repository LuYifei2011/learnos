const sides = ['above', 'below', 'left', 'right']
const axis = (side) => (side === 'left' || side === 'right' ? 0 : 1)
const sign = (side) => (side === 'left' || side === 'above' ? -1 : 1)
const edge = (side) => axis(side) + (sign(side) < 0 ? 0 : 2)
const center = (r, i) => (r[i] + r[i + 2]) / 2
const overlap = (a, b) => a[2] > b[0] && b[2] > a[0] && a[3] > b[1] && b[3] > a[1]
const union = (a, b) =>
  !a ? b : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]
const expand = ([x, y, r, b], n) => [x - n, y - n, r + n, b + n]
const clamp = (x, a, b) => Math.max(a, Math.min(b, x))
const segment = (a, b) => union([...a, ...a], [...b, ...b])

// Place a measured label outside the requested edge of a rectangle.
function beside(r, [w, h], side, width, distance, shift = 0) {
  const pos = [center(r, 0) - w / 2, center(r, 1) - h / 2]
  const i = axis(side)
  pos[i] = r[edge(side)] + (sign(side) < 0 ? -distance - [w, h][i] : distance)
  pos[1 - i] += shift
  if (i === 1) pos[0] = clamp(pos[0], 8, width - w - 8)
  return [pos[0], pos[1], pos[0] + w, pos[1] + h]
}

// A cut must be clear across the whole sheet. Protect the full span of a
// stroke, diagram, or link, including whitespace between its two anchors.
function rowsFor(items, ink) {
  const ranges = [...(ink.ranges ?? [[ink.top, ink.bottom]])]
  for (const item of items) {
    if (!item.a) continue
    const box = item.b ? union(item.a, item.b) : item.a
    ranges.push([box[1], box[3], item])
  }
  const rows = []
  for (const [top, bottom, item] of ranges.sort((a, b) => a[0] - b[0])) {
    let row = rows.at(-1)
    if (!row || top - row.bottom >= 12) {
      row = { top, bottom, items: [] }
      rows.push(row)
    } else row.bottom = Math.max(row.bottom, bottom)
    if (item) row.items.push(item)
  }
  return rows
}

function translate(item, dy) {
  if (!dy) return
  for (const box of [item.box, item.circle, item.text]) {
    if (!box) continue
    box[1] += dy
    box[3] += dy
  }
  for (const line of item.lines) for (const point of line.points) point[1] += dy
}

export function layoutBoard(entries, sizes, fit, width, ink, left = 0, top = 0) {
  const scale = (r) => r?.map((n, i) => (n - (i % 2 ? top : left)) * fit)
  const items = entries.map((entry, i) => ({
    entry,
    index: i,
    type: entry.type,
    side: entry.side ?? 'above',
    a: scale(entry.anchor),
    b: scale(entry.to),
    size: sizes[i] ?? [0, 0],
    lines: [],
  }))
  const rows = rowsFor(items, ink)
  const gaps = []
  let shift = 0,
    start = ink.top,
    end = -Infinity
  for (const [i, row] of rows.entries()) {
    // First try the remaining whitespace, then allow this row to grow at
    // either edge. Only the actual shortfall moves subsequent handwriting.
    const above = end - shift + 3
    const below = (rows[i + 1]?.top ?? Infinity) - 3
    if (!row.items.length && row.top >= above) {
      end = row.bottom + shift
      continue
    }
    let placed = placeRow(row, ink, width, above, below)
    if (placed.missing && rows.length > 1) {
      const expanded = placeRow(row, ink, width, -Infinity, Infinity)
      if (expanded.missing < placed.missing) placed = expanded
    }
    const add = Math.ceil(above - placed.top)
    if (i && add > 0) {
      gaps.push({ at: (rows[i - 1].bottom + row.top) / 2, height: add })
      shift += add
    }
    for (const item of placed.items) {
      translate(item, shift)
      items[item.index] = item
    }
    start = Math.min(start, placed.top + shift)
    end = placed.bottom + shift
  }
  end = Math.max(end, ink.bottom + shift)
  for (const item of items) {
    // The alternate may include the original symbols or a longer formula.
    // Its dimensions must not influence whether the inline version fits.
    if (!item.text && (item.type !== 'connect' || !item.lines.length)) {
      const [, , w, h] = item.size
      const [tw, th] = w && h ? [w, h] : item.size
      item.detached = !!item.a && (tw > 0 || item.type === 'connect')
      if (tw && th) {
        end += 9
        item.text = [12, end, 12 + tw, end + th]
        item.box = union(item.box, item.text)
        end += th
      }
    }
    item.box ??= item.text ?? [0, 0, 0, 0]
  }
  return { items, gaps, top: Math.floor(start), bottom: Math.ceil(end) }
}

function placeRow(row, ink, width, above, below) {
  const occupied = []
  let extent = [0, row.top, width, row.bottom]
  const items = row.items.map((item) => ({ ...item, lines: [] })).sort((a, b) => a.index - b.index)
  function reserve(item, r) {
    occupied.push(r)
    extent = union(extent, r)
    item.box = union(item.box, [...r])
    return r
  }
  function clear(r) {
    if (r[0] < 0 || r[2] > width || r[1] < above || r[3] > below) return false
    if (occupied.some((b) => overlap(b, r))) return false
    const t = Math.max(r[1], row.top),
      b = Math.min(r[3], row.bottom)
    return t >= b || !ink.occupied([r[0], t, r[2], b])
  }
  function line(item, points, arrow = false, thin = false) {
    item.lines.push({ points, arrow, thin, dashed: item.entry.dashed && !thin })
    for (let i = 1; i < points.length; i++) reserve(item, expand(segment(points[i - 1], points[i]), 1))
  }

  // Mark the handwriting first. Subsequent labels and connectors keep clear
  // of these marks, regardless of the order in a teacher's response.
  const outlines = new Map()
  for (const item of items) {
    const { type, a } = item
    if (!a) continue
    if (type === 'circle') {
      const dx = 2 + (a[2] - a[0]) * 0.1,
        dy = 2 + (a[3] - a[1]) * 0.12
      item.circle = reserve(item, [Math.max(1, a[0] - dx), a[1] - dy, Math.min(width - 1, a[2] + dx), a[3] + dy])
    } else if (type === 'path') {
      const points = item.entry.points.map(([x, y]) => [a[0] + x * (a[2] - a[0]), a[1] + y * (a[3] - a[1])])
      line(item, points, item.entry.arrow)
    } else if (type === 'strike' || type === 'underline') {
      const y = type === 'strike' ? center(a, 1) : a[3] + 3
      line(item, [
        [a[0], y],
        [a[2], y],
      ])
    }
    if (item.box) outlines.set(String(a), union(outlines.get(String(a)) ?? a, item.box))
  }
  const footprint = (a) => outlines.get(String(a)) ?? a

  // Prefer a short, direct label. On a crowded page, try local whitespace
  // on neighboring sides before extending the page above or below the ink.
  for (const item of items) {
    const { side, a, size, type } = item
    if (!a || !size[0] || type === 'connect') continue
    const bounds = footprint(a)
    let best
    for (const s of sides) {
      for (const d of [4, 12, 24, 40]) {
        for (const shift of [0, -16, 16, -32, 32, -56, 56]) {
          const score = d + Math.abs(shift) + (s === side ? 0 : 36)
          if (best && score >= best.score) continue
          const r = beside(bounds, size, s, width, d, shift)
          if (!clear(expand(r, 2))) continue
          const p = [center(bounds, 0), center(bounds, 1)]
          p[axis(s)] = bounds[edge(s)] + sign(s) * 2
          const q = p.map((n, j) => clamp(n, r[j], r[j + 2]))
          const pointer = Math.hypot(p[0] - q[0], p[1] - q[1]) >= 10
          if (pointer && !clear(expand(segment(p, q), 0.75))) continue
          best = { score, r, d, s, pointer, p, q }
        }
      }
    }
    if (!best) continue
    const { r, d, s, pointer, p, q } = best
    if (pointer) line(item, [p, q], false, true)
    item.text = reserve(item, r)
    // An overhead bridge should land above an oxidation number, not cut
    // through it. Extend the endpoint along this side without moving its x.
    if (d <= 24 && size[0] < 110 && size[1] < 45) {
      const next = [...bounds]
      next[edge(s)] = r[edge(s)]
      outlines.set(String(a), next)
    }
  }

  function ports(a, side, gap) {
    const i = axis(side)
    return [0.5, 0.22, 0.78].map((t) => {
      const p = [a[0] + t * (a[2] - a[0]), a[1] + t * (a[3] - a[1])]
      p[i] = footprint(a)[edge(side)] + sign(side) * gap
      return p
    })
  }
  function bridge(item) {
    const { a, b, side, size } = item
    const opposite = { above: 'below', below: 'above', left: 'right', right: 'left' }
    // Keep paired bridges on their respective sides of the equation.
    const paired = items.some((other) => other.type === 'connect' && other.side === opposite[side])
    const order = paired ? [side] : [side, opposite[side]]
    // When the endpoints are stacked, a vertical rail alongside the work
    // can be the only direct route.
    if (!paired && Math.abs(center(a, 1) - center(b, 1)) > Math.abs(center(a, 0) - center(b, 0)))
      order.push(...sides.filter((s) => !order.includes(s)))
    for (const s of order) {
      const i = axis(s),
        dir = sign(s)
      for (const d of [14, 9, 7, 6, 24, 36, 48, 60]) {
        const gap = d === 6 ? 2 : d < 14 ? 2.5 : 5
        const padding = d === 6 ? 1 : 2
        const starts = ports(a, s, gap),
          ends = ports(b, s, gap)
        const base = dir < 0 ? Math.min(starts[0][i], ends[0][i]) : Math.max(starts[0][i], ends[0][i])
        const rail = base + d * dir
        if (!i && (rail < 4 || rail > width - 4)) continue
        for (const p of starts)
          for (const q of ends) {
            if (Math.abs(p[1 - i] - q[1 - i]) < 8) continue
            const u = [...p],
              v = [...q]
            u[i] = v[i] = rail
            const bar = segment(u, v)
            if (!clear(expand(bar, padding))) continue
            const text = size[0] ? beside(bar, size, s, width, 3) : null
            if (text && !clear(expand(text, 2))) continue
            if (!clear(expand(segment(p, u), padding)) || !clear(expand(segment(v, q), padding))) continue
            return { points: [p, u, v, q], text }
          }
      }
    }
  }
  for (const item of items) {
    if (item.type !== 'connect' || !item.a || !item.b) continue
    const route = bridge(item)
    if (!route) continue
    line(item, route.points, true)
    if (route.text) item.text = reserve(item, route.text)
  }

  const missing = items.filter((item) =>
    item.type === 'connect' ? !item.lines.length : item.size[0] && !item.text
  ).length
  return { items, missing, top: extent[1], bottom: extent[3] }
}
